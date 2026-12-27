// The desktop exchanges two owner-scoped snapshots over the existing deployment SSH link.
// No browser credentials, transcripts, prompts, raw gateway rows or auth files cross it.
const fs=require('node:fs');
const path=require('node:path');
const os=require('node:os');
const {createHash,randomUUID}=require('node:crypto');
const {execFile}=require('node:child_process');
const {gzipSync,gunzipSync}=require('node:zlib');
const {cleanUrl}=require('./video');
const inbox=require('./video-inbox');
const {valid,createHistory}=require('./video-history');
const {quota}=require('./video-summary');
const {gatewayModels}=require('./daily-drafts');
const root=path.join(os.homedir(),'.repo-board');
const magpie=path.join(os.homedir(),'.config','magpie');
const config=path.join(root,'video-ledger.json');
const peerFile=path.join(root,'video-ledger-peer.json');
const hash=(...parts)=>createHash('sha256').update(JSON.stringify(parts)).digest('hex');
const day=86400000;
const forecast=require('./usage-forecast');
const read=file=>JSON.parse(fs.readFileSync(file,'utf8'));
function readOptional(file){
  try{return read(file);}catch(e){if(e.code==='ENOENT')return null;throw e;}
}
function save(file,value){
  const tmp=file+'.'+randomUUID();
  fs.writeFileSync(tmp,JSON.stringify(value),{mode:0o600,flag:'wx'});
  fs.renameSync(tmp,file);
}
function identity(owner){
  const list=Object.entries(read(path.join(magpie,'plugin-auth.json')))
    .filter(([key,a])=>key.includes('workbuddy-ai')&&a?.uid&&!String(a.uid).startsWith('anonymous_'));
  if(list.length!==1||!list[0][1].accountId)throw Error('无法确认唯一 WorkBuddy 账号');
  const {uid,enterpriseId,accountId}=list[0][1];
  return {tag:hash('workbuddy-ai',String(uid),enterpriseId||'',owner.toLowerCase()),accountId};
}
function settings(owner){
  const c=read(config);
  if(!/^[\w-]+$/.test(c.owner)||owner&&c.owner!==owner)throw Error('工作台账号不匹配');
  const id=identity(c.owner);
  if(id.tag!==c.tag||!['desktop','cloud'].includes(c.device))throw Error('WorkBuddy 账号不匹配');
  return {...c,accountId:id.accountId};
}
function gatewayRow(r,accountId,now,history=false){
  const at=Date.parse(r.t);
  if(r.provider!=='workbuddy-ai'||r.providerAccount!==accountId||!(at>now-(history?30:1)*day&&at<=now))return;
  const model=String(r.model||r.req).split('/').pop();
  if(history?!['hy4.1-flash','hy4flash-free'].includes(model):!['deepseek-v4.1-flash','deepseek-v4.1-flash-sg','kimi-k3.2-flash','hy4.1-flash'].includes(model))return;
  const total=[r.in,r.out,r.cache_read??0].every(v=>Number.isFinite(v)&&v>=0)?r.in+r.out+(r.cache_read||0):0;
  const event={id:r.response_id?hash('response',r.response_id):hash('request',r.rid,r.t,model),
    at,total:total||undefined,failed:r.status!==200};
  event.model=model.replace(/-sg$/,'');
  if(r.status===429){
    event.limited=true;
    event.reset=forecast.resetAt(r.err,at);
  }
  // Share a classification only. Gateway error text may contain private request data.
  if(!total){
    if(r.status===499)event.cause='canceled';
    else if(r.status===502&&/reasoning/i.test(r.err)&&/length|max_tokens/i.test(r.err))event.cause='reasoning-limit';
    if(Number.isFinite(r.ms)&&r.ms>=0)event.ms=r.ms;
  }
  return event;
}
let logCache;
function gateway(accountId,now){
  const file=path.join(magpie,'usage.jsonl');
  const stat=fs.statSync(file);
  const key=hash(accountId,stat.ino,stat.size,stat.mtimeMs);
  if(logCache?.key===key)return logCache;
  const size=Math.min(stat.size,32*1024*1024),buf=Buffer.alloc(size);
  const fd=fs.openSync(file,'r');
  try{fs.readSync(fd,buf,0,size,stat.size-size);}finally{fs.closeSync(fd);}
  const events=[],other=[],history=[];
  let partial=false;
  for(const line of buf.toString().split('\n').slice(size<stat.size?1:0)){
    if(!line)continue;
    try{
      const raw=JSON.parse(line);
      const row=gatewayRow(raw,accountId,now);
      const past=gatewayRow(raw,accountId,now,true);
      if(past)history.push(past);
      if(row)(row.model==='deepseek-v4.1-flash'?events:other).push(row);
    }catch{partial=true;}
  }
  return logCache={key,events,other,history,partial:partial||size<stat.size};
}
function videoCalls(index,device){
  const calls=[];
  for(const row of index.values()){
    const item=row.item;
    const url=cleanUrl(item.url);
    if(!valid(item.id)||(!url&&!item.id.startsWith("fs-"))||!row.calls?.length)continue;
    const run=hash(item.id,row.calls[0].at||row.at);
    for(const [i,c] of row.calls.entries()){
      if(!gatewayModels.includes(c.model))continue;
      const at=c.at||row.at;
      const call={id:hash(run,i,c.model,at),run,at,device,model:c.model,stage:c.stage,ok:c.ok,hasSummary:row.hasSummary,
        complete:row.completeUsage&&row.calls.every(x=>x.model===gatewayModels[0]),
        item:{id:item.id,url:url||"",origin:item.origin,title:item.title,author:item.author,duration:item.duration},chars:row.chars};
      for(const key of ['reason','ms','input','output','total','cached','credits','unit','basis','delta','before','after','creditLimit','tokenLimit']){
        if(c[key]!=null)call[key]=c[key];
      }
      calls.push(call);
    }
  }
  return calls;
}
function snapshot(c,index){
  const now=Date.now();
  const q=quota({},0,read(path.join(magpie,'quotas.json')));
  let log;
  try{log=gateway(c.accountId,now);}catch{log={events:[],partial:true};}
  const inboxEntries=c.device==='desktop'?[...index.values()]
    .filter(r=>r.hasText&&(r.item.origin==='feishu'||r.item.fromInbox))
    .map(({item,at,hasSummary})=>({id:item.id,title:item.title,author:item.author,origin:item.origin,at,hasSummary})):[];
  const poolAlerts=c.device==='cloud'?require('./pool-notify').pending(readOptional(path.join(root,'task-pools.json')),c.owner):[];
  return {poolAlerts,inboxEntries,inbox:inbox.snapshot(c,index),version:1,tag:c.tag,device:c.device,at:now,asOf:q.asOf,credits:q.credits,limit:q.tokens?.limit,
    calls:videoCalls(index,c.device),events:log.events,other:log.other,partial:log.partial};
}
function checkPeer(c,other){
  if(other?.version!==1||other.tag!==c.tag||other.device!==(c.device==='cloud'?'desktop':'cloud')||
     !Number.isFinite(other.at)||!Array.isArray(other.events)||!Array.isArray(other.calls))throw Error('账本身份或格式不匹配');
  return other;
}
function merge(snapshots,now=Date.now()){
  const calls=new Map(),events=new Map();
  const sorted=[...snapshots].sort((a,b)=>a.at-b.at);
  for(const s of sorted){
    for(const r of s.calls){
      if(!calls.has(r.id)||r.ok!=null)calls.set(r.id,r);
    }
    for(const e of s.events){
      if(!(e.at>now-day&&e.at<=now))continue;
      const old=events.get(e.id);
      if(!old||e.total!=null||old.total==null&&!old.cause)events.set(e.id,{...e,device:s.device});
    }
  }
  const rows=[...events.values()];
  const missing=rows.filter(e=>e.total==null).sort((a,b)=>b.at-a.at);
  const unmetered=missing.slice(0,20).map(({at,device,failed,cause,ms})=>({at,device,failed,cause,ms}));
  const fresh=sorted.filter(s=>s.asOf&&now-s.asOf<1800000&&s.asOf<=now).sort((a,b)=>b.asOf-a.asOf);
  const latest=fresh.find(s=>s.credits);
  const limit=fresh[0]?.limit;
  const spent=rows.reduce((n,r)=>n+(r.total||0),0);
  const synced=sorted.length===2&&now-sorted[0].at<300000;
  const partial=sorted.some(s=>s.partial);
  return {calls:[...calls.values()],credits:latest?.credits,asOf:latest?.asOf,
    tokens:limit?{limit,remaining:Math.max(0,limit-spent)}:undefined,
    ledger:{synced,partial,syncedAt:sorted.length===2?sorted[0].at:undefined,spent,
      requests:rows.length,missing:missing.length,failed:rows.filter(e=>e.failed).length,
      failedUnmetered:missing.filter(e=>e.failed).length,unmetered}};
}
// Magpie omits an expired DeepSeek window until the first successful request.
// Only bootstrap from an explicit, elapsed provider reset and complete paired logs.
function distillBalance(snapshots,now=Date.now()){
  const q=merge(snapshots,now);
  const events=snapshots.flatMap(s=>s.events).filter(e=>e.at>now-day&&e.at<=now);
  const reset=Math.max(...events.map(e=>e.reset||0));
  if(reset>now)return null;
  if(!q.tokens&&q.ledger.synced&&!q.ledger.partial&&reset>now-day&&
      snapshots.every(s=>s.at>=reset)&&!events.some(e=>e.at>=reset)){
    const limit=50000000; // WorkBuddy AI plugin FREE_WINDOW_AI, estimate only
    q.tokens={limit,remaining:Math.max(0,limit-q.ledger.spent),estimated:true};
  }
  return q;
}
const budgetPeer=path.join(root,'distill-budget-peer.json');
function modelWindows(snapshots,windows=[],now=Date.now()){
  const unique=new Map();
  for(const s of snapshots)for(const e of [...s.events,...(s.other||[])])unique.set(e.id,e);
  return [['deepseek-v4.1-flash',24,50000000],['hy4.1-flash',24,null],['kimi-k3.2-flash',5,25000000]].map(([name,hours,estimate])=>{
    const events=[...unique.values()].filter(e=>(e.model||'deepseek-v4.1-flash')===name&&e.at>now-hours*3600000&&e.at<=now);
    const limitEvent=events.filter(e=>e.limited).sort((a,b)=>b.at-a.at)[0];
    const success=events.filter(e=>!e.failed);
    const window=windows.find(w=>w.name===name+' tokens (est.)'&&Date.parse(w.resetsAt)>now);
    const blocked=windows.find(w=>w.name===name+' tokens'&&Date.parse(w.resetsAt)>now);
    const limit=window?.limit>0?window.limit:estimate;
    const spent=events.reduce((n,e)=>n+(e.total||0),0);
    const used=Math.max(spent,Number(window?.amount)||0);
    const remaining=limit?Math.max(0,limit-used):null;
    const headroom=limit?Math.max(0,remaining-Math.ceil(limit/2)):null;
    const mean=success.length?Math.ceil(spent/success.length):null;
    const until=Math.max(Date.parse(blocked?.resetsAt)||0,limitEvent?.reset||0,limitEvent?limitEvent.at+60000:0);
    return {model:'workbuddy-ai/'+name,hours,limit,used,remaining,headroom,mean,
      calls:events.length,ok:success.length,missing:success.filter(e=>!e.total).length,
      availableCalls:headroom!==null&&mean?Math.floor(headroom/mean):null,
      last429:limitEvent?.at,until:until>now?until:null,resetsAt:window?.resetsAt};
  });
}
function trends(owner,cli){
  const c=settings(owner);
  let local,peer;
  try{local=gateway(c.accountId,Date.now());}catch{local={partial:true};}
  if(c.device==='cloud'){
    try{peer=checkPeer(c,read(budgetPeer));}catch{}
  }else{
    peer={desktop:forecast.desktop(os.homedir()),at:Date.now(),partial:true};
  }
  return forecast.report(local,peer,cli);
}
function distillView(owner,index){
  const c=settings(owner),local=snapshot(c,index);
  const peers=[budgetPeer,peerFile].flatMap(file=>{
    try{return [checkPeer(c,read(file))];}catch{return [];}
  }).sort((a,b)=>b.at-a.at);
  const pair=peers.length?[local,peers[0]]:[local];
  const q=merge(pair);
  if(!q||!local.credits||!(local.asOf>Date.now()-300000))return null;
  const caches=Object.values(read(path.join(magpie,'quotas.json'))).filter(x=>x.quota?.provider==='workbuddy-ai');
  const total=caches[0]?.quota.windows?.find(w=>w.name==='Total credits'&&w.unit==='credits');
  if(caches.length!==1||!Number.isFinite(total?.amount)||total.amount<0||total.limit!==local.credits.limit)return null;
  const models=modelWindows(pair,caches[0].quota.windows);
  return {...q,models,asOf:local.asOf,credits:{...local.credits,remaining:total.limit-total.amount,resetsAt:total.resetsAt}};
}
function view(owner,index){
  try{
    const c=settings(owner);
    const local=snapshot(c,index);
    let peer;
    try{peer=checkPeer(c,read(peerFile));}catch{}
    return merge(peer?[local,peer]:[local]);
  }catch{return null;}
}

