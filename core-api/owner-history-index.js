'use strict';

// Append-only, private, hash-only history index. No network calls, DB
// connections, exports of old observations or implicit imports on startup.
const {createHash}=require('node:crypto');
const HEX=/^[0-9a-f]{64}$/;
const ALIAS=/^(identity|title|url|url-path|domain|sku|label):[0-9a-f]{64}$/;
const STATUSES=new Set(['rejected','held','observed','unknown','unexecuted']);
const REASONS=new Set(['historical-screened','historical-dismissed','source-hold','known-observation',
  'insufficient-evidence','not-executed','outside-radar','unidentified-artifact']);
const hash=v=>createHash('sha256').update(String(v),'utf8').digest('hex');
const obj=v=>!!v&&typeof v==='object'&&!Array.isArray(v);
const limitStr=(v,n)=>typeof v==='string'&&v.trim()&&v.length<=n?v.trim():null;
const norm=v=>typeof v==='string'?v.normalize('NFKC').toLowerCase().replace(/[\p{P}\p{S}\s]/gu,''):'';
const unique=a=>[...new Set(a)].sort();
const fail=(msg,status=400)=>{throw Object.assign(new Error(msg),{status});};
const isDate=v=>typeof v==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(v)&&Number.isFinite(Date.parse(v))&&new Date(v).toISOString().slice(0,10)===v;
function canonicalURL(raw) {
  const v=limitStr(raw,1500);if(!v)return null;
  try {
    const u=new URL(v);
    if(!['http:','https:'].includes(u.protocol)||u.username||u.password||u.port||
      !u.hostname.includes('.')||/\.(local|localhost|internal|lan|invalid)$/.test(u.hostname)||
      [...u.searchParams.keys()].some(k=>/token|secret|password|authorization|api.?key|signature|sessionid/i.test(k)))return null;
    u.protocol='https:';u.hostname=u.hostname.replace(/^www\./i,'').toLowerCase();
    for(const k of [...u.searchParams.keys()])if(/^(?:utm_.*|gclid|fbclid|msclkid|ref_src|hl|lang|locale)$/i.test(k))u.searchParams.delete(k);
    u.searchParams.sort();u.hash='';if(u.pathname.length>1)u.pathname=u.pathname.replace(/\/$/,'');
    return u.href;
  }catch{return null;}
}
const alias=(kind,value)=>kind+':'+hash(value);
function valueText(v) {
  if(typeof v==='string')return limitStr(v,500);
  return obj(v)?limitStr(v.name??v.description??v.summary??v.customer??v.pain??v.delivery,500):null;
}
function field(c,k){return valueText(c?.fields?.[k]?.value);}
function termsFor(values){
  const terms=[];
  for(const v of values){
    const n=norm(v);if(n.length<3)continue;
    for(let i=0;i<n.length-2;i++)terms.push(hash(n.slice(i,i+3)));
  }
  return unique(terms).slice(0,600);
}
function isGeneric(v){
  const n=norm(v);
  return n.length<6||/^(?:主|root|数字(?:工具|产品|端)?|移动(?:端|产品)?|生活硬件|硬件|实体(?:硬件|商品)?|电商(?:市场)?|独立(?:创业|开发|经营)?|专业服务|服务|贸易|经营)(?:取证|补充|席|筛查|复盘|检索)*$/iu.test(n);
}
function identity(input) {
  if(!obj(input))fail('invalid history lookup');
  const c=obj(input.assessment_input)?input.assessment_input:
    obj(input.candidate)?input.candidate:input;
  const kase=obj(input.case)?input.case:{};
  const customer=limitStr(input.customer,500)||field(c,'payingCustomer');
  const pain=limitStr(input.pain,500)||field(c,'purchaseReason');
  const delivery=limitStr(input.delivery,500)||field(c,'productOrService');
  const title=limitStr(input.title,500)||limitStr(kase.title,500);
  const rawSources=Array.isArray(input.sources)?input.sources:
    [...(Array.isArray(c.sources)?c.sources:[]),...(Array.isArray(kase.sources)?kase.sources:[])];
  if(rawSources.length>100)fail('too many sources');
  const resolved=rawSources.map(s=>canonicalURL(obj(s)?s.url:s));
  const invalidSources=resolved.filter(x=>!x).length;
  const urls=unique(resolved.filter(Boolean));
  const aliases=[];
  const n=[customer,pain,delivery].map(norm);
  if(n.every(v=>v.length>=2))aliases.push(alias('identity',n.join('|')));
  if(title&&!isGeneric(title))aliases.push(alias('title',norm(title)));
  // Origins in different sources may share a SKU string, so require namespace.
  const explicit= obj(input.sku)?input.sku:null;
  const sku=limitStr(explicit?.value,200)||limitStr(c?.fields?.productOrService?.value?.sku,200);
  const namespace=limitStr(explicit?.namespace,200)||limitStr(c?.fields?.productOrService?.value?.seller,200);
  if(sku&&namespace)aliases.push(alias('sku',norm(namespace)+'|'+norm(sku)));
  const labels=[];
  for(const text of [title,customer,pain,delivery,namespace]){
    if(text){labels.push(norm(text));for(const word of text.match(/[A-Za-z][A-Za-z0-9_-]{2,80}/g)||[])labels.push(norm(word));}
  }
  for(const url of urls){
    aliases.push(alias('url',url));
    const parsed=new URL(url);
    aliases.push(alias('url-path',parsed.origin+parsed.pathname));
    let host=parsed.hostname;
    labels.push(...host.split('.'),...parsed.pathname.split('/').map(norm));
    while(host.includes('.')){aliases.push(alias('domain',host));host=host.slice(host.indexOf('.')+1);}
    if(sku)aliases.push(alias('sku',new URL(url).hostname+'|'+norm(sku)));
  }
  for(const label of unique(labels.map(norm)).filter(x=>x.length>=3).slice(0,200))aliases.push(alias('label',label));
  const sorted=unique(aliases);
  const material=input.materialChange;
  let materialDigest=null,materialEntries=[];
  if(material!=null){
    if(!obj(material)||!Array.isArray(material.entryKeys)||material.entryKeys.length<1||material.entryKeys.length>100||
      !material.entryKeys.every(x=>HEX.test(x))||!limitStr(material.explanation,2000)||
      !canonicalURL(material.evidenceSource)||!isDate(material.observedAt)||
      Date.parse(material.observedAt)>Date.now())fail('material change requires specific dated evidence and prior match IDs');
    if(!urls.includes(canonicalURL(material.evidenceSource)))fail('material change source must be in the checked sources');
    materialEntries=unique(material.entryKeys);
    materialDigest=hash(JSON.stringify([materialEntries,material.explanation.trim(),canonicalURL(material.evidenceSource),material.observedAt]));
  }
  const terms=termsFor([customer,pain,delivery,title]);
  return {aliases:sorted,terms,candidateDigest:hash(JSON.stringify([sorted,terms])),invalidSources,
    materialDigest,materialEntries,hasIdentity:sorted.some(x=>x.startsWith('identity:')||x.startsWith('title:')||x.startsWith('sku:'))};
}
function makeEntry(input,{key,status,reason}={}){
  if(!STATUSES.has(status)||!REASONS.has(reason)||!limitStr(key,1000))fail('invalid history row');
  const i=identity(input);
  // Domain aliases are only held for domain-wide restrictions, not every
  // candidate from a platform (which would incorrectly block the platform).
  const aliases=i.aliases.filter(a=>!a.startsWith('domain:')&&!a.startsWith('label:')&&!a.startsWith('url-path:'));
  if(!aliases.length&&!i.terms.length)return null;
  return {entryKey:hash(JSON.stringify([key,status,reason,aliases,i.terms])),status,reason,aliases,terms:i.terms};
}
function holdEntry(raw,{domain=false,label=false}={}){
  let value=label?norm(raw):domain?limitStr(raw,200)?.toLowerCase().replace(/^www\./,''):canonicalURL(raw);
  let kind=label?'label':domain?'domain':'url';
  if(!value&&!domain&&!label){
    // Existing restricted URL may contain a credential query key. Never
    // preserve its value; block the sanitized exact pathname instead.
    try{
      const u=new URL(raw);u.username='';u.password='';u.search='';u.hash='';
      const sanitized=canonicalURL(u.href);
      if(sanitized){const p=new URL(sanitized);value=p.origin+p.pathname;kind='url-path';}
    }catch{}
  }
  if(!value)return null;
  const aliases=[alias(kind,value)];
  return {entryKey:hash(JSON.stringify(['hold',aliases])),status:'held',reason:'source-hold',aliases,terms:[]};
}
function validateEntry(e) {
  return obj(e)&&HEX.test(e.entryKey)&&STATUSES.has(e.status)&&REASONS.has(e.reason)&&
    Array.isArray(e.aliases)&&e.aliases.length<=500&&e.aliases.every(a=>ALIAS.test(a))&&
    Array.isArray(e.terms)&&e.terms.length<=600&&e.terms.every(a=>HEX.test(a));
}
function makeManifest(entries,coverage) {
  if(!Array.isArray(entries)||entries.length>200000||!entries.every(validateEntry))fail('invalid history index');
  const sorted=[...new Map(entries.map(e=>[e.entryKey,{entryKey:e.entryKey,status:e.status,reason:e.reason,aliases:unique(e.aliases),terms:unique(e.terms)}])).values()]
    .sort((a,b)=>a.entryKey.localeCompare(b.entryKey));
  // Numeric aggregate metadata only, not history or personal profile prose.
  const counts=Object.fromEntries(Object.entries(coverage||{}).filter(([k,v])=>/^[a-zA-Z][a-zA-Z0-9]*$/.test(k)&&Number.isSafeInteger(v)&&v>=0).sort());
  return {version:1,batchId:hash(JSON.stringify([1,counts,sorted])),coverage:counts,entries:sorted};
}
function validatedManifest(raw){
  if(!obj(raw)||raw.version!==1||!Array.isArray(raw.entries)||!raw.entries.length)fail('empty or invalid history index');
  const result=makeManifest(raw.entries,raw.coverage);
  if(raw.batchId!==result.batchId||result.entries.length!==raw.entries.length)fail('index digest mismatch or duplicate entry');
  return result;
}
function overlap(a,b){const sb=new Set(b);return a.filter(v=>sb.has(v));}
function nearScore(a,b){const n=overlap(a,b).length;return n/(a.length+b.length-n||1);}
function classify(query,rows,{batchId,approved=false,truncated=false}={}){
  const exactRejected=[],exactKnown=[],held=[],near=[];
  for(const e of rows){
    const hits=overlap(query.aliases,e.aliases);
    if(e.status==='held'&&hits.length){held.push(e.entryKey);continue;}
    if(hits.some(x=>x.startsWith('identity:')||x.startsWith('title:')||x.startsWith('sku:'))){
      (e.status==='rejected'?exactRejected:exactKnown).push(e.entryKey);continue;
    }
    if(hits.some(x=>x.startsWith('url:'))||nearScore(query.terms,e.terms)>=0.68)near.push(e.entryKey);
  }
  const blocking=unique([...exactRejected,...exactKnown,...near]);
  const result={indexReady:!!batchId,batchId:batchId??null,
    matchCounts:{held:held.length,rejected:exactRejected.length,known:exactKnown.length,near:near.length},
    matchIds:unique([...held,...blocking]).slice(0,100)};
  if(!batchId)return {...result,status:'unavailable',reasonCode:'history-index-not-imported'};
  if(held.length)return {...result,status:'stop',reasonCode:'restricted-source'};
  if(query.invalidSources)return {...result,status:'human_review',reasonCode:'invalid-or-unverifiable-source'};
  if(truncated)return {...result,status:'human_review',reasonCode:'too-many-potential-matches'};
  if(!query.hasIdentity)return {...result,status:'human_review',reasonCode:'missing-stable-customer-pain-delivery-or-item'};
  if(blocking.length&&approved&&blocking.every(k=>query.materialEntries.includes(k)))return {...result,status:'approved_revisit',reasonCode:'owner-approved-specific-material-change'};
  if(exactRejected.length)return {...result,status:query.materialDigest?'human_review':'stop',reasonCode:'historically-rejected'};
  if(exactKnown.length||near.length)return {...result,status:'human_review',reasonCode:'prior-case-or-semantic-neighbor'};
  return {...result,status:'clear',reasonCode:'no-index-match'};
}
function lookupManifest(manifest,input) {
  const m=validatedManifest(manifest),q=identity(input);
  return classify(q,m.entries,{batchId:m.batchId});
}
async function importIndex(pool,raw,{isOwner=false}={}){
  if(isOwner!==true)fail('owner approval required for history index import',403);
  const m=validatedManifest(raw);
  const client=await pool.connect();
  try{
    await client.query('BEGIN');
    await client.query('SELECT pg_advisory_xact_lock(194833771)');
    await client.query('INSERT INTO owner_history_index_batches(batch_id,schema_version,coverage) VALUES($1,1,$2::jsonb) ON CONFLICT DO NOTHING',[m.batchId,JSON.stringify(m.coverage)]);
    // Explicit caller, bounded batches and append-only inserts. Old rejected
    // entries survive every later import; no UPDATE/DELETE path exists.
    for(let i=0;i<m.entries.length;i+=500){
      const batch=m.entries.slice(i,i+500).map(e=>({entry_key:e.entryKey,status:e.status,reason:e.reason,aliases:e.aliases,terms:e.terms}));
      await client.query(`INSERT INTO owner_history_index_entries(entry_key,batch_id,status,reason,aliases,terms)
        SELECT x.entry_key,$1,x.status,x.reason,x.aliases,x.terms
        FROM jsonb_to_recordset($2::jsonb) AS x(entry_key text,status text,reason text,aliases text[],terms text[])
        ON CONFLICT DO NOTHING`,[m.batchId,JSON.stringify(batch)]);
    }
    await client.query('COMMIT');
    return {batchId:m.batchId,entries:m.entries.length};
  }catch(e){try{await client.query('ROLLBACK');}catch{}throw e;}finally{client.release();}
}
async function loadMatches(executor,q){
  const b=await executor.query('SELECT batch_id FROM owner_history_index_batches ORDER BY imported_at DESC,batch_id DESC LIMIT 1');
  const batchId=b.rows[0]?.batch_id;
  if(!batchId)return {batchId:null,rows:[],truncated:false};
  // An indexed exact source/identity lookup is always considered, while a
  // capped near-neighbor search fails closed if excessive.
  const exact=await executor.query('SELECT entry_key,status,reason,aliases,terms FROM owner_history_index_entries WHERE aliases && $1::text[] LIMIT 1001',[q.aliases]);
  const semantic=await executor.query(`SELECT entry_key,status,reason,aliases,terms
    FROM owner_history_index_entries WHERE terms && $1::text[]
      AND cardinality(ARRAY(SELECT unnest(terms) INTERSECT SELECT unnest($1::text[]))) >= 0.68 * greatest(cardinality(terms),cardinality($1::text[]))
    LIMIT 1001`,[q.terms]);
  const rows=[...new Map([...exact.rows,...semantic.rows].map(e=>[e.entry_key,{entryKey:e.entry_key,status:e.status,reason:e.reason,aliases:e.aliases,terms:e.terms}])).values()];
  return {batchId,rows,truncated:exact.rows.length>1000||semantic.rows.length>1000};
}
async function lookup(executor,body) {
  const q=identity(body);
  const matches=await loadMatches(executor,q);
  let approved=false;
  if(matches.batchId&&q.materialDigest){
    const a=await executor.query(`SELECT entry_keys FROM owner_history_change_approvals
      WHERE batch_id=$1 AND candidate_digest=$2 AND material_digest=$3`,[matches.batchId,q.candidateDigest,q.materialDigest]);
    approved=a.rows.some(r=>q.materialEntries.every(x=>r.entry_keys.includes(x))&&r.entry_keys.length===q.materialEntries.length);
  }
  return classify(q,matches.rows,{...matches,approved});
}
async function checkIntake(executor,body){
  // Caller uses a dedicated transaction. This prevents an import from
  // changing the checked index between the lookup and intake commit.
  await executor.query('SELECT pg_advisory_xact_lock(194833771)');
  const res=await lookup(executor,body);
  if(!['clear','approved_revisit'].includes(res.status))fail('history gate: '+res.reasonCode,409);
  // approved_revisit is not pilot approval; caller still enforces market,
  // source, owner-match, and human-review gates.
  return res;
}
async function approveMaterialChange(pool,body,{isOwner=false}={}){
  if(isOwner!==true)fail('owner approval required',403);
  const q=identity(body);
  if(!q.materialDigest||!q.hasIdentity)fail('material change evidence required');
  const client=await pool.connect();
  try{
    await client.query('BEGIN');
    await client.query('SELECT pg_advisory_xact_lock(194833771)');
    const matches=await loadMatches(client,q);
    const current=classify(q,matches.rows,matches);
    if(!matches.batchId||matches.truncated||current.matchCounts.held||!current.matchIds.length||
      current.matchCounts.rejected+current.matchCounts.known+current.matchCounts.near>100||
      current.matchIds.length!==q.materialEntries.length||
      current.matchIds.some(k=>!q.materialEntries.includes(k)))fail('cannot approve stale, restricted, incomplete or unmatched historical change',409);
    const key=hash(JSON.stringify([matches.batchId,q.candidateDigest,q.materialDigest,q.materialEntries]));
    await client.query(`INSERT INTO owner_history_change_approvals(approval_key,batch_id,candidate_digest,material_digest,entry_keys,actor)
      VALUES($1,$2,$3,$4,$5::text[],'owner') ON CONFLICT DO NOTHING`,[key,matches.batchId,q.candidateDigest,q.materialDigest,q.materialEntries]);
    await client.query('COMMIT');
    return {approved:true,batchId:matches.batchId};
  }catch(e){try{await client.query('ROLLBACK');}catch{}throw e;}finally{client.release();}
}
module.exports={canonicalURL,identity,makeEntry,holdEntry,makeManifest,validatedManifest,lookupManifest,importIndex,lookup,checkIntake,approveMaterialChange};
