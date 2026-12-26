const {gatewayModels}=require('./daily-drafts');
const {sources,snapshot,difference}=require('./provider-probe');
const positiveLimit=n=>Number.isSafeInteger(n)&&n>0;
const explicitModel=m=>typeof m==='string'&&/^[A-Za-z0-9][A-Za-z0-9_.:/-]{0,120}$/.test(m)&&!/^(?:default|auto|router|group|all|best)$/i.test(m);

function gatewayOptions(model,input=[]){
  // Magpie reads reasoning_effort, and otherwise defaults DeepSeek to high reasoning.
  return model===gatewayModels[0]?{timeout:90000,reasoningEffort:'none'}:{timeout:input.some(m=>m.content?.length>4000)?90000:30000};
}

function candidates(config,providers,probes,{allowWorkBuddy=false}={}){
  const list=[];
  for(const model of gatewayModels){
    if(allowWorkBuddy===true && config?.free===true && positiveLimit(config.dailyLimit) && Array.isArray(config.freeModels)&&config.freeModels.includes(model))
      list.push({id:'workbuddy-ai',model,unit:'积分',budgetId:'daily-magpie',budget:config.dailyLimit,counters:['daily-magpie','video-magpie']});
  }
  for(const id of ['zhipu','modelscope']){
    const source=sources.find(s=>s.id===id),p=providers.find(p=>p.id===id),probe=probes[id];
    // A prepaid balance of zero doesn't rule out a verified free GLM model.
    if(p?.enabled!==true||p.free!==true||!positiveLimit(p.dailyLimit)||typeof p.apiKey!=='string'||!p.apiKey.trim()||p.baseUrl?.replace(/\/$/,'')!==source.base||
       !probe?.ok||!explicitModel(probe.model)||!Array.isArray(p.freeModels)||!p.freeModels.includes(probe.model)||
       !p.models?.includes(probe.model))continue;
    // A successful question is not proof of free monetary usage.
    if(source.unit==='元'&&probe.delta!==0)continue;
    list.push({id,source,p,model:probe.model,unit:source.unit,budgetId:id,budget:p.dailyLimit,counters:[id]});
  }
  return list.sort((a,b)=>rank(a)-rank(b));
}
function rank(route){
  if(route.id==='workbuddy-ai')return route.model===gatewayModels[0]?0:3;
  return route.id==='modelscope'?1:2;
}

function writer({routes,workbuddy,chat,active,reserve,read=snapshot,wait=ms=>new Promise(r=>setTimeout(r,ms)),
  cooldown=require('./core-api/stream-gateway').createCooldownGate()}){
  // Route selection is not authorization, and a model can consume quota on an
  // error/invalid response. Charge the shared persisted budget before EVERY
  // actual request including a repair or fallback. Never refund failed attempts.
  return async(messages,accept,onModel)=>{
    if(typeof reserve!=='function')return;
    const queue=[...routes];
    for(const route of queue){
      const {id,model,p,source,unit}=route;
      const name=source?id+'/'+model:model;
      if(active.has(id)||await cooldown.activeUntil(id))continue;
      active.add(id);
      try{
        let before;
        try{before=source?await read(source,p):await workbuddy(false);}catch{continue;}
        if(source&&(!Number.isFinite(before?.balance)||before.balance<0||id==='modelscope'&&before.balance<=0))continue;
        if(!source&&!(model===gatewayModels[0]?Number.isFinite(before?.tokens)&&before.tokens>0:Number.isFinite(before?.balance)&&before.balance>0))continue;
        if(!positiveLimit(route.budget)||!route.budgetId||!Array.isArray(route.counters))continue;
        if(await cooldown.activeUntil(id))continue; // a concurrent A2 request may have hit 429 during the quota read
        let reserved=false;
        try{reserved=(await reserve({[route.budgetId]:route.budget},route.counters,id))===true;}catch{}
        if(!reserved)continue;
        const finish=onModel(name);
        const at=Date.now();
        const receipt={at,unit,before:before.balance};
        if(!source&&before.creditLimit>0)receipt.creditLimit=before.creditLimit;
        if(!source&&model===gatewayModels[0]&&before.tokenLimit>0)receipt.tokenLimit=before.tokenLimit;
        let texts;
        try{
          const input=route.repair?[...messages,{role:'user',content:'上次结构未通过校验。按系统指定的 JSON 结构重新核对本段。只返回一个 texts 对象包裹所有字段。line 必须是本段 source 存在的整数编号。star.a 如需要，必须是 1 到 5 条非空字符串数组。'}]:messages;
          const result=await chat(route,input,usage=>Object.assign(receipt,usage));
          const value=result?.texts??result;
          const candidate=Array.isArray(value)&&value.length===1?value[0]:value;
          if(accept(candidate))texts=candidate;
          else if(candidate!==value&&accept(value))texts=value;
          else {
            receipt.reason='格式未通过复查';
            if(!route.repair&&model===gatewayModels[0]&&messages.length)
              queue.splice(queue.indexOf(route)+1,0,{...route,repair:true});
          }
        }catch(e){
          receipt.reason=e?.name==='TimeoutError'?'请求超时':e?.upstream?'请求失败 HTTP '+e.upstream:'请求失败';
          if(Number(e?.upstream||e?.status)===429)await cooldown.mark429(id,e.retryAfter);
        }
        receipt.ms=Date.now()-at;
        receipt.ok=!!texts;
        try{
          if(source)await wait(1000);
          const after=source?await read(source,p):await workbuddy(true);
          receipt.after=after.balance;
          if(source)Object.assign(receipt,difference(before,after));
          else if(receipt.credits!=null){receipt.delta=receipt.credits;receipt.basis='网关';}
          if(!source&&model===gatewayModels[0])receipt.tokensLeft=after.tokens;
        }catch{/* A missing bill must not discard a valid summary. */}
        finish(receipt);
        if(texts)return {model:name,texts};
      }finally{active.delete(id);}
    }
  };
}
module.exports={candidates,writer,gatewayOptions};
