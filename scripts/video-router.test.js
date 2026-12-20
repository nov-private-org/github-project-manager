const test=require('node:test'),assert=require('node:assert/strict');
const {candidates,writer}=require('../video-router');
const {gatewayModels}=require('../daily-drafts');
const {sources}=require('../provider-probe');
const config={free:true,freeModels:gatewayModels};
const p=sources.slice(0,2).map(s=>({id:s.id,baseUrl:s.base,enabled:true,apiKey:'fixture',models:['m'],freeModels:['m'],free:true}));
const probes={zhipu:{ok:true,model:'m'},modelscope:{ok:true,model:'m'}};
test('只允许已启用、官方地址、白名单且试题通过的直连模型',()=>{
  assert.equal(candidates(config,p,{}).length,2);
  assert.equal(candidates({},p.map(x=>({...x,free:false})),probes).length,0);
  assert.equal(candidates({},p.map(x=>({...x,baseUrl:'https://example.org'})),probes).length,0);
  assert.equal(candidates(config,p,probes).length,4);
});
test('余额不足跳过，失败再选，只为真正发出的请求记账，每次都查前后',async()=>{
  let wb=0,checks=0;
  const log=[];
  const run=writer({routes:candidates(config,p,probes),active:new Set(),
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
  const run=writer({routes:candidates(config,p,probes),active:new Set(),wait:async()=>{},
    workbuddy:async()=>({tokens:0,balance:160}),read:async()=>({day:'d',balance:100-n,spent:n,count:n++}),
    chat:async()=>({texts:['ok']})});
  const result=await run([],()=>true,model=>info=>log.push({model,...info}));
  assert.equal(result.model,'modelscope/m');
  assert.equal(log[0].delta,1);
  assert.equal(log[0].after,99);
});
test('只用同一个模型完整、已计量的视频预测，缺失数据不估算',()=>{
  const {forecast}=require('../video-usage');
  const one={completeUsage:true,calls:[{model:gatewayModels[0],total:50}],usage:{total:50}};
  const records=new Map([[1,one],[2,{...one,completeUsage:false}],[3,{...one,calls:[{model:'other',total:20}]}]]);
  assert.deepEqual(forecast(records,199),{samples:1,average:50,videos:3});
  assert.equal(forecast(records,undefined),undefined);
});

test('WorkBuddy 保留调用前的窗口上限，刷新后使用实际剩余量',async()=>{
  const log=[];
  const run=writer({routes:candidates(config,[],{}),active:new Set(),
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
