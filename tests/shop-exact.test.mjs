import test from 'node:test';
import assert from 'node:assert/strict';
import {readExact,exactPages,fetchExact} from '../web/src/components/shop/exact-feed.mjs';
import {parseDemand} from '../web/src/components/shop/demand.ts';
import {candidates,productLink} from '../web/src/components/shop/search-results.mjs';
import {exactLinks,checkPay,comparePay,areaLabel,exactRequest,exampleWords,exactWords,
  itemWords,ttl,freshPublic,currency} from '../web/src/components/shop/exact-checkout.ts';

const at=Date.parse('2026-12-29T10:27:07Z');
const freight='消费者购买京东自营商品运费收取标准 自营商品基础运费6元，订单商品实付金额满59元，免基础运费，如商品超重将增收续重运费。订单商品实付金额为减去优惠促销的金额及运费金额。';
const retail='10902 CM400 M.2 NVMe移动硬盘盒 售卖规格：1个 西域价：'+
  '<span class="show-price">¥109.00</span>/个 未税价：96.46 西域订货号：GWA063 品牌型号：绿联10902 '+
  '最小订货量：1个 预计出货日：5个工作日 不支持7天无理由退货 包装清单：M.2 NVMe移动硬盘盒*1、Type-C数据线*1';
const rui='<title>绿联【M.2 NVMe单协议】10Gbps/10902 移动硬盘盒 外置固态硬盘盒子</title>'+
  '<script>var skuId = 97104;</script>编号: 202607101155140 销售价: <strong id="price">￥88.00</strong> 月销量: 0'+
  '<span>品牌 绿联 型号 10902 接口 M.2接口 颜色 灰色</span>';
const zb='<title>绿联CM400 M·2固态硬盘盒_硬盘盒_绿联（UGREEN）_北京政邦科贸有限公司</title>'+
  '<input type="hidden" name="goods_id" value="1279" />'+
  '含税价格：<font class="shop" id="ECS_SHOPPRICE">￥109元</font> 商品品牌：绿联'+
  '型号：CM400 支持硬盘：M·2 NVMe固态硬盘 内置接口：M·2 M-Key USB传输速率：10Gbps ⑤USB-C配线（0.25米） ⑥保修卡';
const sun='<meta content="/0000000000/12280212750.html">绿联 CM400(10902) M.2移动硬盘盒10g '+
  '型号 CM400 颜色 灰色 内部接口 SATA/IDE <script>itemPrice:0.0</script>';