// Only this fixed, non-interactive command is available. SSH uses the user's existing host keys.
const max=32*1024*1024;
function exchange(local,budgetOnly=false){
  return new Promise((resolve,reject)=>{
    const child=execFile('ssh',['-o','BatchMode=yes','-o','StrictHostKeyChecking=yes','-o','ConnectTimeout=6',
      'ubuntu@110.42.226.78',budgetOnly?'cd repo-board && node video-ledger.js receive-budget':'cd repo-board && node video-ledger.js receive'],
      {encoding:'buffer',timeout:20000,maxBuffer:max},(err,out)=>{
        if(err)return reject(Error('远端账本暂不可用'));
        try{resolve(JSON.parse(gunzipSync(out,{maxOutputLength:max})));}catch(e){reject(e);}
      });
    child.stdin.on('error',reject);
    child.stdin.end(gzipSync(JSON.stringify(local)));
  });
}
async function sync(){
  const c=settings();
  if(c.device!=='desktop')throw Error('只允许从本机发起同步');
  const local=snapshot(c,createHistory(root).index(c.owner));
  const peer=checkPeer(c,await exchange(local));
  settings(c.owner);
  save(peerFile,peer);
  if(inbox.receive(c,peer))schedule(6000);
  await require('./pool-notify').notify(root,peer,readOptional,save).catch(()=>console.warn('任务池提醒发送失败，稍后重试'));
  return merge([local,peer]);
}
let pending,timer;
function schedule(delay=2000){
  if(process.platform!=='darwin'||!fs.existsSync(config))return;
  clearTimeout(timer);
  timer=setTimeout(()=>{
    if(pending){schedule(5000);return;}
    pending=sync().catch(()=>console.warn('视频账本同步失败，保留上次快照')).finally(()=>{pending=null;});
  },delay);
  timer.unref();
}
function start(){
  if(process.platform!=='darwin'||!fs.existsSync(config))return;
  schedule();
  // The worker atomically renames its status file at each stage. Keep the
  // two-minute heartbeat as a fallback for missed filesystem notifications.
  if(fs.existsSync(inbox.folder)){
    const watcher=fs.watch(inbox.folder,(_event,file)=>{
      if(file==='status.json')schedule(900);
    });
    watcher.on('error',()=>watcher.close());
    watcher.unref();
  }
  setInterval(()=>schedule(),120000).unref();
}
async function main(){
  const [, ,action,device]=process.argv;
  if(action==='setup'&&['desktop','cloud'].includes(device)){
    const owners=fs.readdirSync(path.join(root,'video-history')).filter(n=>/^[\w-]+$/.test(n));
    if(owners.length!==1)throw Error('需唯一工作台账号');
    const owner=owners[0],{tag}=identity(owner);
    fs.writeFileSync(config,JSON.stringify({device,owner,tag}),{mode:0o600,flag:'wx'});
    return;
  }
  if(action==='sync-budget'){
    const c=settings();
    if(c.device!=='desktop')throw Error('只允许从本机发起同步');
    const log=gateway(c.accountId,Date.now());
    if(log.partial)throw Error('用量不完整');
    let desktop,cli=[];
    try{
      desktop=forecast.desktop(os.homedir());
      cli=forecast.cliEvents(readOptional(path.join(root,'model-routes.private.json')));
    }catch{desktop={partial:true,files:0,rows:[]};}
    const result=await exchange({version:1,tag:c.tag,device:c.device,at:Date.now(),calls:[],
      events:log.events,other:log.other,partial:false,history:log.history,desktop,cli},true);
    if(!result.ok)throw Error('账本未同步');
    return;
  }
  if(action==='receive-budget'){
    process.env.DBSTORE_QUIET='1';
    require('./dbstore').attach(root);
    const c=settings();
    if(c.device!=='cloud')throw Error('接收端不匹配');
    const peer=checkPeer(c,JSON.parse(gunzipSync(fs.readFileSync(0),{maxOutputLength:max})));
    save(budgetPeer,peer);
    process.stdout.write(gzipSync(JSON.stringify({ok:true})));
    return;
  }
  if(action==='receive'||action==='sync'){
    // 有云端数据库连接时走统一库（Mac 的 SSH receive 不再只写云端磁盘，避免与 dbstore 进程各看一份）
    try{process.env.DBSTORE_QUIET='1';require('./dbstore').attach(root);}catch{}
  }
  if(action==='receive'){
    const c=settings();
    if(c.device!=='cloud')throw Error('接收端不匹配');
    const peer=checkPeer(c,JSON.parse(gunzipSync(fs.readFileSync(0),{maxOutputLength:max})));
    const own=snapshot(c,createHistory(root).index(c.owner));
    save(peerFile,peer);
    process.stdout.write(gzipSync(JSON.stringify(own)));
  }else if(action==='sync'){
    const data=await sync();
    console.log(data.ledger,'video calls',data.calls.length);
  }
}
if(require.main===module)main().catch(()=>{console.error('无法初始化或同步视频账本');process.exitCode=1;});
function inboxStatus(owner,check){
  const c=settings(owner);
  let peer;
  try{peer=checkPeer(c,read(peerFile));}catch{}
  return inbox.handle(c,peer,check,c.device==='desktop'?createHistory(root).index(owner):undefined);
}
function inboxEntries(owner){
  try{
    const c=settings(owner);
    return c.device==='cloud'?checkPeer(c,read(peerFile)).inboxEntries?.filter(r=>valid(r.id)&&Number.isFinite(r.at))||[]:[];
  }catch{return [];}
}
module.exports={trends,modelWindows,distillView,distillBalance,settings,inboxEntries,inboxStatus,view,schedule,start,merge,checkPeer,videoCalls,gatewayRow};
