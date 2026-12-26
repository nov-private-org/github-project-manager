'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {create,loginLink}=require('../magpie-gateway');
const {createStreamChat,reserveCounters,createCooldownGate}=require('../core-api/stream-gateway');
const members=['workbuddy-ai/deepseek-v4.1-flash','workbuddy-ai/hy4.1-flash'];
const id='gpm-distill';
function fixture(extra={},shared={now:1800000000000,usage:{},cool:{}}){
  const calls=[],groups=[{id,members}];
  let policy={id,members,free:true},checks=0;
  const balance={window:'w',limit:100000,left:85000,balance:90,credits:100,missing:0,expires:Date.now()+60000};
  const cooldown=createCooldownGate({read:()=>({...shared.cool}),write:r=>{shared.cool={...r};},now:()=>shared.now});
  const ctx={
    connection:()=>({signedIn:true,safe:true}),
    catalog:async()=>members.map(id=>({id,free:true})),groups:()=>groups,
    read:()=>policy,write:v=>{policy=v;},cooldown,
    writer:()=>({free:true,dailyLimit:16,freeModels:members}),measure:async()=>{checks++;return balance;},
    ...extra
  };
  const control=create(ctx);
  const stream=createStreamChat({readConfig:()=>({writer:ctx.writer()}),gateway:{baseUrl:'http://127.0.0.1:3425/v1',apiKey:'fixture'},
    cooldown,now:()=>shared.now,prepareBinding:control.prepare,readQuota:async()=>({tokens:{remaining:100000}}),
    reserve(limits,ids){const next=reserveCounters(shared.usage,'day',limits,ids);if(!next)return false;shared.usage=next;return true;},
    chat:extra.chat||async function(_,model){calls.push(model);return 'ok';},
  });
  return {...control,ctx,calls,groups,balance,stream,manual:(m,o={})=>control.manualChat(m,o,stream,()=> 'legacy'),checks:()=>checks,shared};
}
test('only WorkBuddy HTTPS browser login links are returned',()=>{
  const url='https://www.workbuddy.ai/login?loginSessionId=example';
  assert.equal(loginLink('open '+url+'\n'),url);
  for(const host of ['workbuddy.ai.other.org','workbuddy.ai@evil.org','evil.workbuddy.ai:5000','evil@workbuddy.ai'])
    assert.equal(loginLink(url.replace('www.workbuddy.ai',host)),undefined);
});
test('creation passes ordered CLI arguments and checks group readback',async()=>{
  const f=fixture({run:async args=>{
    assert.deepEqual(args,['group','add','gpm-other','models='+members.join(','),'routing=order']);
    f.groups.push({id:'gpm-other',members});
  }});
  await f.handle({action:'create',id:'gpm-other',members});
  await f.handle({action:'enable',id:'gpm-other',members});
  assert.equal(f.ctx.read().id,'gpm-other');
  const state=await f.handle();
  assert.deepEqual(state.models.map(m=>m.canDistill),[true,false]);
});
test('reject collisions, stale edits, injection and non-free members',async()=>{
  const f=fixture();
  for(const body of [{action:'create',id,members},{action:'edit',id,members,previous:[]},
    {action:'create',id:'gpm-;echo',members},{action:'enable',id,members:['group/free-first']}])
    await assert.rejects(f.handle(body),e=>e.status===400);
  f.groups[0].members=[...members,'other/paid'];
  await assert.rejects(f.stream([]),/重新授权/);
  assert.deepEqual(f.calls,[]);
});
test('429 shares complete endpoint cooldown, respects Retry-After in second instance; known metered member only',async()=>{
  const shared={now:1800000000000,usage:{},cool:{}};
  const a=fixture({chat:async(_,m)=>{a.calls.push(m);throw Object.assign(Error(),{upstream:429,retryAfter:'120'});}},shared);
  const b=fixture({},shared);
  await assert.rejects(a.stream([]),e=>e.retryAt===shared.now+120000);
  assert.deepEqual(a.calls,[members[0]]);assert.equal(a.checks(),2);
  assert.equal((await a.handle()).retryAt,shared.now+120000);
  await assert.rejects(b.manual([]),e=>e.retryAt===shared.now+120000);
  assert.deepEqual(b.calls,[]);assert.equal(b.checks(),0);
  shared.now+=119999;await assert.rejects(b.stream([]));assert.equal(b.calls.length,0);
  shared.now+=1;assert.equal((await b.manual([])).model,members[0]);
  assert.equal(shared.usage.day['daily-magpie'],2);
  assert.equal(shared.usage.day['distill-magpie'],2);
  assert.equal(shared.usage.day['stream-organize'],1);
});
test('shared budget, changed prices, missing receipts and cap block inference, no fallback',async()=>{
  for(const opts of [{connection:()=>({signedIn:true,safe:false})},{catalog:async()=>members.map(id=>({id,free:false}))},
    {writer:()=>({free:false})},{writer:()=>({free:true,dailyLimit:0,freeModels:members})},
    {measure:async()=>({...fixture().balance,left:51000})},{measure:async()=>({...fixture().balance,missing:1})}]){
    const f=fixture(opts);await assert.rejects(f.stream([]));assert.deepEqual(f.calls,[]);
  }
  const shared={now:1800000000000,usage:{day:{'daily-magpie':16}},cool:{}};
  const f=fixture({},shared);await assert.rejects(f.stream([]),/额度已达上限/);assert.equal(f.calls.length,0);
});
test('accounting mismatch stays paused across orchestrator retries',async()=>{
  const f=fixture({measure:async()=>({...f.balance,balance:f.calls.length?89:90})});
  await assert.rejects(f.stream([]),/对账异常/);
  await assert.rejects(f.stream([]),/重新授权/);
  assert.deepEqual(f.calls,[members[0]]);assert.equal(f.ctx.read().id,id);
  assert.equal(f.shared.usage.day['daily-magpie'],1);
});
test('vision and unbound manual text preserve legacy routing, unbound A2 uses authorized strict route',async()=>{
  const f=fixture();
  assert.equal(await f.manual([],{visionImages:[{}]}),'legacy');
  await f.handle({action:'disable'});
  assert.equal(await f.manual([]),'legacy');
  assert.equal((await f.stream([])).model,members[0]);
});
test('a free group without independently metered approved member is managed but cannot bind',async()=>{
  const f=fixture();
  await assert.rejects(f.handle({action:'enable',id,members:[members[1]]}));
  f.groups[0].members=[members[1]];
  await assert.rejects(f.handle({action:'enable',id,members:[members[1]]}),/独立免费账本/);
});
test('committed binding read failure never becomes unbound A2/manual fallback, vision remains explicit legacy',async()=>{
  const f=fixture({read:async()=>{throw Error('binding DB unavailable');}});
  await assert.rejects(f.stream([]),/binding DB unavailable/);
  await assert.rejects(f.manual([]),/binding DB unavailable/);
  assert.equal(await f.manual([],{visionImages:[{}]}),'legacy');
  assert.equal(f.calls.length,0);
});
test('429 followed by temporary missing receipt retains selected binding, completes after fresh ledger and cooldown',async()=>{
  let missing=true,mode='429',reads=0;
  const f=fixture({measure:async()=>({...f.balance,missing:missing&&++reads===2?1:0}),
    chat:async(_,m)=>{f.calls.push(m);if(mode==='429')throw Object.assign(Error(),{upstream:429,retryAfter:'120'});return 'ok';}});
  await assert.rejects(f.stream([]),e=>e.retryAt===f.shared.now+120000);
  assert.equal(f.ctx.read().paused,undefined);assert.equal(f.ctx.read().id,id);
  await assert.rejects(f.stream([]));
  assert.equal(f.calls.length,1);
  f.shared.now+=120000;missing=false;mode='ok';
  assert.equal((await f.stream([])).model,members[0]);assert.equal(f.calls.length,2);
});
test('429 followed by temporary quota read error preserves policy and persistent retry timestamp',async()=>{
  let reads=0;
  const f=fixture({measure:async()=>{if(++reads===2)throw Error('temporary');return f.balance;},
    chat:async(_,m)=>{f.calls.push(m);throw Object.assign(Error(),{upstream:429,retryAfter:'180'});}});
  await assert.rejects(f.stream([]),e=>e.retryAt===f.shared.now+180000&&/暂不可读/.test(e.message));
  assert.equal(f.ctx.read().paused,undefined);assert.equal(f.calls.length,1);
  await assert.rejects(f.stream([]),e=>e.retryAt===f.shared.now+180000);assert.equal(f.calls.length,1);
});
