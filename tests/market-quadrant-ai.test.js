'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const ai=require('../core-api/market-quadrant-ai'),owner=require('../core-api/market-quadrant');
const {authorize}=require('../core-api/access');
const full={type:'token',name:'synthetic',scopes:['quest:read','quest:write','inspiration:read','radar:read','radar:write']};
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
