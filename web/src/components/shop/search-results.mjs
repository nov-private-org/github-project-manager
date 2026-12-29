// Only product pages on these hosts may leave the server. Never follow result links,
// keep redirect parameters, or interpret remote text as executable instructions.
export const markets = {
  tb: {name:'淘宝', domains:['taobao.com','tmall.com']},
  jd: {name:'京东', domains:['jd.com']},
  dy: {name:'抖音', domains:['douyin.com','jinritemai.com']},
  pdd:{name:'拼多多', domains:['yangkeduo.com','pinduoduo.com']},
  ali:{name:'1688', domains:['1688.com']},
  dw: {name:'得物', domains:['dewu.com']},
  xy: {name:'闲鱼', domains:['goofish.com','xianyu.com']},
  zz: {name:'转转', domains:['zhuanzhuan.com']}
};
function flat(x,n=180) {
  if(typeof x!=='string')return '';
  return x.slice(0,n*2).normalize('NFKC').replace(/<[^>]*>|[\p{Cc}\p{Cf}]/gu,' ')
    .replace(/\s+/g,' ').trim().slice(0,n);
}
export function productLink(raw,expected){
  if(typeof raw!=='string'||raw.length>1800||!/^https?:\/\/[a-z0-9.-]+\//i.test(raw)||/[\\\s]/.test(raw))return;
  let u;
  try{u=new URL(raw)}catch{return}
  const h=u.hostname, p=u.pathname;
  if(u.username||u.password||u.port||!/^\/[a-z0-9_./=-]{1,226}$/i.test(p))return;
  const id=Object.keys(markets).find(k=>markets[k].domains.some(d=>h===d||h.endsWith('.'+d)));
  if(!id||expected&&id!==expected)return;
  const safe=new URL('https://'+h+p);
  function number(key){
    const values=u.searchParams.getAll(key);
    if(values.length!==1||!/^[1-9]\d{2,24}$/.test(values[0]))return false;
    safe.searchParams.set(key,values[0]);
    return true;
  }
  let valid=false;
  switch(id){
    case 'tb':
      valid=h==='pcdetail.taobao.com'&&/^\/[\w=-]{10,180}\.html$/.test(p)||
        h==='www.taobao.com'&&/^\/list\/item\/[\w=-]{10,180}\.html?$/.test(p);
      if(/^(?:item\.taobao|detail\.tmall|item\.m\.taobao|detail\.m\.tmall)\.com$/.test(h)&&/^\/item\.html?$/.test(p)){
        valid=number('id');
        if(u.searchParams.has('skuId'))valid=valid&&number('skuId');
      }
      break;
    case 'jd':
      valid=h==='item.jd.com'&&/^\/\d{4,22}\.html$/.test(p)||
        h==='item.m.jd.com'&&/^\/product\/\d{4,22}\.html$/.test(p);break;
    case 'ali':valid=/^\/(?:shop\/m\/)?offer\/\d{6,22}\.html$/.test(p);break;
    case 'pdd':valid=(/^\/goods(?:2)?\.html$/.test(p)||h==='m.pinduoduo.com'&&p==='/m_goods-detail')&&number('goods_id');break;
    case 'dy':valid=/^\/(?:product\/detail|goods\/detail|mall\/product)\/\d{6,24}\/?$/.test(p)||
      /^\/(?:view\/product\/detail|views\/product\/item2|product\/detail|mall\/detail)\/?$/.test(p)&&(number('id')||number('product_id'));break;
    case 'xy':valid=p==='/item'&&number('id')||/^\/item\/\d{6,24}(?:\.html)?$/.test(p);break;
    case 'zz':valid=/^\/(?:detail|product|goods)\/\d{6,24}(?:\.html)?$/.test(p)||
       /^\/(?:detail|product|goods)(?:\.html)?$/.test(p)&&(number('infoId')||number('id'));break;
    case 'dw':valid=/^\/(?:product|commodity|goods)\/(?:detail\/)?\d{4,24}(?:\.html)?$/.test(p)||
      /^\/(?:product|commodity|goods)\/detail$/.test(p)&&number('spuId');break;
  }
  if(valid)return {id,url:safe.href};
}
export function priceFen(value){
  if(!['number','string'].includes(typeof value)||!/^\d{1,7}(?:\.\d{1,2})?$/.test(String(value)))return null;
  const n=Math.round(Number(value)*100);
  return n>0?n:null;
}
// A single explicitly marked amount in the excerpt can be a displayed price.
// Scores, shipping, subsidy, variants, group prices and ranges are not prices for one unit.
function excerptPrice(s){
  if(/(?:JPY|USD|港[元币]|HKD|NT\$|新台[幣币]|日[元円圓]|日[幣币]|￥\s*\*|[¥￥]\s*[?？]|[$€£])|(?:¥|人民币)\s*[\d.]+\s*(?:元)?\s*(?:起|[-~—至])/i.test(s))return null;
  const found=[...s.matchAll(/(?:¥|人民币|CNY|RMB)\s*(\d{1,7}(?:\.\d{1,2})?)(?![\d.,*])|(?:商品价|标价|售价|价格|现价)\s*:?\s*(\d{1,7}(?:\.\d{1,2})?)\s*元/gi)];
  if(!found.length||found.some(m=>/(?:运费|邮费|省|优惠|减|返|抵|券|立减|满|定金|补贴|服务费|已售|税费|红包|月付|分期)\s*[:=]?\s*$/.test(s.slice(0,m.index))||
    /^\s*(?:元)?\s*(?:起|优惠券|运费|\/月|\/期|补贴|满减|定金)/.test(s.slice(m.index+m[0].length))))return null;
  const amounts=new Set(found.map(m=>priceFen(m[1]||m[2])));
  return amounts.size===1?[...amounts][0]:null;
}
const simplify=s=>s.toLowerCase().replace(/硬[碟盤]|固態/g,t=>t==='固態'?'固态':'硬盘')
  .replace(/硬盘外接盒|硬盘外置盒|硬盘转换盒|固态盒|外置硬盘盒|移动硬盘盒|ssd盒/g,'硬盘盒').replace(/[^\p{L}\p{N}]/gu,'');
// A documented selection field is more specific than a review mentioning
// another package. Preserve the evidence as short plain text.
function optionText(id,title,body){
  if(id==='tb'){
    const selected=body.match(/参数\s*:\s*(?:颜色分类|套餐类型|规格)\s*:\s*([^:]{2,90}?)(?=\s*(?:用户评价|品牌 |生产企业 |商品详情|$))/)?.[1];
    if(selected&&!/https?|[¥￥]|[\d -]{10,}/i.test(selected))return selected.trim();
  }
  if(id==='jd')return title.split(/【图片|[-_ ]京东/)[0].slice(-85);
  return '';
}
function assess(query,title,body,option){
  const q=simplify(query),t=simplify(title),all=simplify(title+' '+body);
  const checks=[];
  let matched=false;
  if(q.includes('硬盘盒')){
    if(!/硬盘盒|硬盘.*[转接存储]盒|nvme.*外接盒/.test(t)||/转接卡|转接板|主控板|硬盘盒配件|保护套|收纳包|维修服务|拆机教程|使用教程|评测|求购/.test(t))return;
    const spec=simplify(option);
    if(q.includes('nvme')){
      if(spec&&/sata|ngff/.test(spec)&&!/nvme|双协议/.test(spec))return;
      if(q.includes('10gbps')&&spec&&/5gbps|6gbps|20gbps|40gbps|usb4|雷电/.test(spec)&&!spec.includes('10gbps'))return;
      if(!/nvme|pcie|cm400|d601|cm578/.test(all)||/25英寸|25寸/.test(t)&&!t.includes('nvme'))return;
      if(q.includes('单协议')&&/双协议|nvmesata|satanvme/.test(spec||t))return;
      if(!q.includes('双协议')&&/双协议|nvmesata|satanvme/.test(spec||t))checks.push('含双协议选项');
    }
    if(q.includes('sata')&&!/sata|双协议|ngff/.test(all))return;
    if(q.includes('10gbps')){
      if(/(?:^|[^\d])(?:5|6|20|40|80)g(?:bps|bs|高速|速度)|雷电|usb4/.test(t)&&!t.includes('10gbps'))return;
      if(!all.includes('10gbps'))checks.push('速率待核');
      if(all.includes('10gbps')&&/(?:^|[^\d])(?:5|6|20|40|80)gbps|多款可选/.test(all))checks.push('多档速率');
    }
    const cCable=/typec线|typec数据线|配c线|含c口线|附c线|c转c线/;
    const mentioned=cCable.test(spec||all)&&!/(无|不含|不配|另购|需自备|不带)(?:type)?c(?:数据)?线/.test(spec||all);
    matched=q.includes('nvme')&&q.includes('10gbps')&&spec.includes('nvme')&&spec.includes('10gbps')&&
      !/5gbps|6gbps|20gbps|40gbps|usb4|雷电|双协议|sata|ngff|不含|另购/.test(spec)&&mentioned;
    if(matched)checks.unshift('选项写明 NVMe、10Gbps 和 C 线');
    else if(mentioned||/自带线|双线款/.test(spec||all))checks.push('提及配线，核对所选档');
    else checks.push('配线待核');
  }else{
    const terms=query.split(/\s+/).map(simplify).filter(k=>k.length>=2);
    if(!terms.some(k=>t.includes(k))&&!(q.length>=4&&t.includes(q.slice(0,4))))return;
  }
  const model=q.match(/cm400|d601|cm578/);
  if(model&&!all.includes(model[0]))return;
  return {checks,matched};
}
export function candidates(query,source,rows,scope){
  const result=[];
  if(!Array.isArray(rows))throw Error('format');
  for(const r of rows.slice(0,30)){
    if(!r||typeof r!=='object')continue;
    const api=source!=='web';
    const link=productLink(r.url,api?source:undefined);
    const id=link?.id||(api&&!r.url&&Object.hasOwn(markets,source)?source:'');
    if(!id||!scope.includes(id))continue;
    const title=flat(r.title,136),body=flat(r.text,1750);
    if(title.length<3||/https?:\/\/|[\uFFFD]{2}/i.test(title))continue;
    // The Taobao index can show the target among the choices but show a
    // different selected SKU at the top. Retain only a selection hint. Never
    // copy the page price, irrespective of how persuasive the excerpt looks.
    if(id==='tb'&&!api&&link&&/\b10902\b/.test(query)&&/绿联|UGREEN/i.test(title)&&
      /硬盘盒|硬碟盒/.test(title)&&!/二手|闲置|拆封|翻新/.test(title)&&
      /颜色分类.{0,680}【NVMe协议】\s*10Gbps\s*[-‐]\s*配Type-C线\s*[-‐]\s*10902(?!\d|\+|双线)/i.test(body)){
      result.push({id,title,url:link.url,used:false,option:'',matched:false,price:null,selectionHint:'10902',
        checks:['选项里含 10902 单线款，需切换后结算'],source:'web'});
      continue;
    }
    const option=optionText(id,title,body);
    const fit=assess(query,title,body,option);
    if(!fit)continue;
    const {checks,matched}=fit;
    const used=id==='xy'||id==='zz'||/二手|闲置|拆封|翻新|[九八七]成新/.test(title);
    const min=Number(r.min);
    let amount=api?priceFen(r.price):excerptPrice(body);
    if(used)checks.push('二手单列');
    if(id==='ali')checks.push('批发价，核对起订量');
    if(id==='pdd')checks.push('核对单买条件');
    if(id==='dy')checks.push('核对直播时效');
    if(Number.isSafeInteger(min)&&min>1){checks.push(min+' 件起订');amount=null}
    if(!api&&/拼团价|团购价|新人价|新人专享|[2-9]\d*\s*件起|预付定金/.test(body)){
      amount=null;checks.push('附带条件');
    }
    if(api&&r.groupOnly)checks.push('仅查到拼团价');
    if(!link)checks.push('无公开直链');
    result.push({id,title,url:link?.url||'',used,option:id==='tb'?option:'',matched,price:amount,checks,source:api?'api':'web'});
  }
  return result;
}
