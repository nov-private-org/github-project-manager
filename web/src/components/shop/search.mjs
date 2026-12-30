import {markets,candidates} from './search-results.mjs';
import {platformConfig,platformSearch} from './search-platforms.mjs';
import {vendorKey,webConfig,webSearch,optimize,estimate} from './search-web.mjs';

const fault=(message,status=400)=>Object.assign(Error(message),{status});
export function searchConfig(env={},gpm){
  return {...webConfig(env,gpm),platforms:platformConfig(env).map(v=>({...v,name:markets[v.id].name}))};
}
export async function readSearchBody(stream,type,length){
  if(!/^application\/json(?:\s*;|$)/i.test(type||''))throw fault('仅支持 JSON。',415);
  if(Number(length)>1024)throw fault('搜索内容过长。',413);
  if(!stream)throw fault('请填写商品搜索词。');
  let bytes=0,raw='';
  const decoder=new TextDecoder();
  for await(const chunk of stream){
    bytes+=chunk.byteLength;
    if(bytes>1024)throw fault('搜索内容过长。',413);
    raw+=decoder.decode(chunk,{stream:true});
  }
  try{return JSON.parse(raw+decoder.decode())}catch{throw fault('搜索格式有误。')}
}
function normalize(input){
  if(!input||typeof input!=='object'||Array.isArray(input)||typeof input.query!=='string'||
    Object.keys(input).some(k=>!['query','platform'].includes(k)))throw fault('只接受商品搜索词和平台。');
  const platform=input.platform===undefined?'all':input.platform;
  if(typeof platform!=='string'||platform!=='all'&&!Object.hasOwn(markets,platform))throw fault('请选择列表中的平台。');
  const query=input.query.normalize('NFKC').replace(/ +/g,' ').trim();
  if(query.length<2||query.length>72||!/^[\p{L}\p{N} .+()/,·×%&_-]+$/u.test(query)||
    !/\p{L}/u.test(query)||/\d{7}|(?:\d[ -]*){11}|www\.|(?:[A-Za-z0-9-]+\.)+(?:cn|com|org|net|io|cc|co|me|app|dev)\b|(?:https?|ftp)\/|密码|口令|地址|收件|收货人|联系我|手机号码?|银行卡|身份证|验证码|订单号|微信号|token|bearer|api[_-]?key|sk-[a-z0-9]{8}|[a-z\d]{22,}/iu.test(query))
    throw fault('请只填 2～72 字商品名和规格，去掉网址、地址、长号码及账号信息。');
  return {query,platform};
}
const errors=['limited','invalid','missing','format','article','rejected','timeout','unavailable','blocked'];
function reason(e){
  if(e?.name==='AbortError'||e?.name==='TimeoutError'||e instanceof TypeError&&/aborted/i.test(e.message))return 'timeout';
  if(e instanceof SyntaxError)return 'format';
  return errors.includes(e?.message)?e.message:'unavailable';
}
async function bounded(response){
  const max=800000;
  if(!response.body||Number(response.headers.get('content-length'))>max)throw Error('format');
  const reader=response.body.getReader(),decoder=new TextDecoder();
  let total=0,out='';
  for(;;){
    const {done,value}=await reader.read();
    if(done)break;
    total+=value.byteLength;
    if(total>max){await reader.cancel();throw Error('format')}
    out+=decoder.decode(value,{stream:true});
  }
  return out+decoder.decode();
}
export async function request(fetcher,url,data,headers,timeout=8500){
  const controller=new AbortController();
  const timer=setTimeout(()=>controller.abort(),timeout);
  try{
    const r=await fetcher(url,{method:'POST',body:typeof data==='string'?data:JSON.stringify(data),
      headers,signal:controller.signal,redirect:'error',credentials:'omit',referrerPolicy:'no-referrer'});
    if(!r.ok){
      if(r.status===429)throw Error('limited');
      if([401,402,403].includes(r.status))throw Error('rejected');
      throw Error('unavailable');
    }
    return await bounded(r);
  }finally{clearTimeout(timer)}
}
async function timed(fn,ms){
  let timer;
  try{return await Promise.race([fn(),new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('timeout')),ms)})])}
  finally{clearTimeout(timer)}
}
function shrink(map,now){
  for(const [k,v] of map)if(v.until<=now)map.delete(k);
  while(map.size>32)map.delete(map.keys().next().value);
}
function rank(items){
  // Prioritize explicit option evidence. Never promote a listing amount to a
  // price winner, or compare used and wholesale goods to retail at this stage.
  const score=x=>(x.used?64:x.id==='ali'?32:0)+(!x.url?16:0)+(!x.matched?8:0)+(x.price===null?4:0)+
    (x.checks.includes('多档速率')?2:0)+
    (x.checks.some(t=>t.includes('待核'))?1:0);
  const seen=new Set();
  return items.sort((a,b)=>score(a)-score(b)||(a.price??Infinity)-(b.price??Infinity)).filter(x=>{
    const k=x.url||x.id+' '+x.title;
    if(seen.has(k))return false;
    seen.add(k);
    return true;
  });
}
// Local-only cache key salt so rotating a credential invalidates cached rows
// immediately without putting any secret material in the returned payload.
function configSalt(env){
  let h=2166136261;
  for(const k of Object.keys(env).filter(k=>k.startsWith('SHOP_')).sort()){
    const s=k+'='+String(env[k]);
    for(let i=0;i<s.length;i++){h^=s.charCodeAt(i);h=Math.imul(h,16777619)}
  }
  return (h>>>0).toString(16);
}
export function createShopSearch(){
  // Ephemeral per-account cache. Store completed, clean responses only. In-flight
  // promises and raw vendor replies are never shared across Worker requests.
  const cache=new Map(),limits=new Map(),cooldown=new Map();
  return async function search(input,{env={},owner='local',fetcher=globalThis.fetch,hash,gpm,clock=Date.now}={}){
    const {query,platform}=normalize(input);
    const cfg=searchConfig(env,gpm);
    const at=clock();
    const key=JSON.stringify([owner,query,platform,cfg,configSalt(env)]);
    shrink(cache,at);shrink(limits,at);shrink(cooldown,at);
    const cached=cache.get(key);
    if(cached)return {...cached.value,cached:true,elapsedMs:clock()-at,cost:['复用 5 分钟内的结果，未新增调用']};
    const meter=limits.get(owner)||{until:at+60000,count:0};
    if(meter.count>=15)throw fault('查询太频繁，请稍后再试。',429);
    meter.count++;limits.set(owner,meter);
    const scope=cfg.platforms.filter(v=>platform==='all'||v.id===platform).map(v=>v.id);
    const domains=scope.flatMap(id=>markets[id].domains);
    const model={...cfg.model,called:false,terms:[]},web={...cfg.web,called:false};
    const active=cfg.web.status==='ready'||cfg.platforms.some(v=>scope.includes(v.id)&&v.status==='ready');
    const post=(...args)=>request(fetcher,...args);
    if(model.status==='ready'&&active&&web.status==='ready'&&!cooldown.has('web/'+web.id)){
      model.called=true;
      try{
        Object.assign(model,await timed(()=>optimize(model,query,vendorKey(env,model.id),post,gpm),4500),{status:'ok'});
      }catch(e){model.status=reason(e)}
    }else if(model.status==='ready')model.status='skipped';
    const keywords=[query,...model.terms].join(' ');
    const apis=cfg.platforms.map(p=>({...p,status:scope.includes(p.id)?p.status:'skipped',called:false,count:0}));
    async function read(state,k,load,source){
      if(state.status!=='ready')return [];
      if(cooldown.has(k)){state.status='limited';return []}
      const start=clock();
      try{
        const data=await load((...args)=>{state.called=true;return post(...args)});
        const items=candidates(query,source,data,scope);
        state.status='ok';state.count=items.length;state.received=data.length;
        return items;
      }catch(e){
        state.status=reason(e);
        if(state.status==='limited')cooldown.set(k,{until:clock()+60000});
        return [];
      }finally{state.ms=clock()-start}
    }
    const results=await Promise.all([
      ...apis.map(p=>read(p,'platform/'+p.id,send=>platformSearch(p,query,env,send,hash,at),p.id)),
      read(web,'web/'+web.id,send=>webSearch(web,keywords,domains,vendorKey(env,web.id),send),'web')
    ]);
    const items=rank(results.flat());
    const platforms=apis.map(p=>({...p,webCount:items.filter(x=>x.source==='web'&&x.id===p.id).length}));
    const value={query,keywords,platform,web,model,platforms,items,cached:false,at,elapsedMs:clock()-at,
      cost:estimate(cfg,web,model,apis.filter(a=>a.called).length)};
    if(items.length&&[...apis,web,model].every(v=>v.status==='ok'||(!v.called&&v.status!=='limited'))){
      cache.set(key,{until:at+300000,value});
    }
    return value;
  };
}
export const searchShop=createShopSearch();
