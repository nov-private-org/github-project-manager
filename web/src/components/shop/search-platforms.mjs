// Server-only search clients. Keys must be supplied by the operator and have
// read/selection permissions. Presence of a key never implies upstream authorization.
const definitions={
  tb:['淘宝联盟选品',['KEY','SECRET','ADZONE_ID']],
  jd:['京东联盟选品',['KEY','SECRET']],
  dy:['抖店授权店铺的联盟商品',['KEY','SECRET','TOKEN']],
  pdd:['多多进宝',['KEY','SECRET','PID']],
  ali:['1688 采源宝分销',['KEY','SECRET','TOKEN']],
  dw:['得物授权货号查询',['KEY','SECRET']],
  xy:['闲鱼授权货源',[]],
  zz:['转转授权货源',[]]
};
const fields=(env,id)=>key=>env['SHOP_'+id.toUpperCase()+'_'+key]?.trim();
function partner(url){
  try{
    const u=new URL(url);
    // Configured by deployment only. Vendors never get another vendor's credentials.
    if(u.protocol==='https:'&&!u.username&&!u.password&&!u.port&&!u.search&&!u.hash&&
      /^(?:[a-z0-9-]+\.)+[a-z]{2,}$/.test(u.hostname)&&!/\.(?:localhost|local|internal|lan|test|invalid)$/.test(u.hostname))return u.href;
  }catch{}
}
export function platformConfig(env){
  return Object.entries(definitions).map(([id,[label,keys]])=>{
    const get=fields(env,id);
    const gateway=get('PARTNER_URL');
    let status='ready';
    if(gateway){
      if(!partner(gateway))status='invalid';
      else if(!get('PARTNER_KEY'))status='missing';
    }else if(!keys.length)status='partner';
    else if(!keys.every(k=>get(k)))status='missing';
    if(status==='ready'&&get('ENABLED')!=='1')status='blocked';
    return {id,label:gateway?'合作方选品接口':label,kind:gateway||!keys.length?'partner':'direct',status};
  });
}
const encoder=new TextEncoder();
const hex=bytes=>Array.from(new Uint8Array(bytes),n=>n.toString(16).padStart(2,'0')).join('');
async function hmac(hash,key,body){
  const k=await crypto.subtle.importKey('raw',encoder.encode(key),{name:'HMAC',hash},false,['sign']);
  return hex(await crypto.subtle.sign('HMAC',k,encoder.encode(body)));
}
const concat=p=>Object.keys(p).sort().map(k=>k+p[k]).join('');
const china=ms=>new Date(ms+8*3600000).toISOString().slice(0,19).replace('T',' ');
const validID=s=>(typeof s==='string'||Number.isSafeInteger(s))&&/^[1-9]\d{3,22}$/.test(String(s));
const toYuan=v=>/^\d{1,9}$/.test(String(v))?Number(v)/100:null;
function rows(data,count){
  if(Array.isArray(data))return data.filter(v=>v&&typeof v==='object').slice(0,15);
  if(data==null&&(count===0||count==='0'))return [];
  throw Error('format');
}
// Short, token-free vendor hint for the operator's connection test. Never throws
// and never echoes long credential-like strings or URLs back to the browser.
function safeDetail(...vals){
  const s=vals.find(v=>typeof v==='string'&&v.trim())||'';
  if(!s)return '';
  return s.replace(/https?:\/\/\S+/gi,'').replace(/[A-Za-z0-9_=-]{24,}/g,'[已省略]').replace(/[\p{Cc}\p{Cf}]/gu,' ')
    .replace(/\s+/g,' ').trim().slice(0,160);
}
function rejected(d,detail){
  const e=Error('rejected');
  e.detail=detail||safeDetail(d?.error_response?.sub_msg,d?.error_response?.error_msg,d?.error_response?.msg,
    d?.error_response?.sub_errmsg,d?.sub_msg,d?.error_msg,d?.errorMessage,d?.message);
  return e;
}
function decode(raw){
  // Preserve long identifiers. JSON.parse reviver source is used on modern runtimes.
  const d=JSON.parse(raw,(_k,v,context)=>typeof v==='number'&&!Number.isSafeInteger(v)&&
    /^\d{16,24}$/.test(context?.source||'')?context.source:v);
  if(!d||typeof d!=='object')throw Error('format');
  if(d.error_response||d.error_code||d.errorCode||d.success===false)throw rejected(d);
  return d;
}
function asUrl(s){
  if(typeof s!=='string')return '';
  return s.startsWith('//')?'https:'+s:s;
}
export async function platformSearch(config,query,env,post,hash,now){
  const {id,kind,status}=config;
  if(status!=='ready')throw Error('blocked');
  const get=fields(env,id);
  const key=get('KEY'),secret=get('SECRET'),token=get('TOKEN');
  const md5=async text=>(hash?await hash(text):hex(await crypto.subtle.digest('MD5',encoder.encode(text)))).toUpperCase();
  const json={'Content-Type':'application/json'};
  const form=async (url,p)=>decode(await post(url,new URLSearchParams(p).toString(),
    {'Content-Type':'application/x-www-form-urlencoded;charset=UTF-8'}));
  const signed=async (url,p)=>form(url,{...p,sign:await md5(secret+concat(p)+secret)});
  if(kind==='partner'){
    const url=partner(get('PARTNER_URL'));
    if(!url||!get('PARTNER_KEY'))throw Error('missing');
    const r=decode(await post(url,{platform:id,keyword:query,quantity:1,limit:12},
      {...json,Authorization:'Bearer '+get('PARTNER_KEY')}));
    if(r.platform!==id)throw Error('format');
    return rows(r.items).map(x=>({title:x.title,url:x.url,text:x.variant,
      min:x.minQuantity,price:x.currency==='CNY'&&x.unit==='each'?x.price:null}));
  }
  switch(id){
    case 'jd':{
      const r=await signed('https://api.jd.com/routerjson',{
        method:'jd.union.open.goods.query',app_key:key,timestamp:china(now),v:'1.0',format:'json',sign_method:'md5',
        '360buy_param_json':JSON.stringify({goodsReqDTO:{keyword:query,pageIndex:1,pageSize:12}})
      });
      const head=r.jd_union_open_goods_query_responce||r.jd_union_open_goods_query_response;
      const nested=head?.queryResult??head?.result;
      const a=typeof nested==='string'?decode(nested):nested;
      if(String(a?.code)!=='200')throw rejected(r,safeDetail(a?.message,a?.sub_msg));
      return rows(a.data,a.totalCount).map(v=>({title:v.skuName,price:v.priceInfo?.price,
        url:validID(v.skuId)?'https://item.jd.com/'+v.skuId+'.html':asUrl(v.materialUrl)}));
    }
    case 'tb':{
      const r=await signed('https://eco.taobao.com/router/rest',{
        method:'taobao.tbk.dg.material.optional.upgrade',app_key:key,timestamp:china(now),format:'json',
        v:'2.0',sign_method:'md5',adzone_id:get('ADZONE_ID'),q:query,page_no:'1',page_size:'12'
      });
      const a=r.tbk_dg_material_optional_upgrade_response;
      return rows(a?.result_list?.map_data,a?.total_results).map(v=>{
        const info=v.item_basic_info||v;
        return {title:info.title,price:v.price_promotion_info?.zk_final_price??v.price_promotion_info?.reserve_price,
          url:asUrl(info.item_url||v.item_url)};
      });
    }
    case 'pdd':{
      const r=await signed('https://gw-api.pinduoduo.com/api/router',{
        type:'pdd.ddk.goods.search',client_id:key,timestamp:String(Math.floor(now/1000)),data_type:'JSON',
        pid:get('PID'),keyword:query,page:'1',page_size:'12'
      });
      const a=r.goods_search_response;
      return rows(a?.goods_list,a?.total_count).map(v=>({title:v.goods_name,price:toYuan(v.min_normal_price),
        groupOnly:!v.min_normal_price&&!!v.min_group_price,
        url:validID(v.goods_id)?'https://mobile.yangkeduo.com/goods.html?goods_id='+v.goods_id:''}));
    }
    case 'ali':{
      if(!/^[\w-]{2,64}$/.test(key))throw Error('invalid');
      const path='param2/1/com.alibaba.p4p/alibaba.cps.op.searchCybOffers/'+key;
      const p={access_token:token,keyWords:query,page:'1',pageSize:'12'};
      const signature=await hmac('SHA-1',secret,path+concat(p));
      const a=await form('https://gw.open.1688.com/openapi/'+path,{...p,_aop_signature:signature.toUpperCase()});
      return rows(a.result,a.totalCount).filter(v=>v.enable!==false).map(v=>({
        title:v.title,price:v.currentPrice,min:v.minOrderQuantity,
        url:validID(v.offerId)?'https://detail.1688.com/offer/'+v.offerId+'.html':''}));
    }
    case 'dy':{
      // Only alliance products from the authorized shop. No general live-room price access.
      const data=JSON.stringify({page:1,size:12,title:query});
      const p={app_key:key,method:'buyin.queryShopAllianceProducts',timestamp:String(Math.floor(now/1000)),v:'2'};
      const sign=await hmac('SHA-256',secret,secret+concat({...p,param_json:data})+secret);
      const params=new URLSearchParams({...p,sign,sign_method:'hmac-sha256',access_token:token});
      const r=decode(await post('https://openapi-fxg.jinritemai.com/buyin/queryShopAllianceProducts?'+params,data,json));
      if(String(r.code)!=='10000')throw rejected(r,safeDetail(r.sub_msg,r.message));
      const a=r.data;
      return rows(a?.products??a?.product_list??a?.list??a?.data,a?.total).map(v=>({
        title:v.title||v.product_title||v.product_name,url:asUrl(v.product_url||v.detail_url),
        price:toYuan(v.price_cent)
      }));
    }
    case 'dw':{
      // Lookup by article number only. The distributor's authorized price is not a retail quote.
      const codes=query.toUpperCase().match(/\b(?:[A-Z]{1,7}[-]?\d{2,9}[A-Z0-9-]*|\d{4,6})\b/g);
      if(!codes)throw Error('article');
      const params={app_key:key,timestamp:now,article_numbers:[...new Set(codes)].slice(0,3)};
      if(token)params.access_token=token;
      const fields=new URLSearchParams();
      for(const k of Object.keys(params).sort())fields.set(k,String(params[k]));
      const sign=await md5(fields.toString()+secret);
      const r=decode(await post('https://openapi.dewu.com/dop/api/v1/spu/batch_article_number',{...params,sign},json));
      if(String(r.code)!=='200')throw rejected(r,safeDetail(r.message,r.msg));
      return rows(r.data).map(v=>({title:v.title,text:v.article_number}));
    }
    default:throw Error('missing');
  }
}
