'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const {gatewayModels} = require('../daily-drafts');
const {createStreamChat, routesFor, retryAfterMs, reserveCounters} = require('../core-api/stream-gateway');

const gateway = {baseUrl:'http://127.0.0.1:3425/v1',apiKey:'test-only'};
const msg = [{role:'user',content:'合成输入'}];
const writer = (dailyLimit=8,freeModels=gatewayModels) => ({free:true,dailyLimit,freeModels});
const ms = (o={}) => ({id:'modelscope',enabled:true,free:true,dailyLimit:5,
  apiKey:'mock',baseUrl:'https://api-inference.modelscope.cn/v1',
  models:['mock-free'],freeModels:['mock-free'],defaultModel:'mock-free',...o});
const day = '2026-12-26';

function fixture(config, initial={}, handler, extras={}) {
  let data = {[day]:{...initial}}, spent=[], calls=[], current = 1_800_000_000_000, cooldowns={};
  const dependencies = {
    readConfig:()=>config,gateway,now:()=>current,readQuota:()=>({tokens:{remaining:100000},credits:{remaining:100}}),readAPIQuota:()=>true,readCLIQuota:()=>true,
    reserve(limits,counters) {
      const next = reserveCounters(data,day,limits,counters);
      if(!next)return false;
      data=next;spent.push(counters);return true;
    },
    chat:async(p,m,input,opts)=>{
      calls.push({p,m,input,opts}); return handler ? handler(p,m,input,opts,calls.length) : '{"ok":true}';
    }, readCooldowns:()=>({...cooldowns}),saveCooldowns:rows=>{cooldowns={...rows}},...extras,
  };
  return {run:createStreamChat(dependencies),restart:()=>createStreamChat(dependencies),calls,spent,
    used:()=>data[day],cooldowns:()=>cooldowns,advance:ms=>{current+=ms}};
}
test('无需本地CLI，现有明确免费writer配置复用Magpie，A2与原writer共享累计上限', async()=>{
  const f=fixture({writer:writer(2)}, {'daily-magpie':1},undefined,
    {resolveDoubao:()=>{throw Error('不应探测本地CLI')}});
  const r=await f.run(msg,{maxTokens:4000,timeout:20000});
  assert.equal(r.provider,'magpie');
  assert.equal(r.model,gatewayModels[0]);
  assert.equal(f.calls[0].p,gateway);
  assert.equal(f.calls[0].opts.reasoningEffort,'none');
  assert.deepEqual(f.used(),{'daily-magpie':2,'stream-magpie':1,'stream-organize':1});
  await assert.rejects(()=>f.run(msg),/额度已达上限/);
  assert.equal(f.calls.length,1);
});
test('0额度/无free授权/空或任意模型/未明确启用均不调用；显式A2零预算禁止所有路线',async()=>{
  for(const config of [
    {},{writer:writer(0)},{writer:{free:false,dailyLimit:8,freeModels:gatewayModels}},
    {writer:{free:true,freeModels:gatewayModels}},{writer:writer(8,['paid-model','auto'])},
    {providers:[ms({dailyLimit:0}),ms({free:false}),ms({enabled:false}),ms({baseUrl:'https://unapproved.example'})]},
    {writer:writer(),providers:[ms()],streamDistill:{free:true,dailyLimit:0}},
  ]){
    const f=fixture(config);
    await assert.rejects(()=>f.run(msg),/未授权免费模型或每日额度/);
    assert.equal(f.calls.length,0);assert.equal(f.spent.length,0);
  }
  const u=fixture({writer:writer()}, {},undefined,{readQuota:()=>({})});
  await assert.rejects(()=>u.run(msg),/免费额度未核实/);assert.equal(u.calls.length,0);
  assert.equal(routesFor({providers:[ms({cli:'codex'})]},gateway).length,0);
  const q=fixture({writer:writer()}, {},undefined,{readQuota:()=>({tokens:{remaining:0},credits:{remaining:0}})});
  await assert.rejects(()=>q.run(msg),/当前免费额度已耗尽/);
  assert.equal(q.calls.length,0);
});
test('独立A2限额可缩窄既有全局额度；错误计数记录拒绝，不重置为免费',async()=>{
  const f=fixture({writer:writer(50),providers:[ms()],streamDistill:{free:true,dailyLimit:1}}, {});
  await f.run(msg);
  await assert.rejects(()=>f.run(msg),/额度已达上限/);
  assert.equal(f.calls.length,1);
  assert.equal(f.used()['daily-magpie'],1);
  for(const bad of [null,[],{[day]:-1},{[day]:{'daily-magpie':-1}},{[day]:{'daily-magpie':'1'}}])
    assert.equal(reserveCounters(bad,day,{'daily-magpie':10},['daily-magpie']),null);
});
test('429根据Retry-After冷却整个共享端点并切换真实独立免费API；重启仍不提前重试',async()=>{
  let magpieTries=0;
  const f=fixture({writer:writer(),providers:[ms()]},{},(p)=>{
    if(p===gateway && ++magpieTries===1)throw Object.assign(Error('temporary quota rate limit'),{upstream:429,retryAfter:'120'});
    return '{"ok":true}';
  });
  assert.equal((await f.run(msg)).provider,'modelscope');
  assert.deepEqual(f.calls.map(x=>x.m),[gatewayModels[0],'mock-free']);
  assert.equal(f.cooldowns().magpie,1_800_000_120_000);
  assert.equal((await f.restart()(msg)).provider,'modelscope');
  f.advance(119999);
  assert.equal((await f.run(msg)).provider,'modelscope');
  assert.equal(magpieTries,1);
  f.advance(1);
  assert.equal((await f.run(msg)).provider,'magpie');
  assert.equal(magpieTries,2);
  assert.equal(f.used()['daily-magpie'],2); // failed attempt also counted
  assert.equal(f.used()['stream-organize'],5);
  assert.equal(retryAfterMs(new Date(1_800_000_090_000).toUTCString(),1_800_000_000_000),90000);
  assert.equal(retryAfterMs(undefined,1_800_000_000_000),60000);
});
test('结构错误只尝试已授权备用模型；任何模型不可用给安全原因，无付费或CLI回退',async()=>{
  const f=fixture({writer:writer(3),providers:[ms()]},{},(p,m)=>{
    if(m===gatewayModels[0])return 'bad';
    if(m===gatewayModels[1])throw Object.assign(Error('secret mock'),{upstream:503});
    return 'still invalid';
  });
  await assert.rejects(()=>f.run(msg,{acceptText: t=>t==='valid'}),e=>{
    assert.equal(e.appCode,'STREAM_GATEWAY_UNAVAILABLE');
    assert.ok(!e.message.includes('secret mock'));
    return /结构校验/.test(e.message);
  });
  assert.deepEqual(f.calls.map(c=>c.m),[...gatewayModels,'mock-free']);
});
test('可显式启用已安装豆包CLI及白名单，拒绝默认模型、自动探测或未安装；其他CLI不走A2',async()=>{
  const doubao={enabled:true,free:true,dailyLimit:2,freeModels:['doubao-model'],defaultModel:'doubao-model'};
  assert.equal(routesFor({streamDistill:{free:true,dailyLimit:2,doubao}}, gateway,()=>null).length,0);
  const f=fixture({streamDistill:{free:true,dailyLimit:2,doubao}}, {},undefined,{resolveDoubao:()=>'/mock/doubao'});
  assert.equal((await f.run(msg)).provider,'cli-doubao');
  assert.equal(f.calls[0].p.cli,'doubao');
  assert.equal(routesFor({streamDistill:{free:true,dailyLimit:2,doubao:{...doubao,freeModels:['default']}}},gateway,()=>true).length,0);
  assert.equal(routesFor({providers:[{...doubao,cli:'claude',id:'cli-claude'}]},gateway,()=>true).length,0);
});
