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
  const {collectCandidates}=require('../core-api/ai-organize');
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
    const old=await token(['quest:write','inspiration:read']),radar=await token(['radar:read','radar:write']),reader=await token(['radar:read']),otherRadar=await token(['radar:read','radar:write']);
    const post='/api/v2/radar/inbox',get=post+'/synthetic-radar',f=fixture();
    const allScopes=['inspiration:read','quest:read','quest:write','quest:execute','radar:read','radar:write'];
    const issued=await api('/api/v2/tokens',{owner:true,body:{name:'mixed',scopes:[...allScopes,'radar:write']}});
    assert.equal(issued.status,200);assert.deepEqual(issued.json.token_record.scopes,allScopes);
    const mixed=issued.json.token, writeMixed=await token(['radar:write','inspiration:read']), readExec=await token(['radar:read','quest:execute']);
    assert.equal((await api('/api/v2/tokens',{owner:true,body:{name:'bad',scopes:['radar:read','owner']}})).status,400);
    assert.equal((await api('/api/v2/tokens',{token:mixed,body:{name:'fake owner',scopes:allScopes}})).status,403);
    assert.equal((await api('/api/v2/taxonomy',{token:radar})).status,403);
    assert.equal((await api('/api/v2/taxonomy',{token:old})).status,200);
    assert.equal((await api('/api/v2/taxonomy',{token:mixed})).status,200);
    assert.equal((await api('/api/v2/stats',{token:writeMixed})).status,200);
    assert.equal((await api('/api/v2/radar/plan',{token:writeMixed})).status,403);
    const readonlyPlan=await api('/api/v2/radar/plan',{token:readExec});
    assert.equal(readonlyPlan.status,200);assert.ok(!readonlyPlan.json.prompt.includes('POST /api/v2/radar/inbox'));
    assert.equal((await api(post,{token:readExec,body:f})).status,403);
    assert.equal((await api('/api/v2/quests',{token:readExec})).status,403);
    assert.equal((await api('/api/v2/triage',{token:writeMixed,body:{module_id:'bad',action:'dismiss'}})).status,403);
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
    assert.equal(detail.json.quests.length,0);assert.equal(detail.json.radar_gate.eligible,true);
    // Legacy endpoints must not expose pending candidates, including through member ID and research side routes.
    const member=detail.json.members[0].id;
    assert.equal((await api('/api/v2/modules',{token:old})).json.items.length,1);
    assert.equal((await api('/api/v2/modules?source=radar',{token:old})).json.items.length,0);
    assert.equal((await api('/api/v2/modules/'+mid,{token:old})).status,404);
    assert.equal((await api('/api/v2/inspirations/unprocessed?module_id='+mid,{token:old})).json.items.length,0);
    assert.equal((await api('/api/v2/inspirations/'+member,{token:old})).status,404);
    assert.equal((await api('/api/v2/research/cases',{token:old})).json.items.length,0);
    assert.equal((await api('/api/v2/research/cases/'+f.case.id+'/observations',{token:old})).status,404);
    assert.equal((await api('/api/v2/research/cases',{token:old,body:f.case})).status,409);
    assert.equal((await api('/api/v2/modules/classify',{token:old,body:{action:'set',ids:[dailyBefore[0].id,mid],direction:'待定',category:'未分类'}})).status,403);
    assert.equal((await api('/api/v2/modules/classify',{token:old,body:{action:'auto',ids:[dailyBefore[0].id,mid]}})).status,403);
    assert.equal((await api('/api/v2/modules/group',{token:old,body:{action:'merge',module_ids:[mid,'nonexistent']}})).status,409);
    assert.equal((await api(get,{token:old})).status,403);
    assert.equal((await api(get,{token:reader})).status,404);
    assert.equal((await api(post,{token:otherRadar,body:f})).status,409);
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
    assert.equal((await api('/api/v2/modules/group',{token:old,body:{action:'merge',module_ids:[dailyBefore[0].id,mid]}})).status,409);
    assert.equal((await api('/api/v2/modules/group',{token:old,body:{action:'split',module_id:mid,inspiration_ids:[detail.json.members[0].id]}})).status,409);
    assert.equal((await api('/api/v2/modules/group',{token:old,body:{action:'move',target_module_id:dailyBefore[0].id,inspiration_ids:[detail.json.members[0].id]}})).status,409);
    const candidates=await collectCandidates(pool);assert.equal(candidates.rows.length,1);assert.equal(candidates.rows[0].id,'daily');assert.ok(!candidates.eligible.includes(mid));
    await api('/api/v2/modules/recluster',{owner:true,body:{include_manual:true,include_processed:true}});
    const radarOnly=(await api('/api/v2/modules?source=radar',{owner:true})).json.items;
    assert.equal(radarOnly.length,1);assert.equal(radarOnly[0].id,mid);
    const dailyAfter=(await api('/api/v2/modules?source=daily',{owner:true})).json.items;
    assert.equal(dailyAfter.length,1);assert.equal(dailyAfter[0].member_count,1);
    // Owner sees stale market proof, but cannot promote it to a project.
    const stale=structuredClone(f.case);stale.use='explain';stale.market.ai_risk='unknown';
    assert.equal((await api('/api/v2/research/cases',{owner:true,body:stale})).status,200);
    assert.equal((await api(get,{token:radar})).json.current_gate.eligible,false);
    assert.equal((await api('/api/v2/modules/group',{owner:true,body:{action:'project_kind',module_id:mid,is_project:true}})).status,409);
    assert.equal((await api('/api/v2/modules/status',{owner:true,body:{module_id:mid,status:'dismissed'}})).status,200);
    const retry=await api(post,{token:radar,body:{case_id:f.case.id,idempotency_key:'retry:2'}});
    assert.equal(retry.status,200);assert.equal(retry.json.status,'dismissed');
    assert.equal(Number((await query('SELECT count(*) FROM quests')).rows[0].count),0);
    assert.equal(Number((await query('SELECT count(*) FROM radar_inbox')).rows[0].count),1);
    // Independent stored case as second positive. Same case ID on latest non-pilot is rejected.
    const stored=fixture();stored.case.id='synthetic-existing';
    stored.case.sources[0].url='https://www.douyin.com/video/456';
    stored.case.sources[1].url='https://item.taobao.com/item.htm?id=67890';
    stored.case.market.listing_proof=JSON.parse(JSON.stringify(stored.case.market.listing_proof).replaceAll('12345','67890'));
    stored.case.claims=JSON.parse(JSON.stringify(stored.case.claims).replaceAll('12345','67890'));
    const imported=await api('/api/v2/research/cases',{token:old,body:stored.case});assert.equal(imported.status,200);
    const decline=structuredClone(stored.case);decline.use='explain';decline.market.ai_risk='unknown';
    const changed=await api('/api/v2/research/cases',{token:old,body:decline});assert.equal(changed.status,200);
    const body={case_id:stored.case.id,idempotency_key:'stored-case:1',blue_ocean:stored.blue_ocean};
    assert.equal((await api(post,{token:radar,body})).status,400);
    // Fresh independent case_id, without an overwritten case history.
    const fresh=JSON.parse(JSON.stringify(stored.case).replaceAll('synthetic-existing','synthetic-fresh').replaceAll('67890','98765').replaceAll('video/456','video/789'));
    assert.equal((await api('/api/v2/research/cases',{token:old,body:fresh})).status,200);
    const added=await api(post,{token:mixed,body:{...body,case_id:fresh.id,idempotency_key:'fresh:1'}});
    assert.equal(added.status,200,JSON.stringify(added.json));assert.equal(added.json.submission_status,'inserted');
    assert.equal((await api(post+'/'+fresh.id,{token:mixed})).status,200);
    assert.equal((await api(post+'/'+fresh.id,{token:radar})).status,404);
    assert.equal((await api('/api/v2/modules/'+added.json.module_id,{token:mixed})).status,404);
    assert.equal((await api('/api/v2/modules?source=radar',{token:mixed})).json.items.length,0);
    assert.equal((await api('/api/v2/modules',{token:mixed})).json.items.length,1);
    const mixedStats=(await api('/api/v2/stats',{token:mixed})).json;
    assert.equal(mixedStats.raw.total,1);assert.equal(mixedStats.modules.total,1);assert.ok(!mixedStats.radar);
    assert.equal((await api('/api/v2/modules/group',{token:mixed,body:{action:'project_kind',module_id:added.json.module_id,is_project:true,owner:true}})).status,403);
    assert.equal((await api('/api/v2/modules/status',{token:mixed,body:{module_id:added.json.module_id,status:'processed'}})).status,403);
    assert.equal((await api('/api/v2/triage',{token:mixed,body:{module_id:added.json.module_id,action:'dismiss'}})).status,403);
    assert.equal((await api('/api/v2/modules/classify',{token:mixed,body:{action:'auto',ids:[added.json.module_id]}})).status,403);
    assert.equal((await api('/api/v2/modules/'+added.json.module_id,{token:old})).status,404);
    assert.equal(Number((await query('SELECT count(*) FROM quests')).rows[0].count),0);
    assert.equal((await api('/api/v2/modules/group',{owner:true,body:{action:'project_kind',module_id:added.json.module_id,is_project:true}})).status,200);
    assert.equal((await api('/api/v2/modules/status',{owner:true,body:{module_id:added.json.module_id,status:'processed'}})).status,200);
    assert.equal((await api('/api/v2/modules/'+added.json.module_id,{token:old})).status,200);
    const draft={module_id:added.json.module_id,action:'create_quests',quests:[{quest_type:'side',title:'合成任务',project:'合成项目',instruction:'合成测试',acceptance:'合成验收',deliverable_type:'doc',deliverable_desc:'合成输出'}]};
    assert.equal((await api('/api/v2/triage',{token:mixed,body:draft})).status,200);
    assert.equal(Number((await query("SELECT count(*) FROM quests WHERE status='pending_approval'")).rows[0].count),1);
    assert.equal((await api('/api/v2/quests/approve',{token:mixed,body:{ids:[]}})).status,403);
    const q=(await query('SELECT id FROM quests')).rows[0];
    assert.equal((await api('/api/v2/quests/claim',{token:mixed,body:{quest_id:q.id}})).status,409);
    const newWrite=JSON.parse(JSON.stringify(fresh).replaceAll('synthetic-fresh','synthetic-writeonly').replaceAll('98765','56789').replaceAll('video/789','video/78901'));
    assert.equal((await api('/api/v2/research/cases',{token:old,body:newWrite})).status,200);
    const receipt=await api(post,{token:writeMixed,body:{...body,case_id:newWrite.id,idempotency_key:'writeonly:1'}});
    assert.equal(receipt.status,200);assert.ok(!receipt.json.payload&&!receipt.json.current_gate);
    const replay=await api(post,{token:writeMixed,body:{case_id:newWrite.id,idempotency_key:'writeonly:2'}});
    assert.equal(replay.status,200);assert.equal(replay.json.submission_status,'duplicate_no_overwrite');assert.ok(!replay.json.payload);
    assert.equal((await api(post+'/'+newWrite.id,{token:writeMixed})).status,403);
    assert.equal((await api('/api/v2/modules/'+receipt.json.module_id,{token:writeMixed})).status,404);
    assert.equal((await api('/api/v2/research/cases',{token:writeMixed})).status,200);
    assert.equal(Number((await query('SELECT count(*) FROM quests')).rows[0].count),1);
  } finally {await new Promise(r=>server.close(r));await db.close()}
});

