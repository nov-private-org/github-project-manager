import type {RequestSpec} from './demand.ts';
import {bySKU} from './catalog.ts';
import type {Listing} from './listing-feed.mjs';

export type Platform='淘宝'|'京东'|'抖音'|'拼多多'|'1688'|'闲鱼'|'转转'|'得物';
export type Route={name:Platform;hosts:string[];build?:(q:string)=>string;home?:string;note:string;used?:boolean};
export const routes:Route[]=[
  {name:'淘宝',hosts:['taobao.com','tmall.com','tb.cn','taobao.cn','tmall.hk'],build:q=>'https://s.taobao.com/search?q='+q,note:'按已选规格核价，优惠券只算一次'},
  {name:'京东',hosts:['jd.com','jd.hk','3.cn'],build:q=>'https://search.jd.com/Search?keyword='+q+'&enc=utf-8',note:'按收货地核对库存和运费'},
  {name:'抖音',hosts:['douyin.com','jinritemai.com','iesdouyin.com'],build:q=>'https://www.douyin.com/search/'+q,note:'直播间价格需核对时间和购买资格'},
  {name:'拼多多',hosts:['yangkeduo.com','pinduoduo.com','pdd.cn'],build:q=>'https://mobile.yangkeduo.com/search_result.html?search_key='+q,note:'区分单买、拼团和新人价'},
  {name:'1688',hosts:['1688.com'],build:q=>'https://s.1688.com/selloffer/offer_search.htm?keywords='+q+'&charset=utf8',note:'只看一件起订的价格，另加运费'},
  {name:'得物',hosts:['dewu.com','poizon.com'],home:'https://www.dewu.com/',note:'官网未提供商品搜索，复制关键词去 App 核对总费用'},
  {name:'闲鱼',hosts:['goofish.com','xianyu.com','fishmobi.com'],build:q=>'https://www.goofish.com/search?q='+q,used:true,note:'按成色和配件单列，核对卖家与售后'},
  {name:'转转',hosts:['zhuanzhuan.com','zhuanzhuan.cn'],home:'https://www.zhuanzhuan.com/',used:true,note:'复制关键词去 App，核对验机报告和保修'}
];
export function shopKey(r:RequestSpec){
  if(r.sku&&bySKU.has(r.sku))return bySKU.get(r.sku)!.name+(r.category==='硬盘盒'?' 硬盘盒':'');
  if(r.category==='硬盘盒'){
    const drive=r.drive==='sata25'?'2.5 英寸 SATA':r.drive==='both'?'M.2 NVMe SATA 双协议':r.drive==='sata'?'M.2 SATA':'M.2 NVMe';
    return [r.brand,drive,'硬盘盒',r.speed?r.speed+'Gbps':'',r.single?'单协议':'',r.length,...r.traits].filter(Boolean).join(' ');
  }
  if(r.category==='充电器')return [r.brand,r.watts?r.watts+'W':'',r.ports?r.ports+'口':'',...r.traits,'充电器'].filter(Boolean).join(' ');
  // Only appears on the user's device. Strip potential addresses before showing a search link.
  return (r.category||r.raw).replace(/https?:\/\/\S+|[\w.+-]+@[\w.-]+|\d{7,}/gi,' ')
    .replace(/^(?:我想|我|帮我|请|给我|推荐|找|要|买|看|搜|想|一个|一款|一台|一下|个)+/,'')
    .split(/[，,。？！!?；;\n]/)[0].trim().slice(0,56);
}
// Offer a shorter, editable alternative for spoken questions. Never submit or replace the original automatically.
export function shorterKeyword(word:string){
  if(word.length<16||/不要|不想|不买|排除|别买|不需要|不考虑/.test(word))return '';
  const categories=word.match(/台式机|电脑主机|工作站|硬盘盒|充电器|蓝牙耳机|显示器|笔记本电脑|机械键盘|显卡|内存条/g);
  return categories&&new Set(categories).size===1?categories[0]:'';
}
export function routeUrl(route:Route,word:string){
  return route.build?route.build(encodeURIComponent(Array.from(word.trim(),c=>/^[\uD800-\uDFFF]$/.test(c)?'':c).join(''))):route.home!;
}
const tf=(word:string)=>'https://www.taofen8.com/innerSearch/view?keyword='+encodeURIComponent(word);
// Manual observations are tied to the listing, not a verified variant. No tracking links,
// automatic coupon subtraction, inferred SKU IDs or generated prices.
export const observedAt='2026-12-29T06:59:30Z';
export const dated=[
  {brand:'山泽',seller:'八度数码专营店',title:'山泽 M.2 NVMe 双盘位',price:2057,
    source:tf('山泽硬盘盒'),note:'主图写 10Gbps、附 Type-C 线。12 元券和低价对应选项未核实。',
    image:'https://img.alicdn.com/bao/uploaded/i2/1795898994/O1CN01qm7D8K2GJJMb6d5rl_!!4611686018427387506-0-item_pic.jpg_500x500q30s50.jpg'},
  {brand:'联存',seller:'Linstorage旗舰店',title:'联存 M.2 NVMe / SATA',price:3521,
    source:tf('联存硬盘盒'),note:'标题标注双协议，速率和配线未确认。',both:true},
  {brand:'绿联',seller:'绿联碧盛专卖店',title:'绿联 M.2 NVMe',price:4600,
    source:tf('nvme硬盘盒'),note:'标有 3 元券，不能确定型号、带宽和配线。',target:'https://item.taobao.com/item.htm?id=589910036716'},
  {brand:'尤达大师',seller:'yottamaster旗舰店',title:'Yottamaster M.2 双协议',price:6090,
    source:tf('硬盘盒10Gbps'),note:'标题标注 10Gbps，配线和 5 元券的条件待核对。',both:true},
];
export function historical(r:RequestSpec){
  if(r.category!=='硬盘盒'||r.uncertain||r.sku||r.unmatched.length||r.drive!=='nvme'&&r.drive!=='both'||r.speed!==10||
    r.magnetic||r.length||r.size||r.metal||r.toolFree||r.single)return [];
  return dated.filter(row=>(r.price===undefined||row.price<=r.price)&&(!r.brand||r.brand===row.brand)&&
    !r.avoid.includes(row.brand)&&(r.drive!=='both'||row.both));
}
export function currentListing(row:Listing,now=Date.now()){
  return Number.isSafeInteger(row.observed)&&row.observed<=now+60_000&&now-row.observed<10*60_000&&
    (row.expires===null||row.expires>now);
}
export function shareRoute(raw:string){
  const matches=Array.from(raw.matchAll(/https:\/\/[a-z0-9][a-z0-9.-]*(?::\d+)?(?:\/[^\s<>，。；、【】]*)?/gi),m=>m[0]);
  if(matches.length!==1)return;
  let url;
  try{url=new URL(matches[0])}catch{return}
  if(url.username||url.password||url.port||/https?:\/\/[^/\s]*[@\\]/i.test(raw))return;
  const route=routes.find(x=>x.hosts.some(h=>url.hostname===h||url.hostname.endsWith('.'+h)));
  if(route)return route;
}
// Descriptive only: we never promote a share snippet to a verified order total.
export function inspectShare(raw:string){
  const text=raw.normalize('NFKC').replace(/https?:\/\/\S+/gi,' ');
  const route=shareRoute(raw);
  const amounts=Array.from(text.matchAll(/(?:¥\s*|(?:实付|到手(?:价)?|标价|售价|单价|券后价?)\s*[:为]?\s*)(\d{1,7}(?:\.\d{1,2})?)(?![\d.])|(?<![\d.])(\d{1,7}(?:\.\d{1,2})?)\s*元/g),
    m=>Math.round(Number(m[1]||m[2])*100));
  const unique=[...new Set(amounts)];
  const issues:string[]=[];
  const used=route?.used||/二手|拆封|成新|闲置|翻新|自用/.test(text);
  if(used)issues.push('二手或闲置单列，核对成色与配件');
  if(!route)issues.push('未识别唯一平台链接');
  const bulk=/(?:[2-9]|\d{2,})\s*(?:个|件|套|只|台)\s*起(?:批|订|购|售)?|起订(?:量)?\s*[:为]?\s*(?:[2-9]|\d{2,})/.test(text);
  if(bulk)issues.push('未确认单件可买');
  const range=/\d\s*(?:元)?\s*(?:起|[-~至–—]\s*¥?\s*\d)/.test(text);
  if(range||unique.length>1)issues.push('多档价格或起售价，需选定套餐');
  else if(!unique[0])issues.push('未找到明确金额');
  if(/领券|返现|补贴|满减|新客|新人|首单|直播|会员|拼单|拼团|团购|定金|预售|首付|立减|优惠券|券后/.test(text))issues.push('优惠或购买条件待核实');
  if(/售罄|无货|缺货|已下架|已售出/.test(text))issues.push('可能已不可买');
  if(!/(?:含运费|包邮|免运费)/.test(text)||/不包邮|不含运费|不免运费|包邮除外/.test(text))issues.push('运费待核实');
  if(route?.name==='得物')issues.push('核对服务费');
  return {name:route?.name,used:!!used,issues,amount:unique.length===1&&!range&&!bulk&&unique[0]&&
    !/售罄|无货|缺货|已下架|已售出|定金|首付|券面额|满\d|减\d/.test(text)?unique[0]:null};
}
