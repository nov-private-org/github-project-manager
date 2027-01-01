import test from 'node:test';
import assert from 'node:assert/strict';
import {summary, modelStatus, creditGuard, quotaDisplayBlocked, modelProbeGuard, modelRows, receiptLabel, verifiedSuccess} from '../quota-kit/dashboard.mjs';
import {forecast} from '../quota-kit/usage-forecast.js';
test('forecast duration uses observed pace, not one tiny task',()=>{
  const now=Date.now();
  const rows=Array.from({length:10},(_,i)=>({at:now-36000000+i*60000,id:i,total:500}));
  rows.push({id:'limited',at:now-36000000+600000,limited:true,failed:true,reset:now-18000000});
  rows.push({id:'tiny',at:now,total:1});
  const h=forecast(rows,true,now);
  assert.equal(h.hours,5);
  assert.equal(h.heavyMinutes,4);
  assert.equal(forecast([rows.at(-1)],true,now).heavyMinutes,null);
});
test('summary omits secrets, separates models and never treats peak as a limit',()=>{
  const hy='workbuddy-ai/hy4.1-flash';
  const data={limit:16,used:2,paid:[{key:'private'}],quota:{synced:true,asOf:Date.now(),credits:{remaining:200,limit:210}},
    modelContext:{catalog:[{id:hy,free:true}],routeKnown:true,policy:{id:'gpm-synthetic',members:[hy],free:true}},trends:{synced:true,
    mira:{samples:0,peak:56,remaining:11,used:45,hours:24},hy:{samples:1,remaining:8,reference:10}}};
  const items=summary(data);
  assert.equal(items.find(x=>x.name.includes('Mira')).remaining,null);
  assert.equal(items.find(x=>x.name.includes('HY4')).remaining,null);
  assert.equal(items.find(x=>x.name.includes('HY4')).metric,'Token 读数待核');
  assert.ok(!JSON.stringify(items).includes('private'));
  data.trends.synced=false;
  assert.equal(summary(data).find(x=>x.name.includes('HY4')).remaining,null);
});
test('quota groups follow the provider even for the same model or GPM caller',()=>{
  const models=['deepseek-v4.1-flash','kimi-k3.2-flash','hy4.1-flash'].map(id=>({model:'workbuddy-ai/'+id}));
  const items=summary({used:7,limit:16,quota:{models}});
  const group=id=>items.filter(i=>i.group===id);
  assert.deepEqual(group('workbuddy').map(i=>i.title),['账号积分','DeepSeek V4.1 Flash','Kimi K3.2 Flash','混元 HY4.1 Flash']);
  assert.equal(group('doubao').length,4);
  assert.deepEqual(group('doubao').slice(-2).map(i=>i.title),['DeepSeek V4.1 Flash · Mira','DeepSeek V4.1 Flash · GPM']);
  assert.equal(group('gpm')[0].remaining,null);
  assert.equal(group('gpm')[0].metric,'7 次');
});
test('official receipt is a dated snapshot and session activity never counts as paid tasks',()=>{
  const t={receipt:{at:Date.now(),before:500,after:500,listed:0.2,free:true},synced:true,
    sessions:{recent:6,latest:Date.now()},native:{latest:1,attempts:2,used:2,hours:24}};
  const rows=summary({trends:t,limit:5,used:1});
  const account=rows.find(r=>r.name.includes('个人账号'));
  assert.match(account.detail,/本单免费/);
  assert.equal(account.remaining,null);
  assert.equal(account.metric,'500 点 · 快照');
  const cli=rows.find(r=>r.name.includes('原生 CLI'));
  assert.equal(cli.metric,'2 个任务');
  assert.match(cli.detail,/已用 2 个任务/);
  assert.match(cli.detail,/统计可能遗漏/);
});

test('channel selection isolates shared meters without resetting usage',async()=>{
  const {channelItems}=await import('../quota-kit/dashboard.mjs');
  const data={limit:null,used:17};
  const groups=['workbuddy','doubao','gpm'];
  const views=groups.map(g=>channelItems(data,g));
  assert.ok(views.every((rows,i)=>rows.length&&rows.every(r=>r.group===groups[i])));
  assert.equal(views.flat().length,summary(data).length);
  assert.equal(views[2][0].remaining,null);
  assert.equal(views[2][0].metric,'17 次');
  assert.deepEqual(channelItems(data,'workbuddy'),views[0]);
});

