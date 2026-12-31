import fs from 'node:fs';
import {createHash} from 'node:crypto';

const HOUR=3600000,MAX_BODY=1024*1024,iso=n=>new Date(n).toISOString();
const CATALOGUE=[
 {id:'fujian-official',provider:'福建省文化和旅游厅 · A级景区历史名录',url:'https://wlt.fujian.gov.cn/zwgk/sjfb/cgcx/AJJQ/',
  endpoint:'https://wlt.fujian.gov.cn/zwgk/sjfb/cgcx/AJJQ/202601/P020260105588644254919.xlsx',
  sha256:'d4548f696b4a85f965f622527d238d13ffc7a00a72ef17884e3c30937809a622',bytes:46018,count:554,publishedDate:'2026-01-05',snapshotDate:'2025-12-31',
  province:'福建省',asset:'travel-fujian-facts.json',mime:/application\/(?:vnd\.openxmlformats-officedocument\.spreadsheetml\.sheet|octet-stream)\b/i},
 {id:'beijing-official',provider:'北京市文化和旅游局 · A级景区历史名录',url:'https://whlyj.beijing.gov.cn/ggfw/ly/202511/t20251119_4287815.html',
  endpoint:'https://whlyj.beijing.gov.cn/ggfw/ly/202511/t20251119_4287815.html',
  sha256:'17115cde4a19271a6ef21032065c68a3b663d2822b851fd7882a315caf992b58',bytes:108776,count:205,publishedDate:'2025-10-21',snapshotDate:null,
  province:'北京市',asset:'travel-beijing-facts.json',mime:/text\/html\b/i,
  termsUrl:'https://whlyj.beijing.gov.cn/spxx/flsm/202003/t20200331_1755071.html'}
];
const PUBLIC_KEYS=['id','provider','url','endpoint','termsUrl','publishedDate','snapshotDate','count'];
const factsById=new Map();
const validText=(v,len)=>typeof v==='string'&&v.trim()&&v.length<=len&&!/[\u0000-\u001f\u007f]/.test(v);
const dateOnly=v=>typeof v==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(v)&&Number.isFinite(Date.parse(v))&&new Date(v).toISOString().slice(0,10)===v;
const clean=v=>typeof v==='string'?v.normalize('NFKC').replace(/\s+/g,' ').trim():'';
const stableId=(source,row)=>source.id.slice(0,2)+'-'+createHash('sha256').update([source.id,row.province,row.city,row.district,row.name].map(clean).join('|')).digest('hex').slice(0,24);
function loadFacts(source){
 // The committed assets contain only independently extracted factual fields,
 // not the supplier XLSX/HTML. Runtime verifies exact public source bytes
 // before using these facts. A changed source requires a new reviewed revision.
 const value=JSON.parse(fs.readFileSync(new URL('./'+source.asset,import.meta.url),'utf8'));
 const meta=value.source;
 if(!meta||meta.url!==source.endpoint||meta.sha256!==source.sha256||meta.publishedAt!==source.publishedDate||meta.asOf!==source.snapshotDate||
    !Array.isArray(value.rows)||value.rows.length!==source.count)throw Error('官方历史名录固定事实校验失败');
 const ids=new Set();
 const rows=value.rows.map(row=>{
   if(!row||!validText(row.name,180)||!validText(row.province,20)||clean(row.province)!==source.province||
      (row.city!=null&&!validText(row.city,100))||(row.district!=null&&!validText(row.district,100))||
      !/^[1-5]A$/.test(row.grade)||!(row.announcementDate===null||dateOnly(row.announcementDate))||
      !Number.isInteger(row.rowNumber)||row.rowNumber<1||row.rowNumber>2000)throw Error('官方名录事实字段校验失败');
   const id=stableId(source,row);
   if(ids.has(id))throw Error('官方名录事实身份重复');ids.add(id);
   return Object.freeze({id,name:clean(row.name),province:clean(row.province),city:clean(row.city)||null,district:clean(row.district)||null,grade:row.grade,announcementDate:row.announcementDate,rowNumber:row.rowNumber});
 });
 return Object.freeze(rows);
}
export const PINNED_SOURCES=Object.freeze(CATALOGUE.map(source=>{
 factsById.set(source.id,{source,rows:loadFacts(source)});
 const meta=Object.fromEntries(PUBLIC_KEYS.filter(k=>source[k]!==undefined).map(k=>[k,source[k]]));
 return Object.freeze({...meta,license:'个人资料参考，仅地名、行政区域、历史等级、公告日期与原址；无商业转载许可',
  cadence:'独立手动核对固定历史版本；有效应答后至少24小时冷却；非实时',
  reuse:'公开官方名录客观事实（不复制原始表、正文、图片、联系方式或第三方详细链接）'});
}));
const retryDelay=(v,now)=>{if(!v)return 0;const n=/^\d+$/.test(v.trim())?Number(v)*1000:Date.parse(v)-now;return Number.isFinite(n)&&n>0?Math.min(n,8640000000000000-now):0;};
const failure=(status,message,nextAllowedAt)=>({status,message,nextAllowedAt,rows:[]});
// Pure projection of the already reviewed factual asset (does not indicate a
// network request). The collector publishes these rows only after byte equality.
export function buildPinnedRows(id,at){
 const item=factsById.get(id);if(!item)throw Error('仅允许固定官方名录');
 const {source,rows}=item;
 const observedAt=iso(at);
 return rows.map(fact=>({id:fact.id,entityId:fact.id,sourceId:source.id,indexStatus:'observed',
   place:fact.name,region:[fact.province,fact.city===fact.province?null:fact.city,fact.district].filter(Boolean).join('·'),country:'中国',
   adminNames:{province:fact.province,city:fact.city,district:fact.district},category:'attraction',
   seasons:[],months:[],seasonBasis:null,publishedDate:source.publishedDate,snapshotDate:source.snapshotDate,announcementDate:fact.announcementDate,grade:fact.grade,eventDate:null,
   provider:source.provider,sourceUrl:source.endpoint,summary:'官方历史名录所列景区；现时评级、适游季和开放状态待核实。',
   sourceLocator:(id==='fujian-official'?'A级景区 工作表第':'官方名单第')+fact.rowNumber+'行',sourceUpdatedAt:null,observedAt,
   evidence:'source-read',license:'个人资料参考，仅短事实和原链接；无商业转载许可',licenseUrl:source.termsUrl||null,event:'reference',currentStatus:'unknown',isLive:false,validUntil:null}));
}
export function matchPinnedFingerprint(bytes,expected){
 return Buffer.isBuffer(bytes)&&bytes.length===expected.bytes&&bytes.length<=MAX_BODY&&createHash('sha256').update(bytes).digest('hex')===expected.sha256;
}
export async function readPinnedTravel(id,{fetcher=fetch,now=Date.now}={}){
 const item=factsById.get(id);if(!item)throw Error('仅允许固定官方名录');
 const {source}=item;
 try{
  const r=await fetcher(source.endpoint,{redirect:'manual',credentials:'omit',cache:'no-store',signal:AbortSignal.timeout(20000),
   headers:{Accept:id==='fujian-official'?'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet, application/octet-stream':'text/html','User-Agent':'GPMSeasonalTravel/1.3 (personal workspace; public reference check)'}});
  const received=now(),until=blocked=>iso(received+Math.max(blocked?24*HOUR:600000,retryDelay(r.headers.get('retry-after'),received)));
  if(!r.ok){await r.body?.cancel();const blocked=[401,403,429].includes(r.status)||(r.status>=300&&r.status<400);
   return failure(blocked?'blocked':'unavailable',source.provider+' HTTP '+r.status+'；停止，不自动切源',until(blocked));}
  if(!source.mime.test(r.headers.get('content-type')||'')){await r.body?.cancel();return failure('blocked','来源格式不符；停止',until(true));}
  let n=0;const chunks=[];
  for await(const c of r.body){n+=c.length;if(n>MAX_BODY)throw Error('超出来源大小上限');chunks.push(c);}
  const body=Buffer.concat(chunks);
  if(!matchPinnedFingerprint(body,source)||(id==='fujian-official'&&body.subarray(0,4).toString('hex')!=='504b0304'))
   return failure('version_changed','官方名录原始字节与已核历史版本不同，待另行核对；旧资料保留，不自动重试',until(true));
  // Exact byte identity is the evidence that this version matches the vetted
  // facts; no untrusted ZIP/XML/HTML execution or extraction in production.
  const output=buildPinnedRows(id,now());
  return {status:'success',rows:output,rawCount:output.length,missingCount:0,sourceDigest:source.sha256,
    message:source.provider+'：核对历史固定版本 '+output.length+' 条；非当前开放、季节或实时客流，是否新增由当前资料库判定',
    nextAllowedAt:iso(now()+Math.max(24*HOUR,retryDelay(r.headers.get('retry-after'),now())))};
 }catch(e){const code=e?.cause?.code||e?.code;return failure('unavailable',typeof code==='string'&&/^[A-Z0-9_]{1,40}$/.test(code)?'名录传输失败（'+code+'）；不重试':'名录读取或验证失败；不重试',iso(now()+600000));}
}
