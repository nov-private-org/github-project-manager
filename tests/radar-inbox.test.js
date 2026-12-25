'use strict';
// Synthetic evidence only; no live credentials, external API, paid model or DB.
// Set GPM_RADAR_TEST_PGLITE=/path/to/@electric-sql/pglite to exercise SQL+HTTP.
const {test}=require('node:test');
const assert=require('node:assert/strict');
const http=require('node:http');
const {parseCase}=require('../core-api/case-radar');
const {blueOcean}=require('../core-api/radar-inbox');
function fixture(){
  const ago=n=>new Date(Date.now()-n*86400000).toISOString().slice(0,10);
  const c={id:'synthetic-radar',title:'合成案例，不是真实商品',topic:'服务',use:'pilot',reason:'合成证据',next_check:'48小时验证',
    sources:[
      {id:'origin',label:'合成线索',url:'https://www.douyin.com/video/123',role:'origin',access:'readable',observed_at:ago(0)},
      {id:'shop',label:'合成产品页',url:'https://item.taobao.com/item.htm?id=12345',role:'corroboration',access:'readable',observed_at:ago(0)},
      {id:'bench',label:'合成基准',url:'https://market.example.com/bench',role:'context',access:'readable',observed_at:ago(0)},
      {id:'risk',label:'合成趋势/成本资料',url:'https://market.example.com/risk',role:'context',access:'readable',observed_at:ago(0)}],claims:[]};
  const scope={seller:'合成商户',listing_key:'12345',variant:'标准款'};
  c.market={listing_status:'on_sale',listing_source_id:'shop',listing_note:'合成在售',listing_proof:{...scope,excerpt:'合成商户 12345 标准款 在售',locator:'商品12345'},
    min_units_per_window:90,benchmark_source_id:'bench',benchmark_note:'合成类目基准',benchmark_excerpt:'类目每周基准 90 件',benchmark_locator:'合成榜单',
    sales_windows:[],ai_risk:'low',ai_rationale:'合成实体履约',ai_source_ids:['risk'],ai_excerpt:'合成实体履约',ai_locator:'合成报告'};
  for(const [start,end,value] of [[ago(16),ago(10),110],[ago(9),ago(3),100]]){
    const period=start+'/'+end;
    c.market.sales_windows.push({claim_index:c.claims.length,start,end});
    c.claims.push({subject:'同款',metric:'sales_units',value,currency:null,comparator:'eq',period,source_level:'platform',verified:'verified',source_id:'shop',note:'合成期间',evidence:{...scope,excerpt:'合成商户 12345 标准款 '+period+' 销量 '+value,locator:'销量 '+period}});
  }
  const e=(claim,source_ids)=>({claim,source_ids,locator:'合成出处位置'});
  const b={audience:e('模拟付费受众',['shop']),saturation:e('模拟品类饱和度',['bench']),pain:e('模拟痛点',['origin']),
    competition:e('模拟竞品和失败对照',['bench']),trend:e('模拟趋势',['risk']),
    cost:{team_size:2,budget_cny:50,plan:'合成低成本计划',evidence:e('合成成本依据',['risk'])},
    validation:{hours:48,action:'合成同类访谈',pass:'三单订金',fail:'零付费则停止'}};
  return {case:c,blue_ocean:b,idempotency_key:'synthetic-radar:1'};
}
test('结构门禁：蓝海六项取证、1–3人、48h终止阈值',()=>{
  const f=fixture();assert.equal(parseCase(f.case).market.eligible,true);
  assert.equal(blueOcean(f.blue_ocean,parseCase(f.case)).cost.team_size,2);
  for(const change of [
    x=>delete x.blue_ocean.pain,
    x=>x.blue_ocean.audience.source_ids=['elsewhere'],
    x=>{x.case.sources[3].access='indexed';x.case.use='explain'},
    x=>x.blue_ocean.cost.team_size=4,
    x=>x.blue_ocean.validation.hours=49,
    x=>delete x.blue_ocean.validation.fail])
  {const x=fixture();change(x);assert.throws(()=>blueOcean(x.blue_ocean,parseCase(x.case)))}
});
test('隔离真实SQL/HTTP：旧Token拒绝、pilot入箱、重复/冲突、保留审核状态、没有任务、日常聚类正常', {skip:!process.env.GPM_RADAR_TEST_PGLITE}, async()=>{
  const {PGlite}=require(process.env.GPM_RADAR_TEST_PGLITE);
  const {createCoreApi}=require('../core-api/http');
  const cluster=require('../core-api/cluster');
  const db=new PGlite();
  const query=async(s,p)=>{if(!p&&s.includes('CREATE TABLE IF NOT EXISTS api_tokens')){await db.exec(s);return {rows:[],rowCount:0}}const r=await db.query(s,p);return {...r,rowCount:r.affectedRows??r.rows.length}};
  const pool={query,connect:async()=>({query,release(){}})};
  const core=createCoreApi({pool,enableTimers:false,inboxDbPath:'/tmp/nonexistent-synthetic-radar.sqlite',logger:{warn:console.error}});
  await core.ensureReady();
  const server=http.createServer((req,res)=>core.handle(req,res,new URL(req.url,'http://localhost'),{ownerSession:req.headers['x-test-owner']==='1'}));
  await new Promise(r=>server.listen(0,'127.0.0.1',r));
  const base='http://127.0.0.1:'+server.address().port;
  const api=async(path,{owner=false,token,body}={})=>{
    const headers=owner?{'x-test-owner':'1','x-repo-board':'1'}:{};
    if(token)headers.authorization='Bearer '+token;
    if(body!==undefined)headers['content-type']='application/json';
    const r=await fetch(base+path,{method:body===undefined?'GET':'POST',headers,body:body===undefined?undefined:JSON.stringify(body)});
    return {status:r.status,json:await r.json()};
  };
  const token=async(scopes)=>(await api('/api/v2/tokens',{owner:true,body:{name:'synthetic',scopes}})).json.token;
  try{
    const old=await token(['quest:write','inspiration:read']),radar=await token(['radar:read','radar:write']),reader=await token(['radar:read']);
    const post='/api/v2/radar/inbox',get=post+'/synthetic-radar',f=fixture();
    assert.equal((await api('/api/v2/tokens',{owner:true,body:{name:'mixed',scopes:['radar:write','quest:write']}})).status,400);
    assert.equal((await api(post,{body:f})).status,401);
    assert.equal((await api(post,{token:old,body:f})).status,403);
    assert.equal((await api(post,{token:reader,body:f})).status,403);
    assert.equal((await api('/api/v2/modules',{token:radar})).status,403);
    assert.equal((await api('/api/v2/research/cases',{token:radar,body:f.case})).status,403);
    assert.equal((await api(post,{token:radar,body:{...f,case:{...f.case,use:'explain'}}})).status,400);
    const invalid=fixture();invalid.case.market.sales_windows.pop();
    assert.equal((await api(post,{token:radar,body:invalid})).status,400);
    await query("INSERT INTO inspirations(id,external_key,title,detail) VALUES('daily','daily','其他日常灵感','另一条日常灵感')");
    await cluster.persistIncremental(pool);
    const dailyBefore=(await api('/api/v2/modules?source=daily',{owner:true})).json.items;
    assert.equal(dailyBefore.length,1);
    const r=await api(post,{token:radar,body:f});assert.equal(r.status,200,JSON.stringify(r.json));
    assert.equal(r.json.submission_status,'inserted');assert.equal(r.json.status,'unprocessed');assert.equal(r.json.is_project,false);
    const mid=r.json.module_id,detail=await api('/api/v2/modules/'+mid,{owner:true});
    assert.equal(detail.json.module.radar_case_id,f.case.id);
    assert.equal(detail.json.members.length,1);assert.match(detail.json.members[0].detail,/原始结构化证据/);
    assert.equal(detail.json.quests.length,0);
    assert.equal((await api(get,{token:old})).status,403);
    assert.equal((await api(get,{token:reader})).status,404);
    assert.equal((await api(get,{token:radar})).json.payload.case.sources[0].url,f.case.sources[0].url);
    assert.equal((await api(get,{owner:true})).json.payload.case.sources[0].url,f.case.sources[0].url);
    const stats=(await api('/api/v2/stats',{owner:true})).json;assert.equal(stats.raw.total,1);assert.equal(stats.radar.total,1);
    assert.equal((await api(post,{token:radar,body:f})).json.submission_status,'duplicate_no_overwrite');
    const conflict=fixture();conflict.case.sources[0].url='https://www.douyin.com/video/999';
    assert.equal((await api(post,{token:radar,body:conflict})).status,409);
    const sku=fixture();sku.case.id='other-id';sku.case.sources[0].url='https://www.douyin.com/video/999';sku.idempotency_key='other';
    assert.equal((await api(post,{token:radar,body:sku})).status,409);
    assert.equal((await api('/api/v2/triage',{token:old,body:{module_id:mid,action:'dismiss'}})).status,403);
    assert.equal((await api('/api/v2/modules/group',{token:old,body:{action:'project_kind',module_id:mid,is_project:true}})).status,403);
    await api('/api/v2/modules/recluster',{owner:true,body:{include_manual:true,include_processed:true}});
    const radarOnly=(await api('/api/v2/modules?source=radar',{owner:true})).json.items;
    assert.equal(radarOnly.length,1);assert.equal(radarOnly[0].id,mid);
    const dailyAfter=(await api('/api/v2/modules?source=daily',{owner:true})).json.items;
    assert.equal(dailyAfter.length,1);assert.equal(dailyAfter[0].member_count,1);
    assert.equal((await api('/api/v2/modules/status',{owner:true,body:{module_id:mid,status:'dismissed'}})).status,200);
    const retry=await api(post,{token:radar,body:{case_id:f.case.id,idempotency_key:'retry:2'}});
    assert.equal(retry.status,200);assert.equal(retry.json.status,'dismissed');
    assert.equal(Number((await query('SELECT count(*) FROM quests')).rows[0].count),0);
    assert.equal(Number((await query('SELECT count(*) FROM radar_inbox')).rows[0].count),1);
  } finally {await new Promise(r=>server.close(r));await db.close()}
});
