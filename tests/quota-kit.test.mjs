import test from 'node:test';
import assert from 'node:assert/strict';
import {summary} from '../quota-kit/dashboard.mjs';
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
  const data={limit:16,used:2,paid:[{key:'private'}],trends:{synced:true,
    mira:{samples:0,peak:56,remaining:11,used:45,hours:24},hy:{samples:1,remaining:8,reference:10}}};
  const items=summary(data);
  assert.equal(items.find(x=>x.name.includes('Mira')).remaining,null);
  assert.equal(items.find(x=>x.name.includes('HY4')).remaining,8);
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
  assert.deepEqual(group('gpm').map(i=>i.remaining),[9]);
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
  const data={limit:16,used:7};
  const groups=['workbuddy','doubao','gpm'];
  const views=groups.map(g=>channelItems(data,g));
  assert.ok(views.every((rows,i)=>rows.length&&rows.every(r=>r.group===groups[i])));
  assert.equal(views.flat().length,summary(data).length);
  assert.equal(views[2][0].remaining,9);
  assert.deepEqual(channelItems(data,'workbuddy'),views[0]);
});