const DS='workbuddy-ai/deepseek-v4.1-flash', HY='workbuddy-ai/hy4.1-flash', KIMI='workbuddy-ai/kimi-k3.2-flash';
function fixture(){
  const now=Date.now();
  return {limit:16,used:0,quota:{asOf:now,synced:true,credits:{remaining:25,limit:210},
    models:[{model:DS,hours:24,remaining:50000000,limit:50000000,calls:1,ok:0,missing:0},
      {model:HY,hours:24,remaining:null,limit:null,calls:0,ok:0,missing:0},
      {model:KIMI,hours:5,remaining:25000000,limit:25000000,calls:0,ok:0,missing:0}]},
    modelContext:{routeKnown:true,catalog:[{id:DS,free:true},{id:HY,free:true},{id:KIMI,free:false}],
      policy:{id:'gpm-synthetic',members:[HY,DS],free:true},log:[
        {kind:'unverified',model:DS,status:200,at:now-100},
        {kind:'magpie',model:DS,status:200,total:844,credits:0,at:now-1000}],
      installed:false,doubao:false}};
}
test('zero price, shared reserve, and actual zero-credit success are independent',()=>{
  const x=fixture(),g=creditGuard(x.quota),ds=modelStatus(x.modelContext,DS),hy=modelStatus(x.modelContext,HY);
  assert.equal(g.state,'blocked');assert.equal(g.reserve,105);assert.match(g.label,/不发上游推理请求/);
  assert.equal(ds.eligibility,'free');assert.equal(ds.binding,'bound');assert.match(ds.observation,/对账未核实/);assert.match(ds.prior,/0 积分/);
  assert.match(hy.qualification,/目录零价/);assert.match(hy.observation,/未实测/);
  assert.equal(quotaDisplayBlocked(ds,g),'本地保护中');
  for(const title of ['DeepSeek V4.1 Flash','混元 HY4.1 Flash']){
    const card=summary(x).find(i=>i.title===title);
    assert.equal(card.metric,'本地保护中');assert.equal(card.remaining,null);assert.equal(card.limit,null);
  }
  assert.match(summary(x).find(i=>i.title==='DeepSeek V4.1 Flash').detail,/最近已核成功.*0 积分/);
});
test('nonfree and unbound catalogue rows cannot render a full quota meter',()=>{
  const x=fixture(),k=modelStatus(x.modelContext,KIMI),c=summary(x).find(i=>i.title==='Kimi K3.2 Flash');
  assert.equal(k.eligibility,'not-free');assert.equal(k.binding,'unbound');
  assert.match(c.detail,/未绑定/);assert.equal(c.remaining,null);assert.equal(c.limit,null);
  assert.match(c.metric,/非免费/);
  x.quota.credits.remaining=200;
  assert.equal(summary(x).find(i=>i.title==='DeepSeek V4.1 Flash').remaining,50000000);
  assert.equal(summary(x).find(i=>i.title==='Kimi K3.2 Flash').remaining,null);
});
test('missing catalogue or route data fails closed; existing rows remain visible',()=>{
  const x=fixture();delete x.modelContext.catalog;
  assert.equal(modelStatus(x.modelContext,KIMI).eligibility,'unknown');
  assert.equal(summary(x).find(i=>i.title==='Kimi K3.2 Flash').metric,'资格待核');
  assert.equal(summary(x).find(i=>i.title==='Kimi K3.2 Flash').remaining,null);
  x.modelContext.routeKnown=false;
  const s=modelStatus(x.modelContext,HY);
  assert.equal(s.binding,'unknown');assert.match(s.observation,/待核/);
});
test('reserve includes equality, stale readings are unknown, and paused or unbound remain ineligible',()=>{
  const x=fixture();x.quota.credits.remaining=105;
  assert.equal(creditGuard(x.quota).state,'blocked');
  x.quota.credits.remaining=106;assert.equal(creditGuard(x.quota).state,'open');
  assert.equal(creditGuard(x.quota,true).state,'unknown');
  x.quota.asOf-=300001;assert.equal(creditGuard(x.quota).state,'unknown');
  x.modelContext.policy.paused=true;
  assert.equal(modelStatus(x.modelContext,HY).binding,'paused');
  x.modelContext.policy.members=[];assert.equal(modelStatus(x.modelContext,HY).binding,'unbound');
});
test('actual receipts require verified usage and never treat HTTP alone as success',()=>{
  assert.equal(verifiedSuccess({kind:'unverified',status:200,total:844,credits:0}),false);
  assert.equal(verifiedSuccess({kind:'magpie',status:200,total:844}),false);
  assert.match(receiptLabel({kind:'magpie',status:429}),/HTTP 429/);
  assert.match(receiptLabel({kind:'magpie',status:200,total:844,credits:0}),/已核成功.*0 积分/);
  assert.match(receiptLabel({kind:'magpie',status:200,total:844,credits:1}),/1 积分/);
});
test('new bound models appear without inventing counters, and server CLI state supersedes estimates',()=>{
  const x=fixture(), newId='workbuddy-ai/new-synthetic';
  x.modelContext.policy.members.push(newId);x.modelContext.catalog.push({id:newId,free:true});
  assert.deepEqual(modelRows(x.quota,x.modelContext).at(-1),{model:newId});
  const cli=summary(x).find(i=>i.title==='DeepSeek V4.1 Flash · GPM');
  assert.equal(cli.metric,'未安装');assert.match(cli.detail,/当前服务器未安装/);
});

