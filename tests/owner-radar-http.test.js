'use strict';
// Synthetic isolated SQL + actual loopback HTTP. No production connections or
// real owner's profile, payments, account information, third party calls.
const {test}=require('node:test');
const assert=require('node:assert/strict');
const http=require('node:http');
const {FIELD_KEYS}=require('../core-api/owner-match');
const index=require('../core-api/owner-history-index');
const ago=n=>new Date(Date.now()-n*86400000).toISOString().slice(0,10);
const CANARY='SYNTHETIC_PRIVATE_OWNER_CANARY';
function profile(budget=9000){
  const values={maxStartupCny:budget,separateLivingReserve:true,skills:['frontend_engineering'],targetValidationDays:30,
    preferredWorkflows:['visual_learning','hands_on'],availableHoursPerWeek:14,monthlyNetTarget:[200,350],requireSoloFirstOrder:true,requireNoSpecialNetwork:true,maxTeamSize:3,privateNarrative:CANARY};
  return {version:1,profile:{statements:Object.entries(values).map(([id,value])=>({id,category:'synthetic',kind:'explicit',confidence:1,statement:id==='privateNarrative'?CANARY:'Synthetic '+id,source:id==='privateNarrative'?CANARY:'Synthetic test only',asOf:ago(0),value}))}};
}
function fixture(n,revision,digest){
  const listing_key=String(70000+n),variant='standard',seller='Synthetic merchant '+n,sku=listing_key+':'+variant;
  const item={seller,listing_key,variant}, identity=[seller,listing_key,variant].join(' ');
  const src=(id,url,role='context')=>({id,label:'Synthetic '+id,url,role,access:'readable',observed_at:ago(0)});
  const testUrl=k=>'https://evidence.example.com/'+n+'/'+k;
  const c={id:'synthetic-owner-case-'+n,title:'Synthetic distinct test product '+n,topic:'synthetic product',use:'pilot',reason:'合成，不是真实市场',next_check:'仅测试',sources:[
    src('origin','https://www.douyin.com/video/'+(90000+n),'origin'),src('shop','https://item.taobao.com/item.htm?id='+listing_key,'corroboration'),
    src('bench',testUrl('benchmark')),src('risk',testUrl('risk')),src('cost',testUrl('cost')),src('payment',testUrl('payment')),src('repeat',testUrl('repeat'))],claims:[]};
  c.market={listing_status:'on_sale',listing_source_id:'shop',listing_note:'Synthetic listing',listing_proof:{...item,excerpt:identity+' 在售',locator:'item '+listing_key},
    min_units_per_window:90,benchmark_source_id:'bench',benchmark_note:'Synthetic gross category benchmark',benchmark_excerpt:'类目每周支付订单基准 90 单',benchmark_locator:'Synthetic benchmark',
    sales_windows:[],ai_risk:'low',ai_rationale:'Synthetic workshop delivery',ai_source_ids:['risk'],ai_excerpt:'Synthetic workshop delivery',ai_locator:'Synthetic report'};
  const windows=[];
  for(const [start,end,paid,refund,cancel] of [[ago(16),ago(10),110,5,1],[ago(9),ago(3),100,2,1]]){
    const period=start+'/'+end,net=paid-refund-cancel,cutoff=ago(1);
    c.market.sales_windows.push({claim_index:c.claims.length,start,end});
    c.claims.push({subject:'same SKU',metric:'orders',value:paid,currency:null,comparator:'eq',period,source_level:'platform',verified:'verified',source_id:'shop',note:'Synthetic paid order window',evidence:{...item,excerpt:identity+' '+period+' 支付订单 '+paid+' 单',locator:'Paid period '+period}});
    windows.push({start,end,cutoff,paid_count:paid,refund_count:refund,cancelled_count:cancel,net_count:net,source_id:'shop',settled:true,deductions_disjoint:true,
      excerpt:identity+' '+period+' 已清算 截至 '+cutoff+' 实付订单 '+paid+' 单 全额退款 '+refund+' 单 已付取消（未计入退款） '+cancel+' 单 净支付订单 '+net+' 单',locator:period+' cutoff '+cutoff});
  }
  const payment={sku,currency:'CNY',amount:120,paidAt:ago(5),refundCheckedAt:ago(1),refunded:false,proofType:'receipt',paymentSourceIds:['payment']};
  const repeat={sku,currency:'CNY',periodStart:ago(16),periodEnd:ago(3),paidOrderCount:201,repeatCustomerCount:40,refundExcluded:true,proofType:'platform_orders',paymentSourceIds:['repeat']};
  const pExcerpt=identity+' '+sku+' CNY '+payment.paidAt+' captured_payment 120 refund checked '+payment.refundCheckedAt+' not refunded';
  const rExcerpt=identity+' '+sku+' CNY '+repeat.periodStart+' '+repeat.periodEnd+' net_paid_orders 201 repeat_customers 40 refund excluded';
  for(const [source_id,metric,value,currency,period,excerpt] of [['payment','revenue',120,'CNY',payment.paidAt,pExcerpt],['repeat','orders',201,null,repeat.periodStart+'/'+repeat.periodEnd,rExcerpt]])
    c.claims.push({subject:'same SKU',metric,value,currency,comparator:'eq',period,source_level:'audited',verified:'verified',source_id,note:'Synthetic independent payment evidence',evidence:{...item,excerpt,locator:period}});
  const evidence=(claim,source_ids)=>({claim,source_ids,locator:'Synthetic excerpt'});
  const blue_ocean={audience:evidence('Synthetic buyer',['shop']),saturation:evidence('Synthetic saturation',['bench']),pain:evidence('Synthetic pain',['origin']),competition:evidence('Synthetic control',['bench']),trend:evidence('Synthetic risk',['risk']),
    cost:{team_size:1,budget_cny:503,plan:'Synthetic one-person cost',evidence:evidence('Synthetic cost',['cost'])},validation:{hours:48,action:'Synthetic check',pass:'Synthetic eligible trial',fail:'Synthetic stop'}};
  const field=(value,source_ids=['cost'])=>({value,source_ids,locator:'Synthetic section'});
  const fields=Object.fromEntries(FIELD_KEYS.map(k=>[k,field('Synthetic '+k)]));
  fields.productOrService=field({sku,description:'Synthetic item '+n});
  fields.marketPrice=field({amount:100,currency:'CNY',amountCny:100,unit:'piece',observedAt:ago(1),priceType:'listed'});
  fields.supplierQuote=field({supplier:'Synthetic supplier',amount:20,currency:'CNY',amountCny:20,unit:'piece',observedAt:ago(1),quoteType:'quote'});
  fields.fulfillmentCost=field({shippingCny:10,platformFeesCny:5,afterSalesCny:1,refundReserveCny:1,acquisitionCny:2,otherCny:1});
  fields.unitEconomics=field({priceCny:100,unitCostCny:40,grossProfitCny:60,expectedMonthlyNetCny:320});
  fields.startupCapital=field(503);fields.maxLoss=field(503);
  const facts={startupBudget:field({totalCny:503,costs:{inventory:100,equipment:100,software:50,marketing:100,platform:20,shipping:10,refundReserve:120,other:3},livingFundsExcluded:true}),
    firstOrder:field({steps:['Synthetic step 1','Synthetic step 2'],channel:'Synthetic direct channel',deliverable:'Synthetic output',acceptance:'Synthetic independent verification',requiredPeople:1,requiredSkills:['frontend_engineering'],requiresEmployees:false,requiresFinancing:false,requiresSelfManufactureHardware:false,requiresNewComputer:false}),
    dependencies:field({specialNetwork:false,endorsement:false,financing:false,employees:false}),validation:field({days:12,action:'Synthetic offer and capture',passCondition:'1 captured payment',failCondition:'No captured purchase; stop',paidOutcome:'captured_payment',maxSpendCny:90}),
    visualPractice:field({visualDemo:true,independentPractice:true,requiredSkills:['frontend_engineering']}),repeatPayment:field(repeat,['repeat']),actualPayment:field(payment,['payment']),
    operations:field({legality:'allowed',legalRisk:'low',afterSalesDefined:true,refundTermsDefined:true,ongoingCostsCny:100,hoursPerWeek:8,expectedMonthlyNetCny:320,monthlyUnits:7,costCalculation:'Synthetic 7 x 60 - 100',legalBasis:'Synthetic permission',afterSalesPlan:'Synthetic support plan',refundPolicy:'Synthetic refund terms'})};
  const proof=(type,{paymentSourceIds:_,...data})=>({type,...data});
  const sources=c.sources.map(s=>({id:s.id,url:s.url,kind:s.id==='shop'?'third_party':'official',access:s.access,observedAt:s.observed_at,locator:'Synthetic source',permission:'public',
    ...(s.id==='payment'?{proof:proof('captured_payment',payment),excerpt:pExcerpt}:s.id==='repeat'?{proof:proof('repeat_payment',repeat),excerpt:rExcerpt}:{})}));
  return {case:c,blue_ocean,idempotency_key:'synthetic-personal:'+n,profile_revision:revision,profile_digest:digest,assessment_input:{fields,facts,sources},net_windows:windows,
    net_benchmark:{count:90,source_id:'bench',excerpt:'类目每周净支付订单基准 90 单',locator:'Synthetic net benchmark'}};
}
function legacy(n){const f=fixture(n);return {case:f.case,blue_ocean:f.blue_ocean,idempotency_key:f.idempotency_key};}

