'use strict';
// Conservative evidence readiness. These are data quality checks, not claims
// that an article or transcript is true. Never fetch a URL or call a model here.
const {createHash}=require('node:crypto');
const MAX_READY_SCAN=10000;
const MAX_TARGET_IDS=100;
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const hash=value=>createHash('sha256').update(value).digest('hex');
const arr=v=>Array.isArray(v)?v:[];
const obj=v=>v&&typeof v==='object'&&!Array.isArray(v)?v:{};
const fail=(message,status=409)=>{throw Object.assign(new Error(message),{status,appCode:'STALE_READY_SNAPSHOT'});};
function normalizeURL(raw){
 try{const u=new URL(raw);if(!['https:','http:'].includes(u.protocol)||u.username||u.password)return null;u.hash='';return u.href;}catch{return null}
}
function languageText(value){return String(value||'').replace(/https?:\/\/[^\s<>]+/gi,'').replace(/复制打开(?:抖音|快手)|打开(?:抖音|快手)看看|点击链接(?:观看|查看)?|分享链接|网页链接|视频链接|获取正文失败|未识别到语音|等待转写|暂无摘要|暂无正文|无文字|暂无内容/gi,'').replace(/[^\p{L}\p{N}]/gu,'').toLowerCase();}
function substantive(value,min=10){
 const x=languageText(value);
 if(x.length<min||new Set(x).size<Math.min(5,Math.max(3,Math.floor(min/2))))return false;
 if(/^(?:(?:哈哈|啦啦|嗯嗯|啊啊|哦哦|测试|test|unknown|null|none|n\/a|undefined|无|略|待验证|待处理))+$/i.test(x))return false;
 return true;
}
const hex=v=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v);
function mediaURL(raw){
 try{const u=new URL(raw),h=u.hostname.toLowerCase();
  return /(^|\.)(b23\.tv|youtu\.be|youtube\.com|tiktok\.com|kuaishou\.com|v\.douyin\.com)$/.test(h)||
   /(^|\.)(douyin\.com|bilibili\.com)$/.test(h)&&/\/video\/|\/bangumi\//.test(u.pathname);
 }catch{return false}
}
const isMediaKind=k=>/^(?:video|video_followup|audio|voice|speech|audio_followup|voice_followup)$/i.test(String(k||''));
function hasMediaReceipt(v){
 if(!v||['未识别到语音','图文正文'].includes(v.method)||!substantive(v.summary,12)||languageText(v.summary)===languageText(v.title))return false;
 // Existing video-feedback receipts are tied to an archived transcript and
 // generated summary. Upstream receipts are emitted only after both exist.
 return (hex(v.sourceHash)&&hex(v.noteHash)&&typeof v.videoId==='string'&&!!v.videoId)||
   (v.readReceipt?.kind==='transcript_and_summary'&&hex(v.readReceipt.sourceHash)&&hex(v.readReceipt.summaryHash));
}
function hasReadBody(v){
 // The trusted sync pipeline supplies this receipt from actual article body,
 // never from a title, generated digest, surrounding chat or a click event.
 return v?.readReceipt?.kind==='source_body'&&hex(v.readReceipt.sourceHash)&&substantive(v.readReceipt.excerpt,16)&&languageText(v.readReceipt.excerpt)!==languageText(v.title);
}
function reasons(row){
 const ctx=obj(row.context),kind=String(row.kind||'text');
 if(['radar','technology'].includes(kind)||row.triage_status!=='unprocessed')return ['protected_member'];
 const out=[];
 const bodyLinks=String(row.detail||'').match(/https?:\/\/[^\s<>，。；、）]+/gi)||[];
 const links=[...arr(row.urls),...bodyLinks];
 const urls=[...new Set(links.map(normalizeURL).filter(Boolean))];
 const videos=arr(ctx.videos),notes=urls.map(u=>videos.find(v=>normalizeURL(v?.url)===u));
 const media=isMediaKind(kind);
 if(media){
  if(!urls.length&&!videos.some(hasMediaReceipt))out.push('transcript_summary_missing');
  // A media kind needs actual transcript+summary, not a link headline.
  for(let i=0;i<notes.length;i++){const n=notes[i];
   // A link marked followup may actually resolve to a public text post.
   // The original text receipt is never presented as a video transcript.
   if(!hasMediaReceipt(n)&&!(kind==='video_followup'&&!mediaURL(urls[i])&&hasReadBody(n)))out.push('transcript_summary_missing');
  }
 }else for(let i=0;i<notes.length;i++){const n=notes[i];if(mediaURL(urls[i])?!hasMediaReceipt(n):!hasMediaReceipt(n)&&!hasReadBody(n))out.push(mediaURL(urls[i])?'transcript_summary_missing':'source_body_missing');}
 if(links.length&&!urls.length)out.push('source_body_missing');
 if((kind==='image'||kind==='image_followup'||arr(row.attachments).length)&&!substantive(ctx.image_insight,12))out.push('image_evidence_missing');
 if(kind==='file'&&!substantive(ctx.file_text,16))out.push('file_content_missing');
 const rich=videos.some(v=>hasMediaReceipt(v)||hasReadBody(v))||substantive(ctx.image_insight,12)||(kind==='file'&&substantive(ctx.file_text,16));
 // detail is the raw/source body field. NEVER substitute title, summary,
 // cloned link preview, reply_text, nearby_hint or an AI digest.
 if(!media&&!urls.length&&!rich&&!substantive(row.detail,5))out.push('source_body_missing');
 return [...new Set(out)];
}
function stable(value){
 if(value instanceof Date)return value.toISOString();
 if(Array.isArray(value))return value.map(stable);
 if(value&&typeof value==='object')return Object.fromEntries(Object.keys(value).sort().map(k=>[k,stable(value[k])]));
 return value;
}
function rowVersion(row){
 const data={id:row.id,title:row.title,summary:row.summary,detail:row.detail,urls:row.urls,kind:row.kind,attachments:row.attachments,context:row.context,source_created_at:row.source_created_at,module_id:row.module_id,triage_status:row.triage_status};
 return hash(JSON.stringify(stable(data)));
}
function memberVersions(rows){return rows.map(r=>[r.id,rowVersion(r)]).sort((a,b)=>a[0].localeCompare(b[0]));}
function selectReadyRows(rows,eligible,max){
 const groups=new Map(),allowed=new Set(eligible);
 for(const row of rows){const key=row.module_id?'m:'+row.module_id:'i:'+row.id;const v=groups.get(key)||[];v.push(row);groups.set(key,v);}
 const selected=[],held=[],deferred=[],selectedModules=[];
 for(const members of groups.values()){
   const moduleId=members[0].module_id,problems=members.map(reasons);
   // Fail closed for unrecognized membership, including one protected member.
   const blocked=moduleId&&!allowed.has(moduleId)||problems.some(x=>x.length);
   if(blocked){
    for(let i=0;i<members.length;i++){
     const r=members[i];if(['radar','technology'].includes(r.kind))continue;
     held.push({id:r.id,module_id:r.module_id||null,reasons:problems[i].length?problems[i]:['cluster_member_not_ready']});
    }
    continue;
   }
   if(members.length+selected.length>max){
    for(const r of members)deferred.push({id:r.id,module_id:moduleId||null,reasons:['batch_capacity']});
    continue;
   }
   selected.push(...members);if(moduleId)selectedModules.push(moduleId);
 }
 // Preserve the original source ordering across groups/indices.
 const ids=new Set(selected.map(r=>r.id));
 return {rows:rows.filter(r=>ids.has(r.id)),eligible:selectedModules.sort(),held,deferred,pending_count:held.length+deferred.length};
}
function parseTargetIds(values){
 if(!Array.isArray(values)||!values.length||values.length>MAX_TARGET_IDS||
    values.some(v=>typeof v!=='string'||!uuid.test(v)))throw Object.assign(new Error('target_ids 必须是 1–100 个规范 UUID'),{status:400});
 const ids=values.map(v=>v.toLowerCase()).sort();
 if(new Set(ids).size!==ids.length)throw Object.assign(new Error('target_ids 不允许重复'),{status:400});
 return ids;
}
const sourceText=s=>String(s||'').replace(/\s+/g,' ').trim();
function targetNotReady(){
 return Object.assign(new Error('指定素材不存在、不可整理、原簇或上下文依赖不完整；未修改范围外素材'),{status:409,appCode:'TARGET_NOT_READY'});
}
// Old sync stores a truncated reply/nearby display hint, not a stable provider
// ID. Only accept an exact, non-truncated, uniquely matching stored original
// within the explicitly requested group. A hint is not source evidence.
async function targetDependencies(queryable,rows){
 const edges=[];
 for(const row of rows){
  const ctx=obj(row.context),body=sourceText(row.detail);
  let hasDependency=false;
  for(const [key,max] of [['reply_text',240],['nearby_hint',120]]){
   if(ctx[key]===undefined||ctx[key]===null||ctx[key]==='')continue;
   const hint=typeof ctx[key]==='string'?sourceText(ctx[key]):'';
   if(!hint||hint.length>=max||hint===body||/^(?:属于|所属讨论|主题)[：:]/.test(hint))throw targetNotReady();
   const candidates=rows.filter(r=>r.id!==row.id&&sourceText(r.detail)===hint);
   if(candidates.length!==1)throw targetNotReady();
   const ref=candidates[0],a=new Date(row.source_created_at).getTime(),b=new Date(ref.source_created_at).getTime();
   if(!Number.isFinite(a)||!Number.isFinite(b)||(key==='reply_text'?b>a:Math.abs(a-b)>=30*60*1000))throw targetNotReady();
   // Check ambiguity against stored originals, not titles or summaries. Only
   // candidate IDs are read here; no out-of-scope text or metadata is returned.
   const found=(await queryable.query(`SELECT id FROM inspirations
      WHERE id<>$1 AND btrim(regexp_replace(detail,'[[:space:]]+',' ','g'))=$2 ORDER BY id LIMIT 2`,[row.id,hint])).rows;
   if(found.length!==1||found[0].id!==ref.id)throw targetNotReady();
   hasDependency=true;edges.push({from:row.id,to:ref.id,kind:key});
  }
  // Legacy short follow-ups can lack a stable hint entirely. Do not assert
  // readiness for apparent deictic requests or a media-follow-up on its own.
  const deictic=/^(?:(?:你|我|帮我|麻烦|请|我想|我也)?(?:看看|看一下|看一看|分析|总结|拆解|解析|解释|研究|复盘|讲讲|看下)(?:(?:这个|那个|这条|上面|刚才|它|他|她|这些|那些)|一下[。？！!?]?$)|(?:这个|那个|它|他|她|上面|刚才)(?:怎么|如何|是什么|怎么样|是啥|做了什么)|(?:把|请把)(?:这个|那个|这条|上面|刚才|它)(?:总结|分析|解释|拆解)|(?:this|that|it|the above)\s+(?:what|how|why|is|means?))/iu;
  if(!hasDependency&&(deictic.test(body)||/followup$/i.test(String(row.kind||''))))throw targetNotReady();
 }
 return edges.sort((a,b)=>a.from.localeCompare(b.from)||a.kind.localeCompare(b.kind)||a.to.localeCompare(b.to));
}
function strictCoverage(groups,n,maxGroups){
 if(!Array.isArray(groups)||!groups.length||groups.length>maxGroups)fail('ready-only 分组数不合法',400);
 const seen=new Set();
 for(const g of groups){
  if(!g||!Array.isArray(g.indexes)||!g.indexes.length)fail('ready-only 每组必须给出完整选中索引',400);
  for(const i of g.indexes){
   if(typeof i!=='number'||!Number.isInteger(i)||i<0||i>=n||seen.has(i))fail('ready-only 索引必须合法且不可重复',400);
   seen.add(i);
  }
 }
 if(seen.size!==n)fail('ready-only 必须恰好覆盖全部选中索引，不自动补全',400);
}
module.exports={MAX_READY_SCAN,MAX_TARGET_IDS,parseTargetIds,targetNotReady,targetDependencies,hasMediaReceipt,hasReadBody,reasons,substantive,languageText,normalizeURL,rowVersion,memberVersions,selectReadyRows,strictCoverage,stable,hash};
