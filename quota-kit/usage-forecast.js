'use strict';
const fs=require('node:fs');
const path=require('node:path');
const {createHash}=require('node:crypto');
const hour=3600000,day=24*hour;
const flash='person-deepseek-v4-1-flash-261017';
const hash=s=>createHash('sha256').update(s).digest('hex');

function resetAt(message,at){
  const s=String(message||'');
  const m=/(?:reset at|将在)\s*(\d{4}-\d\d-\d\d)[ T](\d\d:\d\d:\d\d)\s*\(?UTC([+-])(\d{1,2})(?::(\d\d))?/i.exec(s);
  const retry=/retry-after\s*[:=]\s*(\d+)\b/i.exec(s);
  const t=m?Date.parse(m[1]+'T'+m[2]+m[3]+m[4].padStart(2,'0')+':'+(m[5]||'00')):retry?at+Number(retry[1])*1000:0;
  return t>at&&t<=at+30*day?t:undefined;
}
function limited(s){
  return /\b429\b|rate[_ -]?limit|too many requests|请求过于频繁|已限流|额度已用完/i.test(String(s||''));
}
function miraEvent(r){
  if(r.model!==flash||!r.taskId||!Number.isSafeInteger(r.updatedAt))return;
  const limit=limited(r.error);
  if(!limit&&r.phase!=='done')return;
  return {id:hash('mira:'+r.taskId),at:r.updatedAt,failed:!!(r.error||r.incomplete||!r.text),
    limited:limit,reset:limit?resetAt(r.error,r.updatedAt):undefined};
}
// Read only completed task metadata. Never send or persist session text or raw errors.
// A completed CLI response can exist without an im_task_finished event.
// Session timestamps are coverage evidence only, never a billable request count.
function sessionEvidence(home,now){
  const base=path.join(home,'Library','Application Support','doubao_cli','agent_mode');
  const users=fs.readdirSync(base,{withFileTypes:true}).filter(e=>e.isDirectory()&&/^\d+$/.test(e.name));
  if(users.length!==1)return;
  const dir=path.join(base,users[0].name,'workspace','.sessions');
  let recent=0,latest=0;
  for(const entry of fs.readdirSync(dir,{withFileTypes:true})){
    if(!entry.isDirectory())continue;
    const agents=path.join(dir,entry.name,'agents');
    if(!fs.existsSync(agents))continue;
    let at=0;
    for(const a of fs.readdirSync(agents,{withFileTypes:true})){
      if(!a.isDirectory()||!a.name.startsWith('m_'))continue;
      const meta=fs.statSync(path.join(agents,a.name,'system','trajectory.jsonl'),{throwIfNoEntry:false});
      if(meta?.size&&meta.mtimeMs<=now)at=Math.max(at,meta.mtimeMs);
    }
    if(at>now-day)recent++;
    latest=Math.max(latest,at);
  }
  return {recent,latest:Math.floor(latest)};
}
function verifiedReceipt(home,now){
  const file=path.join(home,'.repo-board','doubao-receipt.json');
  const {at,before,after,listed,free}=JSON.parse(fs.readFileSync(file,'utf8'));
  if(![at,before,after,listed].every(n=>Number.isFinite(n)&&n>=0)||at>now||at<now-30*day||typeof free!=='boolean')return;
  return {at,before,after,listed,free};
}
function desktop(home,now=Date.now()){
  const dir=path.join(home,'.mirasim','sessions','acp-doubao');
  const rows=new Map();
  let partial=false,files=0;
  if(fs.existsSync(dir))for(const f of fs.readdirSync(dir,{withFileTypes:true,recursive:true})){
    if(!f.isFile()||!f.name.endsWith('.jsonl'))continue;
    files++;
    try{
      const file=path.join(f.parentPath,f.name);
      if(fs.statSync(file).mtimeMs<now-30*day)continue;
      for(const line of fs.readFileSync(file,'utf8').split('\n')){
        if(!line)continue;
        try{
          const e=miraEvent(JSON.parse(line));
          if(e&&e.at>now-30*day&&e.at<=now&&(!rows.has(e.id)||rows.get(e.id).at<e.at))rows.set(e.id,e);
        }catch{partial=true;}
      }
    }catch{partial=true;}
  }
  const direct=[];
  const file=path.join(home,'.repo-board','doubao-tasks.jsonl');
  if(fs.existsSync(file))for(const line of fs.readFileSync(file,'utf8').split('\n')){
    if(!line)continue;
    try{
      const {id,at,failed,limited,reset}=JSON.parse(line);
      if(id&&Number.isSafeInteger(at)&&at>now-30*day&&at<=now)direct.push({
        id:hash('direct:'+id),at,failed:!!failed,limited:!!limited,reset:Number.isSafeInteger(reset)?reset:undefined});
    }catch{partial=true;}
  }
  let native;
  try{native=require('./doubao-native').scan(home,now,resetAt);}
  catch{native={partial:true,rows:[]};}
  let receipt,sessions;
  try{receipt=verifiedReceipt(home,now);}catch{}
  try{sessions=sessionEvidence(home,now);}catch{}
  return {files,partial,rows:[...rows.values()],direct,native,receipt,sessions};
}
function cliEvents(state){
  return ['gpm','vt'].flatMap(app=>(state?.[app]?.log||[]).flatMap((r,i)=>
    r.kind==='doubao'?[{at:r.at,id:hash(app+':'+r.at+':'+i),failed:r.status!==200,
      limited:r.status===429,total:r.total,reset:r.reset}]:[]));
}
function median(a){
  if(!a.length)return null;
  const s=[...a].sort((a,b)=>a-b);
  return Math.floor((s[(s.length-1)>>1]+s[s.length>>1])/2);
}
// Advisory only. A 429 may be throttling, not depletion. Collapse consecutive
// refusals and use the next success only as an upper bound on recovery time.
function forecast(rows,tokens,now=Date.now()){
  const events=[...new Map(rows.filter(e=>e.at<=now&&e.at>now-30*day).map(e=>[e.id,e])).values()].sort((a,b)=>a.at-b.at);
  const episodes=[],spans=[],success=[];
  let active,last,origin;
  for(const e of events){
    if(e.limited){
      last=e;
      if(!active){
        active={at:e.at,reset:e.reset};
        episodes.push(active);
        const hours=Math.round((e.reset-origin)/hour);
        if(hours>=1&&hours<=24&&Math.abs(e.reset-origin-hours*hour)<2000)spans.push(hours);
      }else if(e.reset)active.reset=e.reset;
    }else if(!e.failed){
      if(active){active.recovered=e.at;active=null;origin=e.at;}
      if(!origin||e.at-success.at(-1)?.at>day)origin=e.at;
      success.push(e);
    }
  }
  const hours=median(spans)||24;
  const span=hours*hour;
  const weight=e=>tokens?(e.total||0):1;
  const amount=arr=>arr.reduce((n,e)=>n+weight(e),0);
  let pace;
  const samples=episodes.flatMap(ep=>{
    const prev=success.filter(e=>e.at>ep.at-span&&e.at<=ep.at);
    if(!prev.length||tokens&&prev.some(e=>!e.total))return [];
    const duration=ep.at-prev[0].at;
    if(tokens&&duration>=60000&&prev.length>=5)pace=amount(prev)/(duration/60000);
    return [amount(prev)];
  });
  let peak=0,sum=0,left=0;
  for(const e of success){
    sum+=weight(e);
    while(success[left].at<=e.at-span)sum-=weight(success[left++]);
    peak=Math.max(peak,sum);
  }
  const current=success.filter(e=>e.at>now-span);
  const used=amount(current),missing=tokens&&current.some(e=>!e.total);
  const reference=median(samples)??(peak||null);
  const delays=episodes.map(e=>(e.reset||e.recovered)-e.at).filter(t=>t>0&&t<=day);
  const delay=median(delays);
  const predicted=active?.reset||(active&&delay?active.at+delay:null);
  const blocked=!!active&&(!predicted||predicted>now);
  const remaining=reference&&!missing&&!blocked?Math.max(0,reference-used):null;
  const safe=remaining===null?null:Math.max(0,Math.floor(reference/2)-used);
  return {hours,used,missing,peak,reference,remaining,
    heavyMinutes:pace&&safe!==null?Math.floor(safe/pace):null,
    safe,
    samples:samples.length,episodes:episodes.length,attempts:events.length,success:success.length,
    latest:events.at(-1)?.at,last429:last?.at,reset:episodes.at(-1)?.reset,
    recovered:episodes.at(-1)?.recovered,unconfirmed:!!active,
    expected:predicted>now?predicted:null,explicit:!!active?.reset,
    nextRelease:current.length?current[0].at+span:null};
}
function report(local,peer,cli,now=Date.now()){
  const synced=!!peer?.desktop&&peer.at<=now&&now-peer.at<300000;
  const history=[...(local.history||[]),...(peer?.history||[])];
  const project=(rows,tokens,incomplete=false)=>{
    const row=forecast(rows,tokens,now);
    if(!synced||incomplete)Object.assign(row,{remaining:null,safe:null,heavyMinutes:null,expected:null,partial:true});
    return row;
  };
  const native=peer?.desktop?.native;
  const nativeUsage=project(native?.rows||[],false,!native||native.partial);
  // Multiple models may share a log. A success on B cannot clear A's refusal.
  const refused=(native?.rows||[]).filter(e=>e.limited).sort((a,b)=>b.at-a.at);
  return {receipt:peer?.desktop?.receipt,sessions:peer?.desktop?.sessions,native:{...nativeUsage,episodes:refused.length,cancelled:native?.cancelled,
      remaining:null,safe:null,reference:null,samples:0,unconfirmed:false,
      expected:null,recovered:null,reset:refused[0]?.reset},
    synced,at:peer?.at,files:peer?.desktop?.files,
    hy:project(history.filter(e=>e.model==='hy4.1-flash'),true,local.partial||peer?.partial),
    legacy:forecast(history.filter(e=>e.model==='hy4flash-free'),true,now).last429,
    mira:project(peer?.desktop?.rows||[],false,peer?.desktop?.partial||!peer?.desktop?.files),
    cli:project([...cli,...(peer?.cli||[]),...(peer?.desktop?.direct||[])],false,peer?.desktop?.partial)};
}
module.exports={forecast,desktop,report,resetAt,limited,miraEvent,cliEvents};
