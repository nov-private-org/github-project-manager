// This is an independent public-page feed for the NVMe example, not an affiliate
// API. No keyword, customer context, cookie or arbitrary URL enters this module.
import {publicPage} from './listing-feed.mjs';

const tp='1049223692543',m6='1006267139023',jeyi='999778032291';
const detailIds=[tp,m6,jeyi];
const products={
  HKX459:{seller:'麦沃',model:'K1689P',unit:'台',title:'麦沃 K1689P',spec:/M\.2NVME固态硬盘盒[^<>]{0,64}K1689P.{0,68}10Gbps/i},
  GWA063:{seller:'绿联',model:'10902',unit:'个',title:'绿联 CM400 10902',spec:/10902CM400M\.2NVMe移动硬盘盒/i}
};
const clean=s=>s.replace(/&amp;/gi,'&').replace(/&nbsp;/gi,' ').replace(/[\p{Cc}\p{Cf}]/gu,'').trim();
function fen(value){
  if(!/^(?:0|[1-9]\d{0,4})(?:\.\d{1,2})?$/.test(value))return null;
  const [yuan,dec='']=value.split('.');
  return Number(yuan)*100+Number(dec.padEnd(2,'0'))||null;
}
function unavailable(){throw Error('页面未提供可核对的商品信息')}
function markup(body){
  if(typeof body!=='string'||body.length>850000)unavailable();
  return body.replace(/<!--[\s\S]*?-->|<(script|style|template|noscript)\b[^>]*>[\s\S]*?<\/\1\s*>/gi,' ');
}
// Sold count and minimum order have the very same data-testid. Only an explicit
// single-unit minimum counts. Product-level prices are never SKU prices.
export function readCategory(body,observed=Date.now()){
  const counts={total:0,bulk:0,unknown:0,other:0,kept:0};
  const kept=new Map(),seen=new Set(),contested=new Set();
  for(const chunk of markup(body).split(/<article\b[^>]*>/i).slice(1,121)){
    const card=chunk.split('</article>',1)[0];
    if(card.length>10000)continue;
    const anchor=card.match(/<a\b[^>]{1,900}>/i)?.[0]||'';
    const id=anchor.match(/\shref="https:\/\/detail\.1688\.com\/offer\/(\d{8,16})\.html"/)?.[1];
    const title=clean(anchor.match(/\saria-label="([^"<>]{2,160})"/)?.[1]||'');
    if(!id||!title)continue;
    if(seen.has(id)){
      // Never let a duplicate card upgrade the eligibility of an offer.
      if(kept.delete(id))counts.unknown++;
      contested.add(id);continue;
    }
    seen.add(id);counts.total++;
    const name=title.normalize('NFKC').replace(/\s/g,'');
    if(!/NVME/i.test(name)||!/硬盘盒|硬盘外接盒/.test(name)||!/M\.?2/i.test(name)||
      /转接[卡板]|保护[套壳]|硅胶套|收纳包|收纳盒|防震包|配件|裸板|主板|空壳|仅外壳|拷贝机|克隆|扩展坞|读卡器|直插|样品费|定金|订金|补差|雷电[345]|USB4|(?:20|40|80)G(?:BPS|\/S)?|仅支持SATA|翻新|二手|拆机/i.test(name)||
      /(?:^|[^\d])5G/i.test(name)&&!/10G/i.test(name)){
      counts.other++;continue;
    }
    const minimum=card.match(/data-testid="product-sales-or-moq"[^>]*>\s*([1-9]\d{0,6})(个|台|套|件|块|盒|PCS)起订\s*<\/span>/i);
    if(!minimum){counts.unknown++;continue}
    if(minimum[1]!=='1'){counts.bulk++;contested.add(id);continue}
    const seller=clean(card.match(/data-testid="product-supplier"[^>]*>([^<>]{2,90})<\/span>/)?.[1]||'');
    const prices=[...card.matchAll(/<span class="pcPrice--[\w-]+">\s*<span>[¥￥]<\/span>\s*<strong>(\d{1,5})<\/strong>\s*<span>(\.\d{1,2}|)<\/span>\s*<\/span>/g)];
    const amount=prices.length===1?fen(prices[0][1]+prices[0][2]):null;
    kept.set(id,{id,title,seller,amount,unit:minimum[2],observed,source:'ali',kind:'display',stock:'unknown',shipping:null});
  }
  if(!counts.total)unavailable();
  counts.kept=kept.size;
  return {counts,rows:Array.from(kept.values()),observed,contested:[...contested]};
}
// All three fields originate on the same page. This is a consistency check,
// not independent sources and not a mapping from option to checkout price.
function rangeEnd(data,parts,pricing,id,amount){
  const cards=parts.filter(v=>v?.componentType==='@ali/cmod-od-wap-main-pic');
  const info=cards.length===1?cards[0].data?.offerInfoModel:null;
  if(!info||String(info.offerId)!==id||typeof info.price!=='string')return;
  const summary=info.price.split('-');
  if(summary.length!==2||fen(summary[0])!==amount)return;
  const upper=fen(summary[1]);
  if(!upper||upper<=amount)return;
  const order=data.globalData?.orderParamModel?.orderParam;
  const original=pricing.alipayIntegralInfo?.originalOrderPrice;
  for(const view of [order,original]){
    const range=view?.skuParam?.skuRangePrices;
    if(view?.skuParam?.skuPriceType!=='skuPrice'||!Array.isArray(range)||range.length!==2||
      !range.every((item,i)=>item?.beginAmount==='1'&&item.price===summary[i]))return;
  }
  return upper;
}
// Parse the reviewed mobile product pages as JSON only. Check the option
// and its own protocol field. Do not assign the headline price to that option.
export function readOption(id,body,observed=Date.now()){
  if(!detailIds.includes(id)||typeof body!=='string'||body.length>850000)unavailable();
  const sections=body.split('window.__INIT_DATA=');
  if(sections.length!==2)unavailable();
  const end=sections[1].indexOf('</script>');
  if(end<0)unavailable();
  const data=JSON.parse(sections[1].slice(0,end).trim().replace(/;$/,''));
  const parts=Object.values(data.data);
  const part=key=>{
    const entries=parts.filter(v=>v?.componentType==='@ali/cmod-od-wap-offer-'+key);
    if(entries.length!==1||!entries[0].data)unavailable();
    return entries[0].data;
  };
  const info=part('title'),attributes=part('attribute'),pricing=part('price'),model=pricing.priceModel;
  if(String(info.offerId)!==id||String(attributes.offerId)!==id||
    typeof info.title!=='string'||!(/NVME/i.test(info.title)&&info.title.includes('硬盘盒'))||
    !Array.isArray(attributes.propsList)||!['isVipPrice','isBmPrice','isPrivatePrice','isPlusPrice'].every(k=>pricing[k]===false)||
    model?.priceDisplayType!=='skuPrice'||!Array.isArray(model.currentPrices)||model.currentPrices.length!==1||
    model.currentPrices[0]?.beginAmount!==1||model.onePiecePriceExp!==false||pricing.unit!==(id===tp?'个':id===m6?'套':'PCS'))unavailable();
  const amount=fen(model.currentPrices[0].price);
  if(amount===null)unavailable();
  const upper=rangeEnd(data,parts,pricing,id,amount);
  function property(key){
    const entries=attributes.propsList.filter(row=>row?.name===key);
    return entries.length===1&&typeof entries[0].value==='string'?entries[0].value:'';
  }
  const colors=property('颜色').split(/[,，]/);
  // JEYI currently shows only two variants. Both must explicitly include
  // NVMe, 10G and a C-C cable. Reject later additions such as a SATA-only SKU.
  if(id===jeyi){
    const choices=colors.map(v=>v.normalize('NFKC').trim());
    if(property('型号')!=='极船583'||property('传输速度')!=='10G'||choices.length!==2||
      !choices.every(v=>/JMS583主控\|NVME协议\|10G满速\|配(?:AC\+)?CC线\|/i.test(v))||
      !choices.some(v=>v.startsWith('【极船583】')&&v.includes('配CC线'))||
      !choices.some(v=>v.startsWith('【极船583双线】')&&v.includes('配AC+CC线')))unavailable();
    return {id,title:clean(info.title).slice(0,160),seller:'',amount,upper,unit:pricing.unit,observed,
      source:'ali',kind:'from',stock:'unknown',shipping:null,option:'jeyi'};
  }
  const verified=id===tp?
    colors.some(v=>/^【NVME协议】TP10透明\+TypeC线_10G(?:bps|pbs)$/i.test(v))&&/^10Gbps$/i.test(property('NVME协议传输速度')):
    property('型号')==='M6'&&colors.includes('NVME（C-C线）')&&/^10(?:Gbps)?$/i.test(property('传输速度'));
  if(!verified||!property('包装清单').includes('数据线'))unavailable();
  return {id,title:clean(info.title).slice(0,160),seller:'',amount,upper,unit:pricing.unit,observed,source:'ali',
    kind:'from',stock:'unknown',shipping:null,option:id===tp?'tp10':'m6'};
}
export function readRetail(id,body,observed=Date.now()){
  if(!Object.hasOwn(products,id))unavailable();
  const item=products[id],html=markup(body);
  const t=html.replace(/<[^>]*>/g,'').replace(/&nbsp;|\s/g,'');
  const prices=[...html.matchAll(/<span\s+class="show-price">\s*[¥￥]\s*(\d{1,5}\.\d\d)\s*<\/span>/gi)];
  const price=prices[0]?.[1];
  if(prices.length!==1||!fen(price)||!item.spec.test(t)||
    !t.includes('售卖规格：1'+item.unit+'西域价：¥'+price+'/'+item.unit+'未税价')||
    !t.includes('西域订货号：'+id)||!t.includes('品牌型号：'+item.seller+item.model)||
    !t.includes('最小订货量：1'+item.unit)||!/包装清单：[^：]{0,90}硬盘盒[^：]{0,90}Type-C数据线[X*×]1(?:\D|$)/i.test(t)||
    /已下架|已停售|暂无货|停止销售/.test(t))unavailable();
  const days=t.match(/预计出货日：(\d{1,2})个工作日/)?.[1];
  return {id,title:item.title,unit:item.unit,seller:'西域商城',amount:fen(price),kind:'unit',source:'ehsy',
    observed,stock:'unknown',shipping:null,days:days?Number(days):null,noReturn:t.includes('不支持7天无理由退货')};
}

