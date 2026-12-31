'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const store=require('../core-api/tech-intel-store');
const {putProfile}=require('../core-api/owner-profile');
const {WEIGHTS,PLATFORMS}=require('../core-api/tech-intel-evidence');
const PGLITE=process.env.GPM_RADAR_TEST_PGLITE;
const migrations=fs.readFileSync(path.join(__dirname,'../core-api/migrations.sql'),'utf8');
const principal={type:'token',id:'synthetic-token-id',scopes:['inspiration:read','quest:write']};
const DATE='2026-01-01';
function fixture(profile,{name='alpha',version='v1.2.3',key='synthetic-request-alpha-1'}={}){
  const url=`https://github.com/synthetic-fixture/${name}`;
  const source={id:'origin',url,kind:'official',access:'readable',observed_at:DATE,locator:'Synthetic integration test release table',label:'Synthetic evidence record',
    excerpt:'Synthetic fixture supports Windows macOS Linux iOS Android HarmonyOS NEXT Web 微信小程序; 123 recent commits; release '+version};
  const refs=['origin'];
  return {title:'Synthetic technology '+name,category:'infrastructure',source_url:url,author:'Synthetic fixture organization',published_at:DATE,first_public_at:DATE,
    project_url:url,github_url:url,version,license:'MIT',technology_stack:['Synthetic language'],use_cases:['Synthetic isolated application'],
    basic_evidence:Object.fromEntries(['author','published_at','first_public_at','version','license','technology_stack','project_url','github_url','use_cases'].map(k=>[k,refs])),
    architecture_summary:{text:'Synthetic runtime architecture and integration pain',source_ids:refs},
    platform_support:Object.fromEntries(PLATFORMS.map(k=>[k,{status:'official',source_ids:refs,note:'Synthetic test support'}])),
    benchmark_evidence:[{metric:'startup latency',value:12,unit:'ms',device:'Synthetic test device',conditions:'Synthetic isolated test',source_ids:refs,kind:'official'}],
    ecosystem_status:{text:'Synthetic release and contribution activity',source_ids:refs,metrics:[{name:'recent commits',value:123,observed_at:DATE,source_ids:refs}]},
    competitors:[{name:'Synthetic competitor one',comparison:'Synthetic architecture comparison',source_ids:refs},{name:'Synthetic competitor two',comparison:'Synthetic platform comparison',source_ids:refs}],
    sources:[source],source_edges:[{from:'Synthetic author',to:'Synthetic project',relation:'author',source_ids:refs}],
    score_dimensions:Object.fromEntries(Object.entries(WEIGHTS).map(([k,w])=>[k,{value:w,reason:'Synthetic test evidence',source_ids:refs}])),
    risk_level:'low',risk_reasons:['Synthetic isolated risk assessment'],risk_source_ids:refs,
    owner_relevance:{text:'Synthetic current project fit',source_ids:refs},related_projects:['Synthetic project'],
    share_draft:Object.fromEntries([...['title','why','problem','principle','comparison','team_value','use_cases','risks','owner_thoughts'].map(k=>[k,'Synthetic share '+k]),['source_ids',refs]]),
    verification_task:{project:'Synthetic project',instruction:'本地隔离合成样例运行并记录结果',deliverable_type:'report',deliverable_desc:'Synthetic test report',acceptance:'保留实际测试环境和输出',source_ids:refs},
    verification_result:null,profile_revision:profile.revision,profile_digest:profile.digest,idempotency_key:key};
}
async function database(){
  const {PGlite}=require(PGLITE);const db=new PGlite();
  await db.exec(migrations);
  // PGlite provides a single real PostgreSQL/Wasm session. Serialize leases
  // to simulate a pooled connection API, not fake multi-session concurrency.
  let tail=Promise.resolve(), injected=false;
  const query=async(s,p)=>{
    if(injected&&s.includes('INSERT INTO quest_events')){injected=false;throw Error('synthetic failure after actual writes');}
    const r=await db.query(s,p);return {...r,rowCount:r.affectedRows??r.rows.length};
  };
  const pool={query,connect:async()=>{const before=tail;let release;tail=new Promise(r=>{release=r;});await before;return {query,release};}};
  const profile=await putProfile(pool,{version:1,profile:{statements:[]}},{expectedRevision:0,actor:'owner'});
  const count=async table=>Number((await query(`SELECT count(*)::int AS n FROM ${table}`)).rows[0].n);
  return {db,pool,profile,query,count,inject:()=>{injected=true;},close:()=>db.close()};
}

