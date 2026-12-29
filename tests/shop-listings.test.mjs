import test from 'node:test';
import assert from 'node:assert/strict';
import {jdListing,jdUrl,packages,fetchListings,publicPage} from '../web/src/components/shop/listing-feed.mjs';
import {readExact} from '../web/src/components/shop/exact-feed.mjs';
import {routes,routeUrl,currentListing,historical,inspectShare,shareRoute,shopKey} from '../web/src/components/shop/marketplaces.ts';
import {parseDemand} from '../web/src/components/shop/demand.ts';
import {compare} from '../web/src/components/shop/compare.ts';

const [base,wire,combo,dual]=Object.keys(packages);
const observed=Date.parse('2026-12-29T07:03:53Z');
function page(id=base,overrides={}){
  const {model,option}=packages[id];
  const info={errCode:'0',areaId:'1_72_55674_0',
    product:{skuId:id,skuName:'绿联 M.2 NVMe 硬盘盒 + A to C数据线',model,color:option,
      skuStatus:'1',shopId:'1000002717',venderId:'1000002717',brandName:'绿联（UGREEN）',sellPoint:'免工具安装|配送C口数据线'},
    stock:{skuId:id,realSkuId:id,StockState:33,D:{shopName:'绿联（UGREEN）京东自营旗舰店'},
      dcashDesc:'所选地址自营订单满59元免基础运费(20kg内)，超出重量加收1元/kg续重运费。'},
    priceFloor:{price:'5?',ext:{jdPrice:'5?'}}};
  for(const [k,v] of Object.entries(overrides))info[k]=typeof v==='object'&&v&&!Array.isArray(v)?{...info[k],...v}:v;
  return '<script>window._itemInfo = ({\n'+Object.entries(info).map(([k,v])=>JSON.stringify(k)+':'+JSON.stringify(v)+',').join('\n')+'\n});\n</script>';
}
const limited=(patch={})=>({price:'8?',ext:{jdPrice:'8?',realPriceExt:{JD:{
  max:1,endTime:Math.floor(observed/1000)+600,limit_text:'购买不超过1件时享受单件价￥89.80，超出数量以结算价为准',...patch}}}});
