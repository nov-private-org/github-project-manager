const {createHash}=require('node:crypto');
const {isPublic,cloudVideos}=require('./idea-library');
const {usable,digest}=require('./core-api/video-feedback');
const idOf=url=>'video-'+createHash('sha256').update(url).digest('hex').slice(0,24);
const DONE_STAGE='腾讯云已归档 · 完成';
const cooldown=row=>row.attempts===1?300000:1800000;
const finished=(row,job)=>({...row,done:true,archived:true,failed:false,failedAt:0,
  title:job.item?.title?.slice(0,160),method:job.method,stage:'已归档 · '+(job.method||'原文')});
function create({panel,pool,read,save,history,feedback}){
  let busy=false;
  const stage=(row,record)=>{
    const raw=finished(row,record);
    if(!feedback||!usable(record))return raw;
    return {...raw,done:false,stage:record.summary?'等待回填':'已转写 · 等待总结'};
  };
  async function processFeedback(owner,state,sources){
    // One inference at a time. A failed or delayed message must not block
    // the remaining work, resubmit transcription or consume a provider call.
    let inferred=false,linked=0;
    const candidates=sources.filter(s=>s.keys?.length).reverse();
    for(const {url,keys} of candidates){
      const row=state[idOf(url)];
      if(!row?.archived||!row.videoId||row.blocked)continue;
      const record=history?.get(owner,row.videoId);
      if(!usable(record))continue;
      const sourceKey=digest(JSON.stringify([keys,row.videoId,digest(record.text)]));
      if(row.done&&row.feedbackKey===sourceKey&&record.summary&&row.noteHash===digest(record.summary))continue;
      if(row.feedbackKey!==sourceKey){
        Object.assign(row,{done:false,feedbackKey:sourceKey,feedbackAttempts:0,feedbackAt:0,
          linked:0,inspirationId:null,stage:record.summary?'等待回填':'已转写 · 等待总结'});
        save(owner,state);
      }
      if(row.feedbackAt>Date.now())continue;
      if(!record.summary){
        if(inferred)continue;
        inferred=true;
        row.stage='本地 AI 总结中';
        save(owner,state);
      }else if(++linked>12)continue;
      try{
        const receipt=await feedback({owner,videoId:row.videoId,url,keys},record);
        if(!receipt?.noteHash||receipt.matched!==keys.length)throw Error('灵感回读失败');
        Object.assign(row,{done:true,stage:'已总结 · 已回填',linked:receipt.matched,
          noteHash:receipt.noteHash,inspirationId:receipt.inspirationId,origin:receipt.origin,
          feedbackAttempts:0,feedbackAt:0});
      }catch(error){
        const retry=(row.feedbackAttempts||0)+1;
        const waiting=error.message==='等待同步原灵感';
        Object.assign(row,{done:false,linked:0,feedbackAttempts:retry,
          stage:waiting?'等待原灵感同步':record.summary?'回填待重试':'总结待重试',
          feedbackAt:Date.now()+Math.min(1800000,(waiting?30000:60000)*2**Math.min(retry-1,5))});
      }
      save(owner,state);
    }
  }
  // 用视频历史回填中继进度：已有总结并已归档的记录直接标完成
  function normalize(owner,state){
    let changed=false;
    for(const [id,row] of Object.entries(state)){
      if(row.archived||!row.videoId)continue;
      let rec;
      try{rec=history?.get(owner,row.videoId);}catch{}
      if(!rec)continue;
      if(row.textOnly&&rec.text){
        state[id]=stage(row,rec);changed=true;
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
    const sources=cloudVideos(file,since,!!feedback);
    for(const {url,receivedAt} of sources){
      const id=idOf(url);
      if(state[id]?.receivedAt)continue;
      state[id]={url,since,receivedAt,textOnly:true,attempts:0,stage:'待处理',videoId:state[id]?.videoId};
      added=true;
    }
    if(added)save(owner,state);
    const pending=Object.values(state).filter(r=>r.textOnly&&!r.archived&&!r.done&&isPublic(r.url));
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
        Object.assign(next,stage(next,job));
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
    if(feedback)await processFeedback(owner,state,sources);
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
        if(!row.videoId||row.archived||row.done)return row;
        const rec=history?.get(owner,row.videoId);
        return rec?.text?stage(row,rec):row;
      })
      .map(({url,receivedAt,videoId,title,stage,method,archived,done,failed,failedAt,attempts,linked,inspirationId,origin,feedbackAt})=>({
        url,receivedAt,videoId:archived||done?videoId:undefined,title,stage,method,done,failed,attempts,
        linked:done?linked:undefined,inspirationId:done?inspirationId:undefined,origin:done?origin:undefined,
        retryAt:failed&&attempts<3?failedAt+cooldown({attempts}):feedbackAt||undefined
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