const card=(title,id='1090257371948')=>'<article><a href="https://detail.1688.com/offer/'+id+'.html" aria-label="'+title+'">1件起订 ¥16</a></article>';
test('公开商品页按货号、库存、包装、店铺和计价单位核对，杜绝展示价进入应付款',()=>{
  for(const [key,html,amount] of [['ehsy',retail,10900],['rsn',rui,8800],['zb',zb,10900],['sn',sun,null]]){
    const r=readExact(key,html,at);
    assert.equal(r.amount,amount);
    assert.equal(r.shipping,null);
    assert.equal(r.stock,'unknown');
    assert.ok(!Object.hasOwn(r,'total'));
    assert.throws(()=>readExact(key,'软件验证页'));
    assert.ok(freshPublic(r,at));assert.ok(!freshPublic(r,at+300000));assert.ok(!freshPublic(r,at-70000));
  }
  const fees=readExact('freight',freight);
  assert.equal(fees.ordinaryFee,600);assert.equal(fees.threshold,5900);
  assert.throws(()=>readExact('freight',freight.replace('满59','不满59')));
  assert.equal(readExact('sn',sun).conflict,true);
  assert.throws(()=>readExact('sn',sun.replace('12280212750','12449689166')));
  assert.throws(()=>readExact('rsn',rui.replace('97104','97105')));
  assert.throws(()=>readExact('rsn',rui+rui));
  assert.throws(()=>readExact('ehsy',retail.replace('Type-C数据线*1','Type-C数据线*2')));
  assert.throws(()=>readExact('ehsy',retail.replace('1个','1箱')));
  assert.throws(()=>readExact('ehsy',retail.replace('10902','10902+25187')));
  for(const wrong of [zb.replace('1279','1280'),zb.replace('NVMe','SATA'),zb.replace('10Gbps','5Gbps'),
    zb.replace('0.25米','1米'),zb.replace('109元','0元'),zb+' 下架'])assert.throws(()=>readExact('zb',wrong));
});
test('1688 不从商品编号补货号，不看页面起价，不把验证页视作无货',()=>{
  const html=card('佳翼硬盘盒')+card('绿联 CM400 SATA 5Gbps 硬盘盒','1234567898')+
   card('绿联 CM400 NVMe 10902 硬盘盒','1234567899')+card('绿联 CM400 NVMe 10902 硬盘盒','1234567899');
  const r=readExact('brand',html);
  assert.equal(r.scanned,3);assert.deepEqual(r.ids,['1234567899']);assert.equal(r.amount,null);
  assert.throws(()=>readExact('code','captcha'));
  assert.throws(()=>readExact('__proto__',html));assert.throws(()=>readExact('model','x'.repeat(850001)+html));
});
test('固定公开源不传账号，页面超时或重定向单独处理，失败不生成到手价',async()=>{
  const urls=[];
  const set=await fetchExact(async(url,o)=>{
    urls.push(url);assert.equal(o.method,'GET');assert.equal(o.credentials,'omit');
    assert.equal(o.redirect,'error');assert.deepEqual(o.headers,{Accept:'text/html'});
    if(url===exactPages.jd)throw Error('timeout');
    if(url===exactPages.sn)return new Response('redirect',{status:302});
    return new Response(url===exactPages.freight?freight:url===exactPages.ehsy?retail:url===exactPages.zb?zb:url===exactPages.rsn?rui:
      card('硬盘盒'),{headers:{'content-type':'text/html'}});
  },at);
  assert.deepEqual(urls,Object.values(exactPages));assert.deepEqual(set.missing,['jd','sn']);
  assert.equal(set.rows.length,7);
  for(const r of set.rows)assert.equal(r.shipping,null);
});
test('只对明确请求和示例锁定标配版本，排除双线、双协议、其他速率与多件',()=>{
  for(const q of [exampleWords,exactWords,itemWords,'绿联 CM400 10902 M.2 NVMe 单线 10Gbps','CM400','绿联硬盘盒 10902'])assert.equal(exactRequest(parseDemand(q)),true,q);
  for(const q of ['D601','CM578','绿联 10902+25187','CM400 双线款','CM400 SATA','绿联 CM400 20Gbps',
    '绿联 CM400 两件','绿联 CM400 2个','买一个硬盘盒','CM400 0.5 米线','绿联 CM400 二手'])
    assert.equal(exactRequest(parseDemand(q)),false,q);
});
test('清理拼多多商品链接，保留独立货号店铺链接，禁用网页标题价及其他款',()=>{
  const base='https://m.pinduoduo.com/m_goods-detail?goods_id=382018871208';
  assert.equal(productLink(base+'&goods_name=CM400&track=abc','pdd')?.url,base);
  assert.equal(productLink(base+'&goods_id=19171','pdd'),undefined);
  assert.equal(productLink(base.replace('m.pinduoduo','evil.pinduoduo'),'pdd'),undefined);
  const item={id:'pdd',used:false,price:5990,title:'绿联 CM400 NVMe 10Gbps 硬盘盒',url:base};
  assert.deepEqual(exactLinks([item,item],'pdd'),[base]);
  for(const patch of [{title:'绿联 109020 硬盘盒'},{title:'绿联 CM400A'},{used:true},{option:'双线款'},
    {option:'双协议 20Gbps'},{title:'绿联 10902+25187 硬盘盒'},{title:'绿联 硬盘盒'},{title:'山寨 CM400'},
    {url:'https://evil.org/item'}])assert.deepEqual(exactLinks([{...item,...patch}],'pdd'),[],JSON.stringify(patch));
});
test('淘宝索引的小标题是其他档位，10902 出现在选项中时只保留选购线索',()=>{
  const url='https://pcdetail.taobao.com/Qmh4a3ZZdWI0a3hZTGxmTStjdHMvdz09.html';
  const item={url,title:'绿联m.2固态硬盘盒子nvme转typec外接sata',
    text:'￥99.9 参数：颜色分类:【SATA/NVMe双协议】10Gbps 配USB+Type-C线-90408 用户评价 品牌 绿联 型号 CM238 颜色分类 【SATA协议】5Gbps-配USB线-10903 【NVMe协议】10Gbps-配Type-C线-10902 【NVMe协议套装】10Gbps-配USB+Type-C线'};
  const rows=candidates(itemWords,'web',[item],['tb']);
  assert.equal(rows.length,1);assert.equal(rows[0].price,null);assert.equal(rows[0].matched,false);
  assert.deepEqual(exactLinks(rows,'tb'),[url]);
  for(const replacement of ['90408','109020','10902+25187']){
    assert.deepEqual(exactLinks(candidates(itemWords,'web',[{...item,text:item.text.replace('10902',replacement)}],['tb']),'tb'),[]);
  }
});
test('手机结算文字识别保留精确到分的金额和运费，避免重复扣券',()=>{
  for(const t of ['运费 0元 实付款：￥59.90','已包邮\n应付金额 59.9元','实付款（含运费）￥59.90  运费：+￥0.00','免运费 实付 59.90','合计支付 ¥59.90，已包邮',
    '商品总额￥109 运费￥0 已优惠-￥49.10 应付金额￥59.90','绿联 CM400 10902 10Gbps 全新未拆封 ×1 实付：59.9 运费：免',
    '订单实付金额 ¥ 59.90 配送费 0.00','绿联 CM400 M.2 NVMe 全新 1件 运费 0 实付 59.90'])
    assert.deepEqual(checkPay(t,'jd'),{issue:'',total:5990,shipping:0},t);
  assert.deepEqual(checkPay('商品金额 60.00 运费 2.99 平台优惠 -1.01 鉴别费 0.50 应付金额 62.48','dw'),
    {issue:'',total:6248,shipping:299});
  assert.equal(currency(5900),'¥59.00');assert.equal(currency(5990),'¥59.90');
});
test('不接受不明确的运费、条件价、变体、小计不符、多笔、非现货及个人资料',()=>{
  const ok=' 运费￥0 应付金额￥59.90';
  for(const s of ['包邮 59.90元','运费险 0 应付 59.90','商品标价 ¥59.90 包邮','应付 59.90','包邮 实付 0',
    '实付 ￥59.90至79.90 包邮','实付 ￥59.90-69.90 包邮','实付 ￥59.90起 包邮','实付 59.90 到 99.90 包邮','实付55 运费险：包邮','预计实付 ￥59.90 包邮',
    '运费 0 实付￥59.909','包邮 实付 59.90元起','运费 2 包邮 实付 59.90','运费 0 运费3 实付 59.9',
    '满59免运费 应付金额 59.90','免运费 估算应付 60','应付金额 59.90 运费待定','实付 55 运费险已包邮',
    ...['绿联 CM400 5Gbps','绿联 10902+25187','双协议','CM578','黑色双线款','NGFF','不含数据线','定金',
      '月供','共2件','三件','2个起订','库存不足','包邮除外','运费到付','收货地址','手机号13800000000',
      '订单号 101','活动预估','商品总额 109.00','商品小计 55 立减 10','应付 60','双线款','SATA',
      '拼单中','需另付','配置 1TB','缺货','未生效优惠','二手','自提','已取消','首付','含硬盘',
      '淘宝','预计应付','参考应付','已选 90408','山泽硬盘盒','USB+Type-C线','买二赠一','非原装','白色','仅配USB线','配送至上海','买2送1','数量 2','到付','限新客','会员专享','未领券','券后返现','仅售硬盘线'].map(v=>v+ok)]){
    const r=checkPay(s,'jd');assert.ok(r.issue,s);assert.equal(r.total,undefined,s);
  }
});
test('同一地址、同一平台仅保留最新一笔，不跨区、不跨时限，至少两家才比较',()=>{
  const area='北京市海淀区',r={area,store:'jd',observed:at,shipping:0,total:5990};
  for(const a of ['北京','西湖区','某某镇路1号','13800000000','北京海淀区某街道某小区'])assert.equal(areaLabel(a),'');
  assert.equal(areaLabel(' 北京市 海淀区 '),area);
  assert.deepEqual(comparePay([r],area,at),{active:[r],lowest:[]});
  for(const bad of [{area:'北京市朝阳区'},{total:0},{total:null},{store:'bad'},{observed:at-ttl},{observed:at+1},{shipping:null},{shipping:-1}]){
    assert.deepEqual(comparePay([{...r,...bad}],area,at).active,[]);
  }
  const tb={...r,store:'tb'},jd={...r,total:5991,observed:at+1};
  assert.deepEqual(comparePay([jd,tb,r],area,at+1),{active:[tb,jd],lowest:[tb]});
  assert.deepEqual(comparePay([r,tb],area,at).lowest,[r,tb]);
  assert.deepEqual(comparePay([r,tb],area,at+ttl).active,[]);
});