const tasks=[
  ['category','https://www.1688.com/chanpin/-4E564D65D3B2C5CCBAD0.html',readCategory],
  ...detailIds.map(id=>[id,'https://m.1688.com/offer/'+id+'.html',(body,now)=>readOption(id,body,now)]),
  ...Object.keys(products).map(id=>[id,'https://www.ehsy.com/product-'+id,(body,now)=>readRetail(id,body,now)])
];
// Deduplicate in-flight calls. Cache only parsed, bounded public fields. A
// short failure cooldown avoids repeatedly hitting an unavailable provider.
const memory=new Map();
function check([id,url,parse],fetcher,now){
  const live=fetcher===fetch,prior=live&&memory.get(id);
  if(prior&&now>=prior.at&&now<prior.until)return prior.job;
  const job=publicPage(fetcher,url).then(body=>parse(body,now));
  if(live){
    const entry={at:now,until:now+600000,job};
    memory.set(id,entry);
    job.catch(()=>{entry.until=now+90000});
  }
  return job;
}
export async function fetchSupply(fetcher=fetch,now=Date.now()){
  const start=Date.now(),results=await Promise.allSettled(tasks.map(task=>check(task,fetcher,now)));
  const [category,...detail]=results.map(r=>r.status==='fulfilled'?r.value:null);
  const byId=new Map((category?.rows||[]).map(row=>[row.id,row]));
  const conflicts=category?.contested.filter(id=>detailIds.includes(id))||[];
  for(const row of detail){
    if(!row||conflicts.includes(row.id))continue;
    const card=byId.get(row.id);
    if(card&&(card.unit!==row.unit||card.amount!==null&&card.amount!==row.amount)){
      conflicts.push(row.id);byId.delete(row.id);continue;
    }
    byId.set(row.id,{...row,seller:card?.seller||row.seller});
  }
  const rows=Array.from(byId.values()).sort((a,b)=>(a.amount??Infinity)-(b.amount??Infinity));
  return {rows,counts:category?.counts||null,categoryAt:category?.observed??null,conflicts,
    missing:tasks.filter((_,i)=>results[i].status==='rejected').map(t=>t[0]),elapsedMs:Date.now()-start};
}
