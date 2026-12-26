// Display-only cache. Routing and budget enforcement always use the live ledger.
const interval=300000;
function create(read,now=Date.now){
  let latest,pending;
  function refresh(force=false){
    if(!pending){
      pending=Promise.resolve().then(()=>read(force)).then(value=>{
        if(!value.trends&&!value.quota)throw Error('额度数据不完整');
        if(!value.quota||!value.trends){
          latest={...value,quota:value.quota??latest?.quota,trends:value.trends??latest?.trends,
            checkedAt:latest?.checkedAt??now(),stale:true};
          return latest;
        }
        latest={...value,checkedAt:now()};
        return latest;
      }).finally(()=>{pending=null;});
    }
    return pending;
  }
  const update=()=>{void refresh().catch(()=>{});};
  return {
    start(){
      update();
      return setInterval(update,interval).unref();
    },
    async get(force=false){
      if(force||!latest){
        try{return await refresh(force);}
        catch(error){if(!latest)throw error;return {...latest,stale:true};}
      }
      if(now()-latest.checkedAt>=interval){
        update();
        return {...latest,stale:true};
      }
      return latest;
    }
  };
}
module.exports={create};
