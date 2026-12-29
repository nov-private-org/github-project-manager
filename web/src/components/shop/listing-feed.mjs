// Read only the published product, stock and offer fields from fixed JD mobile pages.
// No URL, location, account or natural-language text from the user is forwarded.
export const packages=Object.freeze({
  '100015801178':{sku:'cm400',model:'10902',option:'M.2 NVMe【热卖款】10Gbps'},
  '100413458820':{sku:'d601',model:'D601',option:'M.2 NVMe【自带线升级款】10Gbps'},
  '100064999077':{sku:'cm400-dual-cable',model:'10902+25187',option:'M.2 NVMe【双线款】10Gbps'},
  '100048258508':{sku:'cm578',model:'15509',option:'M.2 NVMe/SATA【双协议】10Gbps'}
});
export function jdUrl(id){
  if(typeof id!=='string'||!Object.hasOwn(packages,id))throw Error('未知的商品编号');
  return 'https://item.m.jd.com/product/'+id+'.html';
}
const limit=850000;
function field(page,name){
  // Only decode a complete line of JSON. Never evaluate scripts from a product page.
  const lines=page.split('\n'),i=lines.findIndex(s=>s.trimStart().startsWith('"'+name+'":'));
  if(i<0)throw Error('缺少商品字段');
  const value=lines[i].slice(lines[i].indexOf(':')+1).trim()||lines[i+1]?.trim();
  return JSON.parse(value.replace(/,$/,''));
}
function money(v){
  if(!/^[1-9]\d{0,4}(?:\.\d{1,2})?$/.test(String(v)))return null;
  return Math.round(Number(v)*100);
}
// The printed basket total can still differ. Only accept a simple unit promotion
// when the SKU, event, time bounds and arithmetic agree across the two records.
function unitDeal(page,id,current,base,terms,original,observed){
  if(!terms||terms.limit!==false||terms.overlying!==false||terms.limit_text||
      !Number.isSafeInteger(terms.pid)||terms.pid<=0||!Number.isSafeInteger(terms.endTime)||
      !current||base!==null&&base!==current)return null;
  const regular=money(original),saved=money(terms.discount);
  if(!regular||!saved||regular-saved!==current)return null;
  try{
    const promos=field(page,'promov2');
    if(!Array.isArray(promos)||promos.length!==1||promos[0]?.id!==id||promos[0].isPlusDiscount!==0||
       field(page,'hasYuyue')!=='0'||field(page,'pingou')!=='')return null;
    const entries=promos[0].pis;
    if(!Array.isArray(entries)||entries.length!==1)return null;
    const p=entries[0];
    if(p?.pid!==terms.pid+'_1'||p.extInfo?.virtualType!=='PROMO_TYPE_unit'||p.promoType!==1||
       p.subPromoType!==1001||p.d!==String(terms.endTime)||!/^\d{10}$/.test(p.st)||!/^\d{10}$/.test(p.d)||
       money(JSON.parse(p.customtag)?.p)!==current)return null;
    const starts=Number(p.st)*1000,expires=terms.endTime*1000;
    if(!(starts<=observed&&observed<expires))return null;
    return {original:regular,discount:saved,starts,expires};
  }catch{return null}
}
export function jdListing(id,body,observed=Date.now()){
  const url=jdUrl(id),item=packages[id];
  if(body.length>limit)throw Error('商品页过大');
  const start=body.match(/\b_itemInfo\s*=\s*\(\s*\{/);
  if(!start)throw Error('无法读取商品页');
  const page=body.slice(start.index).split(/\r?\n\s*\}\s*\);/,1)[0];
  const p=field(page,'product'),s=field(page,'stock'),area=field(page,'areaId');
  if(field(page,'errCode')!=='0'||!p||!s||p.skuId!==id||s.skuId!==id||s.realSkuId!==id||
    p.model!==item.model||p.skuStatus!=='1'||p.shopId!=='1000002717'||p.venderId!=='1000002717'||
    p.brandName!=='绿联（UGREEN）'||s.D?.shopName!=='绿联（UGREEN）京东自营旗舰店'||
    p.color?.trim()!==item.option||!/硬盘盒|外置盒/.test(p.skuName))throw Error('店铺或套餐未能核对');
  // Masked figures never imply a price or a price range. A dated offer for exactly
  // one unit is a separate source, and can never establish delivery or eligibility.
  let f;
  try{f=field(page,'priceFloor')}catch{f=null}
  const ext=f?.ext,terms=ext?.realPriceExt?.JD;
  const rule=terms?.limit_text?.match?.(/^购买不超过1件时享受单件价[￥¥](\d{1,5}(?:\.\d{1,2})?)，超出数量以结算价为准$/);
  const until=Number.isSafeInteger(terms?.endTime)?terms.endTime*1000:0;
  const shown=money(ext?.jdPrice),base=money(f?.price);
  const direct=shown!==null&&shown===base?shown:null;
  const promo=rule&&terms.max===1&&until>observed&&Number.isSafeInteger(until)?money(rule[1]):null;
  const conflict=promo!==null&&[shown,base].some(v=>v!==null&&v!==promo);
  const unitPromo=unitDeal(page,id,shown,base,terms,ext?.realPriceExt?.ORIGINAL?.salePrice,observed);
  const price=conflict?null:unitPromo?shown:promo??(terms?.limit_text||until&&until<=observed||terms?.pid?null:direct);
  const grams=/^\d{1,3}(?:\.\d{1,3})?$/.test(p.weight)?Math.round(Number(p.weight)*1000):null;
  const state=s.StockState;
  const stock=state===33||state===39||state===40?'in':state===36?'preorder':state===34?'out':'unknown';
  const cable=item.sku==='cm400'?/(^|\|)配送C口数据线($|\|)/.test(p.sellPoint):
    item.sku==='d601'||(item.sku==='cm400-dual-cable'&&/A to C数据线/.test(p.skuName));
  const shipping=s.dcashDesc?.match?.(/^所选地址自营订单满(\d{1,5})元免基础运费\(20kg内\)/);
  return {id,url,sku:item.sku,model:item.model,option:item.option,seller:s.D.shopName,stock,cable,
    region:typeof area==='string'&&area.startsWith('1_')?'北京默认地区':'页面默认地区',
    price,unitPromo,weightGrams:grams||null,limited:promo!==null&&!conflict,expires:price!==null&&until>observed?until:null,
    shippingThreshold:shipping?Number(shipping[1])*100:null,observed};
}
export async function publicPage(fetcher,url){
  const ctl=new AbortController(),timer=setTimeout(()=>ctl.abort(),7200);
  try{
    const response=await fetcher(url,{method:'GET',redirect:'error',credentials:'omit',
      signal:ctl.signal,headers:{Accept:'text/html'}});
    if(!response.ok||!response.body||Number(response.headers.get('content-length'))>limit||
      !/^text\/html\b/i.test(response.headers.get('content-type')||''))throw Error('无法核对公开页面');
    // JD's help centre uses GBK while the mobile product pages use UTF-8.
    // Support the declared Mandarin encodings only. Never decode page scripts.
    const charset=response.headers.get('content-type')?.match(/\bcharset\s*=\s*["']?([a-z0-9_-]+)/i)?.[1];
    const decoder=new TextDecoder(/^(?:gbk|gb2312|gb18030)$/i.test(charset)?'gb18030':'utf-8');
    const reader=response.body.getReader();
    let size=0,body='';
    while(true){
      const {done,value}=await reader.read();
      if(done)break;
      size+=value.byteLength;
      if(size>limit){await reader.cancel();throw Error('页面过大')}
      body+=decoder.decode(value,{stream:true});
    }
    return body+decoder.decode();
  }finally{clearTimeout(timer)}
}
// Cache only public, validated fields in process memory. Never cache a failed sheet as in stock.
const recent=new Map();
export async function fetchListings(fetcher=fetch,now=Date.now()){
  const ids=Object.keys(packages);
  const results=await Promise.allSettled(ids.map(async id=>{
    const last=fetcher===fetch?recent.get(id):null;
    if(last&&now>=last.observed&&now-last.observed<10*60000&&(!last.expires||last.expires>now))return last;
    const row=jdListing(id,await publicPage(fetcher,jdUrl(id)),now);
    if(fetcher===fetch)recent.set(id,row);
    return row;
  }));
  return {rows:results.flatMap(r=>r.status==='fulfilled'?[r.value]:[]),
    missing:ids.filter((_,i)=>results[i].status==='rejected')};
}
