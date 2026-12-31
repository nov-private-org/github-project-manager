'use strict';

// Offline re-review of authorized local archives. Never fetches source URLs,
// contacts buyers, changes the board, or writes history/profile into git.
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const REPO = path.resolve(__dirname, '..');
const FIELDS = ['productOrService','payingCustomer','purchaseReason','marketPrice',
  'supplierQuote','fulfillmentCost','unitEconomics','acquisitionChannel',
  'competitorsAndAlternatives','firstOrderPlan','startupCapital','maxLoss',
  'fitReasons','misfitReasons'];
const FACTS = ['startupBudget','firstOrder','dependencies','validation',
  'visualPractice','repeatPayment','operations','actualPayment'];
const APPEARANCE_KEYS = ['rows','observations','candidates','original_reports'];
const GENERIC = /^(?:主|root|数字(?:工具|产品|端)?|移动(?:端|产品)?|生活硬件|硬件|实体(?:硬件|商品)?|电商(?:市场)?|独立(?:创业|开发|经营)?|专业服务|服务|贸易|经营)(?:取证|补充|席|筛查|复盘|检索)*$/iu;
const HOLD = /^(hold|excluded|blocked|restricted|denied|scope[-_]limited|partial_hold)$/i;
const TRACKING = /^(?:utm_.*|gclid|fbclid|msclkid|ref_src)$/i;

