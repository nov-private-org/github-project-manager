const {createHash}=require('node:crypto');
const {isPublic}=require('./idea-library');
const idOf=url=>'video-'+createHash('sha256').update(url).digest('hex').slice(0,24);
const DONE_STAGE='腾讯云已归档 · 完成';
function create({panel,pool,read,save,history}){
  let busy=false;
  // 用视频历史回填中继进度：已有总结并已归档的记录直接标完成
  function normalize(owner,state){
    let changed=false;
    for(const [id,row] of Object.entries(state)){
      if(row.archived||!row.videoId)continue;
      let rec;
      try{rec=history?.get(owner,row.videoId);}catch{}
      if(!rec)continue;
      if(rec.summary&&rec.saved){
        if(!row.archived||row.stage!==DONE_STAGE){
          state[id]={...row,done:true,archived:true,failed:false,stage:DONE_STAGE};changed=true;
        }
      }else if(rec.summary&&row.stage!=='腾讯云 · 正在归档'){
        state[id]={...row,done:false,failed:false,stage:'腾讯云 · 正在归档'};changed=true;
      }else if(rec.text&&row.stage!=='腾讯云 · 正在总结'){
        state[id]={...row,done:false,failed:false,stage:'腾讯云 · 正在总结'};changed=true;
      }
    }
    if(changed)save(owner,state);
    return state;
  }
  async function tick(owner,status){
    if(busy||!owner||!status?.unfinished?.length)return;
    busy=true;
    try{
      const state=normalize(owner,read(owner));
      for(const url of status.unfinished.filter(isPublic)){
        const id=idOf(url),old=state[id];
        if(old?.archived)continue;
        if(old?.failed&&Date.now()-(old.failedAt||0)<300000)continue;
        let job;
        try{
          if(old?.videoId){
            try{job=panel(owner,'inboxProgress',{videoId:old.videoId});}
            catch(e){if(e.status!==400)throw e;}
          }
          // 云端直接完成转写、总结并归档，不依赖 Mac 端接力。
          if(!job)job=await panel(owner,'inboxVideo',{url});
        }catch(e){
          if(e.status===400&&e.message==='队列已满')return;
          job={status:'解析失败'};
        }
        const archived=job.status==='完成';
        if(!archived&&!['已归档，私仓待同步','排队中','正在转写','正在总结','正在归档','解析失败','转写失败','总结暂不可用'].includes(job.status))continue;
        const failed=!archived&&['解析失败','转写失败','总结暂不可用'].includes(job.status);
        state[id]={url,videoId:job.item?.id,done:archived,failed,archived,
          failedAt:failed?Date.now():0,
          stage:archived?DONE_STAGE:job.status==='已归档，私仓待同步'?'腾讯云已归档 · 私仓待同步':'腾讯云 · '+job.status};
        save(owner,state);
        if(!archived)return;
      }
    }finally{busy=false;}
  }
  function view(owner,status){
    const state=normalize(owner,read(owner));
    const rows=Object.values(state);
    if(!rows.length)return status;
    const reports=pool.videoReports(owner);
    const attach=url=>{
      const id=idOf(url),row=state[id];
      if(!row)return;
      const reply=reports[id];
      return {stage:row.archived?DONE_STAGE:reply?'Dot · '+reply.status:row.stage,videoId:row.videoId,
        result:reply?.result,sources:reply?.sources,usage:reply?.usage};
    };
    return {...status,transfers:(status.unfinished||[]).map(url=>({url,...attach(url)})).filter(r=>r.stage),
      ideas:status.ideas?.map(i=>({...i,videos:i.videos.map(v=>({...v,transfer:attach(v.original||v.url)}))}))};
  }
  return {tick,view};
}
module.exports={create,idOf};
