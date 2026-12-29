// One new UGREEN 10902 enclosure, one stock USB-C data cable. Public facts
// cannot establish account eligibility, destination or the buyer's final total.
import {jdListing,jdUrl,publicPage} from './listing-feed.mjs';
import {readRetail} from './public-supply.mjs';

const jdId='100015801178';
export const exactPages=Object.freeze({
  jd:jdUrl(jdId),
  freight:'https://help.jd.com/user/issue/109-188.html',
  ehsy:'https://www.ehsy.com/product-GWA063',
  rsn:'https://www.ruisinuo.com.cn/product/detail/94104',
  zb:'https://www.bjzbkm.com/goods.php?id=1279',
  sn:'https://m.suning.com/product/0000000000/12280212750.html',
  brand:'https://www.1688.com/chanpin/-C2CCC1AAD3B2C5CCBAD0.html',
  model:'https://www.1688.com/chanpin/-C2CCC1AA434D343030.html',
  code:'https://www.1688.com/chanpin/-55475245454E203130393032.html'
});
function check(ok){if(!ok)throw Error('页面与固定货号无法核对')}
function visible(html){
  return html.replace(/<!--[\s\S]*?-->|<(script|style|template|noscript)\b[^>]*>[\s\S]*?<\/\1\s*>/gi,' ')
    .replace(/<[^>]+>/g,'').replace(/&nbsp;|\s+/gi,'');
}
// Extract SKU information from titles only. The number 10902 can be a substring
// of an unrelated listing ID, sales count, or tracking record.
function catalogue(body){
  const seen=new Set(),ids=[];
  for(const section of body.split(/<article\b[^>]*>/i).slice(1,121)){
    const anchor=section.split('</article>',1)[0].match(/<a\b[^>]{1,1400}>/i)?.[0];
    const id=anchor?.match(/\shref="https:\/\/detail.1688.com\/offer\/(\d{8,16})\.html"/)?.[1];
    const title=anchor?.match(/\saria-label="([^"<>]{2,175})"/)?.[1]?.normalize('NFKC').replace(/\s+/g,' ');
    if(!id||!title||seen.has(id))continue;
    seen.add(id);
    if(/绿联|UGREEN/i.test(title)&&/硬盘盒|硬碟盒|外置盒/.test(title)&&
       /(?:^|[^0-9a-z])(?:10902|CM400)(?![0-9a-z])/i.test(title)&&
       !/25187|双线|双协议|SATA|NGFF|20Gbps|40Gbps|二手|保护套|收纳/i.test(title))ids.push(id);
  }
  check(seen.size);
  return {scanned:seen.size,ids:ids.slice(0,3)};
}
export function readExact(key,body,observed=Date.now()){
  check(Object.hasOwn(exactPages,key)&&typeof body==='string'&&body.length<=850000);
  const base={key,observed,amount:null,stock:'unknown',shipping:null,expires:null};
  if(key==='jd'){
    const row=jdListing(jdId,body,observed);
    check(row.sku==='cm400'&&row.cable);
    const amount=row.stock==='in'?row.price:null;
    const free=!!amount&&row.shippingThreshold>0&&amount>=row.shippingThreshold&&
      row.weightGrams>0&&row.weightGrams<=20000;
    return {...base,amount,stock:row.stock,region:row.region,expires:row.expires,limit:row.limited,
      promotion:amount?row.unitPromo:null,threshold:row.shippingThreshold,grams:row.weightGrams,
      baseShipping:free?0:null};
  }
  if(key==='ehsy'){
    const row=readRetail('GWA063',body,observed);
    check(/包装清单[:：]M\.2NVMe移动硬盘盒[*×X]1[、，,]Type-C数据线[*×X]1(?!\d)/i.test(visible(body)));
    return {...base,amount:row.amount,days:row.days,noReturn:row.noReturn};
  }
  const t=visible(body);
  if(key==='freight'){
    const rule=t.match(/自营商品基础运费([1-9]\d{0,2})元，订单商品实付金额满([1-9]\d{0,3})元，免基础运费，如商品超重将增收续重运费/);
    check(t.includes('消费者购买京东自营商品运费收取标准')&&rule&&t.includes('订单商品实付金额为减去优惠促销'));
    return {...base,ordinaryFee:Number(rule[1])*100,threshold:Number(rule[2])*100};
  }
  if(key==='rsn'){
    check(/<title>\s*绿联【M\.2 NVMe单协议】10Gbps\/10902 移动硬盘盒 外置固态硬盘盒子\s*<\/title>/.test(body)&&
      /\bvar skuId\s*=\s*97104;/.test(body)&&t.includes('品牌绿联型号10902接口M.2接口颜色灰色')&&
      !/已下架|停止销售|售罄/.test(t));
    const prices=[...body.matchAll(/<strong id="price">\s*[￥¥]\s*([1-9]\d{0,4}\.\d{2})\s*<\/strong>/g)];
    check(prices.length===1&&t.includes('编号:202607101155140销售价:￥'+prices[0][1]+'月销量'));
    return {...base,amount:Math.round(Number(prices[0][1])*100)};
  }
  if(key==='zb'){
    check(/<title>\s*绿联CM400 M·2固态硬盘盒_硬盘盒_绿联（UGREEN）_北京政邦科贸有限公司\s*<\/title>/.test(body)&&
      /name="goods_id"\s+value="1279"/.test(body)&&
      t.includes('型号：CM400支持硬盘：M·2NVMe固态硬盘内置接口：M·2M-Key')&&
      t.includes('USB传输速率：10Gbps')&&t.includes('⑤USB-C配线（0.25米）⑥保修卡')&&
      !/下架|暂时缺货|售罄|SATA|NGFF|双线|双协议/i.test(t));
    const prices=[...body.matchAll(/<font class="shop" id="ECS_SHOPPRICE">\s*￥([1-9]\d{0,4}(?:\.\d\d)?)元<\/font>/g)];
    check(prices.length===1&&t.includes('含税价格：￥'+prices[0][1]+'元商品品牌：绿联'));
    return {...base,amount:Math.round(Number(prices[0][1])*100)};
  }
  if(key==='sn'){
    check(body.includes('/0000000000/12280212750.html')&&t.includes('绿联CM400(10902)M.2移动硬盘盒10g')&&
      t.includes('型号CM400')&&t.includes('颜色灰色'));
    return {...base,conflict:t.includes('内部接口SATA/IDE')};
  }
  return {...base,...catalogue(body)};
}