function object(v) { return !!v && typeof v === 'object' && !Array.isArray(v); }
function norm(v) {
  return typeof v === 'string' ? v.normalize('NFKC').toLowerCase().replace(/[\p{P}\p{S}\s]/gu, '') : '';
}
function canonicalURL(v) {
  if (typeof v !== 'string') return null;
  try {
    const u = new URL(v);
    if (!['http:', 'https:'].includes(u.protocol) || u.username || u.password) return null;
    u.protocol = 'https:';
    u.hostname = u.hostname.replace(/^www\./i, '').toLowerCase();
    for (const k of [...u.searchParams.keys()]) if (TRACKING.test(k)) u.searchParams.delete(k);
    u.searchParams.sort();
    // Preserve meaningful query parameters and fragments (e.g. SKU or PDF page).
    if (u.pathname.length > 1) u.pathname = u.pathname.replace(/\/$/, '');
    return u.href;
  } catch { return null; }
}
function urlsFrom(row) {
  const vals = [];
  for (const k of ['links','result_urls','sources']) {
    if (Array.isArray(row[k])) for (const item of row[k]) vals.push(object(item) ? item.url : item);
  }
  for (const k of ['source','source2','source3','url']) vals.push(row[k]);
  // Do not scrape prose for URL-looking strings: links in narration may be counterexamples.
  return [...new Set(vals.map(canonicalURL).filter(Boolean))];
}
function holdIndex(raw) {
  const urls = new Set(), domains = new Set(), labels = new Set();
  let unresolved=0;
  for (const [k,v] of Object.entries(raw || {})) {
    // Legacy text exclusion entries store their reason as prose. Restricted
    // scopes remain closed unless separately and explicitly approved.
    if (!(typeof v==='string'||(object(v) && HOLD.test(String(v.status))))) {unresolved++;continue;}
    const url = canonicalURL(k)||(/^[a-z0-9.-]+\.[a-z]{2,}\//i.test(k)?canonicalURL('https://'+k):null);
    if (url) urls.add(url);
    else if (/^[a-z0-9.-]+\.[a-z]{2,}$/i.test(k)) domains.add(k.toLowerCase().replace(/^www\./,''));
    else {
      // A small number of old entries name a product/brand or append a
      // descriptive restriction to a domain. Preserve as a label alias
      // unless a valid domain can be losslessly recovered.
      const annotated=k.match(/^([\p{L}\p{N}.-]+\.[\p{L}]{2,})(?:\s|:|\(|$)/u);
      if(annotated){
        try{domains.add(new URL('https://'+annotated[1]).hostname.replace(/^www\./,''));continue;}catch{}
      }
      const label=String(k).split(/[（(]/)[0].trim();
      if(label)labels.add(norm(label));else unresolved++;
    }
  }
  return {urls,domains,labels,unresolved};
}
function held(url, index) {
  const canon = canonicalURL(url);
  if (!canon) return false;
  if (index.urls.has(canon)) return true;
  const u = new URL(canon);
  // A held original may be found under a translated/tracking version; preserve
  // actual product query IDs when checking exact paths.
  const lang = new URL(canon);
  for (const k of ['hl','lang','locale']) lang.searchParams.delete(k);
  if (index.urls.has(lang.href)) return true;
  let h = u.hostname;
  while (h.includes('.')) {
    if (index.domains.has(h)) return true;
    h = h.slice(h.indexOf('.') + 1);
  }
  return false;
}
function readJSON(filename) {
  const st = fs.lstatSync(filename);
  if (!st.isFile() || st.isSymbolicLink()) throw Error('not a regular local JSON file');
  return JSON.parse(fs.readFileSync(filename, 'utf8'));
}
function safeInput(root, rel) {
  const file = path.resolve(root, rel);
  if (!file.startsWith(root + path.sep)) throw Error('input outside authorized root');
  const real = fs.realpathSync(file);
  if (real !== file || !real.startsWith(root + path.sep)) throw Error('symlink input refused');
  return file;
}
function textTitle(r) {
  const t = r.title ?? r.case;
  return typeof t === 'string' && t.trim() ? t.trim() : null;
}
function meaningfulTitle(t) {
  return norm(t).length >= 6 && !GENERIC.test(norm(t)) &&
    !/^evidence\d|^(?:seat|root)\d+$/i.test(norm(t));
}
function extID(r) { return typeof r.id === 'string' && r.id.trim() ? r.id.trim() : null; }
function decision(r) {
  return typeof (r.decision ?? r.use ?? r.status) === 'string' ? (r.decision ?? r.use ?? r.status) : null;
}
function addRecord(records, raw, provenance, kind, seq) {
  if (!object(raw)) return null;
  const rec = { key: `${provenance}#${seq}`, provenance, kind, raw,
    title:textTitle(raw), id:extID(raw), decision:decision(raw), urls:urlsFrom(raw) };
  records.push(rec);
  return rec;
}
function readCorpus(rootInput, boardInput) {
  const root = fs.realpathSync(rootInput);
  const boardRel = path.relative(root, path.resolve(boardInput));
  const records = [], errors = [], archives = [], primaryRounds = new Set(),
    byArchive = new Map(), unsupported = [], excludedMetadata = {records:0,sourceExclusions:0};
  const load = rel => {
    try { return readJSON(safeInput(root, rel)); }
    catch(e) { errors.push({file:rel,error:e.name}); return null; }
  };
  const idx = load('gpm-radar-history-title-index.json');
  const exclusion = load('gpm-radar-source-exclusions.json');
  if (!Array.isArray(idx) || !object(exclusion)) throw Error('complete history/hold indexes required');
  for (const d of fs.readdirSync(root,{withFileTypes:true}).sort((a,b)=>a.name.localeCompare(b.name))) {
    if (!d.isDirectory() || d.isSymbolicLink() || !/^gpm-radar-\d{8}-\d{4}$/.test(d.name)) continue;
    const dir = safeInput(root,d.name);
    for (const f of fs.readdirSync(dir,{withFileTypes:true}).sort((a,b)=>a.name.localeCompare(b.name))) {
      if (!f.isFile() || !/^radar.*\.json$/.test(f.name)) continue;
      const rel = d.name+'/'+f.name;
      const value = load(rel);
      if (value === null) continue;
      archives.push(rel);
      if (/^radar-\d{4}\.json$/.test(f.name)) primaryRounds.add(d.name);
      const rows = [];
      if (Array.isArray(value)) {
        value.forEach((r,i)=>{const x=addRecord(records,r,rel,'archive',`item-${i}`); if(x)rows.push(x);else unsupported.push({file:rel,position:i});});
      } else if (object(value)) {
        for (const k of APPEARANCE_KEYS) {
          if (!Array.isArray(value[k])) continue;
          value[k].forEach((r,i)=>{
            const x=addRecord(records,r,rel,k==='original_reports'?'supporting-report':'archive',`${k}-${i}`);
            if(x)rows.push(x);else unsupported.push({file:rel,position:`${k}-${i}`});
          });
        }
        // Source-exclusion metadata and blocked-seat notices are not products.
        excludedMetadata.records += Array.isArray(value.excluded) ? value.excluded.length : 0;
        excludedMetadata.sourceExclusions += object(value.source_exclusions) ? Object.keys(value.source_exclusions).length : 0;
      } else unsupported.push({file:rel,position:'root'});
      byArchive.set(rel,rows);
    }
  }
  let indexMatched=0,indexOnly=0,indexInvalid=0;
  let additionalIndexedFiles=0;
  // The index also references a few explicitly archived late seat reports
  // outside radar*.json. Read only those authorized references, not arbitrary
  // source API dumps or unrelated snapshots.
  for(const rel of new Set(idx.map(x=>x?.source).filter(x=>typeof x==='string'))) {
    if(byArchive.has(rel))continue;
    if(!/^gpm-radar-\d{8}-\d{4}\/[a-z0-9_.-]+\.json$/i.test(rel))continue;
    const value=load(rel);if(value===null)continue;
    additionalIndexedFiles++;
    const rows=[];
    for(const [k,r] of Object.entries(Array.isArray(value)?value:object(value?.row)?{row:value.row}: {row:value})){
      const x=addRecord(records,r,rel,'archive',k);if(x)rows.push(x);
    }
    byArchive.set(rel,rows);
  }
  // Index entries are provenance/decision metadata, not additional evidence.
  // Reconcile to original archive rows using exact source+ID/title; anything
  // else becomes a separately counted unknown index-only entry.
  idx.forEach((item,i)=>{
    if (!object(item) || typeof item.source !== 'string' || typeof item.title !== 'string') {indexInvalid++;return;}
    const rows = byArchive.get(item.source) || [];
    const match = rows.find(r=>item.id && r.id===item.id) ||
      rows.find(r=>r.title && norm(r.title)===norm(item.title));
    if (match) {
      indexMatched++;
      (match.indexRows ||= []).push(i);
    } else {
      indexOnly++;
      addRecord(records,item,'gpm-radar-history-title-index.json','index-only',i);
    }
  });
  let boardTasks=0,boardModules=0;
  for (const [file,kind] of [['quests-dedup.json','task'],['modules-dedup.json','module']]) {
    const rel=path.join(boardRel,file);
    const data=load(rel);
    if (!Array.isArray(data)) { errors.push({file:rel,error:'expected-array'}); continue; }
    data.forEach((r,i)=>{
      const rec=addRecord(records,r,rel,kind,i);
      if(rec){if(kind==='task')boardTasks++;else boardModules++;}
      else unsupported.push({file:rel,position:i});
    });
  }
  const holds=holdIndex(exclusion);
  return {records, holds, coverage:{
    archiveFiles:archives.length, primaryRoundDirectories:primaryRounds.size,
    supplementaryFiles:archives.length-primaryRounds.size,additionalIndexedFiles,
    indexRows:idx.length, indexMatched,indexOnly,indexInvalid,
    sourceExclusionRows:Object.keys(exclusion).length,sourceExclusionUnresolved:holds.unresolved,
    sourceExclusionLabels:holds.labels.size,boardTasks,boardModules,
    supportingReports:records.filter(r=>r.kind==='supporting-report').length,
    archiveRecords:records.filter(r=>r.kind==='archive').length,
    excludedMetadata, errors, unsupported,
    requiredBoardComplete:boardTasks>0 && boardModules>0
  }};
}

function candidateFrom(record, holds) {
  const r=record.raw;
  const c = object(r.candidate) ? r.candidate : r;
  // These are the only lossless shapes admitted. Legacy source_level,
  // verified=pending, revenue totals, textual claims, scenario prices and
  // prior priority scores are deliberately NOT converted to new facts.
  const sources=Array.isArray(c.sources) ? c.sources.filter(s=>object(s) &&
    typeof s.id==='string' && ['official','third_party','self_report','inference'].includes(s.kind) &&
    ['readable','indexed','blocked','unavailable'].includes(s.access) &&
    ['public','authorized'].includes(s.permission) && canonicalURL(s.url) && !held(s.url,holds))
    .map(s=>({...s})) : [];
  const usable=new Set(sources.filter(s=>s.access==='readable').map(s=>s.id));
  const pick = (obj, keys)=>Object.fromEntries(keys.flatMap(k=>{
    const x=obj?.[k];
    // Evidence must explicitly locate the value and point to available sources.
    return object(x) && Object.hasOwn(x,'value') && x.value!==null &&
      Array.isArray(x.source_ids) && x.source_ids.length>0 &&
      x.source_ids.every(id=>usable.has(id)) && typeof x.locator==='string' && x.locator.trim()
      ? [[k,x]] : [];
  }));
  return {fields:pick(c.fields,FIELDS), facts:pick(c.facts,FACTS), sources};
}

// Deterministic duplicate clusters, not similarity = identity. Generic seat
// titles and report IDs are never assumed to identify a business.
function triple(candidate) {
  const values=['payingCustomer','purchaseReason','productOrService'].map(k=>{
    const v=candidate.fields[k]?.value;
    return typeof v==='string'?v:object(v)?(v.name??v.description??v.summary??null):null;
  });
  return values.every(v=>typeof v==='string' && norm(v).length>=2) ? values.map(norm).join('|') : null;
}
function shingles(title) {
  const s=norm(title); const out=new Set();
  for(let i=0;i+2<s.length;i++)out.add(s.slice(i,i+3));
  return out;
}
function jaccard(a,b) {
  if(!a.size || !b.size)return 0;
  let overlap=0; for(const x of a)if(b.has(x))overlap++;
  return overlap/(a.size+b.size-overlap);
}
function deduplicate(records) {
  const parent=records.map((_,i)=>i);
  function find(i){while(parent[i]!==i){parent[i]=parent[parent[i]];i=parent[i];}return i;}
  function union(a,b){a=find(a);b=find(b);if(a!==b)parent[Math.max(a,b)]=Math.min(a,b);}
  const known=new Map(), byURL=new Map(), byID=new Map();
  const isNamed=r=>meaningfulTitle(r.title);
  for(let i=0;i<records.length;i++){
    const r=records[i];
    const exact=[];
    if (isNamed(r)) exact.push('title:'+norm(r.title));
    if (r.kind==='task' || r.kind==='module') {if(r.id)exact.push(r.kind+':'+r.id);}
    else if(r.id && isNamed(r) && !/^evidence[-_]/i.test(r.id)) exact.push('archive-id:'+r.id);
    const semantic=triple(r.candidate);
    if(semantic)exact.push('tuple:'+semantic);
    for(const k of exact){if(known.has(k))union(i,known.get(k));else known.set(k,i);}
    if(r.id && ['task','module','archive'].includes(r.kind)) {
      if(!byID.has(r.id))byID.set(r.id,[]);byID.get(r.id).push(i);
    }
    // Prefer canonical item URL and an explicit SKU. Never merge a whole
    // store homepage, platform, report shared by many unrelated SKUs.
    const sku=r.raw.sku ?? r.raw.candidate?.sku;
    if(typeof sku==='string' && sku.trim())for(const url of r.urls){
      const u=new URL(url);
      if(u.pathname==='/'&&!u.search)continue;
      const key='sku:'+u.hostname+':'+norm(sku)+':'+(semantic||norm(r.title));
      if((semantic||isNamed(r)) && known.has(key))union(i,known.get(key));else known.set(key,i);
    }
    for(const url of r.urls){
      if(!byURL.has(url))byURL.set(url,[]);
      byURL.get(url).push(i);
    }
  }
  // Exact explicit module/quest joins identify a related artifact but not
  // necessarily the same customer/pain/delivery (a module can span projects).
  // Keep these as near-neighbors unless exact title/tuple already agreed.
  const near=new Map(), explicitNear=new Set();
  function mark(a,b,why){
    a=find(a);b=find(b);if(a===b)return;
    const k=[Math.min(a,b),Math.max(a,b)].join(':');
    if(!near.has(k))near.set(k,new Set());near.get(k).add(why);
  }
  for(let i=0;i<records.length;i++){
    const r=records[i];
    for(const id of [r.raw.module_id,r.raw.radar_case_id,r.raw.parent_quest_id]) {
      if(!id || !byID.has(id))continue;
      for(const j of byID.get(id))mark(i,j,'linked-artifact');
    }
    if(/(?:near|overlap|duplicate|重复|近邻|同质)/i.test(String(r.raw.dedup??r.decision??'')))explicitNear.add(find(i));
  }
  const grams=records.map(r=>isNamed(r)?shingles(r.title):new Set());
  // Shared item URL is a strong candidate-link, not automatic semantic
  // equivalence. Exclude broad homepage and very popular references.
  let broadSharedUrlBuckets=0;
  for(const [url,items] of byURL){
    const u=new URL(url);
    if((u.pathname==='/'&&!u.search)||items.length>60){
      if(items.length>1)broadSharedUrlBuckets++;
      continue;
    }
    for(let a=0;a<items.length;a++)for(let b=a+1;b<items.length;b++)mark(items[a],items[b],'shared-specific-url');
  }
  const postings=new Map();
  for(let i=0;i<grams.length;i++)for(const g of grams[i]){
    if(!postings.has(g))postings.set(g,[]);
    postings.get(g).push(i);
  }
  for(let i=0;i<grams.length;i++){
    if(!grams[i].size)continue;
    const possible=new Set();
    for(const g of grams[i]){const p=postings.get(g);if(p.length<=120)for(const j of p)if(j>i)possible.add(j);}
    for(const j of possible)if(find(i)!==find(j) && jaccard(grams[i],grams[j])>=0.68)mark(i,j,'high-title-similarity');
  }
  const clusters=new Map();
  for(let i=0;i<records.length;i++){
    const root=find(i);
    if(!clusters.has(root))clusters.set(root,[]);
    clusters.get(root).push(i);
  }
  const nearGroups=new Set(explicitNear);
  for(const k of near.keys()){const [a,b]=k.split(':').map(Number);nearGroups.add(a);nearGroups.add(b);}
  return {find,clusters,near,nearGroups,broadSharedUrlBuckets};
}

function priorScreen(r) {
  if (r.kind==='task' && r.raw.project!=='创业雷达') return 'outside-radar-task';
  if (r.kind==='module' && r.raw.status==='dismissed') return 'historically-dismissed';
  if (/偏好排除|淘汰|筛退|排除|不做|不建议|否决|证据不足/.test(String(r.raw.economics?.verdict??''))) return 'historically-screened';
  const d=String(r.decision??'').trim();
  if (/未执行|阻塞|超时|不可访问|请求失败|仅去重|无法访问|访问受阻/.test(d)) return 'not-executed-or-blocked';
  if (/^(?:pass|hold|excluded|duplicate)(?:\b|\/)/i.test(d) ||
      /筛退|排除|不达标|未达标|不入箱|证据不足|拒绝/.test(d)) return 'historically-screened';
  return 'no-explicit-prior-rejection';
}
function archivedTransactionLabel(r) {
  // A self-report label is useful provenance but never a paid transaction.
  if (/L2|自述|自报/i.test(String(r.decision??'')) ||
      (Array.isArray(r.raw.claims)&&r.raw.claims.some(c=>c?.source_level==='self_report'))) return 'legacy-self-reported-or-L2';
  return 'unknown';
}
function marketReview(record,holds,now) {
  const raw=record.raw;
  if(!object(raw.market))return 'unknown';
  if(!Array.isArray(raw.sources)||raw.sources.some(s=>!object(s)||held(s.url,holds)))return 'source-restricted-or-incomplete';
  try{
    // Old market gate stays authoritative for its original schema. A valid
    // paid-count excerpt alone still does not prove net orders after refunds.
    const {parseCase}=require('../core-api/case-radar');
    const parsed=parseCase(raw,Date.parse(now));
    return parsed.market?.eligible===true?'legacy-gate-supported-net-refunds-unverified':'legacy-gate-not-met';
  }catch{return 'invalid-or-insufficient-market-evidence';}
}
function sumBy(arr, fn) {const result={}; for(const x of arr){const k=fn(x);result[k]=(result[k]||0)+1;}return result;}
function compareReview(corpus, profile, evaluateCandidate, now) {
  if(typeof evaluateCandidate!=='function') throw Error('evaluateCandidate is required');
  const records=corpus.records.map(r=>({...r,candidate:candidateFrom(r,corpus.holds)}));
  const dedup=deduplicate(records);
  const evaluated=records.map((r,i)=>{
    const scored=evaluateCandidate(profile,r.candidate,{now});
    if(!object(scored)||!Array.isArray(scored.checks)||!Array.isArray(scored.dimensions))throw Error('invalid evaluator result');
    const identified=meaningfulTitle(r.title)||!!triple(r.candidate);
    const known=[...Object.values(scored.fields||{}),...Object.values(scored.facts||{})].filter(x=>x?.value!=null).length;
    const excludedPrior=priorScreen(r);
    const hasHold=r.urls.some(u=>held(u,corpus.holds));
    // A material change must be explicitly recorded by the new contract, not
    // inferred from newer dates, scoring, arbitrary prose or new title.
    const materialChange='unknown'; // no authenticated change record in the existing archive contract
    const marketStatus=marketReview(r,corpus.holds,now);
    return {key:r.key,kind:r.kind,title:r.title,id:r.id,decision:r.decision,
      cluster:dedup.find(i),identified,nearReview:dedup.nearGroups.has(dedup.find(i)),
      historicalStatus:excludedPrior,materialChange,hasHold,knownFields:known,
      legacyTransactionLabel:archivedTransactionLabel(r),
      transaction:scored.actualPayment?.status??'unknown',
      marketStatus,
      matchStatus:scored.status,scoreKnown:known?scored.scoreKnown:null,maxPossible:scored.maxPossible,
      dimensions:scored.dimensions.map(d=>({id:d.id,score:d.score})),
      failedChecks:scored.checks.filter(c=>c.status==='fail').map(c=>c.id),
      unknownChecks:scored.checks.filter(c=>c.status==='unknown').map(c=>c.id),
      ownerEvidenceComplete:scored.validation?.complete===true,
      // No new net-order/refund-link contract exists in the historical records.
      // A score or legacy market schema must never grant a pilot.
      pilotEligible:false
    };
  });
  const groups=[...dedup.clusters.entries()].map(([id,members])=>{
    const rows=members.map(i=>evaluated[i]);
    const identified=rows.some(r=>r.identified);
    const priorRejected=rows.some(r=>r.historicalStatus==='historically-screened'||r.historicalStatus==='historically-dismissed');
    // This is a read-only review, not authority to reopen a historical case.
    // Legacy records lack an authenticated material-change contract.
    const viable=rows.filter(r=>r.identified&&r.knownFields>0&&!r.hasHold&&
      r.historicalStatus==='no-explicit-prior-rejection'&&r.matchStatus==='eligible'&&
      r.ownerEvidenceComplete&&r.unknownChecks.length===0&&r.failedChecks.length===0&&
      r.transaction==='supported'&&r.marketStatus==='legacy-gate-supported-net-refunds-unverified');
    let disposition='insufficient-evidence';
    if(!identified)disposition='unidentified-artifact';
    else if(priorRejected)disposition='historical-screened';
    else if(dedup.nearGroups.has(id))disposition='near-neighbor-human-review';
    else if(viable.length)disposition='owner-fit-review-only-net-refunds-unknown';
    return {id,members:rows.map(r=>r.key),title:rows.find(r=>r.identified)?.title??null,
      identified,priorRejected,disposition,representative:viable[0]?.key??rows[0].key};
  });
  const eligible=groups.filter(g=>g.disposition==='owner-fit-review-only-net-refunds-unknown');
  const byKey=new Map(evaluated.map(r=>[r.key,r]));
  // Do not present a top-N as if evidence supports it if fewer than three
  // fully gated distinct opportunities exist.
  eligible.sort((a,b)=>(byKey.get(b.representative).scoreKnown??0)-(byKey.get(a.representative).scoreKnown??0));
  return {
    schemaVersion:1,asOf:now,coverage:corpus.coverage,
    totals:{reviewedAppearances:evaluated.length,strictDuplicateGroups:groups.length,
      mergedAppearances:evaluated.length-groups.length,
      identifiedClusters:groups.filter(g=>g.identified).length,
      unidentifiedClusters:groups.filter(g=>!g.identified).length,
      historicalEliminatedClusters:groups.filter(g=>g.priorRejected).length,
      nearNeighborClusters:dedup.nearGroups.size, nearNeighborPairs:dedup.near.size,
      broadSharedUrlBuckets:dedup.broadSharedUrlBuckets,
      sourceHoldAppearances:evaluated.filter(r=>r.hasHold).length,
      appearancesWithStructuredEvidence:evaluated.filter(r=>r.knownFields>0).length,
      // Legacy evidence is never counted as a verified paid order. New
      // payment proof support is reported separately from real net windows.
      verifiedSameSkuNetWindowClusters:0,
      ownerFitReviewOnlyClusters:eligible.length,
      transactionEvidence:sumBy(evaluated,r=>r.transaction),
      legacyTransactionLabels:sumBy(evaluated,r=>r.legacyTransactionLabel),
      marketEvidence:sumBy(evaluated,r=>r.marketStatus),
      dispositions:sumBy(groups,g=>g.disposition),
      matchStatuses:sumBy(evaluated,r=>r.matchStatus)},
    top3:null,
    top3Reason:'no three candidates satisfy independently verified same-SKU net windows; owner-fit evidence cannot replace the pilot gate',
    records:evaluated,groups,nearNeighbors:[...dedup.near.entries()].map(([pair,reasons])=>({clusters:pair.split(':').map(Number),reasons:[...reasons]}))
  };
}
function writePrivateReport(dirInput, report) {
  const dir=path.resolve(dirInput);
  // Refuse files in the repository, symlink directories, or a public/shareable
  // output directory. CLI is designed for a new, private report directory.
  if(dir===REPO||dir.startsWith(REPO+path.sep))throw Error('report must be outside repository');
  fs.mkdirSync(dir,{recursive:true,mode:0o700});
  if(fs.realpathSync(dir)!==dir || (fs.statSync(dir).mode&0o077)!==0)throw Error('report directory must be private (0700), no symlinks');
  const reportPath=path.join(dir,'owner-history-review.json');
  const summaryPath=path.join(dir,'owner-history-review-summary.json');
  function write(file,data){
    const tmp=file+'.'+crypto.randomBytes(8).toString('hex')+'.tmp';
    fs.writeFileSync(tmp,JSON.stringify(data,null,2)+'\n',{flag:'wx',mode:0o600});
    fs.renameSync(tmp,file);
  }
  write(reportPath,report);
  write(summaryPath,{schemaVersion:report.schemaVersion,asOf:report.asOf,coverage:report.coverage,
    totals:report.totals,top3:report.top3,top3Reason:report.top3Reason});
}
function buildRuntimeIndex(corpus,report) {
  const {makeEntry,holdEntry,makeManifest}=require('../core-api/owner-history-index');
  const resultByKey=new Map(report.records.map(r=>[r.key,r]));
  const entries=[];
  for(const r of corpus.records){
    const result=resultByKey.get(r.key);
    if(!result)continue;
    const candidate=candidateFrom(r,corpus.holds);
    let status='unknown',reason='insufficient-evidence';
    if(result.historicalStatus==='historically-screened'||result.historicalStatus==='historically-dismissed'){
      status='rejected';reason=result.historicalStatus==='historically-dismissed'?'historical-dismissed':'historical-screened';
    }else if(result.historicalStatus==='not-executed-or-blocked'){status='unexecuted';reason='not-executed';}
    else if(result.historicalStatus==='outside-radar-task'){status='unknown';reason='outside-radar';}
    else if(result.identified){status='observed';reason='known-observation';}
    else reason='unidentified-artifact';
    const e=makeEntry({title:r.title,sources:r.urls,candidate,
      ...(typeof r.raw.sku==='string'&&typeof r.raw.seller==='string'?{sku:{value:r.raw.sku,namespace:r.raw.seller}}:{})},
      {key:r.key,status,reason});
    if(e)entries.push(e);
  }
  for(const u of corpus.holds.urls){const e=holdEntry(u);if(e)entries.push(e);}
  for(const d of corpus.holds.domains){const e=holdEntry(d,{domain:true});if(e)entries.push(e);}
  for(const label of corpus.holds.labels||[]){const e=holdEntry(label,{label:true});if(e)entries.push(e);}
  return makeManifest(entries,{archiveFiles:report.coverage.archiveFiles,
    additionalIndexedFiles:report.coverage.additionalIndexedFiles,primaryRoundDirectories:report.coverage.primaryRoundDirectories,
    historyRows:report.coverage.indexRows,historyMatched:report.coverage.indexMatched,holdRows:report.coverage.sourceExclusionRows,
    holdUnresolved:report.coverage.sourceExclusionUnresolved,holdLabels:report.coverage.sourceExclusionLabels,boardTasks:report.coverage.boardTasks,
    boardModules:report.coverage.boardModules,reviewedAppearances:report.totals.reviewedAppearances,readErrors:report.coverage.errors.length});
}
function writeRuntimeIndex(dirInput,manifest){
  const dir=path.resolve(dirInput);
  if(dir===REPO||dir.startsWith(REPO+path.sep)||fs.realpathSync(dir)!==dir||(fs.statSync(dir).mode&0o077)!==0)throw Error('private report directory required');
  const file=path.join(dir,'owner-history-index.private.json');
  const tmp=file+'.'+crypto.randomBytes(8).toString('hex')+'.tmp';
  fs.writeFileSync(tmp,JSON.stringify(manifest)+'\n',{flag:'wx',mode:0o600});
  fs.renameSync(tmp,file);
}
function runCLI(argv) {
  const opts={};
  for(let i=0;i<argv.length;i+=2){
    if(!['--archive-root','--board-dir','--profile','--out','--as-of'].includes(argv[i])||!argv[i+1])throw Error('Usage: --archive-root DIR --board-dir DIR --profile FILE --out PRIVATE_DIR --as-of YYYY-MM-DD');
    opts[argv[i]]=argv[i+1];
  }
  for(const name of ['--archive-root','--board-dir','--profile','--out','--as-of'])if(!opts[name])throw Error('missing '+name);
  const profileFile=path.resolve(opts['--profile']);
  if(profileFile===REPO||profileFile.startsWith(REPO+path.sep))throw Error('profile must be outside repository');
  const raw=readJSON(profileFile);
  const {normalizeProfile}=require('../core-api/owner-profile');
  const {evaluateCandidate}=require('../core-api/owner-match');
  const profile={revision:raw.revision||1,...normalizeProfile(raw)};
  const corpus=readCorpus(opts['--archive-root'],opts['--board-dir']);
  const report=compareReview(corpus,profile,evaluateCandidate,opts['--as-of']);
  writePrivateReport(opts['--out'],report);
  const manifest=buildRuntimeIndex(corpus,report);
  writeRuntimeIndex(opts['--out'],manifest);
  // No historical title, URL, owner statement/digest, or personal data in stdout.
  console.log(JSON.stringify({archiveFiles:report.coverage.archiveFiles,primaryRoundDirectories:report.coverage.primaryRoundDirectories,
    boardTasks:report.coverage.boardTasks,boardModules:report.coverage.boardModules,totals:report.totals,
    top3Available:report.top3!==null,readErrors:report.coverage.errors.length,
    indexEntries:manifest.entries.length,holdUnresolved:manifest.coverage.holdUnresolved},null,2));
}
if(require.main===module){
  try{runCLI(process.argv.slice(2));}catch(err){console.error('History review failed:',err.message);process.exitCode=1;}
}
module.exports={canonicalURL,holdIndex,held,readCorpus,candidateFrom,deduplicate,priorScreen,compareReview,writePrivateReport,buildRuntimeIndex,writeRuntimeIndex};
