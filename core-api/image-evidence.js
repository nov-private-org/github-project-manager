'use strict';
// Source resource keys are identifiers, never evidence. Hash keys, actual bytes,
// and message IDs; never copy raw Feishu keys into model or API output.
const fs=require('node:fs'),path=require('node:path'),{createHash}=require('node:crypto');
const sha=v=>createHash('sha256').update(v).digest('hex');
const imageExt=/\.(?:png|jpe?g|webp|gif|bmp|tiff?|heic|avif)$/i;
const hex=v=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v);
const obj=v=>v&&typeof v==='object'?v:{};
function actualImageText(v,validText){
  if(typeof v!=='string')return false;
  const x=v.trim().replace(/^(?:图(?:片)?\s*\d+|第\s*\d+\s*张(?:图或图片)?)[：:、]\s*/u,'');
  return validText(x)&&!/(?:无法(?:读取|识别|查看)|未(?:下载|识别|读取|读到|取得)|下载失败|图片缺失|暂无图片|待补证|图像不可读)/u.test(x);
}

function planImages(row,p,attIndex,dir){
  const expected=[];
  const resources=Array.isArray(p.resources)?p.resources:[];
  for(const [i,key] of resources.entries()){
    if(typeof key!=='string'||!(/^img_[\w-]+$/.test(key)||(/^file_[\w-]+$/.test(key)&&(p.type==='image'||p.type==='image_followup'||p.type==='file'&&imageExt.test(String(p.text||'').trim())))))continue;
    const image_id=sha(key);if(expected.some(x=>x.image_id===image_id))continue;
    const name=attIndex.get(image_id.slice(0,24));let content_version='';
    if(typeof name==='string'&&name.startsWith(image_id.slice(0,24)+'.')&&imageExt.test(name)){
      try{const base=fs.realpathSync(dir),file=path.join(base,name),stat=fs.lstatSync(file);
        if(stat.isFile()&&!stat.isSymbolicLink()&&stat.size>0&&stat.size<=20*1024*1024)content_version=sha(fs.readFileSync(file));
      }catch{/* absent or unreadable is still an expected image */}
    }
    expected.push({image_id,ordinal:Number.isSafeInteger(p.ordinal)&&resources.length===1?p.ordinal:i+1,content_version,attachment:content_version?name:''});
  }
  return {source_id:sha(String(row.id)),message_version:String(row.version||''),expected};
}
function receipts(ctx,validText){
  const plan=ctx?.image_source;
  if(!plan||!hex(plan.source_id)||!Array.isArray(plan.expected))return [];
  const candidates=Array.isArray(ctx.image_evidence)?ctx.image_evidence:[];
  return plan.expected.flatMap(e=>{
    if(!hex(e?.image_id)||!hex(e?.content_version)||!Number.isSafeInteger(e.ordinal))return [];
    const matches=candidates.filter(r=>r?.source_id===plan.source_id&&r.image_id===e.image_id&&r.content_version===e.content_version&&actualImageText(r.text,validText));
    if(matches.length!==1)return [];
    return [{source_id:plan.source_id,image_id:e.image_id,content_version:e.content_version,ordinal:e.ordinal,text:matches[0].text.trim(),evidence_source:matches[0].evidence_source||'persisted'}];
  });
}
function insight(ctx,validText,attachments=[]){
  if(ctx?.image_source)return receipts(ctx,validText).map(r=>`图${r.ordinal}：${r.text}`).join('；');
  // Only an unambiguously single already-downloaded legacy picture can
  // retain the old manually produced vision note. No flag or empty caption.
  return Array.isArray(attachments)&&attachments.filter(f=>typeof f==='string'&&imageExt.test(f)).length===1&&actualImageText(ctx?.image_insight,validText)?ctx.image_insight.trim():'';
}
function imageReady(ctx,validText,attachments=[]){
  if(ctx?.image_source){const e=ctx.image_source.expected;
    return Array.isArray(e)&&e.length>0&&new Set(e.map(x=>x?.image_id)).size===e.length&&receipts(ctx,validText).length===e.length;
  }
  return !!insight(ctx,validText,attachments);
}
// The upstream stores only aggregate markdown and refs, not per-picture
// structured results. Accept a digest ONLY when it is unambiguously one
// expected, downloaded image, exact current row, and explicit visual evidence.
function singleDigest(row,enrich,ordinal,validText){
  if(row.digest==null||!enrich)return '';
  const d=enrich.digests?.get(Number(row.digest));if(!d)return '';
  let refs;try{refs=JSON.parse(d.refs);}catch{return '';}
  if(!Array.isArray(refs)||refs.length!==1||String(refs[0])!==String(row.id))return '';
  const body=String(d.markdown||'');
  const section=body.match(/(?:^|\n)\s*(?:#+\s*)?素材证据\s*[：:]?\s*\n?([\s\S]*?)(?=\n\s*(?:#+\s*)?(?:待验证问题|下一步|我的想法)|$)/u)?.[1]||'';
  const label=new RegExp('(?:^|\\n)\\s*(?:[-*]\\s*)?(?:图(?:片)?\\s*'+ordinal+'|第\\s*'+ordinal+'\\s*张(?:图|图片)?)\\s*[：:、]\\s*([^\\n]+)','u');
  const t=section.match(label)?.[1]?.trim()||'';
  return actualImageText(t,validText)?t:'';
}
function reconcileImages(item,old,raw,enrich,validText){
  const ctx=item.context,plan=ctx.image_source,previous=obj(old?.context);
  const known=receipts({...ctx,image_evidence:previous.image_source?.source_id===plan.source_id?previous.image_evidence:[]},validText);
  for(const e of plan.expected){
    if(!e.content_version||known.some(r=>r.image_id===e.image_id))continue;
    let text='',origin='';
    // Parent with missing-image followup did not see that image, even if a
    // generic digest was completed. Do not infer from aggregate prose.
    const children=[...(enrich?.byId?.values()||[])].filter(c=>c.payload?.type==='image_followup'&&c.payload.reply===String(raw.id)&&c.payload.parent_version===String(raw.version||'')&&c.payload.ordinal===e.ordinal&&Array.isArray(c.payload.resources)&&c.payload.resources.length===1&&sha(c.payload.resources[0])===e.image_id);
    if(plan.expected.length===1&&!children.length){text=singleDigest(raw,enrich,e.ordinal,validText);if(text)origin='single-digest';}
    // Each child row is one explicitly bound supplemental image, never the
    // parent's multi-image aggregate. Its current parent-version must match.
    if(!text)for(const child of children){text=singleDigest(child,enrich,e.ordinal,validText);if(text){origin='single-followup-digest';break;}}
    // Previously saved single visual insight is compatible only if the old
    // single resource, caption and kind still match and no previous source
    // version receipt exists. Never migrate multi-image aggregate.
    if(!text&&plan.expected.length===1&&!previous.image_source&&Array.isArray(old?.attachments)&&old.attachments.length===1&&old.attachments[0]===e.attachment&&old.kind===item.kind&&old.detail===item.detail&&actualImageText(previous.image_insight,validText)){
      text=previous.image_insight;origin='legacy-single';
    }
    if(text)known.push({source_id:plan.source_id,image_id:e.image_id,content_version:e.content_version,ordinal:e.ordinal,text,evidence_source:origin});
  }
  ctx.image_evidence=known;
  const active=insight(ctx,validText,item.attachments);
  if(validText(previous.image_insight)&&previous.image_insight!==active&&!previous.image_source)ctx.image_insight_unverified=previous.image_insight;
  ctx.image_insight=active;
}
module.exports={planImages,reconcileImages,receipts,insight,imageReady,imageExt,singleDigest};
