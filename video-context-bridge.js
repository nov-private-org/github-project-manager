'use strict';
// Internal-only bridge. The only source of new media content is a committed
// video-history receipt belonging to the current verified GPM owner.
const fs=require('node:fs'),path=require('node:path'),{createHash}=require('node:crypto');
const {cleanUrl}=require('./video'),{isPublic}=require('./idea-library');
const {valid}=require('./video-history'),{isComplete,mediaEvidence}=require('./video-record');
const {idOf}=require('./idea-relay');
function sourceSignature(db){
  try{
    const rows=db.prepare('SELECT id,chat,uid,start,cursor FROM source').all();
    const s=rows[0];
    if(rows.length!==1||Number(s.id)!==1||!/^oc_.+/.test(s.chat)||!/^ou_.+/.test(s.uid)||
      !Number.isFinite(Number(s.start))||Number(s.start)<=0||!Number.isFinite(Number(s.cursor))||Number(s.cursor)<Number(s.start))return '';
    // Identifiers never leave the in-process source verifier or enter context.
    return createHash('sha256').update(JSON.stringify([s.chat,s.uid,Number(s.start)])).digest('hex');
  }catch{return '';}
}
function safeOriginal(value){
  try{
    const u=new URL(String(value));
    // cleanUrl intentionally drops many query parameters for playback.
    // Here it must not collapse an explicit Bilibili content/part selection.
    if(['bilibili.com','www.bilibili.com','m.bilibili.com','b23.tv'].includes(u.hostname)){
      const parts=u.searchParams.getAll('p');
      if(u.searchParams.has('cid')||parts.length>1||
        parts.some(p=>!/^[1-9]\d{0,3}$/.test(p))||u.hostname==='b23.tv'&&parts.length)return false;
    }
    return true;
  }catch{return false;}
}
function directId(url){
  const u=new URL(url);
  const bv=u.hostname==='www.bilibili.com'&&u.pathname.match(/^\/video\/(BV[A-Za-z0-9]{10})$/);
  if(bv)return bv[1]+(u.searchParams.get('p')?'-p'+u.searchParams.get('p'):'');
  const dy=u.hostname==='www.douyin.com'&&u.pathname.match(/^\/video\/(\d{6,24})$/);
  return dy?dy[1]:null;
}
function strictEvidence(v){
  const evidence=require('./core-api/stream-input').checkedVideoEvidence(v);
  return evidence.transcript_available&&evidence.summary_available;
}
function sameWork(request,resolved,mapped){
  if(request===resolved)return true;
  if(!mapped)return false;
  const a=new URL(request),b=new URL(resolved);
  // Only a trusted relay can prove the short-link resolution. The platform
  // must still match, and a direct BV part may never become a different part.
  if(a.hostname==='b23.tv')return b.hostname==='www.bilibili.com';
  if(a.hostname==='v.douyin.com')return b.hostname==='www.douyin.com';
  return a.hostname==='www.bilibili.com'&&b.hostname===a.hostname&&a.pathname===b.pathname&&
    (a.searchParams.get('p')||'1')===(b.searchParams.get('p')||'1');
}
function create({history,readRelay,activeBinding,configuredFile}){
  async function binding(file){
    try{
      const expected=typeof configuredFile==='function'?configuredFile():configuredFile;
      if(typeof file!=='string'||!path.isAbsolute(file)||path.resolve(file)!==path.resolve(expected)||
        fs.realpathSync(file)!==fs.realpathSync(expected))return null;
      const b=await activeBinding();
      if(b?.device!=='cloud'||!b.tag||!b.owner||b.owner!==b.activeOwner||
        !/^[\w-]+$/.test(b.owner)||b.inboxDbPath&&path.resolve(b.inboxDbPath)!==path.resolve(file))return null;
      return {owner:b.owner,tag:b.tag};
    }catch{return null;}
  }
  return async function resolve({file,source,urls}){
    const distinct=[...new Set(urls||[])],output=new Map();
    if(!/^[0-9a-f]{64}$/.test(source||'')||!distinct.length)return output;
    const before=await binding(file);
    if(!before)return output;
    let state={};
    try{state=await readRelay(before.owner)||{};}catch{/* no short-link guess on read failure */}
    const verified=new Map();
    for(const original of distinct){
      const url=cleanUrl(original);
      if(!safeOriginal(original)||!isPublic(url))continue;
      if(!verified.has(url)){
        const row=state[idOf(url)];
        const mapped=row?.url===url&&valid(row.videoId)?row.videoId:null;
        const candidates=[...new Set([mapped,directId(url)].filter(Boolean))];
        let evidence=null;
        for(const id of candidates){
          try{
            const record=await history.committed(before.owner,id);
            if(!record||record.item?.id!==id||!isComplete(record)||
              !(record.item.origin==='feishu'||record.item.fromInbox===true))continue;
            const resolved=cleanUrl(record.item.url);
            if(!isPublic(resolved)||directId(resolved)!==id||!sameWork(url,resolved,id===mapped))continue;
            const m=mediaEvidence({text:record.text,summary:record.summary,title:record.item.title});
            const entry={...m,url,title:String(record.item.title||''),method:String(record.method||'').slice(0,40),evidence_source:'gpm-history',evidence_video_id:id};
            if(!strictEvidence(entry))continue;
            evidence={...entry,title:entry.title.slice(0,140)};break;
          }catch{/* absent/pending/other owner/unreadable: keep unresolved */}
        }
        verified.set(url,evidence);
      }
      const entry=verified.get(url);
      if(entry)output.set(original,{...entry,url:original});
    }
    // A logout/owner or account change during read-back invalidates the batch.
    const after=await binding(file);
    return after?.owner===before.owner&&after?.tag===before.tag?output:new Map();
  };
}
module.exports={create,sourceSignature,strictEvidence,directId,sameWork};
