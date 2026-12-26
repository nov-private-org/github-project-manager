const test=require('node:test'),assert=require('node:assert/strict');
const {candidates:pick,writer}=require('../video-router');
const candidates=(...args)=>pick(...args,{allowWorkBuddy:true});
const {gatewayModels}=require('../daily-drafts');
const {sources}=require('../provider-probe');
const config={free:true,freeModels:gatewayModels,dailyLimit:100};
const p=sources.slice(0,2).map(s=>({id:s.id,baseUrl:s.base,enabled:true,apiKey:'fixture',dailyLimit:100,models:['m'],freeModels:['m'],free:true}));
const probes={zhipu:{ok:true,model:'m',delta:0},modelscope:{ok:true,model:'m'}};
test('只允许已启用、官方地址、白名单且试题通过的直连模型',()=>{
  assert.equal(candidates(config,p,{}).length,2);
  assert.equal(candidates({},p.map(x=>({...x,free:false})),probes).length,0);
  assert.equal(candidates({},p.map(x=>({...x,baseUrl:'https://example.org'})),probes).length,0);
  assert.equal(candidates(config,p,probes).length,4);
});
test('余额不足跳过，失败再选，只为真正发出的请求记账，每次都查前后',async()=>{
  let wb=0,checks=0;
  const log=[];
  const run=writer({reserve:()=>true,routes:candidates(config,p,probes),active:new Set(),
    workbuddy:async()=>{wb++;return {tokens:12,balance:10};},wait:async()=>{},
    read:async s=>{checks++;return {balance:s.id==='modelscope'?0:0};},
    chat:async({id})=>{if(id==='workbuddy-ai')throw Error();return {texts:['OK']};}});
  const result=await run([],v=>v?.[0]==='OK',model=>info=>log.push({model,...info}));
  assert.equal(wb,2);
  assert.equal(checks,3);
  assert.equal(log.length,2);
  assert.equal(log[0].ok,false);
  assert.equal(result.model,'zhipu/m');
  assert.equal(log[1].delta,0);
});
test('积分未用完但 token 窗口耗尽，按实测魔粒流水记账',async()=>{
  const log=[];
  let n=0;
  const run=writer({reserve:()=>true,routes:candidates(config,p,probes),active:new Set(),wait:async()=>{},
    workbuddy:async()=>({tokens:0,balance:160}),read:async()=>({day:'d',balance:100-n,spent:n,count:n++}),
    chat:async()=>({texts:['ok']})});
  const result=await run([],()=>true,model=>info=>log.push({model,...info}));
  assert.equal(result.model,'modelscope/m');
  assert.equal(log[0].delta,1);
  assert.equal(log[0].after,99);
});
test('WorkBuddy 保留调用前的窗口上限，刷新后使用实际剩余量',async()=>{
  const log=[];
  const run=writer({reserve:()=>true,routes:candidates(config,[],{}),active:new Set(),
    workbuddy:async after=>({balance:10,tokens:after?90:100,tokenLimit:after?200:100,creditLimit:20}),
    chat:async()=>({texts:['ok']})});
  await run([],()=>true,()=>info=>log.push(info));
  assert.equal(log[0].tokenLimit,100);
  assert.equal(log[0].creditLimit,20);
  assert.equal(log[0].tokensLeft,90);
});

test('按 WorkBuddy 自身时间刷新，调用后强制读取，新鲜数据不重复查',async()=>{
  const {currentQuota}=require('../video-usage');
  let value={asOf:Date.now()-310000};
  const calls=[];
  const read=()=>value;
  const refresh=async force=>{calls.push(force);value={asOf:Date.now(),n:calls.length};};
  assert.equal((await currentQuota(read,false,refresh)).n,1);
  assert.equal((await currentQuota(read,false,refresh)).n,1);
  assert.equal((await currentQuota(read,true,refresh)).n,2);
  value={};
  assert.equal((await currentQuota(read,false,refresh)).n,3);
  assert.deepEqual(calls,[false,true,false]);
});

test('只为视频的 WorkBuddy DeepSeek 显式关闭推理并放宽复查超时',()=>{
  const {gatewayOptions}=require('../video-router');
  assert.deepEqual(gatewayOptions('workbuddy-ai/deepseek-v4.1-flash'),{timeout:90000,reasoningEffort:'none'});
  assert.deepEqual(gatewayOptions('workbuddy-ai/hy4flash-free'),{timeout:30000});
});
test('长文备用模型延时，格式失败原段修正一次，各次单独计量',async()=>{
  const {gatewayOptions}=require('../video-router');
  assert.equal(gatewayOptions(gatewayModels[1],[{content:'字'.repeat(5000)}]).timeout,90000);
  const calls=[],receipts=[];
  const run=writer({reserve:()=>true,routes:candidates(config,[],{}),active:new Set(),workbuddy:async()=>({tokens:20,balance:1}),
    chat:async(route,messages)=>{calls.push([route.model,messages.length]);return {texts:calls.length===2?'ok':null};}});
  const result=await run([{role:'user',content:'test'}],v=>v==='ok',()=>r=>receipts.push(r));
  assert.equal(result.texts,'ok');
  assert.deepEqual(calls,[[gatewayModels[0],1],[gatewayModels[0],2]]);
  assert.deepEqual(receipts.map(r=>r.ok),[false,true]);
});