test('owner profile + radar 真 SQL/HTTP: CAS、最小投影、旧兼容、真实净单结构、历史限制、排名与幂等', {skip:!process.env.GPM_RADAR_TEST_PGLITE},async()=>{
  const {PGlite}=require(process.env.GPM_RADAR_TEST_PGLITE),{createCoreApi}=require('../core-api/http');
  const db=new PGlite();
  const query=async(s,p)=>{if(!p&&s.includes('CREATE TABLE IF NOT EXISTS api_tokens')){await db.exec(s);return {rows:[],rowCount:0};}const r=await db.query(s,p);return {...r,rowCount:r.affectedRows??r.rows.length};};
  const pool={query,connect:async()=>({query,release(){}})};
  const core=createCoreApi({pool,enableTimers:false,inboxDbPath:'/tmp/nonexistent-owner-radar-http.sqlite',logger:{warn:console.error}});
  await core.ensureReady();
  const server=http.createServer((req,res)=>core.handle(req,res,new URL(req.url,'http://localhost'),{ownerSession:req.headers['x-test-owner']==='1',trustedBoard:req.headers['x-test-owner']==='1'&&req.headers['x-test-untrusted']!=='1'}));
  await new Promise(r=>server.listen(0,'127.0.0.1',r));
  const base='http://127.0.0.1:'+server.address().port;
  const api=async(path,{owner=false,untrusted=false,token,body,method=body===undefined?'GET':'POST'}={})=>{
    const headers=owner?{'x-test-owner':'1','x-repo-board':'1'}:{};
    if(untrusted)headers['x-test-untrusted']='1';
    if(token)headers.authorization='Bearer '+token;if(body!==undefined)headers['content-type']='application/json';
    const r=await fetch(base+path,{headers,method,body:body===undefined?undefined:JSON.stringify(body)});return {status:r.status,json:await r.json()};
  };
  const token=async(scopes)=>(await api('/api/v2/tokens',{owner:true,body:{name:'synthetic',scopes}})).json.token;
  const post='/api/v2/radar/inbox',ownerPath='/api/v2/owner/profile',rank='/api/v2/owner/radar-ranking',lookup='/api/v2/radar/history/lookup';
  try{
    const radar=await token(['radar:read','radar:write']), reader=await token(['radar:read']), writer=await token(['radar:write']), ordinary=await token(['inspiration:read','quest:write']);
    assert.equal((await api(ownerPath)).status,401);
    // Even if a caller has an owner session flag, a missing trusted board
    // cannot disclose or modify private user data.
    for(const route of [ownerPath,ownerPath+'/history',rank,'/api/v2/owner/trades','/api/v2/owner/trades/summary'])
      assert.equal((await api(route,{owner:true,untrusted:true})).status,403,route);
    assert.equal((await api(ownerPath,{owner:true,untrusted:true,method:'PUT',body:{expectedRevision:0,...profile()}})).status,403);
    for(const t of [radar,reader,writer,ordinary]){
      for(const route of [ownerPath,ownerPath+'/history',rank,'/api/v2/owner/trades','/api/v2/owner/trades/summary'])assert.equal((await api(route,{token:t})).status,403,route);
      assert.equal((await api(ownerPath,{token:t,method:'PUT',body:{expectedRevision:0,...profile()}})).status,403);
      assert.equal((await api('/api/v2/owner/history/approve',{token:t,body:{}})).status,403);
    }
    assert.equal((await api('/api/v2/radar/profile',{token:writer})).status,403);
    assert.equal((await api('/api/v2/radar/profile',{token:ordinary})).status,403);
    assert.equal((await api(ownerPath,{owner:true})).json.revision,0);
    assert.equal((await api('/api/v2/radar/profile',{token:reader})).json.owner_profile,null);
    assert.equal((await api('/api/v2/radar/plan',{token:reader})).json.owner_profile,null);
    const old=await api(post,{token:radar,body:legacy(1)});assert.equal(old.status,200,JSON.stringify(old.json));assert.equal(old.json.payload.owner_assessment,undefined);
    const put=await api(ownerPath,{owner:true,method:'PUT',body:{expectedRevision:0,...profile()}});assert.equal(put.status,200,JSON.stringify(put.json));
    const p=put.json;assert.equal(p.revision,1);assert.match(p.digest,/^[0-9a-f]{64}$/);
    assert.equal((await api(ownerPath,{owner:true,method:'PUT',body:{expectedRevision:0,...profile()}})).status,409);
    const proj=(await api('/api/v2/radar/profile',{token:reader})).json.owner_profile;
    assert.equal(proj.revision,p.revision);assert.equal(proj.digest,p.digest);assert.ok(!JSON.stringify(proj).includes(CANARY));
    assert.deepEqual((await api('/api/v2/radar/plan',{token:reader})).json.owner_profile,proj);
    assert.deepEqual((await api('/api/v2/agent/instructions?workflow=radar',{token:reader})).json.owner_profile,proj);
    assert.equal((await api('/api/v2/agent/instructions?workflow=radar',{token:writer})).json.owner_profile,undefined);
    assert.equal((await api('/api/v2/agent/instructions',{token:ordinary})).json.owner_profile,undefined);
    assert.equal((await api(post,{token:radar,body:legacy(2)})).json.code,'STALE_OWNER_PROFILE');
    const good=fixture(2,p.revision,p.digest);
    const noHistory=await api(post,{token:radar,body:good});assert.equal(noHistory.status,409,JSON.stringify(noHistory.json));assert.match(noHistory.json.error,/history gate/);
    assert.equal((await api(lookup,{token:reader,body:{title:'Synthetic unique candidate'}})).json.status,'unavailable');
    assert.equal((await api(lookup,{token:writer,body:{title:'Synthetic unique candidate'}})).status,403);
    const prior=index.makeEntry({title:'Prior differently named fixture'},{key:'synthetic-other',status:'rejected',reason:'historical-screened'});
    const blocked=fixture(3,p.revision,p.digest);
    const held=index.holdEntry(blocked.case.sources[0].url);
    await index.importIndex(pool,index.makeManifest([prior,held],{historyRows:1,holdRows:1}),{isOwner:true});
    assert.equal((await api(lookup,{token:reader,body:{title:'Synthetic fresh item',sources:[blocked.case.sources[0].url]}})).json.status,'stop');
    assert.equal((await api(post,{token:radar,body:blocked})).status,409);
    for(const mutate of [f=>f.net_windows.pop(),f=>f.net_windows[0].refund_count=3,f=>f.net_windows[1].settled=false,
      f=>f.net_windows[0].cutoff=ago(2),f=>f.net_windows[0].excerpt=f.case.claims[0].evidence.excerpt,
      f=>f.net_benchmark.excerpt='类目每周支付订单基准 90 单',f=>f.assessment_input.sources.find(s=>s.id==='shop').kind='self_report',
      f=>f.assessment_input.sources.find(s=>s.id==='payment').kind='self_report',f=>f.blue_ocean.cost.budget_cny=99999,
      f=>f.assessment_input.facts.startupBudget.value.totalCny=50001,f=>f.assessment_input.facts.firstOrder.value.requiresEmployees=true,
      f=>f.assessment_input.facts.operations.value.legalRisk='grey',f=>f.assessment_input.sources.find(s=>s.id==='cost').permission='private',
      f=>f.assessment_input.facts.actualPayment.value.sku='other-item',f=>f.assessment_input.facts.actualPayment.value.refunded=true]){
      const bad=structuredClone(good);mutate(bad);assert.equal((await api(post,{token:radar,body:bad})).status,400,'bad evidence must fail');
    }
    const inserted=await api(post,{token:radar,body:good});assert.equal(inserted.status,200,JSON.stringify(inserted.json));
    assert.equal(inserted.json.status,'unprocessed');assert.equal(inserted.json.is_project,false);assert.equal(inserted.json.payload.owner_assessment.scoreKnown,100);
    assert.ok(!JSON.stringify(inserted.json).includes(CANARY));
    assert.equal((await api(post,{token:radar,body:good})).json.submission_status,'duplicate_no_overwrite');
    const altered=structuredClone(good);altered.net_windows[0].net_count=1;assert.equal((await api(post,{token:radar,body:altered})).status,409);
    const ranked=await api(rank,{owner:true});assert.equal(ranked.status,200,JSON.stringify(ranked.json));assert.equal(ranked.json.items.length,1,JSON.stringify(ranked.json));assert.equal(ranked.json.unknown_count,1);
    const patch=await api(ownerPath,{owner:true,method:'PUT',body:{expectedRevision:1,...profile(500)}});assert.equal(patch.status,200);assert.equal(patch.json.revision,2);assert.notEqual(patch.json.digest,p.digest);
    assert.equal((await api(post,{token:radar,body:fixture(4,p.revision,p.digest)})).json.code,'STALE_OWNER_PROFILE');
    assert.equal((await api(post,{token:radar,body:fixture(4,patch.json.revision,patch.json.digest)})).status,400);
    assert.equal((await api(post,{token:radar,body:good})).json.submission_status,'duplicate_no_overwrite');
    const staleRank=await api(rank,{owner:true});assert.equal(staleRank.json.items.length,0);assert.equal(staleRank.json.unknown_count,2);
    const history=await api(ownerPath+'/history',{owner:true});assert.deepEqual(history.json.items.map(x=>x.revision),[2,1]);
    assert.equal(Number((await query('SELECT count(*) FROM radar_inbox')).rows[0].count),2);
    assert.equal(Number((await query('SELECT count(*) FROM quests')).rows[0].count),0);
  }finally{await new Promise(r=>server.close(r));await db.close();}
});
