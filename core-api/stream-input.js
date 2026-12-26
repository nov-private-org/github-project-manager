'use strict';
const {createHash}=require('node:crypto');
const canon=v=>v instanceof Date?JSON.stringify(v.toISOString()):Array.isArray(v)?'['+v.map(canon).join(',')+']':
  v&&typeof v==='object'?'{'+Object.keys(v).sort().map(k=>JSON.stringify(k)+':'+canon(v[k])).join(',')+'}':JSON.stringify(v??null);
const hash=v=>createHash('sha256').update(canon(v)).digest('hex');
// Do not use updated_at alone: peer retry status or a harmless refresh may change it.
// Include all actual material presented to the grouping/task model.
const sourceFingerprint=r=>hash([r.id,r.title,r.summary,r.detail,r.urls,r.kind,r.tags,r.attachments,r.context,r.source_created_at,r.module_id]);
const moduleFingerprint=m=>hash([m.id,m.title,m.summary,m.status,m.direction,m.category,m.is_project,m.clustered_by,m.radar_case_id,m.updated_at]);
const sourceColumns='i.id,i.title,i.summary,i.detail,i.urls,i.kind,i.tags,i.attachments,i.context,i.source_created_at,i.module_id,i.triage_status';
const obj=v=>{if(typeof v==='string'){try{return JSON.parse(v)||{};}catch{return {};}}return v&&typeof v==='object'?v:{};};
const arr=v=>Array.isArray(v)?v:[];
const {usableText}=require('../video-record');
const {imageReady,imageExt,insight:imageInsight}=require('./image-evidence');
// The data producer already verifies text/summary against the actual upstream
// media record. Do not treat captions, titles, a generic digest or existence of
// an attachment as an acknowledgement that visual/audio recognition took place.
const materialText=r=>String(r.detail||r.summary||r.title||'').replace(/\s+/g,' ').trim();
function evidenceText(v){
  if(!usableText(v)||!/[\p{L}\p{N}]/u.test(v))return false;
  const s=String(v).trim();
  if(/^(?:https?:\/\/[^\s]+\s*)+$/iu.test(s))return false;
  if(/^(?:[\[（(【]\s*)?(?:无法(?:识别|读取|解析|转写)|未(?:识别|转写|解析|总结)|(?:识别|解析|转写|摘要)失败|暂无(?:识别|解析|转写|摘要))/u.test(s))return false;
  return !/^(?:[\[（(【]\s*)?(?:图片消息|补充图片|视频消息|视频链接|无文字|无内容|未解析|未转写|未总结|未识别|未完成|待解析|待识别|待转写|待总结|无法(?:识别|读取|解析|转写)|识别失败|解析失败|转写失败|摘要失败|暂无(?:识别|解析|转写|摘要)|仅标题)(?:[\s：:，,。.!！?？\]）)】]|$)/u.test(s);
}
function videoKey(value){
  try{
    const u=new URL(String(value).trim().replace(/[，。；、！？\)）\]】>]+$/u,''));
    if(!['https:','http:'].includes(u.protocol)||u.username||u.password)return '';
    const h=u.hostname.toLowerCase().replace(/^www\./,'').replace(/^m\.(bilibili\.com|douyin\.com|tiktok\.com)$/,'$1');
    const path=u.pathname.replace(/\/+$/,'');
    if(h==='bilibili.com'&&/\/(?:video|bangumi\/play)\//i.test(path))
      return h+path+'?p='+(u.searchParams.get('p')||'1')+'&cid='+(u.searchParams.get('cid')||'');
    if(h==='b23.tv'&&path||h==='v.douyin.com'&&path||h==='douyin.com'&&/\/video\/|\/share\/video\//i.test(path))return h+path;
    if(h==='youtu.be'&&path)return 'youtube:'+path.slice(1);
    if(h==='youtube.com'||h==='m.youtube.com'){
      const id=u.searchParams.get('v')||path.match(/^\/(?:shorts|live|embed)\/([^/]+)/)?.[1];
      if(id)return 'youtube:'+id;
    }
    if(h==='tiktok.com'&&/\/video\//i.test(path)||['vm.tiktok.com','vt.tiktok.com','v.qq.com','video.weibo.com'].includes(h)&&path)return h+path;
    if(/\.(?:mp4|webm|mov|m4v)(?:$)/i.test(path))return h+path+(u.search||'');
  }catch{}
  return '';
}
function mediaRequirements(r){
  const ctx=obj(r.context);
  const links=[...arr(r.urls),...String(r.detail||r.summary||r.title||'').matchAll(/https?:\/\/[^\s<>"'，。；、！？）】]+/gi)].map(x=>Array.isArray(x)?x[0]:x);
  const keys=[...new Set(links.map(videoKey).filter(Boolean))];
  const videos=arr(ctx.videos);
  const videoNeeded=['video','video_followup'].includes(r.kind)||keys.length>0||videos.length>0;
  const legacyUnknownPost=r.kind==='post'&&!ctx.image_source&&(arr(r.tags).includes('飞书收件')||Boolean(ctx.image_insight)||arr(r.attachments).some(v=>typeof v==='string'&&imageExt.test(v)));
  const imageNeeded=legacyUnknownPost||['image','image_followup'].includes(r.kind)||arr(ctx.image_source?.expected).length>0||arr(r.attachments).some(v=>typeof v==='string'&&imageExt.test(v));
  return {ctx,videos,keys,videoNeeded,imageNeeded,legacyUnknownPost};
}
const normalized=v=>typeof v==='string'?v.replace(/\s+/g,' ').trim():'';
function checkedVideoEvidence(v){
  const title=normalized(v?.title),url=normalized(v?.url),text=normalized(v?.transcript),summary=normalized(v?.summary);
  const transcript_available=v?.transcript_available===true&&evidenceText(v.transcript)&&text!==title&&text!==url;
  const summary_available=v?.summary_available===true&&evidenceText(v.summary)&&summary!==title&&summary!==text&&summary!==url;
  return {transcript_available,summary_available,transcript:transcript_available?v.transcript.trim():'',summary:summary_available?v.summary.trim():''};
}
const completeVideo=v=>{const e=checkedVideoEvidence(v);return e.transcript_available&&e.summary_available;};
function mediaPendingReason(r){
  const {ctx,videos,keys,videoNeeded,imageNeeded,legacyUnknownPost}=mediaRequirements(r);
  if(videoNeeded){
    if(keys.length&&!keys.every(key=>videos.some(v=>videoKey(v?.url)===key&&completeVideo(v))))return 'video';
    if(!keys.length&&(!videos.length||!videos.every(completeVideo)))return 'video';
  }
  if(legacyUnknownPost||imageNeeded&&!imageReady(ctx,evidenceText,arr(r.attachments)))return 'image';
  return '';
}
function protectedLongText(r){
  const n=materialText(r).length;
  return n>=180||r.kind==='post'&&n>=60;
}
function protectFromNoise(r){
  const m=mediaRequirements(r);
  return protectedLongText(r)||m.videoNeeded||m.imageNeeded;
}
module.exports={sourceFingerprint,moduleFingerprint,sourceColumns,mediaPendingReason,protectedLongText,protectFromNoise,checkedVideoEvidence,evidenceText,verifiedImageInsight:r=>mediaRequirements(r).legacyUnknownPost?'':imageInsight(obj(r.context),evidenceText,arr(r.attachments))};
