import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash,createHmac} from 'node:crypto';
import {createShopSearch,readSearchBody,searchConfig} from '../web/src/components/shop/search.mjs';
import {productLink,markets,candidates} from '../web/src/components/shop/search-results.mjs';

const query='M.2 NVMe 硬盘盒 10Gbps Type-C 线';
const title='M.2 NVMe USB 10Gbps 固态硬盘盒';
const link='https://item.taobao.com/item.htm?id=1234567890';
const jd='https://item.jd.com/100015801178.html';
const row={url:link,title,text:'￥ 44.44 配送：惠州 参数： 颜色分类:黑色NVME协议10Gbps 配type-c线 用户评价 品牌 硕乐'};
const sample=(updates={})=>({...row,...updates});
const exa=(results,sse=true)=>{
  const body=JSON.stringify({jsonrpc:'2.0',id:1,result:{content:[{type:'text',text:JSON.stringify({results})}]}});
  return new Response(sse?'event: message\r\ndata: '+body+'\r\n\r\n':body);
};
const hash=s=>createHash('md5').update(s).digest('hex');
const sorted=p=>Object.keys(p).sort().map(k=>k+p[k]).join('');
const parse=o=>Object.fromEntries(new URLSearchParams(o.body));
const auth=(id,extra={})=>{
  const base={SHOP_SEARCH_PROVIDER:'off'};
  for(const [key,value] of Object.entries({ENABLED:'1',KEY:'id42',SECRET:'test-only',...extra}))
    base['SHOP_'+id.toUpperCase()+'_'+key]=value;
  return base;
};
async function from(platform,env,mock,q=query){
  const search=createShopSearch();
  const r=await search({query:q,platform},{env,hash,clock:()=>Date.UTC(2026,11,29,7,30,0),fetcher:mock});
  assert.equal(r.platforms.find(v=>v.id===platform).status,'ok',JSON.stringify(r.platforms.find(v=>v.id===platform)));
  assert.doesNotMatch(JSON.stringify(r),/test-only|dummy-secret/);
  return r.items;
}
test('no configuration uses anonymous search, no shopping credentials, no paid fallbacks',async()=>{
  const cfg=searchConfig();
  assert.equal(cfg.web.anonymous,true);assert.equal(cfg.model.status,'off');
  assert.equal(cfg.platforms.length,8);assert.equal(cfg.platforms.filter(p=>p.status==='ready').length,0);
  let called=0;
  const search=createShopSearch();
  for(const id of ['tavily','bocha','deepseek','exa','off','constructor']){
    const env={SHOP_SEARCH_PROVIDER:id,SHOP_MODEL:'qwen',SHOP_QWEN_KEY:'not-public',
      ['SHOP_'+id.toUpperCase()+'_KEY']:'not-public',...{SHOP_TB_ENABLED:'1',SHOP_TB_KEY:'not-public'}};
    const r=await search({query},{env,fetcher:async()=>{called++;return exa([])}});
    assert.equal(r.items.length,0);
    assert.doesNotMatch(JSON.stringify(r),/not-public/);
  }
  assert.equal(called,0);
});
test('only bounded product keywords reach the search service',async()=>{
  const search=createShopSearch();let sent=0;
  for(const input of [null,[],{},{query,platform:'__proto__'},{query,platform:'tmall.com'},{query,url:'https://shop.test/'},
    {query,apiKey:'bad'},{query:'https://example.net'},{query:'example.com/s'},
    {query:'手机号 13912345678'},{query:'收货地址 xx街'},{query:'a@b.edu'},{query:'x'.repeat(99)}]){
    await assert.rejects(search(input,{fetcher:()=>{sent++}}),{status:400});
  }
  assert.equal(sent,0);
  const stream=a=>new Response(a).body;
  assert.deepEqual(await readSearchBody(stream(JSON.stringify({query})),'application/json;charset=utf-8'),{query});
  await assert.rejects(readSearchBody(stream('{}'),'text/plain'),{status:415});
  await assert.rejects(readSearchBody(stream('{}'),'application/json',1100),{status:413});
  await assert.rejects(readSearchBody(stream('字'.repeat(420)),'application/json'),{status:413});
  await assert.rejects(readSearchBody(stream('not-json'),'application/json'),{status:400});
});
test('real link shapes, trackers removed, no redirectors, login links or foreign stores',()=>{
  const ok={
    tb:'https://pcdetail.taobao.com/MDdFTnYzMDZvVUZBM01aNU1HQk00QT09.html',jd,
    dy:'https://haohuo.jinritemai.com/views/product/item2?id=3222200055513359211',
    xy:'https://www.goofish.com/item?id=81991233212',zz:'https://www.zhuanzhuan.com/detail/72123456789',
    ali:'https://detail.1688.com/offer/72123456789.html',pdd:'https://mobile.yangkeduo.com/goods.html?goods_id=734500123',
    dw:'https://www.dewu.com/product/detail?spuId=9100490'
  };
  for(const [id,url] of Object.entries(ok)){
    assert.deepEqual(productLink(url+(url.includes('?')?'&':'?')+'utm_source=x&redirect=https%3A%2F%2Fevil.test'),{id,url});
  }
  for(const url of [link+'&id=321','https://jd.com.bad.com/1023434.html','https://www.taobao.com/login.htm?id=2314545',
    'https://evil.invalid@item.jd.com/10023455.html','https://item.jd.com:9443/12344.html',
    'https://item.jd.com/redirect?target=123','https://taobao.com.evil.test/item.htm?id=1234','data:text/html,nope','//item.jd.com/100324544.html']){
    assert.equal(productLink(url),undefined,url);
  }
  assert.equal(productLink(jd,'tb'),undefined);
});
test('selected option evidence outweighs starting price, avoids incompatible hardware and no amount from a model',()=>{
  const pick=v=>candidates(query,'web',[sample(v)],Object.keys(markets))[0];
  const best=pick({});
  assert.equal(best.price,4444);assert.equal(best.matched,true);assert.match(best.option,/黑色/);
  assert.equal(pick({text:'Type-C 接口 10Gbps',price:18}).price,null);
  assert.equal(pick({text:'Type-C 接口 10Gbps'}).matched,false);
  for(const text of ['¥ 0','¥?','¥ 59 ¥ 46','¥ 19.80 起','¥ 33~62','运费 ¥ 11','¥ 5 优惠券','¥ 7.35 新人价','USD ¥ 11','¥ 24.00/期','￥9.90 20件起订']){
    assert.equal(pick({text}).price,null,text);
  }
  for(const t of ['M.2 NVMe 硬盘盒转接卡','SATA 5Gbps 硬盘盒','USB4 40Gbps NVMe硬盘盒','NVMe 硬盘盒收纳包','任意耳机','NVMe 硬盘盒 20Gbps']){
    assert.equal(pick({title:t}),undefined,t);
  }
  assert.equal(pick({text:'参数：颜色分类：NGFF SATA 5Gbps 用户评价 NVMe 10Gbps'}),undefined);
  assert.equal(pick({text:'参数：颜色分类：NVMe 10Gbps 不含Type-C线 用户评价'}).matched,false);
  assert.equal(pick({url:'https://www.goofish.com/item?id=9999999999'}).used,true);
});
test('one multi-domain Exa request, deduplication, clean fields, per-owner cache and expiry',async()=>{
  let n=0,at=1111111111111;
  const search=createShopSearch();
  const options={clock:()=>at,fetcher:async(url,o)=>{
    n++;assert.equal(new URL(url).hostname,'mcp.exa.ai');assert.equal(o.redirect,'error');
    assert.equal(o.headers.Authorization,undefined);assert.equal(o.headers['x-api-key'],undefined);
    const body=JSON.parse(o.body);
    assert.equal(body.params.name,'web_search_advanced_exa');
    const args=body.params.arguments;
    assert.equal(args.query,query);assert.deepEqual(args.includeDomains,Object.values(markets).flatMap(v=>v.domains));
    return exa([sample({url:jd,text:'￥0'}),sample({url:'https://fake.test/example'}),row,{...row,url:link+'&ref=x'}],n===1);
  }};
  const r=await search({query},options);assert.equal(r.web.received,4);assert.equal(r.items.length,2);
  assert.equal(r.items[0].price,4444);assert.equal(r.platforms.find(p=>p.id==='tb').webCount,1);
  assert.equal(r.platforms.find(p=>p.id==='jd').webCount,1);
  assert.equal(r.web.called,true);assert.equal(r.cached,false);assert.match(r.cost[0],/¥0/);
  assert.ok(!JSON.stringify(r).includes('fake.test'));
  const again=await search({query},options);assert.equal(again.cached,true);assert.equal(n,1);
  assert.equal((await search({query},{...options,owner:'second'})).cached,false);assert.equal(n,2);
  at+=300001;
  assert.equal((await search({query},options)).cached,false);assert.equal(n,3);
});
test('provider limit in HTTP 200, 429 and errors are isolated and never leak text',async()=>{
  const bad=[
    [()=>Response.json({id:1,result:{_meta:{'ai.exa/rateLimited':true}}}),'limited'],
    [()=>new Response('dummy-secret',{status:429}),'limited'],
    [()=>new Response('dummy-secret',{status:403}),'rejected'],
    [()=>new Response('dummy-secret',{status:503}),'unavailable'],
    [()=>new Response('not JSON'),'format'],
    [()=>new Response('x'.repeat(810000)),'format'],
    [()=>{throw new DOMException('dummy-secret','AbortError')},'timeout']
  ];
  for(const [stub,expected] of bad){
    let n=0;const search=createShopSearch();
    const opts={fetcher:async()=>{n++;return stub()}};
    const r=await search({query},opts);assert.equal(r.web.status,expected);
    assert.equal(r.items.length,0);assert.doesNotMatch(JSON.stringify(r),/dummy-secret/);
    if(expected==='limited'){
      const retry=await search({query,platform:'tb'},opts);
      assert.equal(retry.web.called,false);assert.equal(n,1);
    }
  }
});
test('paid search is explicit, one scoped operation with domain re-check and real unit cost labels',async()=>{
  for(const [id,host,cost] of [['bocha','api.bocha.cn','0.036'],['tavily','api.tavily.com','1 积分'],['deepseek','api.deepseek.com','0.005']]){
    const env={SHOP_SEARCH_PROVIDER:id,SHOP_ALLOW_PAID:'1',['SHOP_'+id.toUpperCase()+'_KEY']:'dummy-secret'};
    const fetcher=async(url,opts)=>{
      assert.equal(new URL(url).hostname,host);assert.equal(opts.headers.Authorization,'Bearer dummy-secret');
      const payload=JSON.parse(opts.body);
      if(id==='tavily')assert.deepEqual(payload.include_domains,markets.tb.domains);
      else assert.match(payload.query,/site:taobao\.com/);
      const results=[{name:title,title,summary:row.text,content:row.text,url:link},{...row,url:jd}];
      return Response.json(id==='bocha'?{data:{webPages:{value:results}}}:{results});
    };
    const r=await createShopSearch()({query,platform:'tb'},{env,fetcher});
    assert.equal(r.web.status,'ok');assert.equal(r.items.length,1);assert.equal(r.items[0].id,'tb');
    assert.equal(r.items[0].price,4444);assert.ok(r.cost[0].includes(cost));
    assert.doesNotMatch(JSON.stringify(r),/dummy-secret/);
  }
});
test('model adds at most two plain search aliases and cannot set a price or overwrite the original specs',async()=>{
  for(const id of ['qwen','deepseek','gpm']){
    const env={SHOP_MODEL:id,SHOP_ALLOW_PAID:'1',['SHOP_'+id.toUpperCase()+'_KEY']:'dummy-secret'};
    const output=JSON.stringify({terms:['外置盒','http://fake.test','44.40','固态盒','重复'],price:1});
    const fetcher=async(url,opts)=>{
      const payload=JSON.parse(opts.body);
      if(url.includes('mcp.exa.ai')){
        assert.equal(payload.params.arguments.query,query+' 外置盒 固态盒');
        assert.doesNotMatch(JSON.stringify(opts),/dummy-secret/);return exa([row]);
      }
      assert.equal(new URL(url).hostname,id==='qwen'?'dashscope.aliyuncs.com':'api.deepseek.com');
      assert.equal(payload.messages[1].content,query);
      return Response.json({choices:[{message:{content:output}}],usage:{prompt_tokens:500,completion_tokens:100}});
    };
    const r=await createShopSearch()({query},{env,fetcher,gpm:async()=>({text:output})});
    assert.equal(r.model.status,'ok');assert.equal(r.items[0].price,4444);assert.equal(r.cost.length,2);
    if(id==='deepseek')assert.match(r.cost[1],/0\.000900.*0\.001800/);
    if(id==='qwen')assert.match(r.cost[1],/0\.000225/);
  }
});
test('JD, TB and PDD protocol fixtures are signed and keep regular and group prices separate',async()=>{
  for(const id of ['tb','jd','pdd']){
    const env=auth(id,{ADZONE_ID:'1234567',PID:'12_34_56'});
    const items=await from(id,env,async(url,o)=>{
      const p=parse(o),sig=p.sign;delete p.sign;
      assert.equal(sig,hash('test-only'+sorted(p)+'test-only').toUpperCase());
      if(id==='jd'){
        assert.equal(p.timestamp,'2026-12-29 15:30:00');
        assert.equal(JSON.parse(p['360buy_param_json']).goodsReqDTO.keyword,query);
        return Response.json({jd_union_open_goods_query_responce:{queryResult:JSON.stringify({code:200,
          data:[{skuName:title,skuId:100015801178,priceInfo:{price:'44.44',lowestPrice:'1'}}]})}});
      }
      if(id==='tb'){
        assert.equal(p.q,query);assert.equal(p.adzone_id,'1234567');
        return Response.json({tbk_dg_material_optional_upgrade_response:{result_list:{map_data:[
          {item_basic_info:{title,item_url:link},price_promotion_info:{zk_final_price:'44.44'}}]}}});
      }
      assert.equal(p.keyword,query);assert.equal(p.type,'pdd.ddk.goods.search');
      return Response.json({goods_search_response:{goods_list:[{goods_id:3355001,goods_name:title,min_normal_price:4444,min_group_price:1200},
        {goods_name:title+' 仅团购',goods_sign:'opaque',min_group_price:50}]}});
    });
    assert.equal(items[0].price,4444);assert.equal(items[0].source,'api');
    if(id==='pdd'){assert.equal(items[1].price,null);assert.equal(items[1].url,'');assert.match(items[1].checks.join(''),/拼团/)}
  }
});
test('1688 distribution and Douyin authorized-shop requests use different signing protocols',async()=>{
  const items=await from('ali',auth('ali',{TOKEN:'authorized'}),async(url,o)=>{
    const p=parse(o),sig=p._aop_signature;delete p._aop_signature;
    const path=new URL(url).pathname.slice('/openapi/'.length);
    assert.equal(sig,createHmac('sha1','test-only').update(path+sorted(p)).digest('hex').toUpperCase());
    assert.equal(p.keyWords,query);
    return Response.json({success:true,result:[{title,currentPrice:12,minOrderQuantity:10,offerId:'982252593332'}]});
  });
  assert.equal(items[0].price,null);assert.match(items[0].checks.join(''),/10 件起订/);
  const dy=await from('dy',auth('dy',{TOKEN:'authorized'}),async(url,o)=>{
    const params=new URL(url).searchParams;
    const fields={app_key:'id42',method:'buyin.queryShopAllianceProducts',param_json:o.body,timestamp:params.get('timestamp'),v:'2'};
    assert.equal(params.get('sign'),createHmac('sha256','test-only').update('test-only'+sorted(fields)+'test-only').digest('hex'));
    return Response.json({code:10000,data:{products:[{title,price:100,product_url:'https://www.douyin.com/mall/product/9234933425555'}]}});
  });
  assert.equal(dy[0].price,null);
});
test('Dewu article number only, no silent claims of full catalog or end-user price',async()=>{
  const env=auth('dw');
  const response=await createShopSearch()({query,platform:'dw'},{env,fetcher:()=>assert.fail()});
  assert.equal(response.platforms.find(v=>v.id==='dw').status,'article');
  const items=await from('dw',env,async(url,o)=>{
    const p=JSON.parse(o.body);assert.deepEqual(p.article_numbers,['CM400','10902']);
    assert.equal(p.sign,hash('app_key=id42&article_numbers=CM400%2C10902&timestamp='+p.timestamp+'test-only').toUpperCase());
    return Response.json({code:200,data:[{title:'CM400 10902 '+title,auth_price:1}]});
  },'CM400 10902 硬盘盒');
  assert.equal(items[0].price,null);
});
test('authorized partners are distinct from direct APIs, restricted to their own catalog and currency',async()=>{
  for(const [id,host] of [['xy','www.goofish.com/item?id=12345678'],['zz','www.zhuanzhuan.com/detail/12345678']]){
    const env=auth(id,{PARTNER_URL:'https://supplies.example.org/search',PARTNER_KEY:'dummy-secret'});
    const rows=await from(id,env,async(url,o)=>{
      assert.equal(url,'https://supplies.example.org/search');assert.equal(o.headers.Authorization,'Bearer dummy-secret');
      assert.equal(JSON.parse(o.body).platform,id);
      return Response.json({platform:id,items:[{title,url:'https://'+host,price:99,unit:'each',currency:'USD'},
        {title,url:jd,price:7,unit:'each',currency:'CNY'}]});
    });
    assert.equal(rows.length,1);assert.equal(rows[0].price,null);assert.equal(rows[0].used,true);
    for(const bad of ['http://a.b/search','https://127.0.0.1/','https://hello@wrong.com','https://a.org/path?key=bad']){
      env['SHOP_'+id.toUpperCase()+'_PARTNER_URL']=bad;
      assert.equal(searchConfig(env).platforms.find(p=>p.id===id).status,'invalid');
    }
  }
});
test('partial provider failures never erase results from healthy sources or leak credentials',async()=>{
  const env={...auth('jd'),SHOP_SEARCH_PROVIDER:'exa'};
  const r=await createShopSearch()({query},{env,hash,fetcher:async url=>url.includes('jd.com')?
    Response.json({error_response:{message:'dummy-secret'}}):exa([row])});
  assert.equal(r.items.length,1);assert.equal(r.platforms.find(p=>p.id==='jd').status,'rejected');
  assert.doesNotMatch(JSON.stringify(r),/dummy-secret/);
});
