'use strict';
// Real isolated PostgreSQL/WASM + loopback HTTP. All data synthetic. No
// production tokens, profile, external websites, models, or real purchases.
const test=require('node:test');
const assert=require('node:assert/strict');
const http=require('node:http');
const {WEIGHTS,PLATFORMS}=require('../core-api/tech-intel-evidence');
const {TECH_VERSION,VERSION}=require('../core-api/agent-instructions');
const {authorize}=require('../core-api/access');
const CANARY='SYNTHETIC_TECH_PRIVATE_OWNER_CANARY';
const date=()=>new Date().toISOString().slice(0,10);

function reportFixture(profile){
  const url='https://github.com/synthetic-fixture/tech-http';
  const source={id:'origin',url,kind:'official',access:'readable',observed_at:date(),
    locator:'Synthetic release table',label:'Synthetic evidence: platform compatibility and runtime',
    excerpt:'Synthetic fixture Windows macOS Linux iOS Android HarmonyOS NEXT Web 微信小程序, release v1.2.3, 123 recent commits'};
  const refs=['origin'];
  return {title:'Synthetic technical HTTP fixture',category:'fullstack',source_url:url,author:'Synthetic organization',
    published_at:date(),first_public_at:date(),project_url:url,github_url:url,version:'v1.2.3',license:'MIT',
    technology_stack:['Synthetic language'],use_cases:['Synthetic isolated application'],
    basic_evidence:Object.fromEntries(['author','published_at','first_public_at','version','license','technology_stack','project_url','github_url','use_cases'].map(k=>[k,refs])),
    architecture_summary:{text:'Synthetic runtime design',source_ids:refs},
    platform_support:Object.fromEntries(PLATFORMS.map(k=>[k,{status:'official',source_ids:refs,note:'Synthetic fixture platform'}])),
    benchmark_evidence:[{metric:'startup latency',value:12,unit:'ms',device:'Synthetic test device',conditions:'Synthetic isolated test',source_ids:refs,kind:'official'}],
    ecosystem_status:{text:'Synthetic release activity',source_ids:refs,metrics:[{name:'recent commits',value:123,observed_at:date(),source_ids:refs}]},
    competitors:[{name:'Synthetic competitor one',comparison:'Synthetic architecture comparison',source_ids:refs},{name:'Synthetic competitor two',comparison:'Synthetic platform comparison',source_ids:refs}],
    sources:[source],source_edges:[{from:'Synthetic author',to:'Synthetic project',relation:'author',source_ids:refs}],
    score_dimensions:Object.fromEntries(Object.entries(WEIGHTS).map(([k,w])=>[k,{value:w,reason:'Synthetic cited assessment',source_ids:refs}])),
    risk_level:'low',risk_reasons:['Synthetic risks'],risk_source_ids:refs,
    owner_relevance:{text:'Synthetic project fit',source_ids:refs},related_projects:['GPM'],
    share_draft:Object.fromEntries([...['title','why','problem','principle','comparison','team_value','use_cases','risks','owner_thoughts'].map(k=>[k,'Synthetic share '+k]),['source_ids',refs]]),
    verification_task:{project:'GPM',instruction:'本地隔离运行合成样例并记录结果',deliverable_type:'report',deliverable_desc:'Synthetic test report',acceptance:'保留实际测试环境和输出',source_ids:refs},
    verification_result:null,profile_revision:profile.revision,profile_digest:profile.digest,idempotency_key:'synthetic-tech-http-report-1'};
}

