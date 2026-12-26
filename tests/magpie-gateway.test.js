'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {create,loginLink}=require('../magpie-gateway');
const members=['workbuddy-ai/deepseek-v4.1-flash','workbuddy-ai/hy4.1-flash'];
const id='gpm-distill';
function fixture(extra={}){
  const calls=[],groups=[{id,members}];
  let policy={id,members,free:true};
  const balance={window:'w',limit:100000,left:85000,balance:90,credits:100,expires:Date.now()+60000};
  const ctx={
    connection:()=>({signedIn:true,safe:true}),
    catalog:async()=>members.map(id=>({id,free:true})),groups:()=>groups,
    read:()=>policy,write:v=>{policy=v;},used:()=>0,bump:()=>{},
    writer:()=>({free:true,dailyLimit:16}),measure:async()=>balance,
    fallback:()=> 'legacy',chat:async(_,m)=>{calls.push(m);return 'ok';},
    ...extra
  };
  return {...create(ctx),ctx,calls,groups,balance};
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
});
test('reject collisions, stale edits, injection and non-free members',async()=>{
  const f=fixture();
  for(const body of [{action:'create',id,members},{action:'edit',id,members,previous:[]},
    {action:'create',id:'gpm-;echo',members},{action:'enable',id,members:['group/free-first']}])
    await assert.rejects(f.handle(body),e=>e.status===400);
  f.groups[0].members=[...members,'other/paid'];
  await assert.rejects(f.chat([]),/重新授权/);
  assert.deepEqual(f.calls,[]);
});
test('429 cools down only the failing member and checks both balances per request',async()=>{
  let checks=0;
  const f=fixture({measure:async()=>{checks++;return f.balance;},chat:async(_,m)=>{
    f.calls.push(m);
    if(m===members[0])throw Object.assign(Error(),{upstream:429});
    return 'ok';
  }});
  assert.equal((await f.chat([])).model,members[1]);
  await f.chat([]);
  assert.deepEqual(f.calls,[...members,members[1]]);
  assert.equal(checks,6);
  const state=await f.handle();
  assert.equal(state.lastLimit.model,members[0]);
  assert.equal(state.lastSuccess.model,members[1]);
});
test('reserve, changed prices and cap block inference, no fallback',async()=>{
  for(const opts of [{connection:()=>({signedIn:true,safe:false})},{used:()=>16},{catalog:async()=>members.map(id=>({id,free:false}))},
    {writer:()=>({free:false})},{measure:async()=>({...fixture().balance,left:51000})}]){
    const f=fixture(opts);
    await assert.rejects(f.chat([]));
    assert.deepEqual(f.calls,[]);
  }
});
test('accounting mismatch stays paused across orchestrator retries',async()=>{
  const f=fixture({measure:async()=>({...f.balance,balance:f.calls.length?89:90})});
  await assert.rejects(f.chat([]),/对账异常/);
  await assert.rejects(f.chat([]),/重新授权/);
  assert.deepEqual(f.calls,[members[0]]);
});
test('vision and unbound text preserve legacy routing',async()=>{
  const f=fixture();
  assert.equal(await f.chat([],{visionImages:[{}]}),'legacy');
  await f.handle({action:'disable'});
  assert.equal(await f.chat([]),'legacy');
});
test('external 429 never falls through to legacy providers without binding',async()=>{
  const f=fixture({read:()=>null});
  await assert.rejects(f.chat([],{external429:true}),/尚未绑定/);
});
test('agent retries only provider 429 once without forwarding credentials',async()=>{
  const {distill}=require('../scripts/agent-distill');
  let calls=0;
  const options={token:'fixture',send:async(url,o)=>{
    calls++;
    assert.equal(url,'https://gpm.quads.ltd/api/v2/modules/distill/fallback');
    assert.deepEqual(JSON.parse(o.body),{status:429,prompt:'测试',maxTokens:2048});
    return Response.json({group:'group/test',model:'test',text:'完成'});
  }};
  assert.equal(await distill(async()=>1,'测试',options),1);
  await assert.rejects(distill(async()=>{throw Error('timeout');},'测试',options));
  const result=await distill(async()=>{throw Object.assign(Error('private'),{status:429});},'测试',options);
  assert.equal(result.text,'完成');
  assert.equal(calls,1);
});
test('one-shot probe only uses the approved DeepSeek member, without binding or retry',async()=>{
  const f=fixture({read:()=>null});
  const out=await f.chat([],{external429:true,probeGroup:id});
  assert.equal(out.trial,true);
  assert.deepEqual(f.calls,[members[0]]);
  assert.equal(f.ctx.read(),null);
  const limited=fixture({read:()=>null,chat:async(_,m)=>{
    limited.calls.push(m);
    throw Object.assign(Error(),{upstream:429});
  }});
  await assert.rejects(limited.chat([],{external429:true,probeGroup:id}),/429/);
  assert.deepEqual(limited.calls,[members[0]]);
});
