import fs from 'node:fs';
import path from 'node:path';
import {createHash, randomUUID} from 'node:crypto';
import {REGIONS,projectTravelRegion} from './travel-regions.mjs';
import {PINNED_SOURCES,readPinnedTravel} from './travel-pinned-sources.mjs';
import {NATIONAL_REFERENCE_SOURCE,projectNationalReferences} from './travel-national-references.mjs';

const SEASONS = ['spring','summer','autumn','winter'];
const CATEGORIES = ['scenery','nature','food','notice'];
const MAX_BODY = 1024 * 1024, MAX_HISTORY = 20, MAX_IMPORT = 200, MAX_ROWS = 1000, MAX_TOTAL_ROWS = 5000;
const HOUR = 3600000;
export const OPEN_SOURCE = Object.freeze({
  id:'wikidata-cn', provider:'Wikidata 首批公开实体索引', url:'https://www.wikidata.org/wiki/Help:Data_access',
  endpoint:'https://www.wikidata.org/w/api.php', license:'CC0', termsUrl:'https://www.wikidata.org/wiki/Wikidata:Licensing',
  cadence:'手动触发；成功后至少1小时冷却；非实时', reuse:'公开结构化数据（不含图片或文章）'
});
export const WUHAN_SOURCE=Object.freeze({
  id:'wuhan-official',provider:'武汉市文化和旅游局 · 历史景区公告',
  url:'https://wlj.wuhan.gov.cn/zwgk_27/zwdt/tzgg/202511/t20251107_2673525.shtml',
  endpoint:'https://wlj.wuhan.gov.cn/zwgk_27/zwdt/tzgg/202511/t20251107_2673525.shtml',
  license:'个人资料参考：仅地名、区名、公告日期与短事实链接，不复制文章、图片',
  cadence:'独立手动核对固定历史公告；有效应答后至少1小时冷却；非实时',
  reuse:'官方公告事实与原址（不声称开放数据许可或商业转载授权）'
});
const WH_TITLE='关于确定6家旅游景区为国家3A级旅游景区的公告';
const WH_DATE='2025-11-07';
const WH_ITEMS=[
 ['wh-20251107-1','经开区','中润趣谷景区'],
 ['wh-20251107-2','黄陂区','木兰蝴蝶谷景区'],
 ['wh-20251107-3','蔡甸区','十里莲华养心谷景区'],
 ['wh-20251107-4','新洲区','梦里原乡·红糖小镇景区'],
 ['wh-20251107-5','洪山区','合美术馆'],
 ['wh-20251107-6','江汉区','江汉关博物馆']
];
const TRAVEL_SOURCES=[OPEN_SOURCE,WUHAN_SOURCE,...PINNED_SOURCES];
const travelSourceIds=TRAVEL_SOURCES.map(s=>s.id);
const sourceFor=id=>TRAVEL_SOURCES.find(s=>s.id===id);
const nestedKeys={'wuhan-official':'wuhan','fujian-official':'fujian','beijing-official':'beijing','guangdong-official':'guangdong','yunnan-official':'yunnan','hebei-official':'hebei','gansu-official':'gansu'};
// Ten exact public entities observed in a successful wbgetentities request.
// Supporting type/administrative entities are evidence for these ten, never extra destinations.
const CATALOGUE=Object.freeze({
  Q107635:'scenery',Q36034:'scenery',Q502371:'scenery',Q4111:'nature',
  Q6127173:'food',Q1298577:'food',Q10520838:'food',Q1133123:'food',Q832338:'food',Q16866142:'food'
});
const TYPE_CATEGORY=Object.freeze({
  Q8502:'scenery',Q23397:'scenery',Q34038:'scenery',Q46831:'scenery',
  Q46169:'nature',Q473972:'nature',Q746549:'food',Q19861951:'food',Q1156995:'food'
});
const SUPPORT_IDS=['Q700618','Q1361258','Q609980','Q40956','Q4970','Q19770','Q11523764','Q8733',...Object.keys(TYPE_CATEGORY)];
const REQUEST_IDS=[...new Set([...Object.keys(CATALOGUE),...SUPPORT_IDS])];
const validEntityId=id=>typeof id==='string'&&/^Q[1-9]\d{0,12}$/.test(id);
const claimIds=(e,p)=>(Array.isArray(e?.claims?.[p])?e.claims[p]:[])
  .filter(c=>c?.rank!=='deprecated'&&c?.mainsnak?.snaktype==='value')
  .map(c=>c.mainsnak?.datavalue).filter(d=>d?.type==='wikibase-entityid'&&d?.value?.['entity-type']==='item')
  .map(d=>d.value.id).filter(validEntityId);
