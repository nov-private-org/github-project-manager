'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const ai=require('../core-api/market-quadrant-ai'),owner=require('../core-api/market-quadrant');
const {authorize}=require('../core-api/access');
const full={type:'token',id:'synthetic-radar-token',name:'synthetic',scopes:['quest:read','quest:write','inspiration:read','radar:read','radar:write']};
const ordinary={...full,scopes:['quest:read','quest:write']};
const radar={...full,scopes:['radar:read','radar:write']};
const body=(row,more={})=>({kind:row.kind,id:row.id,input_version:row.input_version,expectedRevision:row.revision||0,status:'estimated',saturation:50,saturation_low:25,saturation_high:75,annual:118800,annual_low:59400,annual_high:237600,basis:'合成条件；未知先验，非实际付款',sources:[],confidence:'low',formula:'99元 × 每月100人 × 12 = 118800元/年',dimensions:{direct_competitors:19,leader_coverage:12.5,substitutes:6,acquisition_crowding:12.5},missing_dimensions:['leader_coverage','acquisition_crowding'],...more});
test('AI validation: sum, unknown range, conditional annual, exact schema, provenance, permissions',()=>{
 const a=body({kind:'quest',id:'q',input_version:'a'.repeat(32)});
 assert.equal(ai.validate(a).saturation,50);
 assert.deepEqual(ai.validate(a).sources,['record:quest:q']);
 for(const p of [{saturation:80},{saturation_low:0},{annual_high:1000},{formula:''},{confidence:'medium'},{confidence:'high'},{sources:['https://user:pass@example.org']},{sources:['record:quest:other']},{status:'assessed'},{actor:'owner'}])assert.throws(()=>ai.validate({...a,...p}),e=>e.status===400);
 assert.equal(authorize({...full,scopes:['quest:read']},'POST','/api/v2/market-quadrant/estimate').status,403);
 assert.throws(()=>ai.scope(radar,'module','daily'),e=>e.status===403);
 assert.throws(()=>ai.scope(ordinary,'module','radar'),e=>e.status===403);
});

test('actual SQL: new source immediately queued, estimates durable, semantic version, idempotent/revision, scoped separation, human precedence',{skip:!process.env.GPM_RADAR_TEST_PGLITE},async()=>{
 const {PGlite}=require(process.env.GPM_RADAR_TEST_PGLITE),db=new PGlite();
 const pool={query:async(s,p)=>!p&&s.includes('CREATE TABLE IF NOT EXISTS api_tokens')?(await db.exec(s),{rows:[],rowCount:0}):db.query(s,p)};
 const core=require('../core-api/http').createCoreApi({pool,enableTimers:false,inboxDbPath:'/tmp/nonexistent-ai-quadrant.sqlite',logger:{warn(){}}});
 await core.ensureReady();
 try{
 const q=(await ai.queue(pool,ordinary,{kind:'quest'}));assert.equal(q.pending,0);
 await pool.query("INSERT INTO idea_modules(id,title,summary) VALUES('m','synthetic module','business concept')");
 await pool.query("INSERT INTO idea_modules(id,title,summary,radar_case_id) VALUES('r','synthetic radar','business idea','case1')");
 await pool.query("INSERT INTO research_cases(id,origin_url,payload) VALUES('case1','https://example.org/case1','{}')");
 await pool.query("INSERT INTO inspirations(id,external_key,module_id) VALUES('i1','test-ref-1','r')");
 await pool.query("INSERT INTO radar_inbox(case_id,idempotency_key,submitted_by,module_id,inspiration_id,origin_url,seller,listing_key,variant,payload) VALUES('case1','request1',$1,'r','i1','https://example.org/case1','sample','sku','v','{}')",[radar.id]);
 await pool.query("INSERT INTO quests(id,title,instruction,acceptance,quest_type,project,deliverable_type,deliverable_desc,module_id) VALUES('q','synthetic quest','instruction','acceptance','main','example','doc','deliverable','m')");
 let d=await ai.queue(pool,ordinary,{kind:'module',source:'daily'});assert.deepEqual(d.items.map(i=>i.id),['m']);
 let r=await ai.queue(pool,radar,{kind:'module',source:'radar'});assert.deepEqual(r.items.map(i=>i.id),['r']);
 let qs=await ai.queue(pool,ordinary,{kind:'quest'});assert.equal(qs.pending,1);
 const a=body(qs.items[0]);await assert.rejects(ai.submit(pool,radar,a),{status:403});
 await assert.rejects(ai.submit(pool,ordinary,body(r.items[0])),{status:404});
 const x=await ai.submit(pool,ordinary,a);assert.equal(x.revision,1);assert.equal((await ai.submit(pool,ordinary,a)).replayed,true);
 assert.equal((await ai.queue(pool,ordinary,{kind:'quest'})).pending,0);
 assert.equal((await owner.list(pool)).estimates[0].annual,118800);
 await pool.query("UPDATE quests SET status='available',updated_at=now(),priority=7 WHERE id='q'");
 assert.equal((await ai.queue(pool,ordinary,{kind:'quest'})).pending,0);
 await pool.query("UPDATE quests SET instruction='new business scope' WHERE id='q'");
 assert.equal((await owner.list(pool)).estimates.length,0);
 let updated=(await ai.queue(pool,ordinary,{kind:'quest'})).items[0];assert.equal(updated.revision,1);assert.notEqual(updated.input_version,a.input_version);
 await assert.rejects(ai.submit(pool,ordinary,a),{status:409});
 const rev=await ai.submit(pool,ordinary,body(updated));assert.equal(rev.revision,2);
 const races=await Promise.allSettled([ai.submit(pool,ordinary,body({...updated,revision:2},{annual:130000})),ai.submit(pool,ordinary,body({...updated,revision:2},{annual:140000}))]);assert.equal(races.filter(x=>x.status==='fulfilled').length,1);
 await owner.save(pool,{assessment:{kind:'quest',id:'q',status:'assessed',saturation:30,annual:120000,sources:['https://example.org/proof'],confidence:'low',basis:'审查合成示例',expectedRevision:0}});
 assert.equal((await owner.list(pool)).estimates.length,0);
 assert.equal((await ai.queue(pool,ordinary,{kind:'quest'})).pending,0);
 await assert.rejects(ai.submit(pool,ordinary,body(updated)),{status:409});
 } finally {await db.close();}
});

