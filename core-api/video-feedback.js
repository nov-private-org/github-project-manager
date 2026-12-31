'use strict';
const {createHash}=require('node:crypto');
const {cleanUrl}=require('../video');
const {valid}=require('../video-history');
const {isPublic}=require('../idea-library');
const {evidenceLines,validated}=require('../video-summary');

const digest=text=>createHash('sha256').update(text).digest('hex');
const check=(ok,reason)=>{if(!ok)throw Error(reason);};
const usable=record=>!!record?.text?.trim()&&!['未识别到语音','图文正文'].includes(record.method);

function reviewed(text,plan){
  const lines=evidenceLines(text);
  check(plan.hash===digest(text)&&validated(plan,lines),'总结与归档原文不一致');
  const clean=value=>value.replace(/\s+/g,' ').trim();
  const lead=clean(plan.overview);
  const points=plan.points.map(({line,detail},i)=>
    (i+1)+'. '+clean(detail)+'\n原文「'+clean(lines[line-1])+'」');
  return {summary:[lead,...points].join('\n\n'),summaryInfo:{
    origin:'codex-session',models:['Codex（当前会话）'],sections:1,quotes:points.length,
    sourceHash:plan.hash,completedAt:Date.now()
  }};
}

function videoNote(record,url){
  const {summary,summaryInfo:info,item,method,text}=record;
  check(usable(record)&&summary?.trim(),'待总结');
  const sourceHash=digest(text);
  check(!info?.sourceHash||info.sourceHash===sourceHash,'原文已变化');
  // The full note with source quotes stays in the archive.
  const body=info?.origin==='local-cpu'?summary.split('\n\n')[0]:summary.split('\n\n要点与原文\n\n')[0].replace(/\n原文「[^\n]*」/g,'').trim();
  check(body,'没有可展示的总结');
  return {url,videoId:item.id,title:(item.title||'').slice(0,160),method,summary:body.slice(0,2400),
    sourceHash,noteHash:digest(summary),origin:info?.origin||'archive'};
}

function mergeVideos(videos,notes,urls){
  const allowed=new Set(urls.map(cleanUrl).filter(Boolean));
  const merged=new Map();
  for(const v of [...(Array.isArray(videos)?videos:[]),...notes]){
    const url=cleanUrl(v?.url);
    if(url&&allowed.has(url))merged.set(url,v);
    else if(!url&&v?.url&&urls.includes(v.url))merged.set(v.url,v);
  }
  return [...merged.values()];
}

async function transaction(pool,fn){
  const db=await pool.connect();
  try{
    await db.query('BEGIN');
    const value=await fn(db);
    await db.query('COMMIT');
    return value;
  }catch(error){
    await db.query('ROLLBACK').catch(()=>{});
    throw error;
  }finally{db.release();}
}

// Only the bound collector supplies original message IDs. Recheck their URLs
// under lock, as an edit or an inbox sync may race transcription.
async function deliver(db,{owner,videoId,url,keys,plan,generated}){
  check(/^[\w-]+$/.test(owner)&&valid(videoId)&&isPublic(url),'无效视频来源');
  check(keys?.length&&keys.every(k=>typeof k==='string'&&k.startsWith('om_')),'缺少原灵感');
  await db.query("SELECT pg_advisory_xact_lock(hashtext('gpm_inbox_sync'))");
  const key='video-history/'+owner+'/'+videoId+'.json';
  const load=async lock=>{
    const r=await db.query("SELECT content FROM blobs WHERE key=$1 AND encoding='base64'"+(lock?' FOR UPDATE':''),[key]);
    check(r.rowCount===1,'等待原文归档');
    return JSON.parse(Buffer.from(r.rows[0].content,'base64').toString('utf8'));
  };
  const record=await load(true);
  check(record.item?.id===videoId&&usable(record),'归档与视频不匹配');
  if(plan)check(plan.hash===digest(record.text),'转写版本已变更');
  let written=false;
  if(!record.summary?.trim()){
    const note=plan?reviewed(record.text,plan):generated;
    check(note?.summary?.trim()&&note.summaryInfo?.sourceHash===digest(record.text),'总结未通过校验');
    record.summary=note.summary;
    record.summaryInfo=note.summaryInfo;
    const buf=Buffer.from(JSON.stringify(record));
    await db.query('UPDATE blobs SET content=$1,size=$2,updated_at=now() WHERE key=$3',
      [buf.toString('base64'),buf.length,key]);
    const back=await load(false);
    check(back.summary===record.summary&&back.text===record.text,'视频归档回读失败');
    written=true;
  }
  const note=videoNote(record,url);
  const matched=await db.query(`SELECT id,external_key,urls,context->'videos' AS videos FROM inspirations
    WHERE external_key=ANY($1::text[]) AND kind NOT IN ('radar','technology') ORDER BY external_key FOR UPDATE`,[keys]);
  check(matched.rowCount===new Set(keys).size,'等待同步原灵感');
  let changed=0;
  for(const row of matched.rows){
    check(row.urls.some(link=>cleanUrl(link)===url),'原灵感链接已变化');
    const videos=mergeVideos(row.videos,[note],row.urls);
    const res=await db.query(`UPDATE inspirations SET context=jsonb_set(coalesce(context,'{}'::jsonb),'{videos}',$1::jsonb)
      WHERE external_key=$2 AND (context->'videos') IS DISTINCT FROM $1::jsonb`,[JSON.stringify(videos),row.external_key]);
    changed+=res.rowCount;
  }
  const proof=await db.query(`SELECT count(*)::int AS n FROM inspirations
    WHERE external_key=ANY($1::text[]) AND (context->'videos') @> $2::jsonb`,[keys,JSON.stringify([note])]);
  check(proof.rows[0].n===matched.rowCount,'灵感回读失败');
  return {matched:matched.rowCount,changed,written,origin:note.origin,noteHash:note.noteHash,
    inspirationId:matched.rows.find(r=>r.external_key===keys[0]).id};
}

// Inference is deliberately outside the transaction. Reject a stale result
// under lock if the transcript changes or the original was edited meanwhile.
async function complete(pool,request,record,generate){
  check(usable(record)&&record.item?.id===request.videoId,'未取得视频原文');
  let generated;
  if(!record.summary?.trim()){
    const {rows}=await pool.query(`SELECT urls FROM inspirations WHERE external_key=ANY($1::text[]) AND kind NOT IN ('radar','technology')`,[request.keys]);
    check(rows.length===request.keys.length&&rows.every(r=>r.urls.some(u=>cleanUrl(u)===request.url)),'等待同步原灵感');
    generated=await generate({text:record.text,item:{title:record.item.title}});
  }
  return transaction(pool,db=>deliver(db,{...request,generated}));
}

// The desktop media cache can contain an old transcript in its summary field.
// Preserve verified results across re-imports, but drop links removed by edits.
function retainVideos(item,old){
  const saved=old?.context?.videos;
  if(!Array.isArray(saved)||!saved.some(v=>v?.noteHash))return;
  const verified=saved.filter(v=>v?.noteHash);
  item.context.videos=mergeVideos(item.context.videos,verified,item.urls);
}
function entries(videos){
  return (Array.isArray(videos)?videos:[]).filter(v=>v?.summary).map(v=>({
    url:v.url||'',title:v.title||'',summary:String(v.summary).slice(0,v.noteHash?2400:400),
    ...(v.noteHash&&valid(v.videoId)?{videoId:v.videoId,origin:v.origin}:{})
  }));
}
module.exports={complete,deliver,transaction,mergeVideos,reviewed,videoNote,usable,digest,retainVideos,entries};

