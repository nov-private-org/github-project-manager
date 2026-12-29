import test from 'node:test';
import assert from 'node:assert/strict';
import {fetchSupply,readCategory,readRetail,readOption} from '../web/src/components/shop/public-supply.mjs';
import {findings,jeyi,leads,m6,priceBands,priceRoom,referencePrice,optionText,orderReceipts,question,receipt,relevant,supplyUrl,tp} from '../web/src/components/shop/supply.ts';
import {parseDemand} from '../web/src/components/shop/demand.ts';

const date=Date.parse('2026-12-29T08:38:12Z');
const html=body=>new Response(body,{headers:{'content-type':'text/html; charset=utf-8'}});
const title='M.2 NVMe 固态硬盘盒';
const card=(id=tp,qty='1个起订',name=title,dec='.15')=>
  '<article><a href="https://detail.1688.com/offer/'+id+'.html" aria-label="'+name+'">'+
  '<span class="pcPrice--abc"><span>¥</span><strong>13</strong><span>'+dec+'</span></span>'+
  '<span data-testid="product-sales-or-moq">'+qty+'</span><span>退货包运费</span>'+
  '<span data-testid="product-supplier" title="商家">商家</span></a></article>';
function item(id=tp,patch={},attributes={}){
  const attrs={'颜色':id===tp?'TN10 5G,【NVME协议】TP10透明+TypeC线_10Gpbs':'NGFF（C-C线）,NVME（C-C线）',
    '包装清单':'硬盘盒，数据线','型号':'M6','传输速度':'10','NVME协议传输速度':'10Gbps',...attributes};
  const parts={title:{offerId:Number(id),title},
    price:{unit:id===tp?'个':'套',isVipPrice:false,isPrivatePrice:false,isBmPrice:false,isPlusPrice:false,
      priceModel:{currentPrices:[{price:'13.15',beginAmount:1}],priceDisplayType:'skuPrice',onePiecePriceExp:false},...patch},
    attribute:{offerId:id,propsList:Object.entries(attrs).map(([name,value])=>({name,value}))}};
  return '<script>window.__INIT_DATA='+JSON.stringify({data:Object.entries(parts).map(([key,data])=>
    ({componentType:'@ali/cmod-od-wap-offer-'+key,data}))})+';</script>';
}
const retail='<div>M.2NVMe固态硬盘盒K1689P 10Gbps 售卖规格：1台 西域价：'+
  '<span class="show-price">¥ 99.00</span> / 台 未税价：¥87.61 西域订货号：HKX459 优选现货 品牌型号：麦沃K1689P'+
  '预计出货日：5个工作日 最小订货量：1台 不支持7天无理由退货 包装清单：K1689P硬盘盒X1，Type-C数据线X1</div>';