test('AI not-applicable: explicit no coordinate; false owner or invalid formula rejected',()=>{
 const r={kind:'module',id:'m',input_version:'b'.repeat(32),revision:0};
 const off={status:'not_applicable',saturation:null,saturation_low:null,saturation_high:null,annual:null,annual_low:null,annual_high:null,formula:'',dimensions:null,missing_dimensions:[],basis:'纯内部事项'};
 assert.equal(ai.validate(body(r,off)).status,'not_applicable');
 assert.throws(()=>ai.validate(body(r,{...off,annual:0})),{status:400});
});

test('real HTTP: radar queue and write honor original submitting token, even mixed scope; owner sees all',{skip:!process.env.GPM_RADAR_TEST_PGLITE},async()=>{
 const {PGlite}=require(process.env.GPM_RADAR_TEST_PGLITE),db=new PGlite();
 const pool={query:async(s,p)=>!p&&s.includes('CREATE TABLE IF NOT EXISTS api_tokens')?(await db.exec(s),{rows:[],rowCount:0}):db.query(s,p)};
 const core=require('../core-api/http').createCoreApi({pool,enableTimers:false,inboxDbPath:'/tmp/nonexistent-ai-radar-scope.sqlite',logger:{warn(){}}});
 await core.ensureReady();
 const tk1=await core.service.createToken({name:'synthetic one',scopes:['radar:read','radar:write']});
 const tk2=await core.service.createToken({name:'synthetic two mixed',scopes:['radar:read','radar:write','quest:read','quest:write','inspiration:read']});
 for(const [suffix,tokenId] of [['a',tk1.token_record.id],['b',tk2.token_record.id],['o','owner']]){
  await pool.query("INSERT INTO idea_modules(id,title,summary,radar_case_id) VALUES($1,'synthetic module','example',$2)",['m'+suffix,'c'+suffix]);
  await pool.query("INSERT INTO research_cases(id,origin_url,payload) VALUES($1,$2,'{}')",['c'+suffix,'https://example.org/'+suffix]);
  await pool.query("INSERT INTO inspirations(id,external_key,module_id) VALUES($1,$2,$3)",['i'+suffix,'ref'+suffix,'m'+suffix]);
  await pool.query("INSERT INTO radar_inbox(case_id,idempotency_key,submitted_by,module_id,inspiration_id,origin_url,seller,listing_key,variant,payload) VALUES($1,$2,$3,$4,$5,$6,'synthetic seller',$7,'v','{}')",['c'+suffix,'req'+suffix,tokenId,'m'+suffix,'i'+suffix,'https://example.org/'+suffix,'sku'+suffix]);
 }
 const server=require('node:http').createServer((req,res)=>core.handle(req,res,new URL(req.url,'http://localhost'),{ownerSession:!req.headers.authorization,trustedBoard:true,actor:'test'}));
 await new Promise(r=>server.listen(0,'127.0.0.1',r));
 const base='http://127.0.0.1:'+server.address().port,q='/api/v2/market-quadrant/queue?kind=module&source=radar',p='/api/v2/market-quadrant/estimate';
 const request=async(route,tk,b)=>{const r=await fetch(base+route,{method:b?'POST':'GET',headers:{...(tk?{authorization:'Bearer '+tk.token}:{'x-repo-board':'1'}),...(b?{'content-type':'application/json'}:{})},body:b?JSON.stringify(b):undefined});return {status:r.status,json:await r.json()};};
 try{
  const a=await request(q,tk1),b=await request(q,tk2),o=await request(q,null);
  assert.equal(a.status,200);assert.deepEqual(a.json.items.map(x=>x.id),['ma']);assert.equal(a.json.pending,1);
  assert.equal(b.status,200);assert.deepEqual(b.json.items.map(x=>x.id),['mb']);
  assert.equal(o.json.pending,3);assert.equal(o.json.items.length,3);
  assert.equal((await request(q+'&id=mb',tk1)).json.pending,0);
  assert.equal((await request(p,tk2,body(a.json.items[0]))).status,404);
  assert.equal((await request(p,tk1,body(b.json.items[0]))).status,404);
  assert.equal((await request('/api/v2/market-quadrant/queue?kind=module&source=daily',tk2)).json.pending,0);
  assert.equal((await request(p,tk1,body(a.json.items[0]))).status,200);
  assert.equal((await request(p,null,body(o.json.items.find(x=>x.id==='mo')))).status,200);
  assert.equal((await request(q,tk1)).json.pending,0);
 }finally{await new Promise(r=>server.close(r));await db.close();}
});