test('one-shot 4096 output plus prompt and general 6000 buffer never become an upstream failure',()=>{
  const x=fixture();x.quota.credits.remaining=106;
  const m=x.quota.models[0], status=modelStatus(x.modelContext,DS),g=creditGuard(x.quota);
  assert.equal(g.state,'open');assert.match(g.label,/仍须核对/);
  const n=4096+JSON.stringify([{role:'user',content:'1'}]).length;
  m.remaining=m.limit/2+n;
  const probe=modelProbeGuard(m);
  assert.equal(probe.need,n);assert.equal(probe.state,'blocked');assert.match(probe.label,/不发上游请求/);
  assert.equal(quotaDisplayBlocked(status,g,m),'Token 本地保护中');
  const card=summary(x).find(i=>i.title==='DeepSeek V4.1 Flash');
  assert.equal(card.metric,'Token 本地保护中');assert.equal(card.remaining,null);assert.match(card.detail,/4096/);
  m.remaining=m.limit/2+5999;assert.equal(modelProbeGuard(m).state,'blocked');
  m.remaining=m.limit/2+6000;assert.equal(modelProbeGuard(m).state,'open');assert.match(modelProbeGuard(m).label,/不代表实测成功/);
});

test('unknown or inconsistent token meters and nonfree bindings never render a green estimate',()=>{
  const x=fixture();x.quota.credits.remaining=200;
  const m=x.quota.models[0],g=creditGuard(x.quota),status=modelStatus(x.modelContext,DS);
  delete m.missing;
  assert.equal(quotaDisplayBlocked(status,g,m),'Token 读数待核');
  assert.equal(summary(x).find(i=>i.title==='DeepSeek V4.1 Flash').remaining,null);
  m.missing=0;m.remaining=m.limit+1;
  assert.equal(quotaDisplayBlocked(status,g,m),'Token 读数待核');
  x.modelContext.policy.free=false;
  assert.equal(modelStatus(x.modelContext,DS).binding,'unknown');
});
test('server anchored stale reads, refresh failure and cooldown suppress available estimates',()=>{
  const x=fixture(), serverNow=Date.now();x.quota.credits.remaining=200;
  x.quota.asOf=serverNow-300000;
  assert.equal(creditGuard(x.quota,false,serverNow).state,'unknown');
  assert.equal(summary({...x,now:serverNow}).find(i=>i.title==='账号积分').remaining,null);
  assert.match(summary({...x,now:serverNow}).find(i=>i.title==='账号积分').metric,/仅历史余额/);
  x.quota.asOf=serverNow-5;
  assert.equal(creditGuard(x.quota,true,serverNow).state,'unknown');
  x.modelContext.cool={[DS]:serverNow+10000};
  const ds=summary({...x,now:serverNow}).find(i=>i.title==='DeepSeek V4.1 Flash');
  assert.equal(ds.metric,'限流冷却中');assert.equal(ds.remaining,null);
});
