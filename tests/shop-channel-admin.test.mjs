import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {createHash,createHmac} from 'node:crypto';
import {channelStatuses,saveChannel,testChannel} from '../web/src/components/shop/channel-admin.mjs';
import {createShopSearch} from '../web/src/components/shop/search.mjs';

const md5=s=>createHash('md5').update(s,'utf8').digest('hex');
const sorted=p=>Object.keys(p).sort().map(k=>k+p[k]).join('');
const tmp=()=>fs.mkdtempSync(path.join(os.tmpdir(),'gpm-shop-ch-'));
const form=o=>Object.fromEntries(new URLSearchParams(o.body));
const okText=data=>new Response(typeof data==='string'?data:JSON.stringify(data),{status:200,headers:{'content-type':'application/json'}});

const JD_SECRET='test-jd-secret-123456',PDD_SECRET='test-pdd-secret-123456',TB_SECRET='test-tb-secret-123456',ALI_SECRET='test-ali-secret-123456';
function fullEnv(){
  return {
    SHOP_JD_KEY:'jd-key-123456',SHOP_JD_SECRET:JD_SECRET,SHOP_JD_ENABLED:'1',
    SHOP_PDD_KEY:'pdd-client-123456',SHOP_PDD_SECRET:PDD_SECRET,SHOP_PDD_PID:'123456_789012',SHOP_PDD_ENABLED:'1',
    SHOP_TB_KEY:'tb-key-123456',SHOP_TB_SECRET:TB_SECRET,SHOP_TB_ADZONE_ID:'109876543',SHOP_TB_ENABLED:'1',
    SHOP_ALI_KEY:'aliAppKey123',SHOP_ALI_SECRET:ALI_SECRET,SHOP_ALI_TOKEN:'ali-token-secret-abcdef',SHOP_ALI_ENABLED:'1',
  };
}

test('channelStatuses reports status and never exposes any secret characters',()=>{
  const env=fullEnv();
  const list=channelStatuses(env);
  assert.equal(list.length,4);
  assert.ok(list.every(c=>c.status==='ready'&&c.enabled));
  const raw=JSON.stringify(list);
  for(const secret of [JD_SECRET,PDD_SECRET,TB_SECRET,ALI_SECRET,'jd-key-123456','ali-token-secret-abcdef'])
    assert.ok(!raw.includes(secret),'leaked '+secret);
  const jd=list.find(c=>c.id==='jd');
  assert.match(jd.fields.find(f=>f.key==='KEY').masked,/····3456/);
  assert.doesNotMatch(jd.fields.find(f=>f.key==='SECRET').masked,/\w/);
  const half=channelStatuses({SHOP_JD_KEY:'jd-key-123456'});
  assert.equal(half[0].status,'missing');
  assert.deepEqual(half[0].missing,['AppSecret']);
  const blocked=channelStatuses({...fullEnv(),SHOP_TB_ENABLED:'0'});
  assert.equal(blocked.find(c=>c.id==='tb').status,'blocked');
});