const cache=new Map();
function load(key,fetcher,now){
  const memo=fetcher===fetch&&cache.get(key);
  if(memo&&now>=memo.at&&now<memo.until)return memo.job;
  const job=publicPage(fetcher,exactPages[key]).then(body=>readExact(key,body,now));
  if(fetcher===fetch){
    const record={at:now,until:now+300000,job};
    cache.set(key,record);
    job.then(row=>{if(row.expires)record.until=Math.min(record.until,row.expires)},()=>{record.until=now+60000});
  }
  return job;
}
export async function fetchExact(fetcher=fetch,now=Date.now()){
  const keys=Object.keys(exactPages),start=Date.now();
  const checked=await Promise.allSettled(keys.map(key=>load(key,fetcher,now)));
  const rows=checked.flatMap(v=>v.status==='fulfilled'?[v.value]:[]);
  const fees=rows.find(v=>v.key==='freight');
  // A disagreement invalidates the free freight inference, never the SKU itself.
  const sanitized=rows.map(row=>row.key==='jd'&&row.baseShipping===0&&fees?.threshold!==row.threshold?
    {...row,baseShipping:null}:row);
  return {rows:sanitized,
    missing:keys.filter((_,i)=>checked[i].status==='rejected'),elapsedMs:Date.now()-start};
}