function shiftDates(v, days) {
  const shift = d => new Date(Date.parse(d) + days * 86400000).toISOString().slice(0, 10);
  if (typeof v === 'string') {
    if (/^\d{4}-\d{2}-\d{2}$/.test(v)) return shift(v);
    if (/^\d{4}-\d{2}-\d{2}\/\d{4}-\d{2}-\d{2}$/.test(v)) return v.split('/').map(shift).join('/');
    return v;
  }
  if (Array.isArray(v)) return v.map(x => shiftDates(x, days));
  if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, shiftDates(x, days)]));
  return v;
}

test('隔离真实SQL/HTTP：伪造eligible/过期阻断/AI整理隔离', {skip: !process.env.GPM_RADAR_TEST_PGLITE}, async()=>{
  const {PGlite}=require(process.env.GPM_RADAR_TEST_PGLITE);
  const {createCoreApi}=require('../core-api/http');
  const aiOrganize=require('../core-api/ai-organize');
  const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
  const db=new PGlite();
  const query=async(s,p)=>{if(!p&&s.includes('CREATE TABLE IF NOT EXISTS api_tokens')){await db.exec(s);return {rows:[],rowCount:0}}const r=await db.query(s,p);return {...r,rowCount:r.affectedRows??r.rows.length}};
  const pool={query,connect:async()=>({query,release(){}})};
  const core=createCoreApi({pool,enableTimers:false,inboxDbPath:'/tmp/nonexistent-synthetic-radar2.sqlite',logger:{warn:console.error}});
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
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'gpm-radar-extra-'));
  const oldHome=process.env.HOME;
  try{
    const radar=(await api('/api/v2/tokens',{owner:true,body:{name:'synthetic-radar-2',scopes:['radar:read','radar:write']}})).json.token;
    const post='/api/v2/radar/inbox';
    // 1) Forged eligible/checks: client claims eligible but has no comparable sales windows -> rejected by server recomputation.
    const forged=fixture();
    forged.case.id='synthetic-forged'; forged.case.sources[0].url='https://www.douyin.com/video/777';
    forged.case.sources[1].url='https://item.taobao.com/item.htm?id=77777';
    forged.case.market.listing_proof={...forged.case.market.listing_proof,listing_key:'77777'};
    forged.case.market.sales_windows=[];
    forged.case.claims=[];
    forged.case.market.eligible=true;
    forged.case.market.checks={recent_on_sale:true,comparable_sales:true,high_sales:true,stable_sales:true,low_ai_risk:true};
    assert.equal((await api(post,{token:radar,body:forged})).status,400);
    // 2) Valid submit, then the latest stored observation becomes old/expired -> gate blocks review/project/draft.
    const ok=fixture(); ok.case.id='synthetic-expiring'; ok.case.sources[0].url='https://www.douyin.com/video/888';
    ok.case.sources[1].url='https://item.taobao.com/item.htm?id=88888';
    ok.case.market.listing_proof=JSON.parse(JSON.stringify(ok.case.market.listing_proof).replaceAll('12345','88888'));
    ok.case.claims=JSON.parse(JSON.stringify(ok.case.claims).replaceAll('12345','88888'));
    ok.idempotency_key='synthetic-expiring:1';
    const submitted=await api(post,{token:radar,body:ok});
    assert.equal(submitted.status,200,JSON.stringify(submitted.json));
    assert.equal((await api('/api/v2/modules/group',{owner:true,body:{action:'project_kind',module_id:submitted.json.module_id,is_project:true}})).status,200);
    const expired=shiftDates(ok.case,-60);
    await query('UPDATE research_cases SET payload=$2::jsonb WHERE id=$1',[ok.case.id,JSON.stringify(expired)]);
    const gate=await api('/api/v2/radar/inbox/'+ok.case.id,{token:radar});
    assert.equal(gate.status,200); assert.equal(gate.json.current_gate.eligible,false);
    const detail=await api('/api/v2/modules/'+submitted.json.module_id,{owner:true});
    assert.equal(detail.json.radar_gate.eligible,false);
    assert.equal((await api('/api/v2/modules/group',{owner:true,body:{action:'project_kind',module_id:submitted.json.module_id,is_project:true}})).status,409);
    assert.equal((await api('/api/v2/modules/status',{owner:true,body:{module_id:submitted.json.module_id,status:'processed'}})).status,409);
    // 3) Normal AI organize must leave radar candidate/module untouched and only regroup daily items.
    await query("INSERT INTO inspirations(id,external_key,title,summary,detail,tags,kind,source_created_at) VALUES('d1','d1','日常灵感甲','甲','甲',ARRAY['飞书收件'],'text',now()),('d2','d2','日常灵感乙','乙','乙',ARRAY['飞书收件'],'text',now())");
    process.env.HOME=root;
    const aiRes=await aiOrganize.organize({
      pool,
      chatWithFallback:async()=>({text:JSON.stringify({groups:[{title:'日常合成组',summary:'两条日常素材归为一组',direction:'做产品',category:'未分类',is_project:true,keywords:['日常'],indexes:[0,1]}]}),provider:'fake',model:'fake'}),
      parseJsonLoose:JSON.parse, body:{}, logger:{warn(){},log(){}},
    });
    assert.equal(aiRes.ok,true);
    assert.equal(aiRes.modules_created,1);
    const radarMod=(await query('SELECT id,status,radar_case_id,clustered_by FROM idea_modules WHERE id=$1',[submitted.json.module_id])).rows[0];
    assert.equal(radarMod.radar_case_id,ok.case.id); assert.equal(radarMod.status,'unprocessed'); assert.equal(radarMod.clustered_by,'radar');
    const radarInsp=(await query('SELECT module_id,kind,triage_status FROM inspirations WHERE external_key=$1',['startup-radar:'+ok.case.id])).rows[0];
    assert.equal(radarInsp.module_id,submitted.json.module_id); assert.equal(radarInsp.kind,'radar'); assert.equal(radarInsp.triage_status,'unprocessed');
    const dailyModules=(await query("SELECT module_id,count(*)::int AS n FROM inspirations WHERE id IN ('d1','d2') GROUP BY module_id")).rows;
    assert.equal(dailyModules.length,1); assert.equal(Number(dailyModules[0].n),2); assert.notEqual(dailyModules[0].module_id,submitted.json.module_id);
    assert.equal(Number((await query('SELECT count(*) FROM quests')).rows[0].count),0);
  } finally {
    if(oldHome===undefined)delete process.env.HOME; else process.env.HOME=oldHome;
    fs.rmSync(root,{recursive:true,force:true});
    await new Promise(r=>server.close(r)); await db.close();
  }
});

