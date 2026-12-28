// Read an owner-bound snapshot. Never send queue payloads, credentials or transcripts.
const fs=require('node:fs'),path=require('node:path');
const {cleanUrl}=require('./video');
const {createHash}=require('node:crypto');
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
        if(url&&!videos.some(v=>v.url===url))videos.push({url,original:isPublic(original)?original:undefined,title:m.title?.slice(0,140),method:m.method,summary:m.summary?.slice(0,1000)});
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
function unfinished(folder){
  const file=path.join(folder,'inbox.sqlite3');
  if(!fs.existsSync(file))return [];
  const db=new (require('node:sqlite').DatabaseSync)(file,{readOnly:true});
  try{
    const rows=db.prepare(`SELECT DISTINCT l.value AS url FROM queue q,json_each(q.payload,'$.links') l
      WHERE q.digest IS NULL AND NOT EXISTS(SELECT 1 FROM media m WHERE m.url=l.value
        AND length(json_extract(m.detail,'$.summary'))>0) ORDER BY q.created`).all();
    return [...new Set(rows.map(r=>cleanUrl(r.url)).filter(isPublic))];
  }finally{db.close();}
}
function isPublic(url){
  return !!url&&cleanUrl(url)===url&&/^https:\/\/(www\.bilibili\.com|b23\.tv|www\.douyin\.com|v\.douyin\.com)\//.test(url);
}
module.exports.unfinished=unfinished;
module.exports.isPublic=isPublic;

// The cloud collector stores originals without a media table. Digest IDs also
// include placeholders, so only the video archive can prove transcription.
function cloudVideos(file,since,withSources=false){
  if(!file||!fs.existsSync(file)||!Number.isFinite(since)||since<=0)return [];
  const db=new (require('node:sqlite').DatabaseSync)(file,{readOnly:true});
  try{
    db.exec('PRAGMA busy_timeout=1500;BEGIN');
    if(!db.prepare('SELECT 1 FROM source WHERE id=1 AND length(uid)>0 AND length(chat)>0').get())
      throw Error('云端收件箱未绑定');
    const links=new Map();
    const rows=db.prepare(`SELECT q.id,q.created,l.value FROM queue q,
      json_each(CASE WHEN json_valid(q.payload) THEN q.payload ELSE '{}' END,'$.links') l
      WHERE substr(q.id,1,3)='om_' AND q.created>=? AND l.type='text' ORDER BY q.created`);
    for(const row of rows.iterate(since)){
      const url=cleanUrl(row.value);
      if(!isPublic(url))continue;
      if(!links.has(url))links.set(url,{url,receivedAt:row.created});
      if(withSources){
        const keys=links.get(url).keys||=[];
        if(!keys.includes(row.id))keys.push(row.id);
      }
    }
    return [...links.values()];
  }finally{db.close();}
}
module.exports.cloudVideos=cloudVideos;