test('saveChannel writes 0600, preserves unrelated keys, keeps secrets on blank, validates formats',()=>{
  const dir=tmp();
  try{
    fs.writeFileSync(path.join(dir,'shop-search.json'),JSON.stringify({SHOP_SEARCH_PROVIDER:'tavily',SHOP_JD_SECRET:'old-secret-value-99'}),{mode:0o600});
    const r1=saveChannel({platform:'jd',fields:{KEY:'jd-new-appkey-888'},enabled:true},{confDir:dir,env:{SHOP_JD_ENABLED:'1'}});
    const file=path.join(dir,'shop-search.json');
    const saved=JSON.parse(fs.readFileSync(file,'utf8'));
    assert.equal(saved.SHOP_SEARCH_PROVIDER,'tavily');
    assert.equal(saved.SHOP_JD_KEY,'jd-new-appkey-888');
    assert.equal(saved.SHOP_JD_SECRET,'old-secret-value-99','blank secret must keep old value');
    assert.equal(saved.SHOP_JD_ENABLED,'1');
    assert.equal(fs.statSync(file).mode&0o777,0o600);

    assert.throws(()=>saveChannel({platform:'pdd',fields:{PID:'mm_12345_67890'}},{confDir:dir}),e=>e.status===400);
    assert.throws(()=>saveChannel({platform:'tb',fields:{ADZONE_ID:'mm_123_456'}},{confDir:dir}),e=>e.status===400);
    assert.throws(()=>saveChannel({platform:'jd',fields:{SECRET:'has space inside'}},{confDir:dir}),e=>e.status===400);
    assert.throws(()=>saveChannel({platform:'dy',fields:{KEY:'abc12345'}},{confDir:dir}),e=>e.status===400);
    assert.throws(()=>saveChannel({platform:'jd',fields:{EVIL:'x'.repeat(10)}},{confDir:dir}),e=>e.status===400);

    // file DISABLED overrides process.env enabled=1
    const merged={...fullEnv(),SHOP_JD_ENABLED:undefined};
    saveChannel({platform:'jd',fields:{},enabled:false},{confDir:dir});
    const disk=JSON.parse(fs.readFileSync(file,'utf8'));
    const st=channelStatuses({...fullEnv(),...disk});
    assert.equal(st[0].status,'blocked');
    assert.ok(!JSON.stringify(merged).includes('undefined'));

    saveChannel({platform:'jd',fields:{},clear:['KEY','SECRET']},{confDir:dir});
    const cleared=JSON.parse(fs.readFileSync(file,'utf8'));
    assert.ok(!('SHOP_JD_KEY' in cleared)&&!('SHOP_JD_SECRET' in cleared));
  }finally{fs.rmSync(dir,{recursive:true,force:true})}
});

test('testChannel refuses unready/disabled channels without making any network request',async()=>{
  let calls=0;
  const fetcher=async()=>{calls++;return okText({})};
  const r1=await testChannel({platform:'jd'},{env:{},fetcher});
  assert.equal(r1.ok,false);assert.equal(r1.status,'missing');assert.match(r1.message,/AppKey/);
  const r2=await testChannel({platform:'pdd'},{env:{SHOP_PDD_KEY:'abc123456',SHOP_PDD_SECRET:'def123456',SHOP_PDD_PID:'12345_67890'},fetcher});
  assert.equal(r2.ok,false);assert.equal(r2.status,'blocked');
  await assert.rejects(testChannel({platform:'jd',query:'https://taobao.com'}),e=>e.status===400);
  assert.equal(calls,0);
});

