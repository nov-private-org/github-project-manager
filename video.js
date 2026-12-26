const fs=require('node:fs');
const path=require('node:path');
const os=require('node:os');
const {spawn}=require('node:child_process');
const {createInterface}=require('node:readline');
const {randomUUID}=require('node:crypto');

const external=require('./public-video');
const {usableText,noSpeech,hasTranscript,hasSummary,isComplete}=require('./video-record');
function cleanUrl(input) {
  const raw=String(input||'').match(/https?:\/\/[^\s，。！【】]+/i)?.[0];
  if (!raw || raw.length>3000) return;
  let u;
  try { u=new URL(raw); } catch { return; }
  if(u.username||u.password||u.port)return;
  const host=u.hostname, part=u.searchParams.get('p');
  if(['bilibili.com','www.bilibili.com','m.bilibili.com'].includes(host)&&/^\/video\/BV[A-Za-z0-9]{10}\/?$/.test(u.pathname))
    return 'https://www.bilibili.com'+u.pathname.replace(/\/$/,'')+(/^[1-9]\d{0,3}$/.test(part)?'?p='+part:'');
  if(['www.douyin.com','douyin.com'].includes(host)&&/^\/video\/\d{6,24}\/?$/.test(u.pathname)) return 'https://www.douyin.com'+u.pathname;
  if(['b23.tv','v.douyin.com'].includes(host)&&/^\/[\w-]{2,90}\/?$/.test(u.pathname))return 'https://'+host+u.pathname;
  return external.identify(raw)?.url;
}

function source(action,url,update) {
  const item=external.identify(url);
  if(item)return external.extract(item,action,update);
  if(action==='attachment'){
    if(!/^[a-f0-9]{24}(?:\.[a-zA-Z0-9]{1,12})?$/.test(url))throw Error('附件名无效');
    const file=path.join(require('./video-inbox').folder,url);
    if(!fs.lstatSync(file).isFile())throw Error('附件无效');
    return require('./video-cloud').transcribe(file).then(({text})=>update({kind:'text',text,method:'腾讯云语音识别'}));
  }
  if(action==='text'&&process.platform==='darwin'){
    const {tag}=require('./video-ledger').settings();
    return require('./video-cloud').remote({action:'transcript',url,tag}).then(update);
  }
  const cloud=path.join(os.homedir(),'vt-cloud');
  const dir=fs.existsSync(path.join(cloud,'vt_bili.py'))?cloud:path.resolve(__dirname,'../video-transcriber/companion');
  return new Promise((resolve,reject)=>{
    const proc=spawn(path.join(dir,'venv/bin/python'),['-B',path.join(__dirname,'scripts/video_source.py'),action,url],
      {cwd:dir,stdio:['ignore','pipe','ignore'],timeout:action==='text'?1350000:1200000});
    proc.on('error',reject);
    createInterface({input:proc.stdout}).on('line',line=>{
      try { update(JSON.parse(line)); } catch {proc.kill();}
    });
    proc.on('close',code=>code===0?resolve():reject(new Error('解析失败')));
  });
}

function publicRecord({summaryDraft,legacy,...row}, confirmed=true){
  const draft=summaryDraft?.draft?.texts;
  if(draft?.points?.length&&row.text){
    const {chunks,evidenceLines,validated}=require('./video-summary');
    const index=summaryDraft.parts.length;
    const part=chunks(row.text).filter(r=>r.source.trim())[index];
    const lines=part&&evidenceLines(part.source);
    if(lines&&validated(draft,lines)){
      row.previewPart={part:index+1,overview:draft.overview,
        points:draft.points.map(p=>({detail:p.detail,quote:lines[p.line-1]}))};
    }
  }
  return {...row,hasText:hasTranscript(row),hasSummary:hasSummary(row),videoComplete:confirmed&&isComplete(row)};
}