test('真实 PGlite 技术持久层：隔离、事务、项目/版本/证据幂等、真实待审任务与历史评分', {skip:!PGLITE}, async()=>{
  const x=await database();
  try{
    // Old data survives this migration and technology research never modifies
    // Feishu/startup modules or creates a second technology observation pool.
    await x.query("INSERT INTO idea_modules(id,title,summary,status,clustered_by) VALUES('legacy-module','Legacy','Unchanged','unprocessed','auto')");
    await x.query("INSERT INTO inspirations(id,external_key,title,kind,module_id) VALUES('legacy-inspiration','legacy-external','Legacy','text','legacy-module')");
    const original=fixture(x.profile);
    const first=await store.submit(x.pool,original,principal);
    assert.equal(first.submission_status,'inserted');assert.equal(first.new_tasks,2);assert.equal(first.tasks.length,2);
    assert.equal(await x.count('tech_intel_projects'),1);assert.equal(await x.count('tech_intel_observations'),1);
    assert.equal(await x.count('idea_modules'),2);assert.equal(await x.count('inspirations'),2);assert.equal(await x.count('quests'),2);
    assert.equal(await x.count('quest_inspirations'),2);assert.equal(await x.count('quest_events'),2);
    const module=(await x.query('SELECT * FROM idea_modules WHERE id=$1',[first.module_id])).rows[0];
    assert.equal(module.clustered_by,'technology');assert.equal(module.status,'processed');assert.equal(module.is_project,false);assert.equal(module.radar_case_id,null);
    const inspiration=(await x.query('SELECT * FROM inspirations WHERE id=$1',[first.inspiration_id])).rows[0];
    assert.equal(inspiration.kind,'technology');assert.equal(inspiration.triage_status,'collected');assert.equal(inspiration.module_id,first.module_id);
    for(const q of first.tasks){assert.equal(q.status,'pending_approval');assert.equal(q.require_human_review,true);assert.ok(q.project&&q.instruction&&q.acceptance&&q.deliverable_desc);}
    assert.deepEqual(new Set(first.tasks.map(q=>q.intent)),new Set(['share','verify']));
    const d=await store.detail(x.pool,first.id);assert.equal(d.score.value,100);assert.equal(d.verification_status,'unverified');assert.equal(d.observation_count,1);
    assert.equal(d.share_draft.title,'Synthetic share title');assert.ok(!JSON.stringify(d).includes('synthetic-token-id'));
    // Concurrent calls from separate app invocations using real SQL, with
    // one PGlite lease at a time. PG's advisory lock/unique keys enforce the
    // equivalent cross-session invariant on the real server.
    const [a,b]=await Promise.all([store.submit(x.pool,original,principal),store.submit(x.pool,{...original,idempotency_key:'another-request'},principal)]);
    for(const result of [a,b]){assert.equal(result.submission_status,'duplicate_no_overwrite');assert.equal(result.observation_id,first.observation_id);assert.equal(result.new_tasks,0);}
    assert.equal(await x.count('tech_intel_requests'),2);assert.equal(await x.count('tech_intel_observations'),1);
    await assert.rejects(store.submit(x.pool,{...original,title:'Different title same request'},principal),e=>e.status===409);
    await assert.rejects(store.submit(x.pool,original,{...principal,id:'other-token-id'}),e=>e.status===409);
    await assert.rejects(store.submit(x.pool,original,{...principal,scopes:['quest:write']}),e=>e.status===403);
    await x.query("UPDATE quests SET status='rejected' WHERE id=$1",[first.tasks[0].id]);
    const changed=fixture(x.profile,{version:'1.2.3',key:'same-release-new-evidence'});
    changed.ecosystem_status.metrics[0].value=124;changed.score_dimensions.innovation.value=14;
    const later=await store.submit(x.pool,changed,principal);
    assert.equal(later.submission_status,'inserted');assert.equal(later.project_id,first.project_id);assert.equal(later.new_tasks,0);
    assert.ok(later.tasks.some(q=>q.status==='rejected'));assert.equal(await x.count('quests'),2);
    const secondVersion=fixture(x.profile,{version:'v1.3.0',key:'second-version'});
    secondVersion.verification_result={command:'node synthetic-test.js',environment:'Local isolated synthetic test',observed_result:'Synthetic actual test output',artifact_sha256:'a'.repeat(64),source_ids:['origin'],checked_at:DATE};
    const release=await store.submit(x.pool,secondVersion,principal);
    assert.equal(release.new_tasks,2);assert.equal(release.project_id,first.project_id);assert.equal(await x.count('quests'),4);
    const hist=await store.history(x.pool,first.project_id);assert.equal(hist.items.length,3);
    assert.deepEqual(hist.items.map(i=>i.record.score.value),[100,99,100]);
    assert.equal(hist.items[0].record.verification_status,'agent_reported');assert.equal(hist.items[0].record.verification_result.artifact_sha256,'a'.repeat(64));
    const historyPage=await store.history(x.pool,first.project_id,{limit:1});assert.ok(historyPage.next_cursor);
    assert.equal((await store.history(x.pool,first.project_id,{cursor:historyPage.next_cursor,limit:1})).items[0].id,later.observation_id);
    const sources=await store.sources(x.pool);assert.equal(sources.items[0].observation_count,3);assert.equal(sources.items[0].project_count,1);
    assert.equal(sources.edges[0].relation,'author');assert.equal(sources.edges[0].observation_id,release.observation_id);
    const list=await store.list(x.pool);assert.equal(list.items.length,1);assert.equal(list.items[0].observation_count,3);assert.equal(list.items[0].task_count,4);
    await assert.rejects(x.query('UPDATE tech_intel_observations SET version=$1 WHERE id=$2',['bad',first.observation_id]),/append-only/);
    await assert.rejects(x.query('DELETE FROM tech_intel_projects WHERE id=$1',[first.project_id]),/append-only/);
    assert.equal((await x.query("SELECT status FROM idea_modules WHERE id='legacy-module'")).rows[0].status,'unprocessed');
    assert.equal((await x.query("SELECT kind FROM inspirations WHERE id='legacy-inspiration'")).rows[0].kind,'text');
    await x.db.exec(migrations);assert.equal(await x.count('tech_intel_observations'),3);assert.equal(await x.count('idea_modules'),2);
  }finally{await x.close();}
});

