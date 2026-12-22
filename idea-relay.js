const {createHash}=require('node:crypto');
const {isPublic}=require('./idea-library');
const idOf=url=>'video-'+createHash('sha256').update(url).digest('hex').slice(0,24);
function create({panel,pool,read,save}){
  let busy=false;
  async function tick(owner,status){
    if(busy||!owner||!status.offline||!status.unfinished?.length)return;
    busy=true;
    try{
      const state=read(owner);
      for(const url of status.unfinished.filter(isPublic)){
        const id=idOf(url),old=state[id];
        if(old?.done||old?.dot)continue;
        if(old?.failed){
          if(await pool.offerVideo(owner,id,url)){
            state[id]={url,dot:true,stage:'腾讯云未取得转写 · Dot 待领取'};
            save(owner,state);
          }
          continue;
        }
        let job;
        try{
          if(old?.videoId){
            try{job=panel(owner,'inboxProgress',{videoId:old.videoId});}
            catch(e){if(e.status!==400)throw e;}
          }
          // Reuse the same cloud video cache and queue that Mac ordinarily calls.
          if(!job)job=await panel(owner,'inboxVideo',{url,textOnly:true});
        }catch(e){
          if(e.status===400&&e.message==='队列已满')return;
          job={status:'解析失败'};
        }
        const done=['完成','已归档，私仓待同步'].includes(job.status);
        if(!done&&!['排队中','正在转写','正在总结','正在归档','解析失败','转写失败'].includes(job.status))continue;
        const failed=['解析失败','转写失败'].includes(job.status);
        state[id]={url,videoId:job.item?.id,done,failed,stage:done?'腾讯云已保存原文 · 等待 Mac 归档':'腾讯云 · '+job.status};
        save(owner,state);
        return;
      }
    }finally{busy=false;}
  }
  function view(owner,status){
    const state=read(owner);
    const rows=Object.values(state);
    if(!rows.length)return status;
    const reports=pool.videoReports(owner);
    const attach=url=>{
      const id=idOf(url),row=state[id];
      if(!row)return;
      const reply=reports[id];
      return {stage:reply?'Dot · '+reply.status:row.stage,videoId:row.videoId,
        result:reply?.result,sources:reply?.sources,usage:reply?.usage};
    };
    return {...status,transfers:(status.unfinished||[]).map(url=>({url,...attach(url)})).filter(r=>r.stage),
      ideas:status.ideas?.map(i=>({...i,videos:i.videos.map(v=>({...v,transfer:attach(v.original||v.url)}))}))};
  }
  return {tick,view};
}
module.exports={create,idOf};