const entityLabel=e=>{
  const label=e?.labels?.['zh-hans']?.value||e?.labels?.zh?.value||e?.labels?.en?.value;
  return typeof label==='string'&&label.trim()&&label.length<=100&&!/^Q\d+$/.test(label)&&!/[\u0000-\u001f\u007f]/.test(label)?label.trim():null;
};
const entityDate=e=>typeof e?.modified==='string'&&/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?Z$/.test(e.modified)&&Number.isFinite(Date.parse(e.modified))&&dateOnly(e.modified.slice(0,10))&&new Date(e.modified).toISOString().slice(0,19)===e.modified.slice(0,19)
  ? new Date(e.modified).toISOString():null;
const seedSource = JSON.parse(fs.readFileSync(new URL('./travel-seeds.json',import.meta.url),'utf8'));
const base = {currentStatus:'unknown', isLive:false, validUntil:null, sourceUpdatedAt:null, sourceLocator:null, event:'reference'};
const seeds=seedSource.map(r=>({...base,license:'仅链接与简短事实，不复制正文/图片',licenseUrl:null,...r,
  sourceId:'curated:'+r.id, evidence:'source-read', observedAt:'2026-12-31'}));
const digest=s=>createHash('sha256').update(s).digest('hex').slice(0,24);
const dateOnly=s=>typeof s==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(s)&&!Number.isNaN(Date.parse(s))&&new Date(s).toISOString().slice(0,10)===s;
const iso=ms=>new Date(ms).toISOString();
const clean=(v,len,optional=false)=>{
  if(optional&&(v===null||v===undefined||v===''))return null;
  if(typeof v!=='string'||!v.trim()||v.length>len||/[\u0000-\u001f\u007f]/.test(v))throw Error('字段为空、过长或含控制字符');
  return v.trim();
};
// Lexical public-link guard, aligned with jobs manual imports. No DNS lookup or
// URL fetch, and no claim that a valid-looking DNS name is actually public.
const privateHost=/(?:^|\.)(?:local|localhost|localdomain|home|internal|lan|corp|intranet|test|invalid|onion|example)$|(?:^|\.)home\.arpa$/i;
const dnsLabel=/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/i;
function sensitiveKey(value){
  const key=value.normalize('NFKC').toLowerCase().replace(/[\s_.-]/g,'');
  return /^(?:auth(?:orization)?|bearer|jwt|session|sid|password|passwd|pwd|credential|apikey|accesskey|key|secret|cookie|email(?:address)?|phone(?:number)?|mobile(?:number)?|signature|sig|token)$/.test(key)||
    /(?:token|signature|credential|secret|password|sessionid|apikey|accesskey|privatekey|emailaddress|phonenumber)$/.test(key);
}
function checkUrlParameters(raw){
  let candidate=raw;
  for(let depth=0;depth<8;depth++){
    if(/[\u0000-\u001f\u007f]/.test(candidate))throw Error('来源链接不能包含凭证或个人联系方式');
    for(const part of candidate.normalize('NFKC').split(/[?&#;]/)){
      const equal=part.indexOf('='),key=equal<0?part:part.slice(0,equal);
      if(key.split(/[\/\[\]]/).some(sensitiveKey))throw Error('来源链接不能包含凭证或个人联系方式');
    }
    const plus=candidate.replace(/\+/g,' ');
    let decoded;
    try{decoded=decodeURIComponent(plus);}catch{decoded=plus.replace(/%([\da-f]{2})/gi,(_,hex)=>String.fromCharCode(parseInt(hex,16)));}
    if(decoded===candidate)return;
    candidate=decoded;
  }
  throw Error('来源链接编码层数过多，无法安全导入');
}
function sourceUrl(value,optional=false){
  const input=clean(value,800,optional);if(!input)return null;
  let u;try{u=new URL(input);}catch{throw Error('来源需为有效HTTPS链接');}
  const authority=input.match(/^https:\/\/([^/?#]+)/i)?.[1],host=u.hostname.toLowerCase().replace(/\.+$/,'');
  if(u.protocol!=='https:'||!authority||/[\s\\:@]/.test(authority)||u.username||u.password||u.port||
    !host.includes('.')||host.length>253||u.hostname.endsWith('..')||!host.split('.').every(label=>dnsLabel.test(label))||
    /^(?:\d+\.)+\d+$/.test(host)||privateHost.test(host))throw Error('来源必须是公开HTTPS域名，不能带凭证、端口或内部地址');
  checkUrlParameters(u.search.slice(1));checkUrlParameters(u.hash.slice(1));
  return u.href;
}
const arr=(v,whitelist)=>{
  if(v==null)return [];
  if(!Array.isArray(v)||v.length>whitelist.length||v.some(s=>!whitelist.includes(s)))throw Error('季节、月份格式不正确');
  return [...new Set(v)];
};
function checkedDate(v){if(v==null||v==='')return null;if(!dateOnly(v))throw Error('日期需为YYYY-MM-DD');return v;}
export function parseTravelImport(body,now=Date.now()){
  if(!body||body.version!==1||Object.keys(body).some(k=>!['version','rows'].includes(k))||!Array.isArray(body.rows)||!body.rows.length||body.rows.length>MAX_IMPORT)
    throw Error('导入格式：version=1，rows为1–200条记录');
  const allowed = new Set(['place','region','country','category','seasons','months','seasonBasis','publishedDate','eventDate','sourceUpdatedAt','sourceUrl','sourceLocator','provider','summary','licenseUrl','license','event']);
  const rows=body.rows.map(r=>{
    if(!r||typeof r!=='object'||Object.keys(r).some(k=>!allowed.has(k))||!CATEGORIES.includes(r.category))
      throw Error('不支持的字段或分类');
    const place=clean(r.place,100,true),country=clean(r.country,80),region=clean(r.region,100,true);
    if(!place&&!region)throw Error('地点和地区不能同时为空');
    const url=sourceUrl(r.sourceUrl), provider=clean(r.provider,120);
    const seasons=arr(r.seasons,SEASONS).sort((a,b)=>SEASONS.indexOf(a)-SEASONS.indexOf(b)), months=arr(r.months,[1,2,3,4,5,6,7,8,9,10,11,12]).sort((a,b)=>a-b);
    const seasonBasis=clean(r.seasonBasis,140,true);
    if((seasons.length||months.length)&&!seasonBasis)throw Error('季节或月份需要证据说明');
    const event=clean(r.event,70,true)||'reference',eventDate=checkedDate(r.eventDate);
    // Stable across exact re-imports and set ordering; distinct season claims,
    // source date, locator or revised short facts are separate observations.
    const observation={place,country,region,category:r.category,seasons,months,seasonBasis,
      sourceUrl:url,sourceLocator:clean(r.sourceLocator,160,true),provider,summary:clean(r.summary,160,true),
      publishedDate:checkedDate(r.publishedDate),eventDate,sourceUpdatedAt:checkedDate(r.sourceUpdatedAt),event,
      license:r.license?'用户声明（未核）: '+clean(r.license,100):'用户提供链接/短事实，许可待核',licenseUrl:sourceUrl(r.licenseUrl,true)};
    return {...base,...observation,id:'import-'+digest(JSON.stringify(observation)),
      sourceId:'import:'+digest(url),observedAt:iso(now),evidence:'user-import'};
  });
  return [...new Map(rows.map(r=>[r.id,r])).values()];
}
function retryDelay(value,now){
  if(!value)return 0;
  const n=/^\d+$/.test(value.trim())?Number(value)*1000:Date.parse(value)-now;
  return Number.isFinite(n)&&n>0?Math.min(n,8640000000000000-now):0;
}
const failure=(message,nextAllowedAt,status='unavailable')=>({status,rows:[],message,nextAllowedAt});
export async function readOpenTravel({fetcher=fetch,now=Date.now}={}){
  const u=new URL(OPEN_SOURCE.endpoint);
  for(const [k,v] of Object.entries({action:'wbgetentities',ids:REQUEST_IDS.join('|'),props:'labels|claims|info',languages:'zh-hans|zh|en',format:'json'}))u.searchParams.set(k,v);
  try{
    const res=await fetcher(u.href,{redirect:'manual',credentials:'omit',cache:'no-store',
      headers:{Accept:'application/json','User-Agent':'GPMSeasonalTravel/1.1 (personal workspace; public CC0 travel entity index)'},
      signal:AbortSignal.timeout(20000)});
    const received=now();
    const cooldown=(blocked,hdr)=>iso(received+Math.max(blocked?24*HOUR:600000,retryDelay(hdr,received)));
    if(!res.ok){
      await res.body?.cancel();
      const blocked=[401,403,429].includes(res.status)||(res.status>=300&&res.status<400);
      return failure('HTTP '+res.status+'；停止，不切换来源绕行',cooldown(blocked,res.headers.get('retry-after')),blocked?'blocked':'unavailable');
    }
    if(!/application\/json\b/i.test(res.headers.get('content-type')||'')){
      await res.body?.cancel();return failure('非预期JSON（可能验证页）；停止',cooldown(true,res.headers.get('retry-after')),'blocked');
    }
    const chunks=[];let size=0;
    for await(const c of res.body){size+=c.length;if(size>MAX_BODY)throw Error('响应过大');chunks.push(c);}
    const d=JSON.parse(Buffer.concat(chunks).toString());
    if(d.error){
      const raw=d.error.code;
      const code=typeof raw==='string'&&/^[a-z0-9_-]{1,40}$/i.test(raw)?raw:'unknown';
      const blocked=/ratelimit|maxlag|permission|denied|blocked|captcha|assertuser/i.test(code);
      return failure('公开API返回错误 '+code+'；停止，不切换来源',cooldown(blocked,res.headers.get('retry-after')),blocked?'blocked':'unavailable');
    }
    const entities=d.entities;
    if(!entities||typeof entities!=='object'||Array.isArray(entities)||Object.keys(entities).length>REQUEST_IDS.length)throw Error('数据结构不符合固定实体集合');
    const lookup=id=>{const e=REQUEST_IDS.includes(id)&&Object.hasOwn(entities,id)?entities[id]:null;return e&&e.id===id&&e.type==='item'&&!Object.hasOwn(e,'missing')?e:null;};
    const verifiedLabel=id=>entityLabel(lookup(id));
    const rows=[];let rawCount=0,missingCount=0,unclassified=0,unknownCountry=0,unknownRegion=0;
    for(const [id,expected] of Object.entries(CATALOGUE)){
      if(Object.hasOwn(entities,id))rawCount++;
      const e=lookup(id),place=entityLabel(e);
      if(!place){missingCount++;continue;}
      const types=claimIds(e,'P31'),countryIds=claimIds(e,'P17'),originIds=claimIds(e,'P495'),regionIds=claimIds(e,'P131');
      const mapped=types.filter(t=>TYPE_CATEGORY[t]===expected&&verifiedLabel(t));
      const category=mapped.length?expected:'unknown';
      const directCN=countryIds.includes('Q148'),originCN=originIds.includes('Q148');
      const chineseRegions=[...new Set([...regionIds,...originIds].filter(r=>r!=='Q148'&&claimIds(lookup(r),'P17').includes('Q148')&&verifiedLabel(r)))];
      const originRegionCN=originIds.some(r=>chineseRegions.includes(r));
      const chinaRelated=directCN||originCN||originRegionCN;
      const country=chinaRelated?(countryIds.some(c=>c!=='Q148')?'中国相关（多国实体）':'中国'):'国家/地区未知';
      const region=chinaRelated?chineseRegions.map(verifiedLabel).sort().join(' / ').slice(0,200)||null:null;
      if(category==='unknown')unclassified++;
      if(!chinaRelated)unknownCountry++;
      if(!region)unknownRegion++;
      const typeText=mapped.map(t=>t+' '+verifiedLabel(t)).join('、');
      const locator=['标签',typeText?'P31 '+typeText:'P31类别未核',
        directCN?'P17 中国':originCN?'P495 中国来源':originRegionCN?'P495地区及其P17中国':'国家/地区未核',
        region?'P131/P495地区：'+chineseRegions.join('、'):'地区名未核'].join('；');
      rows.push({...base,id:'wd-'+id,entityId:id,indexStatus:'observed',sourceId:OPEN_SOURCE.id,place,region,country,category,seasons:[],months:[],
        seasonBasis:null,publishedDate:null,eventDate:null,provider:OPEN_SOURCE.provider,sourceUrl:'https://www.wikidata.org/wiki/'+id,
        summary:null,sourceLocator:locator,sourceUpdatedAt:entityDate(e),observedAt:iso(now()),evidence:'open-index',license:OPEN_SOURCE.license,licenseUrl:OPEN_SOURCE.termsUrl});
    }
    return {status:rows.length?'success':'empty',rows,rawCount,missingCount,unknownCategory:unclassified,unknownCountry,unknownRegion,
      message:(rows.length?'首批固定10个公开实体索引':'来源已应答但没有可用实体；保留旧资料')+'（缺失 '+missingCount+'，类别未核 '+unclassified+'，国家/地区未核 '+unknownCountry+'）；适游季与营业客流未知，非全国覆盖',
      nextAllowedAt:iso(now()+HOUR)};
  }catch(e){
    const raw=e?.cause?.code||e?.code;
    const code=typeof raw==='string'&&/^[A-Z0-9_]{1,40}$/.test(raw)?raw:null;
    return failure(e.name==='TimeoutError'?'请求超时；不重试':code?'来源传输失败（'+code+'）；不重试':'来源读取或解析失败；不重试',iso(now()+600000));
  }
}

// Match only the exact official announcement and its recognized numbered list.
// Strip inline formatting without inserting spaces within a destination name.
// Unknown changes, conflicting duplicates or missing rows never yield invented places.
function whPlain(v){
  return v.replace(/<[^>]*>/g,'').replace(/&(?:nbsp|#160|#x0*a0);/gi,' ')
    .replace(/&(?:middot|#183|#x0*b7);/gi,'·').normalize('NFKC').replace(/[・•‧]/g,'·').replace(/\s+/g,'').trim();
}
export function parseWuhanAnnouncement(html,at){
  const body=html.replace(/<!--[^]*?-->|<(?:script|style)\b[^>]*>[^]*?<\/(?:script|style)>/gi,'');
  const title=whPlain(body.match(/<title\b[^>]*>([^]*?)<\/title>/i)?.[1]||'');
  const date=body.match(/<meta\s+name=["']PubDate["']\s+content=["'](\d{4}-\d{2}-\d{2})(?:\s[^"']*)?["']/i)?.[1];
  const provider=body.match(/<meta\s+name=["']ContentSource["']\s+content=["']([^"']*)["']/i)?.[1];
  if(![WH_TITLE,WH_TITLE+'--武汉市文化和旅游局'].includes(title)||date!==WH_DATE||whPlain(provider||'')!=='武汉市文化和旅游局')throw Error('公告身份未核');
  const rows=[],seen=new Map();
  const paragraphs=[...body.matchAll(/<p\b[^>]*>([^]*?)<\/p>/gi)].map(m=>whPlain(m[1]));
  const first=paragraphs.findIndex(p=>p.includes('名单如下')),end=paragraphs.findIndex((p,i)=>i>first&&p.includes('特此公告'));
  if(first<0||end<=first)throw Error('公告名单段未核');
  for(const line of paragraphs.slice(first+1,end)){
    const match=/^([1-6])[.、](.+)$/.exec(line);
    if(!match)continue;
    const number=Number(match[1]);
    seen.set(number,seen.has(number)?null:match[2]);
  }
  for(let i=0;i<WH_ITEMS.length;i++){
    const [id,district,place]=WH_ITEMS[i];
    if(seen.get(i+1)!==district+place)continue;
    rows.push({...base,id,entityId:id,indexStatus:'observed',sourceId:WUHAN_SOURCE.id,place,region:'湖北·武汉·'+district,country:'中国',
      category:'attraction',seasons:[],months:[],seasonBasis:null,publishedDate:WH_DATE,eventDate:null,
      provider:WUHAN_SOURCE.provider,sourceUrl:WUHAN_SOURCE.url,summary:'这处景区在2025-11-07发布的公告中获评国家3A级；当前评级、开放及适游季未知。',
      sourceLocator:'公告名单第'+(i+1)+'项（'+district+'）',observedAt:iso(at),evidence:'source-read',license:WUHAN_SOURCE.license,licenseUrl:null});
  }
  return rows;
}
export async function readWuhanTravel({fetcher=fetch,now=Date.now}={}){
  try{
    const res=await fetcher(WUHAN_SOURCE.endpoint,{redirect:'manual',credentials:'omit',cache:'no-store',
      headers:{Accept:'text/html','User-Agent':'GPMSeasonalTravel/1.2 (personal workspace; public reference check)'},signal:AbortSignal.timeout(20000)});
    const received=now(),cooldown=(blocked,hdr)=>iso(received+Math.max(blocked?24*HOUR:600000,retryDelay(hdr,received)));
    if(!res.ok){
      await res.body?.cancel();
      const blocked=[401,403,429].includes(res.status)||(res.status>=300&&res.status<400);
      return failure('武汉官方公告 HTTP '+res.status+'；停止，不自动切源',cooldown(blocked,res.headers.get('retry-after')),blocked?'blocked':'unavailable');
    }
    if(!/text\/html\b/i.test(res.headers.get('content-type')||'')){
      await res.body?.cancel();return failure('非原公告HTML；停止',cooldown(true,res.headers.get('retry-after')),'blocked');
    }
    let size=0;const chunks=[];
    for await(const c of res.body){size+=c.length;if(size>MAX_BODY)throw Error('响应过大');chunks.push(c);}
    const html=Buffer.concat(chunks).toString('utf8');
    if(/<title[^>]*>[^<]*(验证码|安全验证|captcha|verify)/i.test(html))return failure('武汉官方来源需验证；停止',cooldown(true,res.headers.get('retry-after')),'blocked');
    const rows=parseWuhanAnnouncement(html,now()),missingCount=WH_ITEMS.length-rows.length;
    return {status:rows.length?'success':'empty',rows,rawCount:rows.length,missingCount,
      message:'武汉官方2025-11-07历史获评公告：核得 '+rows.length+'/6 条（缺失 '+missingCount+'）；非全市名录，季节、当前评级、开放与客流未知',
      nextAllowedAt:iso(now()+HOUR)};
  }catch(e){const raw=e?.cause?.code||e?.code,code=typeof raw==='string'&&/^[A-Z0-9_]{1,40}$/.test(raw)?raw:null;
    return failure(e.name==='TimeoutError'?'武汉官方来源请求超时；不重试':code?'武汉官方来源传输失败（'+code+'）；不重试':'武汉官方来源读取、公告身份或解析失败；不重试',iso(now()+600000));}
}

function save(file,value){
  fs.mkdirSync(path.dirname(file),{recursive:true,mode:0o700});
  const tmp=file+'.'+randomUUID()+'.tmp';
  try{fs.writeFileSync(tmp,JSON.stringify(value),{mode:0o600,flag:'wx'});fs.renameSync(tmp,file);}
  finally{if(fs.existsSync(tmp))fs.unlinkSync(tmp);}
}
function load(file){
  try{const d=JSON.parse(fs.readFileSync(file,'utf8'));if(d.version!==1||!Array.isArray(d.runs)||!Array.isArray(d.indexRows)||!Array.isArray(d.imported)||Object.values(nestedKeys).some(key=>d[key]!==undefined&&(!d[key]||!Array.isArray(d[key].indexRows))))throw Error('旅行存储结构不符');return d;}
  catch(e){if(e.code==='ENOENT')return {version:1,runs:[],indexRows:[],imported:[],active:null,nextAllowedAt:null};throw e;}
}
// Derive fixed entity identity from the exact source of older rows as well as
// new rows. Classifications may change; each entity remains one current record.
const fixedEntityId=row=>{
  const m=/^https:\/\/www\.wikidata\.org\/wiki\/(Q[1-9]\d*)$/.exec(row?.sourceUrl||'');
  return m&&Object.hasOwn(CATALOGUE,m[1])?m[1]:null;
};
const latestObservedAt=rows=>rows.reduce((latest,row)=>typeof row?.observedAt==='string'&&Number.isFinite(Date.parse(row.observedAt))&&
  (!latest||Date.parse(row.observedAt)>Date.parse(latest))?row.observedAt:latest,null);
const collectId=run=>run?.sourceId||OPEN_SOURCE.id;
const emptySource=()=>({indexRows:[],nextAllowedAt:null,lastValidResponseAt:null,lastDataAt:null});
const sourceState=(state,id)=>nestedKeys[id]?(state[nestedKeys[id]]||emptySource()):state;
const sourceCheckedAt=(state,id=OPEN_SOURCE.id)=>sourceState(state,id).lastValidResponseAt||
  state.runs.find(r=>r.mode==='collect'&&collectId(r)===id&&['complete','empty'].includes(r.status))?.finished||null;
const sourceLastDataAt=(state,id=OPEN_SOURCE.id)=>sourceState(state,id).lastDataAt||latestObservedAt(sourceState(state,id).indexRows);
function withSource(state,id,patch){const key=nestedKeys[id];return key?{...state,[key]:{...sourceState(state,id),...patch}}:{...state,...patch};}
const providerRows=state=>[...seeds,...TRAVEL_SOURCES.flatMap(s=>sourceState(state,s.id).indexRows),...state.imported].map(projectTravelRegion);
const storedRowCount=state=>projectNationalReferences(providerRows(state)).rows.length;
function mergeWuhanRows(previous,incoming){
  const byId=new Map(previous.map(r=>[r.id,{...r,indexStatus:'retained'}]));
  for(const row of incoming)byId.set(row.id,{...row,indexStatus:'observed'});
  return [...byId.values()];
}
function mergeIndexRows(previous,incoming){
  const byId=new Map(),legacy=[];
  for(const row of previous){
    const id=fixedEntityId(row);
    // Preserve previous catalogue data outside this fixed first batch as old,
    // visible observations rather than silently dropping it during an upgrade.
    if(!id){legacy.push({...row,indexStatus:'retained'});continue;}
    const prior=byId.get(id);
    if(!prior||Date.parse(row.observedAt)>Date.parse(prior.observedAt))byId.set(id,{...row,id:'wd-'+id,entityId:id,indexStatus:'retained'});
  }
  for(const row of incoming){
    const id=fixedEntityId(row);
    if(id)byId.set(id,{...row,id:'wd-'+id,entityId:id,indexStatus:'observed'});
  }
  return [...byId.values(),...legacy];
}
export function createTravelRunner(dir,{fetcher=fetch,now=Date.now,pinnedReader=readPinnedTravel}={}){
  const file=path.join(dir,'seasonal-travel-v1.json');let running=false,error=null;
  let state=load(file);
  // Restart does not turn a pending request into a successful collection.
  if(state.active){
    const id=collectId(state.active),old=sourceState(state,id),merge=id===OPEN_SOURCE.id?mergeIndexRows:mergeWuhanRows;
    const interrupted={...state.active,sourceId:id,status:'interrupted',finished:iso(now()),message:'进程中断；未取得新结果',retained:old.indexRows.length>0,retainedCount:old.indexRows.length};
    state={...withSource(state,id,{lastValidResponseAt:sourceCheckedAt(state,id),lastDataAt:sourceLastDataAt(state,id),indexRows:merge(old.indexRows,[])}),active:null,runs:[interrupted,...state.runs.filter(r=>r.id!==interrupted.id)].slice(0,MAX_HISTORY)};
    // Recovery is safe and persisted exactly once, even before the next POST.
    save(file,state);
  }
  const projectRun=run=>run?{...run,...(Array.isArray(run.observations)?{observations:run.observations.map(projectTravelRegion)}:{})}:null;
  function snapshot(){const projected=projectNationalReferences(providerRows(state));return {version:1,active:state.active,error,nextAllowedAt:state.nextAllowedAt,regions:REGIONS,limits:{perSource:MAX_ROWS,imports:MAX_ROWS,total:MAX_TOTAL_ROWS,current:projected.rows.length},
    sources:[...TRAVEL_SOURCES.map(s=>({...s,collectable:true,checkedAt:sourceCheckedAt(state,s.id),lastDataAt:sourceLastDataAt(state,s.id),nextAllowedAt:sourceState(state,s.id).nextAllowedAt||null,latestRun:projectRun(state.runs.find(r=>r.mode==='collect'&&collectId(r)===s.id))})),
      NATIONAL_REFERENCE_SOURCE,{id:'curated',collectable:false,provider:'已核对季节/历史公告链接',url:null,license:'仅链接与短事实；DOC CC BY4.0',cadence:'人工原文核对，非实时',checkedAt:'2026-12-31'}],
    runs:state.runs.map(projectRun),...projected,coverage:'行政区划为2025-12-31固定快照（不等于旅游全覆盖）；另有34省级61项已核历史官方地点证据，4项与省名录精确关联不重复计数；10条已核历史季节活动、使用、自然现象与推荐仅历史线索；福建554、北京205、广东754、云南671、河北526及甘肃480条历史官方名录（云南实际截止日期未知）、武汉6条、Wikidata十条候选须分别手动核对，未采集不计当前资料；不自动切换、非全国覆盖或实时开放。更多地点可导入合法资料。'};
  }
  function commit(next){save(file,next);state=next;}
  function finish(run,next){
    commit({...next,active:null,runs:[{...run,finished:iso(now())},...state.runs].slice(0,MAX_HISTORY)});
  }
  function start(input){
    if(running||state.active)return {ok:false,status:409,error:'已有采集任务执行中'};
    error=null;
    if(input.action==='import'){
      let incoming;try{incoming=parseTravelImport(input.data,now());}catch(e){return {ok:false,status:400,error:e.message};}
      const imported=[...new Map([...state.imported,...incoming].map(r=>[r.id,r])).values()];
      if(imported.length>MAX_ROWS)return {ok:false,status:400,error:'累计导入上限1000条'};
      if(storedRowCount({...state,imported})>MAX_TOTAL_ROWS)return {ok:false,status:409,error:'旅行资料总量上限5000条；不截断既有资料，本批未导入'};
      const run={id:randomUUID(),mode:'import',started:iso(now()),status:'complete',total:incoming.length,attempted:0,settled:incoming.length,succeeded:incoming.length,rawCount:input.data.rows.length,collected:incoming.length,observations:incoming,message:'用户导入，来源和季节待独立核对',retained:false};
      const preserved=TRAVEL_SOURCES.reduce((next,s)=>withSource(next,s.id,{lastValidResponseAt:sourceCheckedAt(state,s.id),lastDataAt:sourceLastDataAt(state,s.id)}),state);
      finish(run,{...preserved,imported});return {ok:true,status:202,id:run.id};
    }
    if(input.action!=='collect')return {ok:false,status:400,error:'仅支持collect或import'};
    const id=input.sourceId??OPEN_SOURCE.id;
    if(!travelSourceIds.includes(id))return {ok:false,status:400,error:'仅支持固定旅行资料来源'};
    const source=sourceFor(id),old=sourceState(state,id),merge=id===OPEN_SOURCE.id?mergeIndexRows:mergeWuhanRows;
    if(old.nextAllowedAt&&Date.parse(old.nextAllowedAt)>now())return {ok:false,status:429,error:'所选来源冷却中，请勿重复请求',nextAllowedAt:old.nextAllowedAt};
    const run={id:randomUUID(),mode:'collect',sourceId:id,started:iso(now()),status:'running',total:1,attempted:0,settled:0,succeeded:0,collected:0,message:'准备读取 '+source.provider,retained:false};
    // Persist a conservative cooldown before the network request, protecting crash/restart.
    commit({...withSource(state,id,{nextAllowedAt:iso(now()+24*HOUR)}),active:run});
    running=true;
    (async()=>{
      try{
        const attempted={...state.active,attempted:1,message:'正在读取 '+source.provider};
        commit({...state,active:attempted});
        const result=await (id===WUHAN_SOURCE.id?readWuhanTravel({fetcher,now}):id===OPEN_SOURCE.id?readOpenTravel({fetcher,now}):pinnedReader(id,{fetcher,now}));
        const hasRows=result.status==='success'&&result.rows.length>0;
        const validResponse=hasRows||result.status==='empty';
        const before=sourceState(state,id).indexRows;
        const previousIds=new Set(before.map(r=>id===OPEN_SOURCE.id?(fixedEntityId(r)?'wd-'+fixedEntityId(r):r.id):r.id));
        const newCount=result.rows.filter(r=>!previousIds.has(r.id)).length;
        const recheckedCount=result.rows.length-newCount;
        const indexRows=merge(before,result.rows);
        if(result.rows.length>MAX_ROWS||indexRows.length>MAX_ROWS||storedRowCount(withSource(state,id,{indexRows}))>MAX_TOTAL_ROWS){
          const next=withSource(state,id,{nextAllowedAt:result.nextAllowedAt,indexRows:before.map(row=>({...row,indexStatus:'retained'})),lastValidResponseAt:validResponse?iso(now()):sourceCheckedAt(state,id),lastDataAt:sourceLastDataAt(state,id)});
          finish({...attempted,status:'capacity_exceeded',settled:1,succeeded:0,rawCount:result.rawCount??result.rows.length,collected:0,newCount:0,recheckedCount:0,observations:[],sourceDigest:result.sourceDigest??null,retained:before.length>0,retainedCount:before.length,message:'旅行资料容量已达单源1000/总量5000条上限；本批完整拒绝，保留旧资料，不截断'},next);return;
        }
        const retainedCount=indexRows.filter(r=>r.indexStatus==='retained').length;
        const next=withSource(state,id,{nextAllowedAt:result.nextAllowedAt,indexRows,
          lastValidResponseAt:validResponse?iso(now()):sourceCheckedAt(state,id),
          lastDataAt:hasRows?latestObservedAt(result.rows):sourceLastDataAt(state,id)});
        finish({...attempted,status:hasRows?'complete':result.status,settled:1,succeeded:Number(hasRows),rawCount:result.rawCount??null,
          collected:result.rows.length,newCount,recheckedCount,observations:result.rows,sourceDigest:result.sourceDigest??null,missingCount:result.missingCount??null,unknownCategory:result.unknownCategory??null,unknownCountry:result.unknownCountry??null,unknownRegion:result.unknownRegion??null,message:result.message,
          retained:retainedCount>0,retainedCount},next);
      }catch{error='采集记录保存失败；保留旧数据';state={...state,active:null};}
      finally{running=false;}
    })();
    return {ok:true,status:202,id:run.id};
  }
  return {snapshot,start};
}
const runners=new Map();
async function readInput(req){
  if(!/^application\/json(?:\s*;|$)/i.test(req.headers['content-type']||''))throw Object.assign(Error('需 application/json'),{status:415});
  let size=0;const chunks=[];
  for await(const c of req){size+=c.length;if(size>MAX_BODY)throw Object.assign(Error('JSON超过1MB'),{status:413});chunks.push(c);}
  let v;try{v=JSON.parse(Buffer.concat(chunks).toString());}catch{throw Error('JSON格式无效');}
  if(!v||typeof v!=='object'||Array.isArray(v)||Object.keys(v).some(k=>!['action','data','sourceId'].includes(k))||
    (v.action==='collect'&&v.data!==undefined)||(v.action!=='collect'&&v.sourceId!==undefined))throw Error('参数错误');
  return v;
}
export async function handleTravelRuns(req,res,dir,trusted,json){
  if(!trusted||req.headers['x-repo-board']!=='1'||/^Bearer\s/i.test(req.headers.authorization||'')||
    req.headers['sec-fetch-site']==='cross-site')return json(res,{error:'仅限已授权工作台用户'},403);
  res.setHeader('Cache-Control','private, no-store');
  if(!['GET','POST'].includes(req.method))return json(res,{error:'仅支持GET / POST'},405);
  try{
    if(!runners.has(dir))runners.set(dir,createTravelRunner(dir));
    const runner=runners.get(dir);
    if(req.method==='GET')return json(res,runner.snapshot());
    const input=await readInput(req);
    const {status,...result}=runner.start(input);
    return json(res,result,status);
  }catch(e){
    return json(res,{error:e.status?e.message:(req.method==='GET'?'旅行记录不可读':'请求无效或旅行记录不可用')},e.status|| (req.method==='GET'?503:400));
  }
}