test('真实 PGlite：高风险/未知只记录观察，部分强证据只生成验证待审，失败回滚、当前画像CAS及分页', {skip:!PGLITE}, async()=>{
  const x=await database();
  try{
    const partial=fixture(x.profile,{name:'partial',key:'partial-request'});
    partial.benchmark_evidence=[];partial.platform_support={};
    partial.verification_task.instruction='本地隔离合成样例测量启动延迟与平台兼容性，记录未知基准';
    const a=await store.submit(x.pool,partial,principal);assert.equal(a.new_tasks,1);assert.equal(a.tasks[0].intent,'verify');
    const p=await store.detail(x.pool,a.id);assert.equal(p.score.value,null);assert.equal(p.score.known,70);assert.equal(p.score.maxPossible,100);
    const draft=structuredClone(partial);draft.idempotency_key='partial-share-candid';
    draft.share_draft.risks='未知性能与平台兼容性仍待测，未验证，不能视为生产结论。';
    draft.share_draft.owner_thoughts='当前未知与待验证项；仅为原型验证思考，不能推为生产结论或正式采用。';
    const share=await store.submit(x.pool,draft,principal);assert.equal(share.new_tasks,1);assert.equal(share.tasks.length,2);
    assert.ok(share.tasks.some(q=>q.intent==='share'));assert.equal((await store.detail(x.pool,a.id)).score.value,null);
    const risk=fixture(x.profile,{name:'risk',key:'risk-request'});risk.risk_level='high';
    const b=await store.submit(x.pool,risk,principal);assert.equal(b.new_tasks,0);assert.equal(b.tasks.length,0);
    const unknown=fixture(x.profile,{name:'unknown',key:'unknown-request'});unknown.score_dimensions={};unknown.basic_evidence={};unknown.risk_level='unknown';
    const c=await store.submit(x.pool,unknown,principal);assert.equal(c.new_tasks,0);assert.equal((await store.detail(x.pool,c.id)).score.value,null);
    assert.equal(await x.count('tech_intel_projects'),3);assert.equal(await x.count('quests'),2);
    const firstPage=await store.list(x.pool,{limit:1});assert.equal(firstPage.items[0].id,c.id);assert.ok(firstPage.next_cursor);
    const page2=await store.list(x.pool,{limit:1,cursor:firstPage.next_cursor});assert.equal(page2.items[0].id,b.id);
    await assert.rejects(store.list(x.pool,{cursor:'invalid'}),e=>e.status===400);
    await assert.rejects(store.detail(x.pool,'nonexistent'),e=>e.status===404);
    await assert.rejects(store.history(x.pool,'nonexistent'),e=>e.status===404);
    const update=fixture(x.profile,{name:'rollback',key:'rollback-request'});x.inject();
    await assert.rejects(store.submit(x.pool,update,principal),/synthetic failure/);
    assert.equal(await x.count('tech_intel_projects'),3);assert.equal(await x.count('tech_intel_requests'),4);assert.equal(await x.count('idea_modules'),3);assert.equal(await x.count('inspirations'),4);assert.equal(await x.count('quests'),2);
    const newProfile=await putProfile(x.pool,{version:1,profile:{statements:[]}},{expectedRevision:x.profile.revision,actor:'owner'});
    await assert.rejects(store.submit(x.pool,update,principal),e=>e.status===409);
    const reevaluate=fixture(newProfile,{name:'partial',key:'new-profile-request'});reevaluate.benchmark_evidence=[];reevaluate.platform_support={};
    reevaluate.verification_task.instruction=partial.verification_task.instruction;
    const r=await store.submit(x.pool,reevaluate,principal);assert.equal(r.project_id,a.project_id);assert.equal(r.new_tasks,0);
    assert.equal((await store.history(x.pool,a.id)).items.length,3);
  }finally{await x.close();}
});

