const {createHash}=require('node:crypto');
const {isPublic}=require('./idea-library');
const {cleanUrl}=require('./video');
const {isComplete}=require('./video-record');
const idOf=url=>'video-'+createHash('sha256').update(url).digest('hex').slice(0,24);
const DONE_STAGE='腾讯云已归档 · 完成';
const ACTIVE=new Set(['排队中','正在转写','正在总结','正在归档']);
const RETRY=new Set(['解析失败','转写失败','总结暂不可用','归档失败','已归档，私仓待同步','未开始','完成','GPM保存待同步']);
const COOLDOWN=300000;
function create({panel,pool,read,save,history,now=Date.now}){
  let busy=false;
  // The old status flag is not a receipt. Re-read the bound owner's actual record.
  function normalize(owner,state){
    let changed=false;
    for(const [id,row] of Object.entries(state)){
      if(!history||!row.videoId)continue;
      let rec;
      try{rec=history.get(owner,row.videoId);}catch{
        if(row.archived||row.done){
          state[id]={...row,done:false,archived:false,previouslyArchived:true,blocked:true,stage:'腾讯云 · 归档回读失败'};changed=true;
        }
        continue;
      }
      if(isComplete(rec)&&(!history?.isConfirmed||history.isConfirmed(owner,rec))){
        if(!row.archived||!row.done||row.stage!==DONE_STAGE){
          state[id]={...row,done:true,archived:true,failed:false,blocked:false,stage:DONE_STAGE};changed=true;
        }
      }else if(row.archived||row.done){
        state[id]={...row,done:false,archived:false,previouslyArchived:!isComplete(rec),failed:false,
          stage:isComplete(rec)?'腾讯云 · GPM保存待同步':'腾讯云 · 原文、摘要或归档未确认'};changed=true;
      }
      // Never clear the failure/cooldown just because the transcript exists.
    }
    if(changed)save(owner,state);
    return state;
  }
  async function tick(owner,status){
    if(busy||!owner)return;
    busy=true;
    try{
      const initial=read(owner);
      if(history?.requiresConfirmation){
        // Read actual committed rows when retrying existing jobs, including an old done flag.
        // If unavailable, retain the receipt and retry confirmation, not model work.
        for(const row of Object.values(initial)){
          if(!row.videoId)continue;
          try {
            const rec=history.get(owner,row.videoId);
            if(isComplete(rec))await history.confirmComplete(owner,rec);
            else if(!rec)await history.committed(owner,row.videoId);
          }
          catch{}
        }
      }
      const state=normalize(owner,initial);
      const urls=[...new Set((Array.isArray(status?.unfinished)?status.unfinished:[]).map(cleanUrl).filter(isPublic))];
      // Keep retrying owner-bound prior pending entries, even if the peer has not
      // refreshed. Never reopen verified archived jobs or untrusted arbitrary URLs.
      for(const row of Object.values(state)){
        if(!row.archived&&!row.previouslyArchived&&row.videoId&&isPublic(row.url)&&!urls.includes(row.url))urls.push(row.url);
      }
      for(const url of urls){
        const id=idOf(url),old=state[id];
        if(old?.archived||old?.previouslyArchived||old?.blocked)continue;
        if(old?.failed&&now()-(old.failedAt||0)<COOLDOWN)continue;
        let job;
        try{
          if(old?.videoId){
            try{job=await panel(owner,'inboxProgress',{videoId:old.videoId});}
            catch(e){if(e.status!==400)throw e;}
          }
          // A previous failed/partial job must be re-enqueued, not polled forever.
          if(!job||(old?.failed&&!isComplete(job)&&RETRY.has(job.status)))
            job=await panel(owner,'inboxVideo',{url});
        }catch(e){
          if(e.status===400&&e.message==='队列已满')return;
          job={status:'解析失败'};
        }
        const archived=job.status==='完成'&&job.videoComplete!==false&&isComplete(job);
        const blocked=job.status==='未识别到语音';
        const failed=!archived&&RETRY.has(job.status);
        if(!archived&&!failed&&!blocked&&!ACTIVE.has(job.status))continue;
        const stage=archived?DONE_STAGE:job.status==='完成'?'腾讯云 · 原文、摘要或归档未确认':
          job.status==='已归档，私仓待同步'?'腾讯云已保存摘要 · 私仓待同步':'腾讯云 · '+job.status;
        state[id]={url,videoId:job.item?.id||old?.videoId,done:archived,failed,blocked,archived,
          failedAt:failed?now():0,stage};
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
      return {stage:row.archived?DONE_STAGE:row.stage,videoId:row.videoId,
        result:reply?.result,sources:reply?.sources,usage:reply?.usage};
    };
    const transferUrls=[...new Set([...(status.unfinished||[]),...rows.filter(row=>!row.archived&&isPublic(row.url)).map(row=>row.url)])];
    return {...status,transfers:transferUrls.map(url=>({url,...attach(url)})).filter(r=>r.stage),
      ideas:status.ideas?.map(i=>({...i,videos:i.videos.map(v=>({...v,transfer:attach(v.original||v.url)}))}))};
  }
  return {tick,view};
}
module.exports={create,idOf};
