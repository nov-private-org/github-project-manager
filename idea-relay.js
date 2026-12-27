const {createHash}=require('node:crypto');
const {isPublic,cloudVideos}=require('./idea-library');
const idOf=url=>'video-'+createHash('sha256').update(url).digest('hex').slice(0,24);
const DONE_STAGE='腾讯云已归档 · 完成';
const cooldown=row=>row.attempts===1?300000:1800000;
const finished=(row,job)=>({...row,done:true,archived:true,failed:false,failedAt:0,
  title:job.item?.title?.slice(0,160),method:job.method,stage:'已归档 · '+(job.method||'原文')});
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
      if(row.textOnly&&rec.text){
        state[id]=finished(row,rec);changed=true;
      }else if(rec.summary&&rec.saved){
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
  async function cloudTick(owner,state,file,snapshotAt){
    // Freeze the first handoff boundary. A later Mac heartbeat cannot advance
    // the watermark past a failed job or a message collected out of order.
    const existing=Object.values(state).find(r=>r.textOnly&&r.since);
    const since=existing?.since||snapshotAt||Date.now()-86400000;
    let added=false;
    for(const {url,receivedAt} of cloudVideos(file,since)){
      const id=idOf(url);
      if(state[id]?.receivedAt)continue;
      state[id]={url,since,receivedAt,textOnly:true,attempts:0,stage:'待处理',videoId:state[id]?.videoId};
      added=true;
    }
    if(added)save(owner,state);
    const pending=Object.values(state).filter(r=>r.textOnly&&!r.done&&isPublic(r.url));
    let active=0,started=0;
    // Refresh running jobs first. Replaying a URL uses the canonical video ID
    // and the durable history, even if the in-memory job expired on restart.
    for(const row of pending.sort((a,b)=>Number(!!b.videoId)-Number(!!a.videoId))){
      if(row.failed&&(row.attempts>=3||Date.now()-row.failedAt<cooldown(row)))continue;
      let job,submitted=false;
      try{
        if(row.videoId&&!row.failed){
          try{job=await panel(owner,'inboxProgress',{videoId:row.videoId});}
          catch(e){if(e.status!==400)throw e;}
        }
        if(!job){
          if(active>=4||started>=6)continue;
          started++;
          submitted=true;
          job=await panel(owner,'inboxVideo',{url:row.url,textOnly:true});
        }
      }catch(e){
        if(e.status===400&&e.message==='队列已满')break;
        job={status:'解析失败'};
      }
      const next={...row,attempts:row.attempts+Number(submitted),
        videoId:job.item?.id||row.videoId,title:job.item?.title?.slice(0,160)||row.title};
      if(job.status==='完成'&&job.text){
        Object.assign(next,finished(next,job));
      }else if(['排队中','正在转写','正在总结','正在归档'].includes(job.status)){
        active++;
        Object.assign(next,{stage:job.status,failed:false,failedAt:0});
      }else{
        Object.assign(next,{stage:job.status==='解析失败'?'解析失败':'转写失败',failed:true,failedAt:Date.now()});
      }
      if(submitted||next.stage!==row.stage||next.failedAt!==row.failedAt||next.videoId!==row.videoId){
        state[idOf(row.url)]=next;
        save(owner,state);
      }
    }
  }
  function activity(owner){
    const state=read(owner);
    // A checked, login-only share is an access report, never a transcription job.
    const blocked=Object.entries(state).filter(([id,r])=>r.blocked==='login'&&
      /^https:\/\/xhslink\.com\/(?:[a-zA-Z]\/)?[\w-]{4,44}$/.test(r.url)&&id===idOf(r.url)&&
      Number.isFinite(r.receivedAt)&&r.checkedAt>=r.receivedAt)
      .map(([,r])=>({url:r.url,receivedAt:r.receivedAt,blocked:true,title:'小红书视频 · 打开原链接',stage:'需登录'}));
    return Object.values(state).filter(r=>r.textOnly&&isPublic(r.url))
      .map(row=>{
        if(!row.videoId||row.done)return row;
        const rec=history?.get(owner,row.videoId);
        return rec?.text?finished(row,rec):row;
      })
      .map(({url,receivedAt,videoId,title,stage,method,done,failed,failedAt,attempts})=>({
        url,receivedAt,videoId:done?videoId:undefined,title,stage,method,done,failed,attempts,
        retryAt:failed&&attempts<3?failedAt+cooldown({attempts}):undefined
      })).concat(blocked).sort((a,b)=>b.receivedAt-a.receivedAt);
  }
  async function tick(owner,status,file){
    if(busy||!owner||(!file&&!status?.unfinished?.length))return;
    busy=true;
    try{
      const state=normalize(owner,read(owner));
      if(file)await cloudTick(owner,state,file,status?.snapshotAt);
      for(const url of (status?.unfinished||[]).filter(isPublic)){
        const id=idOf(url),old=state[id];
        if(old?.archived||old?.textOnly)continue;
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
      return {stage:row.textOnly?row.stage:row.archived?DONE_STAGE:reply?'Dot · '+reply.status:row.stage,videoId:row.videoId,
        result:reply?.result,sources:reply?.sources,usage:reply?.usage};
    };
    return {...status,transfers:(status.unfinished||[]).map(url=>({url,...attach(url)})).filter(r=>r.stage),
      ideas:status.ideas?.map(i=>({...i,videos:i.videos.map(v=>({...v,transfer:attach(v.original||v.url)}))}))};
  }
  return {tick,view,activity};
}
module.exports={create,idOf};
