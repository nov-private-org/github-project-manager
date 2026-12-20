const fs=require('node:fs');
const path=require('node:path');
const os=require('node:os');
const {spawn}=require('node:child_process');
const {createInterface}=require('node:readline');
const {randomUUID}=require('node:crypto');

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
}

function source(action,url,update) {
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

function create({summarize,archive,run=source}) {
  const sessions=new Map(), cache=new Map(), queue=[];
  let busy=false;
  async function processQueue() {
    if(busy)return;
    busy=true;
    try{
      while(queue.length){
        const {job,owner}=queue.shift();
        try {
          if(!job.text){
            job.status='正在转写';
            await run('text',job.item.url,d=>{
              if(d.kind==='text'){job.text=d.text;job.method=d.method;}
            });
          }
          if(!job.text?.trim())throw Error();
          if(!job.summary){
            job.status='正在总结';
            job.summary=await summarize(job.item.title,job.text);
          }
          if(!job.summary){job.status='总结暂不可用'; continue;}
          job.status='正在归档';
          job.saved=await archive(job,owner);
          job.status='完成';
        }catch{job.status=job.summary?'归档失败':job.text?'总结暂不可用':'转写失败';}
      }
    }finally{busy=false;}
  }
  function snapshot(s) {
    const {works,...data}=s;
    return {...data,works:[...works.values()]};
  }
  return function handle(owner,action,body) {
    const invalid=(message)=>{throw Object.assign(new Error(message),{status:400});};
    const now=Date.now();
    for(const [key,s] of sessions)if(now-s.at>86400000)sessions.delete(key);
    for(const [key,j] of cache)if(now-j.at>86400000)cache.delete(key);
    if(action==='inspect'){
      const url=cleanUrl(body.url);
      if(!url)invalid('请粘贴 B 站或抖音视频链接，也可以粘贴分享文案');
      const prev=[...sessions.values()].filter(s=>s.owner===owner);
      const same=prev.find(s=>s.url===url&&!s.error&&(s.loading||!body.refresh));
      if(same)return snapshot(same);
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
      return snapshot(s);
    }
    const s=sessions.get(body.id);
    if(!s||s.owner!==owner)invalid('本次提取已过期，请重新解析链接');
    if(action==='run'){
      const all=new Map([...s.works.values(),...s.season,...s.parts,s.main].filter(Boolean).map(v=>[v.id,v]));
      if(!Array.isArray(body.ids)||!body.ids.length||body.ids.length>10||body.ids.some(id=>!cleanUrl(all.get(id)?.url)))
        invalid('每次请选择当前列表中的 1 至 10 条视频');
      if(queue.length+body.ids.length>30)invalid('队列已满，请等待已有任务完成');
      for(const id of new Set(body.ids)){
        const key=owner+':'+id;
        let job=cache.get(key);
        if(!job){
          job={item:all.get(id),at:now,status:'未开始'};
          cache.set(key,job);
        }
        if(!s.jobs.includes(job))s.jobs.push(job);
        if(['未开始','转写失败','总结暂不可用','归档失败'].includes(job.status)){
          job.status='排队中';
          queue.push({owner,job});
        }
      }
      processQueue();
    }else if(action!=='status')invalid('无效操作');
    return snapshot(s);
  };
}
module.exports={create,cleanUrl};
