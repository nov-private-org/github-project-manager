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
        if(url&&!videos.some(v=>v.url===url))videos.push({url,title:m.title?.slice(0,140),method:m.method,summary:m.summary?.slice(0,1000)});
      }
      const result=results[key]||{};
      const route=['已有项目','自媒体','新产品','先验证'].find(v=>r.markdown.includes(v));
      return {id:r.id,key,title:r.title,at:r.created*1000,lesson:r.lesson,detail:r.markdown.slice(0,8000),
        videos,route,outcomes:result.outcomes||[],research:result.research};
    });
  }finally{db.close();}
}
module.exports={library};
