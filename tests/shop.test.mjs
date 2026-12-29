import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {parseDemand} from '../web/src/components/shop/demand.ts';
import {catalog,bySKU} from '../web/src/components/shop/catalog.ts';
import {compare,historyFor,unavailable,cents,yuan,total} from '../web/src/components/shop/compare.ts';
import {applyChange,sourceUrl,validateOffer} from '../web/src/components/shop/ledger.mjs';
import {parseCsv,exportCsv,uniqueOffers} from '../web/src/components/shop/offerIO.ts';
import {profile,isPC,signal,describeMonth,byName} from '../web/src/components/shop/timing.ts';
import {assess,personalLine,lines,timeline,defaultMarket,windowStart,selectPoints,walkForward,changes} from '../web/src/components/shop/evidence.ts';
import {robustStats,percentile} from '../web/src/components/shop/robust.ts';
import {marketRead,marketUrl,fetchMarket,series} from '../web/src/components/shop/market-feed.mjs';
import {channel} from '../web/src/components/shop/channel.ts';

const asOf='2026-12-29';
const date=(n,base=asOf)=>new Date(Date.parse(base)+n*864e5).toISOString().slice(0,10);
const offer=(patch={})=>({id:randomUUID(),sku:'d601',category:'硬盘盒',name:'绿联 D601',seller:'店甲',price:5000,
  shipping:0,discount:0,condition:'',stock:'in',observed:asOf,until:'',url:'',...patch});
const request=(s='给 NVMe 配硬盘盒')=>parseDemand(s);
const find=(s,quotes=[])=>compare(parseDemand(s,undefined,quotes),quotes,asOf);
const rows=(s)=>find(s).rows.map(i=>i.item);
const daySeries=(values,gap=7)=>values.map((price,i)=>({price,date:date((i-values.length+1)*gap),source:'shop',n:1}));
const asLine=(points,patch={})=>({key:'test',name:'T',title:'T',group:'offer',unit:'元',points,...patch});

