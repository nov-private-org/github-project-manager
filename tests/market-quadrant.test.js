'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const http=require('node:http');
const {assessmentInput,thresholdInput}=require('../core-api/market-quadrant');
const {authorize}=require('../core-api/access');
const baseAssessment={kind:'module',id:'m1',status:'assessed',saturation:25,annual:1200000,basis:'明确的假设与来源，非真实营业额',sources:['https://example.com/evidence'],confidence:'low',expectedRevision:0};
test('owner quadrant rejects fabricated/malformed values and unsafe links',()=>{
  assert.equal(assessmentInput(baseAssessment).annual,1200000);
  for(const patch of [{saturation:101},{annual:-1},{annual:Infinity},{annual:'100'},{basis:''},{sources:[]},{sources:['javascript:alert(1)']},{sources:['https://user:pass@example.com']},{status:'pending'},{status:'not_applicable'},{expectedRevision:-1},{extra:1}]){
    assert.throws(()=>assessmentInput({...baseAssessment,...patch}), e=>e.status===400,JSON.stringify(patch));
  }
  assert.equal(assessmentInput({...baseAssessment,status:'pending',saturation:null,sources:[]}).saturation,null);
  assert.equal(assessmentInput({...baseAssessment,status:'not_applicable',annual:null,saturation:null,sources:[]}).status,'not_applicable');
  assert.throws(()=>thresholdInput({saturation:100,annual:1,expectedRevision:0}),e=>e.status===400);
  assert.throws(()=>thresholdInput({saturation:50,annual:0,expectedRevision:0}),e=>e.status===400);
  assert.equal(thresholdInput({saturation:50,annual:600000,expectedRevision:0}).annual,600000);
  const token={type:'token',scopes:['quest:read','quest:write','radar:read','radar:write','inspiration:read']};
  assert.equal(authorize(token,'GET','/api/v2/owner/market-quadrant').status,403);
  assert.equal(authorize(token,'PUT','/api/v2/owner/market-quadrant').status,403);
});
test('real SQL/HTTP owner-only estimates, revision, persistence, non-destructive and cascade', {skip:!process.env.GPM_RADAR_TEST_PGLITE},async()=>{
  const {PGlite}=require(process.env.GPM_RADAR_TEST_PGLITE);const db=new PGlite();
  const query=async(s,p)=>{if(!p&&s.includes('CREATE TABLE IF NOT EXISTS api_tokens')){await db.exec(s);return{rows:[],rowCount:0};}
    const r=await db.query(s,p);return{...r,rowCount:r.affectedRows??r.rows.length};};
  const {createCoreApi}=require('../core-api/http');const core=createCoreApi({pool:{query,connect:async()=>({query,release(){}})},enableTimers:false,inboxDbPath:'/tmp/nonexistent-quadrant-test.sqlite',logger:{warn(){}}});
  await core.ensureReady();
  await query("INSERT INTO idea_modules(id,title,summary) VALUES('m1','test module','content unchanged')");
  await query("INSERT INTO quests(id,title,instruction,acceptance,quest_type,project,deliverable_type,deliverable_desc) VALUES('q1','test quest','unchanged instructions','acceptance','main','test','test','test')");
  const server=http.createServer((req,res)=>core.handle(req,res,new URL(req.url,'http://localhost'),{ownerSession:req.headers['x-test-owner']==='1',trustedBoard:req.headers['x-test-trusted']==='1',actor:'owner-test'}));
  await new Promise(r=>server.listen(0,'127.0.0.1',r));
  const host='http://127.0.0.1:'+server.address().port,path='/api/v2/owner/market-quadrant';
  const req=async({method='GET',body,owner=true,trust=true,token,header=true,path:p=path}={})=>{
    const headers={...(owner?{'x-test-owner':'1'}:{}),...(trust?{'x-test-trusted':'1'}:{}),...(header?{'x-repo-board':'1'}:{}),...(token?{authorization:'Bearer '+token}:{}),...(body?{'content-type':'application/json'}:{})};
    const r=await fetch(host+p,{method,headers,body:body?JSON.stringify(body):undefined});return {status:r.status,value:await r.json()};};
  try{
    assert.equal((await req({owner:false})).status,401);
    assert.equal((await req({trust:false})).status,403);
    assert.equal((await req({header:false})).status,403);
    const tk=await req({path:'/api/v2/tokens',method:'POST',body:{name:'mixed',scopes:['quest:read','quest:write','inspiration:read','radar:read','radar:write']}});
    assert.equal(tk.status,200);assert.equal((await req({token:tk.value.token})).status,403);
    const r0=await req();assert.equal(r0.status,200);assert.deepEqual(r0.value.thresholds,{saturation:50,annual:600000,revision:0});assert.deepEqual(r0.value.assessments,[]);assert.deepEqual(r0.value.estimates,[]);assert.equal(r0.value.estimation_summary.reduce((n,x)=>n+Number(x.pending),0),2);
    const a=await req({method:'PUT',body:{assessment:baseAssessment}});assert.equal(a.status,200);assert.equal(a.value.assessments[0].revision,1);
    assert.equal(a.value.assessments[0].currency,'CNY');assert.equal(a.value.assessments[0].period,'year');
    assert.equal((await req({method:'PUT',body:{assessment:baseAssessment}})).status,409);
    assert.equal((await req({method:'PUT',body:{assessment:{...baseAssessment,id:'missing'}}})).status,404);
    assert.equal((await req({method:'PUT',body:{assessment:{...baseAssessment,status:'pending'}}})).status,400);
    const edited=await req({method:'PUT',body:{assessment:{...baseAssessment,expectedRevision:1,saturation:40,annual:1300000}}});
    assert.equal(edited.status,200);assert.equal(edited.value.assessments[0].revision,2);assert.equal(edited.value.assessments[0].annual,1300000);
    const qr=await req({method:'PUT',body:{assessment:{...baseAssessment,kind:'quest',id:'q1',status:'not_applicable',saturation:null,annual:null,sources:[],basis:'非商业验证'}}});assert.equal(qr.status,200);
    assert.equal(qr.value.assessments.length,2);
    const th=await req({method:'PUT',body:{thresholds:{saturation:60,annual:1000000,expectedRevision:0}}});assert.equal(th.status,200);assert.equal(th.value.thresholds.revision,1);
    assert.equal((await req({method:'PUT',body:{thresholds:{saturation:60,annual:2000000,expectedRevision:0}}})).status,409);
    assert.deepEqual((await req()).value.thresholds,{saturation:60,annual:1000000,revision:1});
    assert.equal((await query("SELECT summary FROM idea_modules WHERE id='m1'")).rows[0].summary,'content unchanged');
    assert.equal((await query("SELECT instruction FROM quests WHERE id='q1'")).rows[0].instruction,'unchanged instructions');
    await query("DELETE FROM idea_modules WHERE id='m1'");assert.equal((await req()).value.assessments.length,1);
  }finally{await new Promise(r=>server.close(r));await db.close();}
});