test('1688 only counts explicit one-unit lots with a relevant product and canonical ID',()=>{
  const b=card()+card(12345678,'500PCS起订')+card(12345679,'已售100+件')+card(12345680,'1套起订',title+'硅胶保护套')+
    card(12345681,'1件起订',title+' 转接板')+card(12345682,'1PCS起订',title+' 雷电4')+
    card(12345683,'1台起订','SATA M.2 硬盘盒')+card(12345684,'1盒起订',title+' 5Gbps')+
    card(12345685,'1块起订',title,'')+card(12345686,'1套起订',title,'.09~.99')+
    card(12345687,'1件起订',title).replace('1688.com','1688.com.example')+'<script>'+card(12345688)+'</script>';
  const {counts,rows}=readCategory(b,date);
  assert.deepEqual(counts,{total:10,kept:3,bulk:1,unknown:1,other:5});
  assert.deepEqual(rows.map(x=>x.amount),[1315,1300,null]);
  assert.equal(rows[0].seller,'商家');assert.equal(rows[0].observed,date);
  assert.ok(rows.every(x=>x.stock==='unknown'&&x.shipping===null&&x.kind==='display'&&!x.option));
  assert.throws(()=>readCategory('请登录或完成验证'));assert.throws(()=>readCategory('x'.repeat(850001)));
  assert.equal(readCategory(card()+card()).counts.kept,0);
});
test('mobile price is a starting price only, speed is protocol-specific and C-C is a distinct variant',()=>{
  const a=readOption(tp,item(),date),b=readOption(m6,item(m6),date);
  assert.equal(a.amount,1315);assert.equal(a.kind,'from');assert.equal(a.option,'tp10');
  assert.equal(b.option,'m6');assert.match(optionText(b),/先确认/);
  assert.ok([a,b].every(row=>row.shipping===null&&row.stock==='unknown'));
  for(const key of ['isVipPrice','isPrivatePrice','isBmPrice','isPlusPrice'])assert.throws(()=>readOption(tp,item(tp,{[key]:true})));
  for(const raw of [item(m6),item().replace('beginAmount":1','beginAmount":2'),item().replace('13.15','0.00'),
    item().replace('skuPrice','vipPrice'),item().replace('TP10','TN10'),item().replace('10Gbps','5Gbps'),
    item().replace('数据线','无配线'),item().replace(';</script>',';alert(1)</script>'),'login'])assert.throws(()=>readOption(tp,raw));
  assert.throws(()=>readOption(m6,item(m6,{}, {'颜色':'NGFF（C-C线）'})));
});
test('JEYI requires both listed variants to include the exact speed, protocol and cable',()=>{
  const attrs={'型号':'极船583','传输速度':'10G','颜色':'【极船583】JMS583主控｜NVME协议｜10G满速｜配CC线｜全铝,【极船583双线】JMS583主控｜NVME协议｜10G满速｜配AC+CC线｜全铝'};
  const raw=item(jeyi,{unit:'PCS'},attrs);
  const row=readOption(jeyi,raw,date);
  assert.equal(row.option,'jeyi');assert.equal(row.kind,'from');assert.equal(row.stock,'unknown');
  for(const invalid of [raw.replace('配CC线','无配线'),raw.replace('配AC+CC线','配AC线'),raw.replace('10G满速','5G'),raw.replace('全铝,','全铝,第三款,')])
    assert.throws(()=>readOption(jeyi,invalid));
  assert.match(question(row),/单线 C-C/);
  assert.equal(findings(false).length,5);assert.ok(findings(true).every(r=>!r.text.includes('双协议')));
});
test('ranges require matching product ID and three consistent one-unit fields, without inferring a SKU price',()=>{
  function detail(alter=()=>{}){
    const raw=JSON.parse(item().split('window.__INIT_DATA=')[1].split(';</script>')[0]);
    const summary={offerId:Number(tp),price:'13.15-44.00'};
    const range={skuPriceType:'skuPrice',skuRangePrices:[{price:'13.15',beginAmount:'1'},{price:'44.00',beginAmount:'1'}]};
    const order=structuredClone(range);
    raw.data.push({componentType:'@ali/cmod-od-wap-main-pic',data:{offerInfoModel:summary}});
    raw.data[1].data.alipayIntegralInfo={originalOrderPrice:{skuParam:range}};
    raw.globalData={orderParamModel:{orderParam:{skuParam:order}}};
    alter(summary,range,order);
    return readOption(tp,'<script>window.__INIT_DATA='+JSON.stringify(raw)+'</script>',date);
  }
  const row=detail();
  assert.equal(row.amount,1315);assert.equal(row.upper,4400);assert.equal(row.stock,'unknown');assert.equal(row.shipping,null);
  for(const alter of [s=>s.offerId=m6,s=>s.price='13.15-12.50',s=>s.price='13.15-44.00-46.00',s=>s.price='12.10-44.00',
    (_,r)=>r.skuRangePrices.pop(),(_,r)=>r.skuRangePrices[1].beginAmount='2',(_,r)=>r.skuPriceType='vip',
    (_,r,q)=>q.skuRangePrices[0].price='1.00',(_,r,q)=>q.skuRangePrices[1].price='46.00']){
    const a=detail(alter);
    assert.equal(a.upper,undefined);
    assert.equal(priceBands(leads({rows:[a]},'ali',false,date)).some(x=>x.id===tp),false);
  }
});
test('chart preserves observation date, accepts only valid money and keeps shipping scenarios outside receipts',()=>{
  const bands=priceBands(leads(undefined,'ali',false,date));
  assert.deepEqual(bands.map(x=>[x.low,x.high]),[[1315,4400],[1890,4250],[4600,4870]]);
  assert.ok(bands.every(x=>x.past));assert.equal(referencePrice('￥43.90'),4390);
  for(const bad of ['-1','0','99.999','11e5','abc','100000'])assert.equal(referencePrice(bad),undefined);
  assert.match(priceRoom(bands[0],4390),/需核对/);
  assert.match(priceRoom(bands[1],4390),/1.4 运费/);
  assert.match(priceRoom(bands[2],4390),/高 ¥2.1/);
  assert.match(priceRoom(bands[1],4250),/免运费/);
  const listing=readCategory(card(),date);
  const earlier=priceBands(leads(listing,'ali',false,date))[0];
  assert.ok(earlier.past&&earlier.at<date);
  listing.rows[0].amount=1450;
  assert.ok(priceBands(leads(listing,'ali',false,date)).every(x=>x.id!==tp));
});
test('retailer validates tax-inclusive slot, order ID, accessory list, units and rejects swapped products',()=>{
  const row=readRetail('HKX459',retail,date);
  assert.equal(row.amount,9900);assert.equal(row.days,5);assert.equal(row.noReturn,true);
  assert.equal(row.kind,'unit');assert.equal(row.stock,'unknown');assert.equal(row.shipping,null);
  for(const page of [retail.replace('99.00','??'),retail.replace('HKX459','HKX461'),retail.replace('10Gbps','5Gbps'),
    retail.replace('最小订货量：1','最小订货量：10'),retail.replace('Type-C数据线','充电器'),
    retail+retail,retail+'已下架','<script>'+retail+'</script>'])assert.throws(()=>readRetail('HKX459',page));
  assert.throws(()=>readRetail('GWA063',retail));assert.throws(()=>readRetail('__proto__',retail));
});
test('independent bounded fetches ignore arbitrary links, personal context and failed pages',async()=>{
  let count=0;
  const batch=await fetchSupply(async(url,opts)=>{
    count++;
    assert.match(url,/^https:\/\/(?:www\.1688\.com\/chanpin\/-[0-9A-F]+\.html|m\.1688\.com\/offer\/\d+\.html|www\.ehsy\.com\/product-[A-Z0-9]+)$/);
    assert.equal(opts.redirect,'error');assert.equal(opts.credentials,'omit');assert.equal(opts.method,'GET');
    assert.deepEqual(opts.headers,{Accept:'text/html'});
    if(url.includes('chanpin'))return html(card()+'<a href="https://external.example">next</a>');
    if(url.includes(tp))return html(item());
    if(url.includes(m6))return new Response(item(m6),{headers:{'content-type':'application/xml'}});
    if(url.includes('HKX459'))return html(retail);
    throw Error('network');
  },date);
  assert.equal(count,6);assert.equal(batch.rows.length,2);assert.equal(batch.rows[0].kind,'from');
  assert.equal(batch.rows[0].seller,'商家');assert.deepEqual(batch.missing,[m6,jeyi,'GWA063']);
  assert.equal(batch.categoryAt,date);
  const bad=await fetchSupply(async()=>html('a'.repeat(850001)),date);
  assert.equal(bad.missing.length,6);assert.equal(bad.rows.length,0);assert.equal(bad.counts,null);
});
test('contradictory prices and bulk thresholds cannot revive via a historical lead',async()=>{
  for(const page of [card(tp,'1个起订',title,'.16'),card(tp,'5个起订'),card()+card()]){
    const result=await fetchSupply(async url=>html(url.includes('chanpin')?page:url.includes(tp)?item():'no'),date);
    assert.deepEqual(result.conflicts,[tp]);assert.equal(result.rows.length,0);
    assert.ok(!leads(result,'all',false,date).some(r=>r.id===tp));
  }
});
test('only matched queries see supply, historical evidence stays dated, and off-site IDs are never linked',()=>{
  assert.ok(relevant(parseDemand('M.2 NVMe 硬盘盒 10Gbps Type-C 线')));
  for(const s of ['SATA 硬盘盒','给我一个 65W 充电器','绿联 CM400','USB4 40Gbps NVMe 硬盘盒','NVMe 硬盘盒必须免工具'])
    assert.equal(relevant(parseDemand(s)),false,s);
  const old=leads(undefined,'all',false,date);
  assert.equal(old.length,5);assert.ok(old.every(x=>x.past));
  assert.equal(leads(undefined,'tb',false,date).length,0);
  assert.equal(leads(undefined,'ali',false,date).length,3);
  assert.equal(supplyUrl({source:'ali',id:'../99999999'}),'');
  assert.equal(supplyUrl({source:'ehsy',id:'javascript:'}),'');
  assert.match(supplyUrl(old[0]),/^https:\/\/m.1688.com\/offer\/1049223692543.html$/);
  assert.match(question(old[0]),/TP10/);assert.match(question(old[0]),/运费/);
  const rows=readCategory(card(tp,'1个起订',title,'.XX'),date).rows;
  const [a]=leads({rows},'ali',false,date);
  assert.equal(a.past,false);assert.equal(a.amount,null);assert.equal(a.kind,'display');assert.ok(a.optionAt<date);
  assert.equal(leads({rows},'ali',false,date+600000)[0].past,true);
});
test('a single confirmed receipt cannot win, repeat quotes replace and ties carry no savings',()=>{
  const input=(price,source='淘宝',name='透明款',confirmed=true)=>receipt(source,name,price,confirmed);
  for(const amount of ['0','-10','1e3','9.999','实付 20 或 30','100000','免费',''])assert.throws(()=>input(amount));
  assert.throws(()=>input('10','未知'));assert.throws(()=>input('10','京东','预售定金'));
  assert.throws(()=>input('19','1688','盒子',false));assert.throws(()=>input('12','闲鱼','二手'));
  const a=input('￥28.90'),b=input('30','京东'),c=input('30.00','淘宝','透 明款');
  assert.equal(orderReceipts([a]).best,undefined);assert.equal(orderReceipts([a,b]).gap,110);
  const result=orderReceipts([a,b,c]);
  assert.equal(result.sorted.length,2);assert.equal(result.gap,0);assert.equal(result.sources,2);
  assert.equal(orderReceipts([a,b],'2024-01-01').sorted.length,0);
  const link=leads(undefined,'ali',false,date)[0],r=receipt('1688',link.name,'30',true,link);
  assert.equal(r.cost,3000);assert.notEqual(r.cost,link.amount);assert.equal(r.link,supplyUrl(link));
});
