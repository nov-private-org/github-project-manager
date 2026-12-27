// Read an owner-bound snapshot. Never send queue payloads, credentials or transcripts.
const fs=require('node:fs'),path=require('node:path');
const {cleanUrl}=require('./video');
const {createHash}=require('node:crypto');
const {mediaEvidence}=require('./video-record');
function library(folder){
  const file=path.join(folder,'inbox.sqlite3');
  if(!fs.existsSync(file))return [];
  const {DatabaseSync}=require('node:sqlite');
  const db=new DatabaseSync(file,{readOnly:true});
  try{
    db.exec('PRAGMA busy_timeout=2000;BEGIN');
    const extra=path.join(folder,'outcomes.json');
    const results=fs.existsSync(extra)?JSON.parse(fs.readFileSync(extra,'utf8')):{};
    const media=db.prepare('SELECT detail FROM media WHERE url=?');
    const notes=db.prepare('SELECT id,title,lesson,created,markdown,urls FROM digests ORDER BY id DESC').all();
    return notes.map(r=>{
      const key=createHash('sha256').update(JSON.stringify([r.id,r.created,r.title])).digest('hex');
      const videos=[];
      for(const original of JSON.parse(r.urls)){
        const m=JSON.parse(media.get(original)?.detail||'{}');
        const url=cleanUrl(m.source)||cleanUrl(original);
        if(url&&!videos.some(v=>v.url===url)){const e=mediaEvidence(m);videos.push({url,original:isPublic(original)?original:undefined,title:m.title?.slice(0,140),method:m.method,summary:e.summary.slice(0,1000),transcript_available:e.transcript_available,summary_available:e.summary_available});}
      }
      const result=results[key]||{};
      const route=['已有项目','自媒体','新产品','先验证'].find(v=>r.markdown.includes(v));
      return {id:r.id,key,title:r.title,at:r.created*1000,lesson:r.lesson,detail:r.markdown.slice(0,8000),
        videos,route,outcomes:result.outcomes||[],research:result.research};
    });
  }finally{db.close();}
}
module.exports={library};

// Export only unresolved public video links. The full chat and the message IDs stay on Mac.
function readPending(file,{requireSource=false,now=Date.now()}={}){
  if(!fs.existsSync(file))return {state:'missing',urls:[],alreadyMedia:0};
  let db;
  try{
    db=new (require('node:sqlite').DatabaseSync)(file,{readOnly:true});
    db.exec('PRAGMA busy_timeout=2000; BEGIN');
    if(requireSource){
      // competitor-flow/scripts/feishu_inbox.py binds one immutable chat + user;
      // its sync collects only this verified user's messages in that chat.
      // Check the binding's shape, not the identifiers themselves.
      const source=db.prepare(`SELECT count(*) AS total,
        coalesce(sum(CASE WHEN id=1 AND substr(chat,1,3)='oc_' AND length(chat)>3
          AND substr(uid,1,3)='ou_' AND length(uid)>3 AND start>0 AND cursor>=start
          THEN 1 ELSE 0 END),0) AS valid FROM source`).get();
      if(source.total!==1||source.valid!==1)return {state:'blocked',urls:[],resolved:[],alreadyMedia:0};
    }
    // Read only links from the pending inbox, never message text or other metadata.
    const due=db.prepare('PRAGMA table_info(queue)').all().some(r=>r.name==='retry_at')
      ?'AND coalesce(q.retry_at,0)<=?':'';
    const query=db.prepare(`SELECT DISTINCT l.value AS url FROM queue q,
      json_each(CASE WHEN json_valid(q.payload) THEN q.payload ELSE '{}' END,'$.links') l
      WHERE q.digest IS NULL AND l.type='text' ${due} ORDER BY q.created`);
    const rows=due?query.all(Math.floor(now/1000)):query.all();
    const hasMedia=!!db.prepare("SELECT 1 FROM sqlite_schema WHERE type='table' AND name='media'").get();
    const media=hasMedia?db.prepare('SELECT detail FROM media WHERE url=?'):null;
    const urls=new Set(),resolved=new Set(),byUrl=new Map();
    for(const {url:raw} of rows){
      const url=cleanUrl(raw);
      if(!isPublic(url))continue;
      const keys=byUrl.get(url)||new Set([url]);keys.add(raw);byUrl.set(url,keys);
    }
    for(const [url,keys] of byUrl){
      let complete=false;
      for(const key of keys){
        try {
          const detail=JSON.parse(media?.get(key)?.detail||'{}');
          const e=mediaEvidence(detail);
          if(e.transcript_available&&e.summary_available)complete=true;
        } catch {}
      }
      // Both stored by the upstream worker: do not duplicate its inference.
      // This is NOT a claim that GPM has finished or archived the material.
      if(complete)resolved.add(url);
      else urls.add(url);
    }
    return {state:'ready',urls:[...urls],resolved:[...resolved],alreadyMedia:resolved.size};
  } catch {
    return {state:requireSource?'blocked':'unavailable',urls:[],resolved:[],alreadyMedia:0};
  } finally {db?.close();}
}
function unfinished(folder){
  return readPending(path.join(folder,'inbox.sqlite3')).urls;
}
// Caller MUST supply the validated owner-bound server configuration (not a request body).
// Reuse the existing immutable Feishu source binding, on the exact inode/path of
// GPM's configured inbox. A missing source cannot be inferred from a queue or a
// peer. Keep already-authenticated peer URLs available when local scan blocks.
function mergeCloudUnfinished(status={},file,binding,activeOwner){
  if(binding?.device!=='cloud'||!binding?.tag||!activeOwner||binding.owner!==activeOwner)
    return {...status,unfinished:[],localScan:{state:'blocked',reason:'云端账号绑定未确认'}};
  const peer=[...new Set((Array.isArray(status.unfinished)?status.unfinished:[]).map(cleanUrl).filter(isPublic))];
  let bound=false;
  try{
    const configured=process.env.GPM_INBOX_DB||'/home/ubuntu/.local/share/competitor-flow/inbox/inbox.sqlite3';
    bound=typeof file==='string'&&path.isAbsolute(file)&&path.resolve(file)===path.resolve(configured)
      &&fs.realpathSync(file)===fs.realpathSync(configured)
      &&(!binding.inboxDbPath||path.resolve(binding.inboxDbPath)===path.resolve(file));
  }catch{}
  if(!bound)return {...status,unfinished:peer,localScan:{state:'blocked',reason:'未确认收件箱独占归属'}};
  const result=readPending(file,{requireSource:true});
  if(result.state!=='ready')return {...status,unfinished:peer,
    localScan:{state:'blocked',reason:'未确认唯一飞书群及账号来源'}};
  return {...status,unfinished:[...new Set([...result.urls,...peer.filter(url=>!(result.resolved||[]).includes(url))])],
    localScan:{state:result.state,pending:result.urls.length,alreadyMedia:result.alreadyMedia}};
}
function isPublic(url){
  return !!url&&cleanUrl(url)===url&&/^https:\/\/(www\.bilibili\.com|b23\.tv|www\.douyin\.com|v\.douyin\.com)\//.test(url);
}
module.exports.unfinished=unfinished;
module.exports.mergeCloudUnfinished=mergeCloudUnfinished;
module.exports.isPublic=isPublic;