test('中文听写、人民币和小数预算',()=>{
  for(const [value,expected] of [['预算五十元',5000],['不超过四十三点九元',4390],['预算 150 元',15000],['四十三块九',4390],['￥５５',5500],['预算一万二千五百',1250000]])
    assert.equal(request(value+' 买 NVMe 硬盘盒').price,expected,value);
});
test('数量、型号、功率、速率和容量均不当成价格',()=>{
  for(const s of ['一块旧硬盘','1块七彩虹硬盘','一块 NVMe','一块金百达','2280 2TB','65W 充电器','10Gbps 硬盘盒','DDR5 32GB 6000','RTX 3060 12GB'])assert.equal(request(s).price,undefined,s);
});
test('品牌与 M.2 外形不足以确认协议，SATA 还要区分尺寸',()=>{
  for(const s of ['七彩虹硬盘盒','我有金百达固态，买个硬盘盒','M.2 硬盘盒','NGFF 盒'])assert.equal(request(s).uncertain,'drive',s);
  assert.equal(request('SATA 硬盘盒').uncertain,'sata');
  assert.equal(request('NVMe 2.5 英寸硬盘盒').uncertain,'conflict');
  assert.equal(request('mSATA 硬盘盒').uncertain,'other');
  assert.equal(parseDemand('硬盘盒','unsure').uncertain,'help');
  assert.equal(parseDemand('硬盘盒','nvme').drive,'nvme');
});
test('只要 NVMe、未来兼用 SATA 和不需要 SATA 分开',()=>{
  assert.equal(request('NVMe，以后想换 M.2 SATA 硬盘盒').drive,'both');
  assert.equal(request('硬盘盒装NVMe，不需要SATA').drive,'nvme');
  assert.equal(request('M.2 萨塔硬盘盒').drive,'sata');
  assert.equal(request('双协议硬盘盒').drive,'both');
  assert.equal(request('要NVMe和SATA，只要单协议硬盘盒').uncertain,'conflict');
  assert.ok(rows('M.2 SATA 硬盘盒').every(p=>p.drive==='both'||p.drive==='sata'));
  assert.ok(rows('2.5英寸 SATA 硬盘盒').every(p=>p.drive==='sata25'));
});
test('精确速率、免工具和长度不匹配不能强推',()=>{
  const options=rows('只要10Gbps NVMe单协议版硬盘盒，带Type-C线');
  assert.ok(options.length>0&&options.every(p=>p.speed===10&&p.drive==='nvme'&&p.cable!==false));
  assert.equal(rows('22110 NVMe 硬盘盒').length,0);
  assert.equal(rows('NVMe 双盘位硬盘盒').length,0);
  assert.equal(rows('NVMe 硬盘盒，要USB4，预算50元').some(p=>p.speed<40),false);
  assert.equal(rows('NVMe 2280硬盘盒').some(p=>p.sku==='tc20-m2-10g'),false);
  assert.ok(rows('NVMe 免工具硬盘盒').every(p=>p.toolFree));
  assert.equal(request('电脑接口只有5Gbps，买 NVMe 硬盘盒').hostSpeed,5);
});
test('未知规格不会冒充已核实报价',()=>{
  const result=find('NVMe 2280 硬盘盒',[offer()]);
  assert.equal(result.best,undefined);
  assert.ok(result.rows.some(x=>x.offer&&x.hold==='规格待确认'));
  assert.equal(find('绿联 CM578 硬盘盒').rows.length,1);
  assert.equal(find('NVMe 硬盘盒').best,undefined);
});
test('充电器按功率和价格考虑，官网标价不作成交价',()=>{
  const r=find('预算150元，至少65W的Type-C充电器');
  assert.equal(r.priced.indicative,8800);
  assert.equal(r.best,undefined);
  assert.ok(r.rows.every(r=>r.item.watts>=65&&r.indicative<=15000));
  assert.equal(rows('我要PPS 65W充电器').length,0);
  assert.equal(rows('要4个口的无线充电头').length,0);
});
test('按分计算标价减已确认优惠加运费，不把未知运费当包邮',()=>{
  const a=offer({price:4390}),b=offer({seller:'店乙',price:3990,shipping:600}),c=offer({seller:'店丙',price:4990,discount:300});
  const r=compare(request(),[b,c,a,offer({price:3000,shipping:null})],asOf);
  assert.equal(r.best.offer.id,a.id);assert.equal(r.alt.cost-r.best.cost,200);
  assert.equal(total(c),4690);assert.equal(yuan(cents('￥43.90')),'¥43.9');
  assert.throws(()=>cents('1.231'));assert.throws(()=>cents('-1'));
  assert.equal(find('预算 44 元买 NVMe 硬盘盒',[b]).best,undefined);
});
test('库存未知、已过期、缺券、未来报价均无效，旧报价让位于新报价',()=>{
  for(const patch of [{condition:'新客'},{stock:'out'},{stock:'unknown'},{until:date(-1),observed:date(-3)},{observed:date(-1)},{observed:date(1)},{shipping:null}]){
    const q=offer(patch);assert.ok(unavailable(q,[q],asOf));assert.equal(compare(request(),[q],asOf).best,undefined);
  }
  const old=offer({observed:date(-3),until:date(3)}),change=offer({seller:'店 甲',stock:'out'});
  assert.match(unavailable(old,[old,change],asOf),/新报价/);
});
test('同店同款按天去重，超出观察窗的旧记录不会制造涨价',()=>{
  const current=offer({price:6900});
  const old=[1,2,3,3,94].map(n=>offer({observed:date(-n),price:n===94?1:5000}));
  const r=compare(request(),[current,...old],asOf);
  assert.equal(historyFor(current,old).count,3);assert.equal(r.prior.median,5000);
  assert.ok(r.hold);assert.match(r.summary,/建议先等/);
});
test('突降或突涨需要核价，不能靠单个异常价宣称省钱',()=>{
  const history=Array.from({length:10},(_,i)=>offer({observed:date(-7*(i+1)),price:5000}));
  for(const price of [10,10000]){
    const current=offer({price,seller:'新商户'});
    const r=compare(request(),[...history,current],asOf);
    assert.ok(r.hold&&r.suspicious);assert.equal(r.alt,undefined);assert.match(r.summary,/核实报价/);
    const a=assess(personalLine(bySKU.get('d601'),[...history,current],asOf),asOf);
    assert.equal(a.points.length,11);assert.ok(a.currentFlag);assert.equal(a.target,undefined);
  }
});
test('新增非数码商品同款可比较，不同容量不下结论',()=>{
  const tea=(name,seller,price)=>offer({sku:'',category:'牛奶',name,seller,price});
  const all=[tea('A鲜奶250ml','甲',600),tea('A鲜奶250ml','乙',500),tea('A鲜奶500ml','乙',850)];
  assert.equal(find('牛奶',all).varied,true);
  const selected=find('牛奶 A鲜奶250ml',all);
  assert.equal(selected.best.cost,500);assert.equal(selected.ready.length,2);
  assert.equal(find('牛奶1L',all).ready.length,0);
});
test('用户表格完整往返，重复导入跳过，防止表格公式执行',()=>{
  const q=offer({seller:'测试,店"铺',price:4390,shipping:0,observed:'2025-04-08',condition:'领券,再下单'});
  const [read]=parseCsv(exportCsv([q]));
  assert.deepEqual({...read,id:q.id},q);assert.equal(uniqueOffers([q],[read]).length,0);
  assert.match(exportCsv([offer({seller:'=1+1'})]),/"'=1\+1"/);
  assert.throws(()=>parseCsv('表头不对'),/表头/);
  assert.throws(()=>parseCsv(exportCsv([{...q,name:'没有这个型号'}])),/完整型号/);
});
test('版本冲突和非法批次不会部分改写报价库',()=>{
  const state={version:0,offers:[]},q=offer({observed:'2025-01-01'});
  const save=items=>applyChange(state,{version:0,action:'save',items});
  assert.throws(()=>save([q,q]),/重复/);
  assert.throws(()=>save([q,offer({discount:6000})]));assert.deepEqual(state.offers,[]);
  const next=save([q]);
  assert.equal(next.version,1);
  assert.throws(()=>applyChange(next,{version:0,action:'remove',id:q.id}),e=>e.status===409);
  assert.deepEqual(applyChange(next,{version:1,action:'remove',id:q.id}),{version:2,offers:[]});
});
test('拒绝异常日期、货币、链接和多行字段',()=>{
  const valid=offer({observed:'2025-01-01'});
  for(const patch of [{observed:'2025-02-29'},{until:'2024-12-31'},{observed:'2999-01-01'},{price:0.1},{shipping:-1},{seller:'\n'}, {seller:'店\n甲'},{id:'bad'}])
    assert.throws(()=>validateOffer({...valid,...patch}));
  for(const url of ['http://example.com','javascript:bad','https://example.com?token=test','https://a:b@shop.example/'])assert.throws(()=>sourceUrl(url));
  assert.equal(sourceUrl('https://example.com/sku?id=1'),'https://example.com/sku?id=1');
});
test('按型号、容量、代际和形态区分历史曲线',()=>{
  const cases=[
    ['RTX 3060 12GB','retail-3060'],['RTX 3060 Ti','retail-3060ti'],['RTX 3060 8GB',undefined],
    ['RTX 5060 Ti 16GB','month-RTX 5060 Ti 16GB'],['RTX 5060 Ti',undefined],['GTX 1080 显卡',undefined],
    ['DDR5 32GB 6000','weekly-100271'],['DDR5-6000 16G×2','retail-ddr5'],['32GB DDR4','weekly-100225'],
    ['DDR4 16G×2','retail-ddr4'],['笔记本DDR5 32G',undefined],['DDR5 6400',undefined],
    ['PCIe 3.0 1T SSD','weekly-100233'],['PCIe 4.0 2TB SSD','retail-ssd2t'],['SATA 固态硬盘',undefined],
    ['SSD 256GB',undefined],['i5-12400','month-Core i5-12400'],['R5 5600X','month-Ryzen 5 5600X'],
  ];
  for(const [input,key] of cases){assert.ok(isPC(input),input);assert.equal(defaultMarket(input)?.key,key,input)}
  assert.equal(isPC('SSD 硬盘盒'),false);assert.equal(isPC('手机充电器'),false);
  assert.equal(profile('DDR5-6000 16G×2').unknown.length,0);
  assert.equal(profile('RTX 3060').unknown.length,0);
});
test('装机风险有边界，过期、新资料异常不触发入手信号',()=>{
  assert.equal(signal(channel['100271'],asOf).mode,'wait');
  assert.equal(signal(channel['100244'],asOf).mode,'consider');
  assert.equal(signal(channel['100271'],date(15)).mode,'stale');
  assert.equal(signal({...channel['100244'],current:1},asOf).mode,'review');
  const h=describeMonth(byName.get('DDR4 16G×2'));
  assert.equal(h.price,1000);assert.equal(h.firstPrice,260);assert.equal(h.ratio.toFixed(2),'3.85');
  assert.equal(describeMonth(byName.get('SSD PCIE4.0 2TB')).unit,'元/GB');
});
test('所有历史数据的时间、数值、来源和分类一致',()=>{
  assert.equal(timeline.size,lines.length);
  assert.equal(bySKU.size,catalog.length);
  for(const line of lines){
    assert.ok(line.points.length>0);
    assert.ok(line.points.every(p=>p.source&&p.n>=1&&Number.isFinite(p.price)&&p.price>0&&p.date<=asOf));
    assert.deepEqual(selectPoints(line.points,'2000-01-01',asOf),line.points,line.key);
  }
  assert.equal(Object.keys(series).length,Object.keys(channel).length);
  assert.equal(timeline.get('retail-3060').points[0].date,'2021-12-29');
});
test('五年和九十天按日历截取，空缺不补，跨来源不计算涨跌',()=>{
  assert.equal(windowStart(asOf,5),'2021-12-29');
  assert.equal(windowStart(asOf,90),date(-89));
  const points=daySeries([5,10,30,60]);points[0].source='official';
  assert.equal(changes(points).ratio,6);
  assert.equal(selectPoints(points,date(-10),asOf).length,2);
  assert.equal(assess(asLine(points),asOf).target,undefined);
});
test('分位数、MAD 为零的回退规则及异常值保留',()=>{
  assert.equal(percentile([40,10,20,30],.25),17.5);
  assert.equal(robustStats([1,2,2,2,2,2,2,3]).outlier(1),true);
  assert.equal(robustStats([100,101,102,103,104,105,106,107]).outlier(50),true);
  assert.equal(robustStats([5,5,5]).outlier(500),false);
  const a=assess(asLine(daySeries([1,100,100,100,100,100,100,100,100,100,100,100])),asOf);
  assert.equal(a.excluded,1);assert.equal(a.points.length,12);assert.equal(a.flat,true);
});
test('个人价不混入官方单点，重复商户不增加置信度',()=>{
  const prices=Array.from({length:10},(_,i)=>offer({price:5000+i*10,observed:date(-7*i)}));
  const evaluate=seller=>assess(personalLine(bySKU.get('d601'),[...prices,offer({seller,price:5100})],asOf),asOf);
  assert.equal(evaluate('店 甲').grade,'有历史支持');
  assert.equal(evaluate('店乙').grade,'同日多店吻合');
  const power=personalLine(bySKU.get('len-1055726'),[],asOf);
  assert.equal(assess(power,asOf).target,undefined);
  assert.equal(power.points.length,1);
});
test('时间跨度不足、跨渠道、过期、停产不推算价格，薄样本降低等级',()=>{
  const values=[99,101,105,103,108,100,98,105,107,108];
  const points=daySeries(values);
  assert.equal(assess(asLine(daySeries(values,1)),asOf).target,undefined);
  assert.equal(assess(asLine(points),date(20)).target,undefined);
  assert.equal(assess(asLine(points,{ended:true}),asOf).target,undefined);
  assert.equal(assess(asLine(points.map((p,i)=>i<8?{...p,source:'report'}:p)),asOf).target,undefined);
  assert.equal(assess(asLine(points.map(p=>({...p,source:'promo'}))),asOf).grade,'证据有限');
});
test('滚动回测不得偷看未来，后续少于四周不计结果',()=>{
  const points=daySeries([105,104,103,102,101,100,99,98,97,96,94,93,89]);
  const before=walkForward(asLine(points),asOf);
  assert.equal(before.length,1);assert.ok(before[0].cheaper);
  const alternative=walkForward(asLine(points.map((p,i)=>i>8?{...p,price:120}:p)),asOf);
  assert.equal(alternative[0].band,before[0].band);assert.equal(alternative[0].cheaper,false);
  assert.equal(walkForward(asLine(points),date(-1)).length,0);
  assert.equal(walkForward(asLine(points.filter((_,i)=>i!==12)),asOf).length,0);
});
test('行情更新只请求预设地址，校验名称、币种、样本和响应',async()=>{
  const html='DDR5 UDIMM 32GB 6000 本周价 美元 '+Array.from({length:14},(_,i)=>date(-i*7,'2025-06-30')+' 99.00 101.00 100.00').join(' ');
  assert.equal(marketRead('100271',html).median,100);
  assert.throws(()=>marketRead('100270',html));assert.throws(()=>marketRead('100271',html.replace('美元','元')));
  assert.throws(()=>marketRead('100271','报价缺失'));
  for(const bad of ['https://example.com','__proto__','100271?x','../0',null])assert.throws(()=>marketUrl(bad));
  let calls=0;
  const result=await fetchMarket('100271',async(url,init)=>{
    ++calls;assert.equal(url,'https://www.chinaflashmarket.com/price/ews/100271');
    assert.equal(init.redirect,'error');assert.deepEqual(init.headers,{Accept:'text/html'});
    return new Response(html);
  });
  assert.equal(result.current,100);assert.equal(calls,1);
  await assert.rejects(fetchMarket('100270',async()=>new Response('',{status:503})));
});