function create({summarize,archive,history,run=source}) {
  const sessions=new Map(), cache=new Map(), queue=[];
  let busy=false;
  const pending='GPM保存待同步';
  const confirmed=(owner,job)=>history?.isConfirmed?history.isConfirmed(owner,job):isComplete(job);
  const view=(owner,job)=>publicRecord(job,confirmed(owner,job));
  async function persist(owner,job) {
    history?.save(owner,job);
    return !history?.confirmSaved||await history.confirmSaved(owner,job);
  }
  async function verify(owner,job) {
    if(!isComplete(job))return false;
    return !history?.confirmComplete||await history.confirmComplete(owner,job);
  }
  async function processQueue() {
    if(busy)return;
    busy=true;
    try{
      while(queue.length){
        const {job,owner,attachment}=queue.shift();
        try {
          if(!hasTranscript(job)&&history?.requiresConfirmation){
            // A cache miss is not absence. Fail closed before any ASR call.
            try{
              const durable=await history.committed(owner,job.item.id);
              if(durable)Object.assign(job,durable);
            }catch{job.status=pending;continue;}
          }
          if(job.failureReason==='NO_SPEECH'&&!hasTranscript(job)){job.status='未识别到语音';continue;}
          if(!hasTranscript(job)){
            job.status='正在转写';
            let text,method,emptyVoice=false;
            await run(attachment?'attachment':'text',attachment||job.item.url,d=>{
              if(d.kind==='text'&&usableText(d.text)){text=d.text;method=d.method;}
              else if(d.kind==='text'&&noSpeech(d.text))emptyVoice=true;
            });
            if(!usableText(text)&&emptyVoice){job.failureReason='NO_SPEECH';job.status='未识别到语音';history?.save(owner,job);continue;}
            if(!usableText(text))throw Error('未取得真实转写');
            // An imported/placeholder-derived note remains preserved as legacy, never
            // silently counts as a summary of a newly recovered transcript.
            if(hasSummary(job))job.legacy={summary:job.summary,saved:job.saved};
            delete job.summary;delete job.saved;delete job.summaryInfo;
            delete job.summaryDraft;delete job.progress;
            job.text=text;job.method=method;delete job.failureReason;
          }
          if(!hasTranscript(job))throw Error('未取得真实转写');
          job.updated=Date.now();
          if(!await persist(owner,job)){job.status=pending;continue;}
          if(job.mode==='text'){job.status='完成';continue;}
          if(!hasSummary(job) || job.refine){
            job.status='正在总结';
            const result=await summarize(job.item.title,job.text,job.summaryDraft,(draft,progress)=>{
              job.summaryDraft=draft;
              job.progress=progress;
              history?.save(owner,job);
            },owner,job.item);
            const next=typeof result==='string'?result:result?.summary;
            if(!hasSummary({item:job.item,text:job.text,summary:next})){job.status='总结暂不可用';continue;}
            if(job.summary && !job.summaryInfo){
              job.legacy={summary:job.summary,saved:job.saved};
              delete job.saved;
            }
            if(typeof result==='string')job.summary=result;
            else {job.summary=result.summary;job.summaryInfo=result.summaryInfo;}
            delete job.summaryDraft;
            delete job.progress;
            delete job.refine;
          }
          if(!await persist(owner,job)){job.status=pending;continue;}
          job.status='正在归档';
          if(!job.saved){
            try { job.saved=await archive(job,owner); }
            catch(error){
              if(!history)throw error;
              job.status='已归档，私仓待同步';
              continue;
            }
          }
          if(!await persist(owner,job)){job.status=pending;continue;}
          job.status=isComplete(job)&&confirmed(owner,job)?'完成':'已归档，私仓待同步';
        }catch{job.status=job.status==='正在总结'?'总结暂不可用':hasSummary(job)?'归档失败':hasTranscript(job)?'总结暂不可用':'转写失败';}
      }
    }finally{busy=false;}
  }
  function snapshot(s,body) {
    const {works,season,parts,owner,...data}=s;
    const list=['season','parts','works'].includes(body.list)?body.list:season.length?'season':'works';
    const key=body.sort==='views'?'views':'likes';
    const q=String(body.filter||'').trim().toLowerCase();
    const rows=(list==='works'?[...works.values()]:s[list]).filter(v=>!q||v.title.toLowerCase().includes(q));
    if(list==='works')rows.sort((a,b)=>(b[key]??-1)-(a[key]??-1)||a.id.localeCompare(b.id));
    const page=Math.max(1,Math.min(Math.ceil(rows.length/10),Number(body.page)|0));
    return {...data,jobs:s.jobs.map(j=>view(owner,j)),list,page,matchCount:rows.length,rows:rows.slice((page-1)*10,page*10),
      counts:{works:works.size,season:season.length,parts:parts.length},
      known:[...works.values()].filter(v=>v.likes!=null).length};
  }
  return function handle(owner,action,body) {
    const invalid=(message)=>{throw Object.assign(new Error(message),{status:400});};
    const now=Date.now();
    for(const [key,s] of sessions)if(now-s.at>86400000)sessions.delete(key);
    for(const [key,j] of cache)if(now-j.at>86400000)cache.delete(key);
    if(action==='inboxProgress'){
      const job=cache.get(owner+':'+body.videoId);
      if(!job)invalid('任务已过期');
      if(history?.requiresConfirmation&&isComplete(job)&&!['正在归档','排队中'].includes(job.status)){
        return (async()=>{
          job.status=await verify(owner,job)?'完成':pending;
          return view(owner,job);
        })();
      }
      return view(owner,job);
    }
    if(action==='inboxVideo'){
      return (async()=>{
        const attachment=body.attachment;
        let item;
        if(attachment){
          if(typeof attachment!=='string'||!/^[a-f0-9]{24}(?:\.[a-zA-Z0-9]{1,12})?$/.test(attachment))invalid('无效附件');
          item={id:'fs-'+attachment.slice(0,24),title:'飞书附件 · '+new Date().toLocaleString('zh-CN'),url:''};
        }else{
          const url=cleanUrl(body.url);
          if(!url)invalid('无效视频链接');
          await run('single',url,d=>{if(d.kind==='overview')item={...d.main,author:d.author};});
          if(!item||!cleanUrl(item.url)||!require('./video-history').valid(item.id))invalid('作品解析失败');
        }
        const key=owner+':'+item.id;
        const record=cache.get(key)||history?.get(owner,item.id);
        const job=record||{item:{...item,origin:'feishu'},at:now};
        if(record && job.item.origin!=='feishu' && !job.item.fromInbox){
          job.item={...job.item,fromInbox:true};
          if(job.text||job.summary)history?.save(owner,job);
        }
        cache.set(key,job);
        if(job.failureReason==='NO_SPEECH'&&!hasTranscript(job))return {...view(owner,job),status:'未识别到语音'};
        if(body.textOnly&&hasTranscript(job))return {...view(owner,job),status:!history?.confirmSaved||await history.confirmSaved(owner,job)?'完成':pending};
        if(!body.textOnly&&job.mode==='text'&&['正在转写','排队中'].includes(job.status))job.mode='summary';
        if(!['正在转写','正在总结','排队中','正在归档'].includes(job.status)&&!isComplete(job)){
          if(queue.length>=30)invalid('队列已满');
          job.mode=body.textOnly?'text':'summary';
          job.status='排队中';
          queue.push({owner,job,attachment});
          processQueue();
        }else if(isComplete(job)&&!['正在转写','正在总结','排队中','正在归档'].includes(job.status)){
          job.status=await verify(owner,job)?'完成':pending;
        }
        return view(owner,job);
      })();
    }
    if(action==='history')return history.list(owner,body);
    if(action==='detail'||action==='refine'){
      const record=history.get(owner,body.videoId);
      if(!record)invalid('未找到视频归档');
      const key=owner+':'+record.item.id;
      const job=cache.get(key)||{...record,at:now,status:'未开始'};
      if(action==='refine'){
        if(!hasTranscript(record))invalid('归档中没有可验证原文，请先转写');
        if(!['正在转写','正在总结','排队中','正在归档'].includes(job.status) && (!job.summaryInfo||!job.saved)){
          if(queue.length>=30)invalid('队列已满，请稍后再试');
          job.refine=!job.summaryInfo;
          job.mode='summary';
          job.status='排队中';
          cache.set(key,job);
          queue.push({owner,job});
          processQueue();
        }
      }
      if(action==='detail'&&history?.requiresConfirmation&&isComplete(job))return (async()=>{
        job.status=await verify(owner,job)?'完成':pending;
        return {...view(owner,job),at:record.at};
      })();
      return {...view(owner,job),at:record.at};
    }
    if(action==='inspect'){
      const url=cleanUrl(body.url);
      if(!url)invalid('请粘贴支持的视频链接，受限视频可在飞书发送录屏');
      if(external.identify(url)&&process.platform!=='darwin')invalid('请在飞书灵感收件箱或 Mac 本机提交该平台视频');
      const prev=[...sessions.values()].filter(s=>s.owner===owner);
      const same=prev.find(s=>s.url===url&&!s.error&&(s.loading||!body.refresh));
      if(same)return snapshot(same,body);
      if(prev.filter(s=>s.loading).length>=2)invalid('已有两位作者在读取，请稍后再试');
      if(prev.length>=20)sessions.delete(prev.find(s=>!s.loading).id);
      const s={id:randomUUID(),owner,url,at:now,works:new Map(),season:[],parts:[],loading:true,jobs:[]};
      sessions.set(s.id,s);
      run('inspect',url,d=>{
        if(d.kind==='overview')Object.assign(s,d);
        if(d.kind==='works')for(const v of d.items)s.works.set(v.id,v);
        if(d.total)s.total=d.total;
        if(d.kind==='end')s.complete=d.complete;
      }).catch(()=>{}).finally(()=>{
        s.loading=false;
        if(!s.main)s.error='平台未返回视频信息。请确认是公开作品，或换用视频长链接。';
      });
      return snapshot(s,body);
    }
    const s=sessions.get(body.id);
    if(!s||s.owner!==owner)invalid('本次提取已过期，请重新解析链接');
    if(action==='run'){
      const mode=body.mode||'summary';
      if(!['text','summary'].includes(mode))invalid('无效操作');
      const all=new Map([...s.works.values(),...s.season,...s.parts,s.main].filter(Boolean).map(v=>[v.id,v]));
      if(!Array.isArray(body.ids)||!body.ids.length||body.ids.length>10||body.ids.some(id=>!cleanUrl(all.get(id)?.url)))
        invalid('每次请选择当前列表中的 1 至 10 条视频');
      if(queue.length+body.ids.length>30)invalid('队列已满，请等待已有任务完成');
      for(const id of new Set(body.ids)){
        const key=owner+':'+id;
        let job=cache.get(key);
        if(!job){
          const record=history?.get(owner,id);
          const v=all.get(id);
          job={...record,item:{...v,origin:record?.item?.origin||'panel',author:v.mid&&s.profile&&!s.profile.includes('/'+v.mid+'/')?'':s.author},
            at:now,status:'未开始',mode};
          cache.set(key,job);
        }
        if(!s.jobs.includes(job))s.jobs.push(job);
        if(job.status==='完成'){
          job.mode=mode;
          if(mode==='summary'?!confirmed(owner,job):!hasTranscript(job))job.status='未开始';
        }
        if(mode==='summary'&&['排队中','正在转写'].includes(job.status))job.mode='summary';
        if(['未开始','转写失败','未识别到语音','总结暂不可用','归档失败','已归档，私仓待同步',pending].includes(job.status)){
          job.mode=mode;
          job.status='排队中';
          queue.push({owner,job});
        }
      }
      processQueue();
    }else if(action!=='status')invalid('无效操作');
    return snapshot(s,body);
  };
}
module.exports={create,cleanUrl};
