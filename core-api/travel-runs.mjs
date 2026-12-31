import fs from 'node:fs';
import path from 'node:path';
import {createHash, randomUUID} from 'node:crypto';

const SEASONS = ['spring','summer','autumn','winter'];
const CATEGORIES = ['scenery','nature','food','notice'];
const MAX_BODY = 1024 * 1024, MAX_HISTORY = 20, MAX_IMPORT = 200, MAX_ROWS = 1000;
const HOUR = 3600000;
export const OPEN_SOURCE = Object.freeze({
  id:'wikidata-cn', provider:'Wikidata 开放实体数据', url:'https://www.wikidata.org/wiki/Help:Data_access',
  endpoint:'https://query.wikidata.org/sparql', license:'CC0', termsUrl:'https://www.wikidata.org/wiki/Wikidata:Licensing',
  cadence:'手动触发；成功后至少1小时冷却；非实时', reuse:'公开结构化数据（不含图片或文章）'
});
const QUERY = `SELECT DISTINCT ?item ?itemLabel ?regionLabel ?category WHERE {
 { VALUES (?type ?category) { (wd:Q8502 "scenery") (wd:Q23397 "scenery") (wd:Q34038 "scenery") (wd:Q46169 "nature") }
   ?item wdt:P31 ?type; wdt:P17 wd:Q148 . OPTIONAL { ?item wdt:P131 ?region . } }
 UNION { ?item wdt:P31 wd:Q746549; wdt:P495 wd:Q148 . BIND("food" AS ?category) }
 SERVICE wikibase:label { bd:serviceParam wikibase:language "zh-hans,zh,en". }
} LIMIT 60`;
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
function sourceUrl(value,optional=false){
  const input=clean(value,800,optional);if(!input)return null;
  let u;try{u=new URL(input);}catch{throw Error('来源需为有效HTTPS链接');}
  if(u.protocol!=='https:'||u.username||u.password||u.port||!u.hostname.includes('.')||
    /^\[|^\d+\.\d+\.\d+\.\d+$|(?:^|\.)(?:localhost|local|internal|test)$/i.test(u.hostname))
    throw Error('仅接受公开HTTPS来源链接');
  if([...u.searchParams.keys()].some(k=>/^(?:access[_-]?token|token|api[_-]?key|key|auth|authorization|password|session|signature|sig)$/i.test(k)))
    throw Error('来源链接不能包含凭证查询参数');
  if(/(?:^|[#?&])(?:token|access[_-]?token|api[_-]?key|authorization|password|session|signature|sig)=/i.test(u.hash))
    throw Error('来源链接不能包含凭证片段');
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
  const u=new URL(OPEN_SOURCE.endpoint);u.searchParams.set('query',QUERY);u.searchParams.set('format','json');
  try{
    const res=await fetcher(u.href,{redirect:'manual',credentials:'omit',cache:'no-store',
      headers:{Accept:'application/sparql-results+json','User-Agent':'GPMSeasonalTravel/1.0 (personal workspace; public CC0 travel entity index)'},
      signal:AbortSignal.timeout(20000)});
    if(!res.ok){
      await res.body?.cancel();
      const blocked=[401,403,429].includes(res.status)||(res.status>=300&&res.status<400);
      const received=now();
      return failure('HTTP '+res.status+'；停止，不切换来源绕行',iso(received+Math.max(blocked?24*HOUR:600000,retryDelay(res.headers.get('retry-after'),received))),blocked?'blocked':'unavailable');
    }
    if(!/application\/(?:sparql-results\+json|json)\b/i.test(res.headers.get('content-type')||'')){
      await res.body?.cancel();return failure('非预期JSON（可能验证页）；停止',iso(now()+24*HOUR),'blocked');
    }
    const chunks=[];let size=0;
    for await(const c of res.body){size+=c.length;if(size>MAX_BODY)throw Error('响应过大');chunks.push(c);}
    const d=JSON.parse(Buffer.concat(chunks).toString());
    const bindings=d?.results?.bindings;
    if(!Array.isArray(bindings)||bindings.length>60)throw Error('数据结构不符合查询');
    const rows=new Map();
    for(const r of bindings){
      const entity=r.item?.value?.match(/^https?:\/\/www\.wikidata\.org\/entity\/(Q[1-9]\d{0,12})$/)?.[1];
      const place=r.itemLabel?.value, category=r.category?.value, region=r.regionLabel?.value;
      if(!entity||typeof place!=='string'||!place.trim()||place.length>100||/^Q\d+$/.test(place)||!['scenery','nature','food'].includes(category))continue;
      const id='wd-'+entity+'-'+category;
      let row=rows.get(id);
      if(!row){
        row={...base,id,sourceId:OPEN_SOURCE.id,place,region:null,country:'中国',category,seasons:[],months:[],
          seasonBasis:null,publishedDate:null,eventDate:null,provider:OPEN_SOURCE.provider,sourceUrl:'https://www.wikidata.org/wiki/'+entity,
          summary:null,sourceLocator:'Wikidata P31, P17/P495; P131 when present',observedAt:iso(now()),evidence:'open-index',license:OPEN_SOURCE.license,licenseUrl:OPEN_SOURCE.termsUrl};
        rows.set(id,row);
      }
      if(typeof region==='string'&&region.length<=100&&!/^Q\d+$/.test(region)){
        const regs=new Set((row.region||'').split(' / ').filter(Boolean));regs.add(region);row.region=[...regs].sort().join(' / ').slice(0,200);
      }
    }
    if(bindings.length&&!rows.size)return failure('来源有返回但无可用实体；不标记成功',iso(now()+600000));
    return {status:'success',rows:[...rows.values()],rawCount:bindings.length,message:'结构化实体索引；适游季与营业客流未知',nextAllowedAt:iso(now()+HOUR)};
  }catch(e){return failure(e.name==='TimeoutError'?'请求超时；不重试':'来源读取或解析失败；不重试',iso(now()+600000));}
}

function save(file,value){
  fs.mkdirSync(path.dirname(file),{recursive:true,mode:0o700});
  const tmp=file+'.'+randomUUID()+'.tmp';
  try{fs.writeFileSync(tmp,JSON.stringify(value),{mode:0o600,flag:'wx'});fs.renameSync(tmp,file);}
  finally{if(fs.existsSync(tmp))fs.unlinkSync(tmp);}
}
function load(file){
  try{const d=JSON.parse(fs.readFileSync(file,'utf8'));if(d.version!==1||!Array.isArray(d.runs)||!Array.isArray(d.indexRows)||!Array.isArray(d.imported))throw Error('旅行存储结构不符');return d;}
  catch(e){if(e.code==='ENOENT')return {version:1,runs:[],indexRows:[],imported:[],active:null,nextAllowedAt:null};throw e;}
}
export function createTravelRunner(dir,{fetcher=fetch,now=Date.now}={}){
  const file=path.join(dir,'seasonal-travel-v1.json');let running=false,error=null;
  let state=load(file);
  // Restart does not turn a pending request into a successful collection.
  if(state.active){
    const interrupted={...state.active,status:'interrupted',finished:iso(now()),message:'进程中断；未取得新结果',retained:state.indexRows.length>0};
    state={...state,active:null,runs:[interrupted,...state.runs.filter(r=>r.id!==interrupted.id)].slice(0,MAX_HISTORY)};
    // Recovery is safe and persisted exactly once, even before the next POST.
    save(file,state);
  }
  const rows=()=>[...seeds,...state.indexRows,...state.imported];
  function snapshot(){return {version:1,active:state.active,error,nextAllowedAt:state.nextAllowedAt,
    sources:[{...OPEN_SOURCE,checkedAt:state.runs.find(r=>r.mode==='collect'&&r.status==='complete')?.finished||null,
      lastDataAt:state.indexRows[0]?.observedAt||null},
      {id:'curated',provider:'已核对季节/历史公告链接',url:null,license:'仅链接与短事实；DOC CC BY4.0',cadence:'人工原文核对，非实时',checkedAt:'2026-12-31'}],
    runs:state.runs,rows:rows(),coverage:'中国部分地物与地方菜索引、少量已核季节线索及新西兰历史公告；不代表全国或全球覆盖。'};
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
      const run={id:randomUUID(),mode:'import',started:iso(now()),status:'complete',total:incoming.length,attempted:0,settled:incoming.length,succeeded:incoming.length,rawCount:input.data.rows.length,collected:incoming.length,observations:incoming,message:'用户导入，来源和季节待独立核对',retained:false};
      finish(run,{...state,imported});return {ok:true,status:202,id:run.id};
    }
    if(input.action!=='collect')return {ok:false,status:400,error:'仅支持collect或import'};
    if(state.nextAllowedAt&&Date.parse(state.nextAllowedAt)>now())return {ok:false,status:429,error:'来源冷却中，请勿重复请求',nextAllowedAt:state.nextAllowedAt};
    const run={id:randomUUID(),mode:'collect',started:iso(now()),status:'running',total:1,attempted:0,settled:0,succeeded:0,collected:0,message:'准备固定CC0来源请求',retained:false};
    // Persist a conservative cooldown before the network request, protecting crash/restart.
    commit({...state,active:run,nextAllowedAt:iso(now()+24*HOUR)});
    running=true;
    (async()=>{
      try{
        const attempted={...state.active,attempted:1,message:'正在读取 Wikidata CC0 数据'};
        commit({...state,active:attempted});
        const result=await readOpenTravel({fetcher,now});
        const success=result.status==='success';
        const hasRows=success&&result.rows.length>0;
        const next={...state,nextAllowedAt:result.nextAllowedAt,indexRows:hasRows?result.rows:state.indexRows};
        finish({...attempted,status:success?'complete':result.status,settled:1,succeeded:Number(success),rawCount:result.rawCount??null,
          collected:result.rows.length,observations:result.rows,message:result.message,retained:!hasRows&&state.indexRows.length>0},next);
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
  if(!v||typeof v!=='object'||Array.isArray(v)||Object.keys(v).some(k=>!['action','data'].includes(k))||
    (v.action==='collect'&&v.data!==undefined))throw Error('参数错误');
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