test('technology scopes are separate, literal routes are not mistaken for IDs',()=>{
  const tech='/api/v2/tech-intelligence';
  for(const suffix of ['/plan','/runs','/sources','/x','/x/history','']){
    assert.equal(authorize({type:'token',scopes:['radar:read','radar:write']},'GET',tech+suffix).status,403);
    assert.equal(authorize({type:'token',scopes:['inspiration:read']},'GET',tech+suffix).ok,true);
  }
  for(const suffix of ['','/runs','/runs/x/seat']){
    assert.equal(authorize({type:'token',scopes:['quest:write']},'POST',tech+suffix).status,403);
    assert.equal(authorize({type:'token',scopes:['inspiration:read']},'POST',tech+suffix).status,403);
    assert.equal(authorize({type:'token',scopes:['inspiration:read','quest:write']},'POST',tech+suffix).ok,true);
  }
  assert.equal(authorize({type:'token',scopes:['inspiration:read','quest:write']},'POST',tech+'/plan').status,405);
});

test('technology HTTP: scoped read/write, shared private-safe profile, real submit/dedupe/history, ordinary pipeline isolation, human review, run receipt',
  {skip:!process.env.GPM_RADAR_TEST_PGLITE},async()=>{
  const {PGlite}=require(process.env.GPM_RADAR_TEST_PGLITE);
  const {createCoreApi}=require('../core-api/http');
  const {putProfile}=require('../core-api/owner-profile');
  const db=new PGlite();
  const query=async(s,p)=>{
    if(!p&&s.includes('CREATE TABLE IF NOT EXISTS api_tokens')){await db.exec(s);return {rows:[],rowCount:0};}
    const r=await db.query(s,p);return {...r,rowCount:r.affectedRows??r.rows.length};
  };
  const pool={query,connect:async()=>({query,release(){}})};
  const core=createCoreApi({pool,enableTimers:false,inboxDbPath:'/tmp/nonexistent-technology-http-fixture.sqlite',logger:{warn(){}}});
  let server;
  try{
    await core.ensureReady();
    const profile=await putProfile(pool,{version:1,profile:{statements:[
      {id:'maxStartupCny',category:'synthetic',kind:'explicit',source:'Synthetic',statement:'Synthetic budget',asOf:null,confidence:1,value:1000},
      {id:'privateNarrative',category:'synthetic',kind:'explicit',source:CANARY,statement:CANARY,asOf:null,confidence:1,value:CANARY},
    ]}},{expectedRevision:0,actor:'synthetic-owner'});
    await query("INSERT INTO idea_modules(id,title,summary,status,clustered_by) VALUES('daily-module','Synthetic daily','Daily fixture','unprocessed','auto')");
    await query("INSERT INTO inspirations(id,external_key,title,summary,detail,kind,module_id) VALUES('daily-raw','synthetic-daily','Synthetic raw','Daily fixture','Ordinary source','text','daily-module')");
    server=http.createServer((req,res)=>core.handle(req,res,new URL(req.url,'http://localhost'),{
      ownerSession:req.headers['x-synthetic-owner']==='1',trustedBoard:req.headers['x-synthetic-trusted']==='1',
    }));
    await new Promise(r=>server.listen(0,'127.0.0.1',r));
    const tokens={};
    for(const [name,scopes] of Object.entries({radar:['radar:read','radar:write'],read:['inspiration:read'],write:['quest:write'],
      combined:['inspiration:read','quest:write','quest:read','quest:execute'],quest:['quest:read','quest:execute']})){
      tokens[name]=(await core.service.createToken({name:'synthetic-'+name,scopes})).token;
    }
    async function call(method,p,role,body){
      const owner=role==='owner'||role==='untrusted-owner';
      const headers=owner?{'x-synthetic-owner':'1','x-synthetic-trusted':role==='owner'?'1':'0','x-repo-board':'1'}:
        role?{Authorization:'Bearer '+tokens[role]}:{};
      if(body!==undefined)headers['Content-Type']='application/json';
      const r=await fetch('http://127.0.0.1:'+server.address().port+p,{method,headers,...(body!==undefined?{body:JSON.stringify(body)}:{})});
      return {s:r.status,j:await r.json(),cache:r.headers.get('cache-control')};
    }
    const route='/api/v2/tech-intelligence';
    const manual='/api/v2/agent/instructions?workflow=technology';
    assert.equal((await call('GET',route+'/plan')).s,401);
    for(const role of ['radar','write','quest','untrusted-owner']){
      assert.equal((await call('GET',route+'/plan',role)).s,403);
      assert.equal((await call('GET',manual,role)).s,403);
    }
    const getPlan=await call('GET',route+'/plan','read');
    const getManual=await call('GET',manual,'read');
    for(const got of [getPlan,getManual]){
      assert.equal(got.s,200);assert.equal(got.j.version,TECH_VERSION);
      assert.equal(got.j.owner_profile.revision,profile.revision);assert.equal(got.j.owner_profile.digest,profile.digest);
      assert.equal(got.j.seat_roles.length,6);assert.ok(!JSON.stringify(got.j).includes(CANARY));assert.equal(got.cache,'no-store');
      assert.equal(got.j.can_write,false);
    }
    assert.deepEqual(getPlan.j.platform_keys,PLATFORMS);
    assert.deepEqual(getPlan.j.score.weights,WEIGHTS);
    assert.equal(getPlan.j.following_edges_verified,0);
    assert.equal(getPlan.j.schedule.activated,false);
    assert.equal(getManual.j.workflows.radar,false);
    assert.equal((await call('GET','/api/v2/agent/instructions?workflow=radar','radar')).j.version,VERSION);
    assert.equal((await call('GET','/api/v2/owner/profile','combined')).s,403);
    assert.equal((await call('GET',route+'/plan','combined')).j.can_write,true);
    const before=(await call('GET','/api/v2/stats','owner')).j;
    const body=reportFixture(profile);
    for(const role of ['radar','read','write','quest','untrusted-owner'])assert.equal((await call('POST',route,role,body)).s,403);
    assert.equal((await call('POST',route,'combined',{...body,profile_revision:profile.revision+1})).s,409);
    assert.equal((await call('POST',route,'combined',{...body,score:100})).s,400);
    const submitted=await call('POST',route,'combined',body);
    assert.equal(submitted.s,200,JSON.stringify(submitted.j));
    const id=submitted.j.project_id;
    assert.ok(id);
    const replay=await call('POST',route,'combined',body);
    assert.equal(replay.s,200);assert.equal(replay.j.project_id,id);
    const list=await call('GET',route,'read');assert.equal(list.s,200);assert.equal(list.j.items.length,1);
    const detail=await call('GET',route+'/'+id,'read');assert.equal(detail.s,200);assert.equal(detail.j.id,id);
    assert.equal((await call('GET',route+'/'+id+'/history','read')).j.items.length,1);
    assert.ok((await call('GET',route+'/sources','read')).j.items.length>0);
    const mid=detail.j.module_id;
    const raw=(await query('SELECT id FROM inspirations WHERE module_id=$1',[mid])).rows[0].id;
    const after=(await call('GET','/api/v2/stats','owner')).j;
    assert.deepEqual(after.raw,before.raw);assert.deepEqual(after.modules,before.modules);
    assert.equal(after.technology.total,1);assert.equal(after.technology.observations,1);
    assert.ok(after.technology.pending_approval>=1);assert.equal(after.technology.tasks,after.technology.pending_approval);
    assert.equal(after.quests.total-before.quests.total,after.technology.tasks);
    for(const role of ['owner','combined']){
      const mods=await call('GET','/api/v2/modules?source=all',role);
      assert.equal(mods.s,200);assert.ok(!mods.j.items.some(m=>m.id===mid));
      assert.equal((await call('GET','/api/v2/modules/'+mid,role)).s,404);
      assert.equal((await call('GET','/api/v2/inspirations/'+raw,role)).s,404);
      const raws=await call('GET','/api/v2/inspirations/unprocessed?triage_status=all&module_id='+mid,role);
      assert.equal(raws.s,200);assert.equal(raws.j.items.length,0);
      assert.equal((await call('POST','/api/v2/triage',role,{module_id:mid,action:'collect_only'})).s,403);
      assert.equal((await call('POST','/api/v2/triage',role,{inspiration_id:raw,action:'dismiss'})).s,403);
      assert.equal((await call('POST','/api/v2/modules/group',role,{action:'rename',module_id:mid,title:'Blocked rename'})).s,403);
      assert.equal((await call('POST','/api/v2/modules/group',role,{action:'move',target_module_id:'daily-module',inspiration_ids:[raw]})).s,403);
      assert.equal((await call('POST','/api/v2/modules/group',role,{action:'create',inspiration_ids:[raw]})).s,403);
      assert.equal((await call('POST','/api/v2/modules/group',role,{action:'project_kind',module_id:mid,is_project:true})).s,403);
      assert.equal((await call('POST','/api/v2/modules/classify',role,{action:'auto',ids:[mid]})).s,403);
    }
    assert.equal((await call('POST','/api/v2/modules/status','owner',{module_id:mid,status:'dismissed'})).s,403);
    // Even a malformed orphaned tech raw with unprocessed status is not a
    // daily distill/recluster input. No ordinary pipeline may absorb it.
    await query("INSERT INTO inspirations(id,external_key,title,summary,detail,kind) VALUES('tech-orphan','synthetic-tech-orphan','Synthetic orphan','Synthetic source','Not a daily item','technology')");
    const distill=await call('GET','/api/v2/modules/distill','combined');
    assert.equal(distill.s,200);assert.ok(!JSON.stringify(distill.j).includes('tech-orphan'));assert.ok(!JSON.stringify(distill.j).includes(mid));
    assert.equal((await call('POST','/api/v2/modules/recluster','owner',{include_processed:true,include_manual:true})).s,200);
    assert.equal((await query('SELECT module_id FROM inspirations WHERE id=$1',['tech-orphan'])).rows[0].module_id,null);
    const protectedRow=(await query('SELECT clustered_by,status FROM idea_modules WHERE id=$1',[mid])).rows[0];
    assert.deepEqual(protectedRow,{clustered_by:'technology',status:'processed'});
    const tasks=(await call('GET','/api/v2/quests?module_id='+mid,'quest')).j.quests;
    assert.equal(tasks.length,after.technology.tasks);
    assert.ok(tasks.every(q=>q.status==='pending_approval'&&q.require_human_review===true));
    assert.equal((await call('POST','/api/v2/quests/approve','combined',{ids:[tasks[0].id],decision:'approve'})).s,403);
    assert.notEqual((await call('POST','/api/v2/quests/claim','quest',{quest_id:tasks[0].id})).s,200);
    const create={idempotency_key:'synthetic-tech-run-http-1',profile_revision:profile.revision,profile_digest:profile.digest};
    for(const role of ['radar','read','write','quest'])assert.equal((await call('POST',route+'/runs',role,create)).s,403);
    const run=await call('POST',route+'/runs','combined',create);assert.equal(run.s,200,JSON.stringify(run.j));
    assert.equal(run.j.seats.length,6);assert.ok(run.j.seats.every(s=>s.state==='planned'));
    const seat=route+'/runs/'+run.j.id+'/seat';
    assert.equal((await call('POST',seat,'combined',{seat_id:'01',state:'reported',task_ref:'synthetic-task-ref',receipt:{summary:'Synthetic result',source_count:0,project_ids:[]}})).s,409);
    assert.equal((await call('POST',seat,'combined',{seat_id:'01',state:'dispatched',task_ref:'synthetic-task-ref'})).s,200);
    assert.equal((await call('POST',seat,'combined',{seat_id:'01',state:'reported',task_ref:'synthetic-task-ref',receipt:{summary:'Synthetic result',source_count:0,project_ids:[]}})).s,200);
    const runs=await call('GET',route+'/runs','read');assert.equal(runs.s,200);assert.equal(runs.j.items[0].seats[0].state,'reported');
  }finally{
    if(server)await new Promise(r=>server.close(r));
    await db.close();
  }
});