test('testChannel verifies real signing for JD, PDD, Taobao and 1688 and normalizes samples',async()=>{
  const env=fullEnv();
  const seen=[];
  const fetcher=async(url,opts)=>{
    seen.push(url);
    if(url==='https://api.jd.com/routerjson'){
      const p=form(opts);assert.equal(opts.headers['Content-Type'],'application/x-www-form-urlencoded;charset=UTF-8');
      assert.equal(p.app_key,env.SHOP_JD_KEY);
      assert.equal(p.sign,md5(JD_SECRET+sorted(Object.fromEntries(Object.entries(p).filter(([k])=>k!=='sign')))+JD_SECRET).toUpperCase());
      const inner=JSON.parse(p['360buy_param_json']);
      assert.equal(inner.goodsReqDTO.keyword,'绿联硬盘盒');
      return okText({jd_union_open_goods_query_responce:{queryResult:JSON.stringify({code:200,totalCount:1,data:[
        {skuId:'100015801178',skuName:'绿联 M.2 NVMe 10Gbps 硬盘盒 Type-C线',priceInfo:{price:'44.90'}}]})}});
    }
    if(url==='https://gw-api.pinduoduo.com/api/router'){
      const p=form(opts);assert.equal(p.type,'pdd.ddk.goods.search');assert.equal(p.pid,'123456_789012');
      assert.equal(p.sign,md5(PDD_SECRET+sorted(Object.fromEntries(Object.entries(p).filter(([k])=>k!=='sign')))+PDD_SECRET).toUpperCase());
      return okText({goods_search_response:{goods_list:[{goods_id:'123456789',goods_name:'绿联 NVMe 10Gbps 硬盘盒',min_normal_price:3990}],total_count:1}});
    }
    if(url==='https://eco.taobao.com/router/rest'){
      const p=form(opts);assert.equal(p.method,'taobao.tbk.dg.material.optional.upgrade');assert.equal(p.adzone_id,'109876543');
      assert.equal(p.sign,md5(TB_SECRET+sorted(Object.fromEntries(Object.entries(p).filter(([k])=>k!=='sign')))+TB_SECRET).toUpperCase());
      return okText({tbk_dg_material_optional_upgrade_response:{result_list:{map_data:[
        {item_basic_info:{title:'绿联 NVMe 10Gbps 硬盘盒',item_url:'https://detail.tmall.com/item.htm?id=1234567890'},
         price_promotion_info:{zk_final_price:59.9}}]}}});
    }
    if(url.startsWith('https://gw.open.1688.com/openapi/')){
      const p=form(opts);
      const basePath=url.replace('https://gw.open.1688.com/openapi/','');
      const rest={...p};delete rest._aop_signature;
      assert.equal(p._aop_signature,createHmac('sha1',ALI_SECRET).update(basePath+sorted(rest)).digest('hex').toUpperCase());
      assert.equal(p.access_token,env.SHOP_ALI_TOKEN);
      return okText({result:[{offerId:'673217925260',title:'绿联 NVMe 10Gbps 硬盘盒 C口线',currentPrice:'46.00',minOrderQuantity:1}],totalCount:1});
    }
    throw new Error('unexpected url '+url);
  };
  for(const id of ['jd','pdd','tb','ali']){
    const r=await testChannel({platform:id,query:'绿联硬盘盒'},{env,fetcher,hash:md5});
    assert.equal(r.ok,true,JSON.stringify(r));
    assert.equal(r.received,1);assert.equal(r.matched,1);
    assert.equal(r.samples.length,1);assert.ok(r.samples[0].priceText.startsWith('¥'));
    assert.doesNotMatch(JSON.stringify(r),/secret|ali-token-secret/);
  }
  assert.equal(seen.length,4);
});

test('testChannel surfaces sanitized vendor error hints without leaking credentials',async()=>{
  const env=fullEnv();
  const fetcher=async()=>okText({error_response:{code:40,sub_msg:'Invalid arguments adzone_id tokenAbCdEfGhIjKlMnOpQrStUvWxYz0123456789 https://internal.example.com/x?key=abc'}});
  const r=await testChannel({platform:'tb',query:'硬盘盒'},{env,fetcher,hash:md5});
  assert.equal(r.ok,false);assert.equal(r.status,'rejected');
  assert.match(r.detail,/Invalid arguments/);
  assert.doesNotMatch(r.detail,/tokenAbCdEfGhIjKlMnOpQrStUvWxYz0123456789|https:\/\//);
  assert.doesNotMatch(JSON.stringify(r),new RegExp(TB_SECRET));
});

test('changing a credential invalidates search cache immediately even when status stays ready',async()=>{
  let price=44;
  const fetcher=async()=>{
    return okText({jd_union_open_goods_query_responce:{queryResult:JSON.stringify({code:200,totalCount:1,data:[
      {skuId:'100015801178',skuName:'绿联 M.2 NVMe 10Gbps 硬盘盒 Type-C线',priceInfo:{price:String(price)}}]})}});
  };
  const search=createShopSearch();
  const env={...fullEnv(),SHOP_SEARCH_PROVIDER:'off'};
  const a=await search({query:'绿联硬盘盒',platform:'jd'},{env,fetcher,hash:md5});
  price=66;
  const bCached=await search({query:'绿联硬盘盒',platform:'jd'},{env,fetcher,hash:md5});
  assert.equal(a.cached,false);assert.equal(bCached.cached,true);
  const env2={...env,SHOP_JD_SECRET:'rotated-new-secret-999'};
  const c=await search({query:'绿联硬盘盒',platform:'jd'},{env:env2,fetcher,hash:md5});
  assert.equal(c.cached,false);
});
