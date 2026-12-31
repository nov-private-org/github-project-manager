'use strict';
// Read only evidence already associated with a selected inspiration. Never fetch
// a URL, accept an archive path/ID from a request, or invoke a transcription/model.
const ready=require('./distill-ready');
const {valid:validVideoId}=require('../video-history');
const MAX_PART_BYTES=1024*1024;
const MAX_PAGE=12000;
const MAX_RECORD_BYTES=4*1024*1024;
const MAX_BATCH_PAGES=600;
const MAX_SNAPSHOT_BYTES=8*1024*1024;
const DEFAULT_PAGE=8000;
const chars=s=>Array.from(s).length;
function missing(code){throw Object.assign(new Error(code),{sourceReason:code});}
function verifiedText(t){return typeof t==='string'&&ready.substantive(t,12);}
const verifiedPair=item=>verifiedText(item?.text)&&verifiedText(item?.summary)&&ready.languageText(item.text)!==ready.languageText(item.summary);
function makeReader({inboxDbPath,loadArchive}={}){
  // The path is configured by the service, never supplied by the caller.
  function mediaAt(url){
    if(!inboxDbPath)return null;
    let db;
    try{
      const {DatabaseSync}=require('node:sqlite');
      db=new DatabaseSync(inboxDbPath,{readOnly:true});
      const r=db.prepare('SELECT detail FROM media WHERE url=? AND length(detail)<=?').get(url,MAX_RECORD_BYTES);
      return r?JSON.parse(r.detail):null;
    }catch{return null;}finally{if(db)db.close();}
  }
  async function resolve(row){
    const ctx=row.context||{},parts=[];
    const add=(kind,text,expected)=>{
      if(typeof text!=='string'||!text.trim()||expected&&ready.hash(text)!==expected)missing('full_source_hash_mismatch');
      if(Buffer.byteLength(text)>MAX_PART_BYTES)missing('full_source_too_large');
      parts.push({part:parts.length,kind,text,chars:chars(text),sha256:ready.hash(text)});
    };
    const raw=typeof row.detail==='string'?row.detail:'';
    if(ctx.source_text&&(!ctx.source_text.complete||ctx.source_text.sha256!==ready.hash(raw)))missing('full_original_missing');
    if(!ctx.source_text&&raw.length>=30000)missing('full_original_missing'); // Old importer capped detail here.
    if(raw.trim())add(ctx.source_text?'original_text':'stored_message',raw);
    if(ctx.image_insight)add('image_evidence',ctx.image_insight);
    if(ctx.file_text)add('file_text',ctx.file_text);
    const inline=raw.match(/https?:\/\/[^\s<>，。；、）]+/gi)||[];
    const urls=[...new Set([...(Array.isArray(row.urls)?row.urls:[]),...inline].map(ready.normalizeURL).filter(Boolean))];
    const notes=Array.isArray(ctx.videos)?ctx.videos:[];
    const selected=urls.length?urls.map(u=>notes.find(v=>ready.normalizeURL(v?.url)===u)):notes.filter(v=>ready.hasMediaReceipt(v)||ready.hasReadBody(v));
    for(const note of selected){
      if(!note)missing('full_media_missing');
      if(ready.hasReadBody(note)){
        const item=mediaAt(note.url);
        if(item?.method!=='图文正文'||!verifiedText(item.text))missing('full_body_missing');
        add('source_body',item.text,note.readReceipt.sourceHash);
      }else if(ready.hasMediaReceipt(note)){
        if(note.sourceHash&&note.noteHash&&validVideoId(note.videoId)){
          // The receipt was written by video-feedback.deliver only after
          // this exact videoId was bound to the selected inspiration's URL.
          // Short links may differ from archive canonical URLs. Both hashes
          // and archive ID must match; nothing else from the record is sent.
          let item;try{item=await loadArchive?.(note.videoId);}catch{}
          if(item?.item?.id!==note.videoId||!verifiedPair(item)||['未识别到语音','图文正文'].includes(item.method))missing('full_media_missing');
          add('video_transcript',item.text,note.sourceHash);
          add('video_summary',item.summary,note.noteHash);
        }else if(note.readReceipt?.kind==='transcript_and_summary'){
          const item=mediaAt(note.url);
          if(!verifiedPair(item)||['未识别到语音','图文正文'].includes(item.method))missing('full_media_missing');
          add('video_transcript',item.text,note.readReceipt.sourceHash);
          add('video_summary',item.summary,note.readReceipt.summaryHash);
        }else missing('full_media_missing');
      }else missing('full_media_missing');
    }
    // Image and file evidence is the stored recognition/extracted text, not
    // an assertion that the original binary was read by the recipient.
    if(!parts.length)missing('full_source_missing');
    const manifest=parts.map(({text,...part})=>part);
    const version=ready.hash(JSON.stringify({row:ready.rowVersion(row),parts:manifest}));
    const required=parts.some(p=>p.kind==='video_transcript'||p.kind==='video_summary'||p.kind==='source_body'||p.chars>900);
    return {version,required,manifest,parts,pages:required?manifest.reduce((n,p)=>n+Math.ceil(p.chars/DEFAULT_PAGE),0):0};
  }
  return {resolve};
}
module.exports={makeReader,MAX_PAGE,MAX_BATCH_PAGES,MAX_SNAPSHOT_BYTES,DEFAULT_PAGE};
