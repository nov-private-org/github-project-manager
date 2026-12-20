const {gatewayModels}=require('./daily-drafts');
const {sources,snapshot,difference}=require('./provider-probe');

function gatewayOptions(model){
  // Magpie reads reasoning_effort, and otherwise defaults DeepSeek to high reasoning.
  return model===gatewayModels[0]?{timeout:90000,reasoningEffort:'none'}:{timeout:30000};
}

function candidates(config,providers,probes){
  const list=[];
  for(const model of gatewayModels){
    if(config?.free===true && Array.isArray(config.freeModels)&&config.freeModels.includes(model))
      list.push({id:'workbuddy-ai',model,unit:'积分'});
  }
  for(const id of ['zhipu','modelscope']){
    const source=sources.find(s=>s.id===id),p=providers.find(p=>p.id===id),probe=probes[id];
    // A prepaid balance of zero doesn't rule out a verified free GLM model.
    if(!p?.enabled||p.free!==true||!p.apiKey||p.baseUrl?.replace(/\/$/,'')!==source.base||
       !probe?.ok||!Array.isArray(p.freeModels)||!p.freeModels.includes(probe.model)||
       !p.models?.includes(probe.model))continue;
    list.push({id,source,p,model:probe.model,unit:source.unit});
  }
  return list.sort((a,b)=>rank(a)-rank(b));
}
function rank(route){
  if(route.id==='workbuddy-ai')return route.model===gatewayModels[0]?0:3;
  return route.id==='modelscope'?1:2;
}

function writer({routes,workbuddy,chat,active,read=snapshot,wait=ms=>new Promise(r=>setTimeout(r,ms))}){
  return async(messages,accept,onModel)=>{
    for(const route of routes){
      const {id,model,p,source,unit}=route;
      const name=source?id+'/'+model:model;
      if(active.has(id))continue;
      active.add(id);
      try{
        const before=source?await read(source,p):await workbuddy(false);
        if(source&&(before.balance==null||id==='modelscope'&&before.balance<=0))continue;
        if(!source&&(model===gatewayModels[0]?before.tokens===0:before.balance===0))continue;
        const finish=onModel(name);
        const at=Date.now();
        const receipt={at,unit,before:before.balance};
        if(!source&&before.creditLimit>0)receipt.creditLimit=before.creditLimit;
        if(!source&&model===gatewayModels[0]&&before.tokenLimit>0)receipt.tokenLimit=before.tokenLimit;
        let texts;
        try{
          const result=await chat(route,messages,usage=>Object.assign(receipt,usage));
          if(accept(result?.texts))texts=result.texts;
          else receipt.reason='格式未通过复查';
        }catch(e){
          receipt.reason=e?.name==='TimeoutError'?'请求超时':e?.upstream?'请求失败 HTTP '+e.upstream:'请求失败';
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