test('待验证 explain 复用既有灵感模块，unknown SKU、幂等、隔离权限及人工处理', {skip: !process.env.GPM_RADAR_TEST_PGLITE}, async()=>{
  const {PGlite}=require(process.env.GPM_RADAR_TEST_PGLITE);
  const {createCoreApi}=require('../core-api/http');
  const cluster=require('../core-api/cluster');
  const {collectCandidates}=require('../core-api/ai-organize');
  const db=new PGlite();
  const query=async(s,p)=>{if(!p&&s.includes('CREATE TABLE IF NOT EXISTS api_tokens')){await db.exec(s);return {rows:[],rowCount:0}}const r=await db.query(s,p);return {...r,rowCount:r.affectedRows??r.rows.length}};
  // Serialize transactions as PostgreSQL's advisory lock does, on this single-connection harness.
  let tx=Promise.resolve();
  const pool={query,connect:async()=>{let release;const prior=tx;tx=new Promise(r=>{release=r});await prior;return {query,release}}};
  const core=createCoreApi({pool,enableTimers:false,inboxDbPath:'/tmp/nonexistent-observation.sqlite',logger:{warn:console.error}});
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
  const token=async(scopes)=>(await api('/api/v2/tokens',{owner:true,body:{name:'synthetic observation',scopes}})).json.token;
  const lead=(n)=>{
    const f=fixture();f.case.id='synthetic-observation-'+n;f.idempotency_key='observation:'+n;
    f.case.sources[0].url='https://www.douyin.com/video/'+n;f.case.use='explain';delete f.case.market;
    f.case.claims=[{subject:'尚未核实成交',metric:'unclear',value:null,currency:null,comparator:'unknown',period:'未知',source_level:'self_report',verified:'pending',source_id:'origin',note:'仅合成线索，不存在已核订单'}];
    f.observation={evidence_level:'L1',gaps:['连续两期净订单','同类基准与AI风险']};
    return f;
  };
  const p='/api/v2/radar/inbox', get=f=>p+'/'+f.case.id, owner=true;
  try{
    const mixed=await token(['inspiration:read','quest:read','quest:write','radar:read','radar:write']);
    const other=await token(['radar:read','radar:write']),writer=await token(['radar:write']),normal=await token(['inspiration:read','quest:read','quest:write']);
    await query("INSERT INTO inspirations(id,external_key,title,detail) VALUES('daily-ob','daily-ob','日常输入','保持独立')");
    await cluster.persistIncremental(pool);
    const statsBefore=(await api('/api/v2/stats',{token:normal})).json;
    const f=lead(7101);
    for(const modified of [
      {...f,observation:undefined},
      {...f,observation:{evidence_level:'L3',gaps:['未知']}},
      {...f,observation:{evidence_level:'L1',gaps:[]}},
      {...f,observation:{evidence_level:'L1',gaps:['  ']}},
      {...f,case:{...f.case,use:'pass'}},
      {...f,case:{...f.case,use:'pilot'}},
      {...f,observation:{evidence_level:'L0',gaps:['缺口'],auto_approve:true}},
      {...f,blue_ocean:{...f.blue_ocean,pain:{...f.blue_ocean.pain,source_ids:['not-a-source']}}}
    ]) assert.equal((await api(p,{token:mixed,body:modified})).status,400);
    assert.equal((await api(p,{token:normal,body:f})).status,403);
    const parallel=await Promise.all([api(p,{token:mixed,body:f}),api(p,{token:mixed,body:f})]);
    for(const r of parallel)assert.equal(r.status,200,JSON.stringify(r.json));
    assert.deepEqual(parallel.map(r=>r.json.submission_status).sort(),['duplicate_no_overwrite','inserted']);
    const a=parallel[0].json, mid=a.module_id;
    assert.equal(a.current_gate.eligible,false);assert.equal(a.current_gate.mode,'observation');
    assert.equal(a.current_gate.evidence_level,'L1');assert.deepEqual(a.current_gate.gaps,f.observation.gaps);
    assert.equal(a.status,'unprocessed');assert.equal(a.is_project,false);
    assert.equal(parallel[1].json.module_id,mid);
    assert.equal((await api(p,{token:mixed,body:{...f,case:{...f.case,market:null}}})).json.module_id,mid);
    assert.equal((await api(p,{token:mixed,body:{case_id:f.case.id,idempotency_key:'replay'}})).json.module_id,mid);
    assert.equal((await api(p,{token:mixed,body:{...f,observation:{...f.observation,gaps:['改写缺口']}}})).status,409);
    assert.equal((await api(p,{token:mixed,body:{...f,case:{...f.case,reason:'改写证据'}}})).status,409);
    assert.equal((await api(p,{token:mixed,body:{...lead(7102),idempotency_key:f.idempotency_key}})).status,409);
    assert.equal((await api(p,{token:mixed,body:{...f,idempotency_key:'same-origin',case:{...f.case,id:'another-case'}}})).status,409);
    const denied=await api(p,{token:other,body:f});assert.equal(denied.status,409);assert.ok(!denied.json.payload&&!denied.json.module_id);
    assert.equal((await api(get(f),{token:other})).status,404);
    assert.equal((await api(get(f),{token:mixed})).json.module_id,mid);
    const detail=(await api('/api/v2/modules/'+mid,{owner})).json, member=detail.members[0].id;
    assert.match(detail.module.title,/待验证 L1/);assert.match(detail.members[0].detail,/证据缺口/);
    assert.equal(detail.quests.length,0);
    const f2=lead(7102);f2.case.market=null;f2.observation.evidence_level='L2';
    const b=await api(p,{token:writer,body:f2});assert.equal(b.status,200,JSON.stringify(b.json));assert.ok(!b.json.payload&&!b.json.current_gate);
    assert.notEqual(b.json.module_id,mid);
    assert.equal((await api(get(f2),{token:writer})).status,403);assert.equal((await api(get(f2),{token:mixed})).status,404);
    assert.equal((await api(get(f2),{owner})).json.current_gate.evidence_level,'L2');
    const unknown=(await query('SELECT seller,listing_key,variant FROM radar_inbox ORDER BY case_id')).rows;
    assert.deepEqual(unknown,[{seller:null,listing_key:null,variant:null},{seller:null,listing_key:null,variant:null}]);
    assert.equal((await api('/api/v2/modules?source=radar',{owner})).json.items.length,2);
    assert.equal((await api('/api/v2/modules?source=radar',{token:mixed})).json.items.length,0);
    assert.equal((await api('/api/v2/modules/'+mid,{token:mixed})).status,404);
    assert.equal((await api('/api/v2/inspirations/'+member,{token:mixed})).status,404);
    assert.equal((await api('/api/v2/inspirations/unprocessed?module_id='+mid,{token:mixed})).json.items.length,0);
    assert.equal((await api('/api/v2/research/cases/'+f.case.id+'/observations',{token:mixed})).status,404);
    const statsAfter=(await api('/api/v2/stats',{token:normal})).json;
    assert.deepEqual(statsAfter.raw,statsBefore.raw);assert.deepEqual(statsAfter.modules,statsBefore.modules);assert.ok(!statsAfter.radar);
    const ownerStats=(await api('/api/v2/stats',{owner})).json;
    assert.equal(ownerStats.radar.total,2);assert.equal(ownerStats.radar.observation_submitted,2);assert.equal(ownerStats.radar.pilot_submitted,0);assert.equal(ownerStats.raw.total,1);
    assert.equal((await api('/api/v2/modules/group',{owner,body:{action:'project_kind',module_id:mid,is_project:true}})).status,409);
    assert.equal((await api('/api/v2/modules/group',{token:mixed,body:{action:'project_kind',module_id:mid,is_project:true}})).status,403);
    const draft={action:'create_quests',quests:[{quest_type:'side',title:'合成',project:'合成项目',instruction:'合成测试',acceptance:'合成验收',deliverable_type:'doc',deliverable_desc:'合成输出'}]};
    for(const target of [{module_id:mid},{inspiration_id:member}]){
      assert.equal((await api('/api/v2/triage',{owner,body:{...draft,...target}})).status,409);
      assert.equal((await api('/api/v2/triage',{token:mixed,body:{...draft,...target}})).status,403);
    }
    assert.equal((await api('/api/v2/modules/status',{token:mixed,body:{module_id:mid,status:'processed'}})).status,403);
    assert.equal((await api('/api/v2/modules/status',{owner,body:{module_id:mid,status:'processed'}})).status,200);
    const later=fixture().case;later.id=f.case.id;later.sources[0].url=f.case.sources[0].url;
    assert.equal((await api('/api/v2/research/cases',{owner,body:later})).status,200);
    assert.equal((await api(get(f),{token:mixed})).json.current_gate.mode,'observation');
    assert.equal((await api('/api/v2/modules/group',{owner,body:{action:'project_kind',module_id:mid,is_project:true}})).status,409);
    assert.equal((await api(p,{token:mixed,body:{...f,case:later,observation:undefined}})).status,409);
    assert.equal((await api('/api/v2/modules/status',{owner,body:{module_id:mid,status:'archived'}})).status,200);
    assert.equal((await api(p,{token:mixed,body:f})).json.status,'archived');
    assert.equal((await api('/api/v2/modules/status',{owner,body:{module_id:b.json.module_id,status:'dismissed'}})).status,200);
    assert.equal((await api(p,{token:writer,body:f2})).json.status,'dismissed');
    const candidates=await collectCandidates(pool);
    assert.ok(!candidates.eligible.includes(mid));assert.ok(!candidates.eligible.includes(b.json.module_id));
    await api('/api/v2/modules/recluster',{owner,body:{include_manual:true,include_processed:true}});
    assert.equal(Number((await query('SELECT count(*) FROM radar_inbox')).rows[0].count),2);
    assert.equal(Number((await query('SELECT count(*) FROM quests')).rows[0].count),0);
    // Original pilot path remains strict even after adding the observation tier.
    const good=fixture();good.case.id='synthetic-observation-pilot';good.case.sources[0].url='https://www.douyin.com/video/7103';
    assert.equal((await api(p,{token:mixed,body:{...good,observation:f.observation}})).status,400);
    const broken=structuredClone(good);broken.case.market.sales_windows.pop();
    assert.equal((await api(p,{token:mixed,body:broken})).status,400);
    assert.equal((await api(p,{token:mixed,body:good})).json.current_gate.eligible,true);
    assert.equal(Number((await query('SELECT count(*) FROM quests')).rows[0].count),0);
  }finally{await new Promise(r=>server.close(r));await db.close()}
});
