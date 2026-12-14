// One JSON document per Shanghai date. Only immutable drafts and text events
// travel between devices. Never import executable review state or image jobs.
const fs=require('node:fs');
const path=require('node:path');
const drafts=require('./drafts');
const feedback=require('./draft-feedback');
const folders=['','daily','daily/twitter','daily/xiaohongshu','daily/douyin','daily/xianyu'];
const dayOf=n=>n.match(/(?:^|-)(\d{4}-\d\d-\d\d)\.json$/)?.[1];
const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
const sha=data=>drafts.digest(JSON.stringify(data));
function dates(dir){
  const days=new Set();
  for(const folder of [...folders,'history']){
    const root=path.join(dir,folder);
    if(!fs.existsSync(root))continue;
    for(const n of fs.readdirSync(root)){
      const d=folder==='history'?n:dayOf(n);
      if(drafts.validDay(d)&&d<=drafts.today()) days.add(d);
    }
  }
  return days;
}
function check(name,file,date){
  if(!file||typeof file!=='object'||file.date!==date||feedback.sensitive(JSON.stringify(file)))throw Error('稿件日期或内容异常');
  const d=drafts.validate(file);
  if(!folders.some(folder=>path.posix.join(folder,drafts.fileOf(d.line,date))===name))throw Error('非稿件路径');
  if((file.images||[]).some(n=>!/^[a-f0-9]{64}\.png$/.test(n)))throw Error('非法图片路径');
}
function snapshot(dir,date){
  const files={};
  for(const folder of folders){
    const root=path.join(dir,folder);
    if(!fs.existsSync(root))continue;
    for(const n of fs.readdirSync(root).sort()){
      if(dayOf(n)!==date)continue;
      const name=path.posix.join(folder,n);
      const file=JSON.parse(fs.readFileSync(path.join(root,n),'utf8'));
      check(name,file,date);
      files[name]=file;
    }
  }
  return {schema:1,date,files,history:feedback.history(dir,date)};
}
function merge(local,remote) {
  if(remote.schema!==1||remote.date!==local.date||!remote.files||!Array.isArray(remote.history))throw Error('同步格式不匹配');
  const next={...local,files:{...local.files}};
  for (const [name,file] of Object.entries(remote.files)){
    check(name,file,local.date);
    if(next.files[name]&&!same(next.files[name],file))throw Error('同日原稿冲突，保留两端数据');
    next.files[name]=file;
  }
  const events=new Map(local.history.map(e=>[e.id,e]));
  for(const e of remote.history){
    if(!feedback.validEvent(e,local.date))throw Error('反馈记录无效');
    if(events.has(e.id)&&!same(events.get(e.id),e))throw Error('反馈版本冲突');
    events.set(e.id,e);
  }
  next.history=[...events.values()].sort((a,b)=>b.at.localeCompare(a.at)||a.id.localeCompare(b.id));
  return next;
}
function importMissing(dir,local,merged){
  for(const [name,data] of Object.entries(merged.files)){
    if(local.files[name])continue;
    const file=path.join(dir,name);
    fs.mkdirSync(path.dirname(file),{recursive:true,mode:0o700});
    fs.writeFileSync(file,JSON.stringify(data,null,2),{flag:'wx',mode:0o600});
  }
  const ids=new Set(local.history.map(e=>e.id));
  for(const e of merged.history)if(!ids.has(e.id))feedback.store(dir,e);
}
async function syncDay(dir,date,root,gh){
  if(!drafts.validDay(date))throw Error('无效归档日期');
  const url=root+'/contents/drafts/'+date+'.json';
  for(let i=0;i<3;i++){
    let prior;
    try {prior=await gh('GET',url);}catch(e){if(e.status!==404)throw e;}
    const local=snapshot(dir,date);
    if(prior&&!prior.content)throw Error('同步文件过大或不可读');
    const remote=prior?JSON.parse(Buffer.from(prior.content,'base64').toString()):null;
    const combined=remote?merge(local,remote):local;
    if(remote)importMissing(dir,local,combined);
    let blob=prior?.sha;
    if(!remote||Object.keys(combined.files).length!==Object.keys(remote.files).length||combined.history.length!==remote.history.length){
      const bytes=Buffer.from(JSON.stringify(combined,null,2));
      if(bytes.length>1000000)throw Error('单日稿件超过同步大小上限');
      try {
        const body={message:'同步备稿与反馈 '+date,content:bytes.toString('base64'),sha:blob};
        blob=(await gh('PUT',url,{body})).content.sha;
      } catch(e){if([409,422].includes(e.status))continue;throw e;}
    }
    return {sha:blob,local:sha(combined)};
  }
  throw Error('同步发生并发修改，稍后重试');
}
function create({dir,gh,login,repo,owner,mark}) {
  const known=new Map();
  let state={state:'pending'},running,timer;
  async function flush(){
    state={...state,state:'syncing'};
    try{
      if(!owner||await login()!==owner)throw Error('请使用原 GitHub 账号登录');
      const name=await repo();
      const full=owner+'/'+name,root='/repos/'+full;
      const info=await gh('GET',root);
      if(!info.private||info.full_name!==full||!info.description?.includes(mark))throw Error('同步仓身份或可见性不符');
      let entries=[];
      try{entries=await gh('GET',root+'/contents/drafts');}catch(e){if(e.status!==404)throw e;}
      const files=new Map(entries.filter(e=>e.type==='file'&&drafts.validDay(e.name.slice(0,-5))&&e.name.endsWith('.json'))
        .map(e=>[e.name.slice(0,-5),e.sha]));
      const days=new Set([...dates(dir),...files.keys()]);
      for(const day of [...days].sort().reverse()){
        if(day>drafts.today())continue;
        const last=known.get(day);
        if(last&&last.sha===files.get(day)&&last.local===sha(snapshot(dir,day)))continue;
        if(await login()!==owner)throw Error('同步账号变化');
        known.set(day,await syncDay(dir,day,root,gh));
      }
      state={state:'ok',repo:full,at:new Date().toISOString()};
    }catch(e){
      state={...state,state:'error',err:e.status===401?'请重新登录 GitHub':'同步未完成，已保留本机数据，将自动重试'};
      console.warn('稿件同步未完成',e.status||e.name);
    }
    return state;
  }
  function run(){
    if(!running)running=flush().finally(()=>{running=null});
    return running;
  }
  function schedule(){
    clearTimeout(timer);
    state={...state,state:'pending'};
    timer=setTimeout(async()=>{if(running)await running;await run();},1800);
    timer.unref();
  }
  function start(){
    schedule();
    setInterval(run,5*60000).unref();
  }
  return {start,run,schedule,status:()=>state};
}
module.exports={create,syncDay,merge,snapshot};