test('京东按真实 SKU、店铺和选项逐一核对，掩码不能补成价格',()=>{
  for(const id of [base,wire,combo,dual]){
    const row=jdListing(id,page(id),observed);
    assert.equal(row.stock,'in');assert.equal(row.sku,packages[id].sku);
    assert.equal(row.price,null);assert.equal(row.shippingThreshold,5900);
    assert.equal(row.cable,id!==dual);
    assert.equal(row.region,'北京默认地区');
  }
  const row=jdListing(base,page(base,{stock:{StockState:36},product:{sellPoint:''},areaId:'other'}),observed);
  assert.equal(row.cable,false);assert.equal(row.stock,'preorder');assert.equal(row.region,'页面默认地区');
  for(const fields of [{stock:{realSkuId:dual}},{product:{model:'MISMATCH'}},{product:{skuStatus:'0'}},{product:{shopId:'7'}},
    {product:{color:'5Gbps SATA'}},{errCode:'1'},{stock:{D:{shopName:'其他店'}}}]){
    assert.throws(()=>jdListing(base,page(base,fields),observed));
  }
  assert.throws(()=>jdListing(wire,page(base),observed));
  assert.throws(()=>jdListing(base,'<script>window._itemInfo=({errCode:run()});</script>'));
  assert.throws(()=>jdUrl('__proto__'));assert.throws(()=>jdUrl('https://example.org/'));
});
test('明文活动价只认单件、在有效期且金额无冲突，结算资格另核',()=>{
  const read=(floor,t=observed)=>jdListing(dual,page(dual,{priceFloor:floor}),t);
  const good=read(limited());
  assert.equal(good.price,8980);assert.equal(good.limited,true);
  assert.equal(currentListing(good,observed),true);assert.equal(currentListing(good,observed+600000),false);
  assert.equal(currentListing(good,observed-300000),false);
  assert.equal(read(limited(),observed+600000).price,null);
  assert.equal(read(limited({max:2})).price,null);
  assert.equal(read(limited({limit_text:'购买不超过2件时享受单件价￥69.80，超出数量以结算价为准'})).price,null);
  assert.equal(read(limited({endTime:0})).price,null);
  assert.equal(read({...limited(),price:'65.00'}).price,null);
  assert.equal(read({price:'46.90',ext:{jdPrice:'46.90'}}).price,4690);
  assert.equal(read({price:'0',ext:{jdPrice:'0'}}).price,null);
});
test('10902 单件活动核对 SKU、期限、商品优惠、运费门槛及标配，不能推算最终实付',()=>{
  const end=Math.floor(observed/1000)+900,start=end-1800;
  const raw={product:{weight:'0.098'},hasYuyue:'0',pingou:'',
    priceFloor:{price:'??.??',ext:{jdPrice:'59.90',realPriceExt:{ORIGINAL:{salePrice:'109.00'},
      JD:{pid:12345678,endTime:end,discount:'49.10',limit:false,overlying:false}}}},
    promov2:[{id:base,isPlusDiscount:0,pis:[{pid:'12345678_1',customtag:JSON.stringify({p:'59.90'}),
      st:String(start),d:String(end),extInfo:{virtualType:'PROMO_TYPE_unit'},promoType:1,subPromoType:1001}]}]};
  function read(edit=()=>{},at=observed){
    const x=structuredClone(raw);
    edit(x,x.priceFloor.ext.realPriceExt.JD,x.promov2[0].pis[0]);
    return readExact('jd',page(base,x).replace('"promov2":','"promov2":\n'),at);
  }
  const good=read();
  assert.equal(good.amount,5990);
  assert.deepEqual(good.promotion,{original:10900,discount:4910,starts:start*1000,expires:end*1000});
  assert.equal(good.grams,98);assert.equal(good.threshold,5900);assert.equal(good.baseShipping,0);
  assert.equal(good.shipping,null);
  for(const change of [x=>x.product.weight='20.001',x=>x.product.weight='',x=>x.stock={dcashDesc:'包邮'},
    x=>x.stock={dcashDesc:'所选地址自营订单满99元免基础运费(20kg内)'}]){
    assert.equal(read(change).baseShipping,null);
  }
  for(const change of [x=>x.stock={StockState:34},x=>x.stock={StockState:36},x=>x.promov2[0].id=combo,
    x=>x.priceFloor.price='70.00',x=>x.promov2[0].isPlusDiscount=1,x=>x.promov2[0].pis.push({}),
    x=>x.hasYuyue='1',x=>x.pingou='yes',x=>x.priceFloor.ext.jdPrice='5?',x=>x.promov2=null,
    (_,j)=>j.endTime++,(_,j)=>j.limit=true,(_,j)=>j.overlying=true,(_,j)=>j.discount='49.11',
    (_,j)=>j.pid++,(_,j,p)=>p.customtag='{}',(_,j,p)=>p.st='tomorrow',(_,j,p)=>p.extInfo={},
    (_,j,p)=>p.customtag=JSON.stringify({p:'29.90'})]){
    const r=read(change);
    assert.equal(r.amount,null,String(change));assert.equal(r.baseShipping,null);
  }
  assert.equal(read(undefined,start*1000-1).amount,null);assert.equal(read(undefined,end*1000).amount,null);
  assert.throws(()=>read(x=>x.product.sellPoint='配送双线'));
});
test('京东帮助中心声明 GBK 时可跨流片段解码运费，商品页继续使用 UTF-8',async()=>{
  const gbk=new Uint8Array([0xd4,0xcb,0xb7,0xd1]);
  const fetcher=async()=>new Response(new ReadableStream({start(controller){
    controller.enqueue(gbk.slice(0,1));controller.enqueue(gbk.slice(1));controller.close();
  }}),{headers:{'Content-Type':'text/html; charset=GBK'}});
  assert.equal(await publicPage(fetcher,'https://help.jd.com/user/issue/109-188.html'),'运费');
  assert.equal(await publicPage(async()=>new Response('运费',{headers:{'Content-type':'text/html; charset=utf-8'}}),jdUrl(base)),'运费');
});
test('下游只能读取固定商品页，一家失败不影响其他结果，响应体设限',async()=>{
  const called=[];
  const list=await fetchListings(async(url,options)=>{
    called.push(url);assert.equal(options.credentials,'omit');assert.equal(options.redirect,'error');
    assert.deepEqual(options.headers,{Accept:'text/html'});
    const key=Object.keys(packages).find(id=>jdUrl(id)===url);assert.ok(key);
    if(key===wire)throw Error('模拟超时');
    if(key===combo)return new Response('身份验证页面');
    return new Response(key===base?page(key):'x'.repeat(850001),{headers:{'content-type':'text/html'}});
  },observed);
  assert.deepEqual(called,Object.keys(packages).map(jdUrl));assert.deepEqual(list.missing,[wire,combo,dual]);
  assert.equal(list.rows.length,1);assert.equal(list.rows[0].sku,'cm400');
});
test('型号与商品编码不会让双线套餐覆盖基础款',()=>{
  for(const query of ['CM400','绿联10902硬盘盒','10902']){
    assert.deepEqual(compare(parseDemand(query),[]).rows.map(r=>r.item.sku),['cm400']);
  }
  assert.equal(parseDemand('绿联 CM400 双线款').sku,'cm400-dual-cable');
  assert.equal(parseDemand('绿联10902+25187').sku,'cm400-dual-cable');
  assert.equal(parseDemand('绿联95846硬盘盒').sku,'d601');
  assert.equal(parseDemand('预算10902元装机').sku,undefined);
  assert.equal(parseDemand('绿联 D601 10Gbps 硬盘盒').sku,'d601');
  assert.equal(parseDemand('绿联 CM400 10902 硬盘盒').sku,'cm400');
  assert.equal(parseDemand('绿联 D601A 20Gbps 硬盘盒').sku,'d601a');
  assert.equal(parseDemand('绿联15509硬盘盒').drive,'both');
  assert.equal(parseDemand('只要10Gbps的NVMe硬盘盒 带 Type-C 线').cable,true);
});
test('八个渠道分开处理，两家仅官网，不凭空生成搜索路径',()=>{
  assert.deepEqual([...routes.map(r=>r.name)].sort(),['淘宝','京东','抖音','拼多多','1688','闲鱼','转转','得物'].sort());
  const keyword='山泽 + NVMe & 10Gbps#1';
  for(const r of routes){
    const url=new URL(routeUrl(r,keyword));assert.equal(url.protocol,'https:');assert.equal(url.hash,'');
    if(r.build)assert.ok(url.href.includes(encodeURIComponent(keyword)));
    else assert.ok(['转转','得物'].includes(r.name)&&url.pathname==='/'&&!url.search);
  }
  assert.match(shopKey(parseDemand('给NVMe配个10Gbps硬盘盒 带Type-C线 预算50元')),/NVMe 硬盘盒 10Gbps Type-C 线/);
  assert.equal(shopKey(parseDemand('帮我买个蓝牙耳机，手机号码13812345678')),'蓝牙耳机');
});
test('导购记录从不变成同款报价，指定品牌、双协议、预算和配件要求可排除',()=>{
  const q='给NVMe配个10Gbps硬盘盒 带Type-C线';
  assert.deepEqual(historical(parseDemand(q)).map(v=>v.price),[2057,3521,4600,6090]);
  assert.deepEqual(historical(parseDemand('绿联'+q)).map(v=>v.price),[4600]);
  assert.deepEqual(historical(parseDemand('山泽'+q)).map(v=>v.price),[2057]);
  assert.deepEqual(historical(parseDemand('预算30元'+q)).map(v=>v.price),[2057]);
  for(const t of ['绿联 D601','CM400','M.2 SATA 硬盘盒','我想买充电器',q+'单协议版',q+' 2280','只要40Gbps NVMe硬盘盒']){
    assert.deepEqual(historical(parseDemand(t)),[]);
  }
  assert.ok(historical(parseDemand('M.2 NVMe 双协议硬盘盒')).every(r=>r.both));
  assert.equal(compare(parseDemand(q),[]).ready.length,0);
});
test('仅识别可信平台域名，分享文本的券、区间、批发和成色不进入结算排名',()=>{
  for(const r of routes)assert.equal(shareRoute('商品 https://shop.'+r.hosts[0]+'/a?price=75')?.name,r.name);
  for(const t of ['https://jd.com.attacker.invalid/','https://jd.com@evil.org/','https://jd.com:7777/goods','https://jd.com/ https://dewu.com/','http://jd.com/'])assert.equal(shareRoute(t),undefined);
  const one=inspectShare('闲置硬盘盒 ¥32.9 包邮 https://www.goofish.com/item?id=1');
  assert.equal(one.amount,3290);assert.equal(one.used,true);
  for(const t of ['12元 50件起批','99元 领券后69元','¥20-55','¥20起','无货 ¥19.00'])assert.equal(inspectShare(t+' https://detail.1688.com/offer/1.html').amount,null);
  assert.ok(inspectShare('¥29 不包邮 https://m.dewu.com/detail').issues.includes('运费待核实'));
  assert.ok(inspectShare('新人专享 到手价¥38.9 https://v.douyin.com/x/').issues.some(v=>v.includes('购买条件')));
});
