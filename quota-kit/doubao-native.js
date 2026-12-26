'use strict';
// Observe native task outcomes, independent of the caller's PATH and shell.
// Never retain output, prompts, raw identifiers or unstructured error messages.
const fs=require('node:fs');
const path=require('node:path');
const {createHash,randomUUID}=require('node:crypto');
const day=86400000;
const prefix=/^\[\d+:\d+:(\d{4})\/(\d{6})\.(\d+):[^\]]+\] \[JS worker=[^\]]+\] \[\w+\] \[cli-chat\] /;
function event(line,date,resetAt){
  if(!line.includes('[cli-chat] {')||!line.includes('"eventName":"im_'))return;
  const m=prefix.exec(line);
  if(!m||date.slice(4)!==m[1])return;
  const raw=JSON.parse(line.slice(m[0].length));
  const {eventName:name,meta:r}=raw;
  if(!r||!['im_stream_response','im_task_finished','im_stream_closed','im_task_failed','im_stream_error'].includes(name))return;
  const refusal=[r.status,r.status_code,r.http_status,r.code,r.error_code].some(v=>String(v)==='429')||
    /\bHTTP\s*429\b|rate[_ -]?limit|请求过于频繁|已限流/i.test(r.error_message||r.error||'');
  if(!refusal&&!['im_task_finished','im_task_failed'].includes(name))return;
  const key=r.turn_id||r.session_id;
  if(!key)return;
  const at=new Date(+date.slice(0,4),+date.slice(4,6)-1,+date.slice(6),+m[2].slice(0,2),
    +m[2].slice(2,4),+m[2].slice(4),+m[3].padEnd(3,'0').slice(0,3)).getTime();
  const id=createHash('sha256').update('doubao-native:'+key).digest('hex');
  const retry=Number(r.retry_after??r.headers?.['retry-after']);
  const reset=refusal?resetAt(retry>0?'Retry-After: '+retry:r.error_message||r.error,at):undefined;
  return {id,at,failed:refusal||name==='im_task_failed'||!!r.has_error||!!r.aborted,
    cancelled:!!r.aborted,limited:refusal,reset};
}
function scan(home,now,resetAt){
  const dir=path.join(home,'Library','Application Support','doubao_cli','logs','native');
  const file=path.join(home,'.repo-board','doubao-native-v1.json');
  const rows=new Map(),files={};
  let partial=false,old={};
  try{old=JSON.parse(fs.readFileSync(file,'utf8'));}catch(e){if(e.code!=='ENOENT')partial=true;}
  function add(r){
    if(!r||!(r.at>now-30*day&&r.at<=now))return;
    const prev=rows.get(r.id);
    if(!prev||(!prev.limited&&r.at>=prev.at)||r.limited&&!prev.limited)rows.set(r.id,r);
    else if(r.limited&&r.reset&&!prev.reset)prev.reset=r.reset;
  }
  for(const r of old.rows||[])add(r);
  for(const entry of fs.readdirSync(dir,{withFileTypes:true})){
    const date=/^doubao-(\d{8})\.log$/.exec(entry.name)?.[1];
    if(!date||!entry.isFile())continue;
    try{
      const p=path.join(dir,entry.name),stat=fs.statSync(p);
      if(stat.mtimeMs<now-30*day)continue;
      const key=[stat.ino,stat.size,stat.mtimeMs].join(':');
      if(old.files?.[date]!==key){
        const data=fs.readFileSync(p,'utf8');
        for(const line of data.split('\n'))add(event(line,date,resetAt));
        if(data&&!data.endsWith('\n'))continue;
      }
      files[date]=key;
    }catch{partial=true;}
  }
  const saved=[...rows.values()];
  const tmp=file+'.'+randomUUID();
  fs.writeFileSync(tmp,JSON.stringify({files,rows:saved}),{mode:0o600,flag:'wx'});
  fs.renameSync(tmp,file);
  return {partial:partial||!Object.keys(files).length,rows:saved.filter(r=>!r.cancelled||r.limited),
    cancelled:saved.filter(r=>r.cancelled&&!r.limited).length};
}
module.exports={event,scan};