test('真实 PGlite：官网项目补充 GitHub 仍同一历史项目，冲突身份不自动合并', {skip:!PGLITE}, async()=>{
  const x=await database();
  try{
    const f=fixture(x.profile,{name:'alias',key:'alias-url-only'});
    const official='https://synthetic-fixture.example.com/alias';
    f.project_url=official;f.github_url=null;f.source_url=official;f.sources[0].url=official;
    const a=await store.submit(x.pool,f,principal);
    const g={...f,github_url:'https://github.com/synthetic-fixture/alias',idempotency_key:'alias-new-github'};
    const b=await store.submit(x.pool,g,principal);assert.equal(b.id,a.id);assert.equal(b.new_tasks,0);
    assert.equal((await store.detail(x.pool,a.id)).project_key,'url:'+official);assert.equal(await x.count('tech_intel_projects'),1);
    assert.equal((await store.submit(x.pool,g,principal)).submission_status,'duplicate_no_overwrite');
    await assert.rejects(store.submit(x.pool,{...g,github_url:'https://github.com/synthetic-fixture/not-alias',idempotency_key:'alias-conflict'},principal),e=>e.status===409);
    assert.equal(await x.count('tech_intel_observations'),2);assert.equal(await x.count('idea_modules'),1);assert.equal(await x.count('quests'),2);
  }finally{await x.close();}
});
