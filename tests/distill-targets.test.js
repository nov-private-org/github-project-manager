'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),http=require('node:http');
const ready=require('../core-api/distill-ready');
const {createCoreApi}=require('../core-api/http');
const PG_URL=process.env.GPM_DISTILL_TARGET_TEST_PG_URL;
const PGLITE=process.env.GPM_RADAR_TEST_PGLITE;
const id=n=>n.toString(16).padStart(8,'0')+'-0000-4000-8000-000000000000';
const when=n=>new Date(Date.UTC(2026,0,1,0,0,n)).toISOString();
const endpoint='/api/v2/modules/distill';
const fixture=(n,more={})=>({id:id(n),title:'合成素材 '+n,detail:'合成独立主题的完整原文内容用于核对 '+n,kind:'text',summary:'合成摘要',urls:[],attachments:[],context:{},source_created_at:when(n),module_id:null,triage_status:'unprocessed',...more});
const group=indexes=>[{title:'合成目标主题',summary:'独立合成目的地发现平台，不代表真实商业成交',direction:'做产品',category:'其他产品',is_project:true,indexes}];
const urlFor=ids=>endpoint+'?ready_only=1&target_ids='+encodeURIComponent(ids.join(','));
const submit=s=>({snapshot_id:s.snapshot_id,ready_only:true,target_ids:s.target_ids,groups:group(s.items.map(i=>i.index))});
async function harness(native=false){
 let pool,close;
 if(native){
   const u=new URL(PG_URL);
   assert.ok(['127.0.0.1','localhost','[::1]'].includes(u.hostname)&&/^\/gpm_distill_target_test_[a-z0-9]+$/.test(u.pathname),'native SQL test requires a newly isolated localhost test database');
   const {Pool}=require('../core-api/node_modules/pg');
   pool=new Pool({connectionString:PG_URL,max:8,application_name:'gpm_target_race',options:'-c deadlock_timeout=600ms'});
   close=()=>pool.end();
 }else{
   const {PGlite}=require(PGLITE),db=new PGlite();
   const query=async(s,p)=>!p&&s.includes('CREATE TABLE IF NOT EXISTS api_tokens')?(await db.exec(s),{rows:[],rowCount:0}):db.query(s,p);
   pool={query,connect:async()=>({query,release(){}})};close=()=>db.close();
 }
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'target-distill-http-'));
 const core=createCoreApi({pool,enableTimers:false,inboxDbPath:path.join(dir,'missing.sqlite'),logger:{warn(){}},distillBackupDir:path.join(dir,'backup')});
 await core.ensureReady();
 const t=await core.service.createToken({name:'synthetic target writer',scopes:['quest:write','inspiration:read']});
 const other=await core.service.createToken({name:'other synthetic',scopes:['quest:write']});
 const denied=await core.service.createToken({name:'radar only',scopes:['radar:read']});
 const server=http.createServer((req,res)=>core.handle(req,res,new URL(req.url,'http://localhost'),{ownerSession:false,trustedBoard:false}));
 await new Promise(r=>server.listen(0,'127.0.0.1',r));
 const base='http://127.0.0.1:'+server.address().port;
 const query=(s,args)=>pool.query(s,args);
 const add=async r=>query(`INSERT INTO inspirations(id,external_key,title,summary,detail,kind,urls,attachments,context,source_created_at,module_id,triage_status)
  VALUES($1,$1,$2,$3,$4,$5,$6::jsonb,$7::jsonb,$8::jsonb,$9,$10,$11)`,[r.id,r.title,r.summary,r.detail,r.kind,JSON.stringify(r.urls),JSON.stringify(r.attachments),JSON.stringify(r.context),r.source_created_at,r.module_id,r.triage_status]);
 const module=async(mid,marker='auto')=>query('INSERT INTO idea_modules(id,title,clustered_by) VALUES($1,$2,$3)',[mid,'合成模块 '+mid,marker]);
 const request=async(p,token=t,body)=>{const r=await fetch(base+p,{method:body?'POST':'GET',headers:{...(token?{authorization:'Bearer '+token.token}:{}),...(body?{'content-type':'application/json'}:{})},body:body?JSON.stringify(body):undefined});return {status:r.status,json:await r.json()};};
 const page=(s,row,offset=0,limit=8000,token=t)=>request(endpoint+'/source?'+new URLSearchParams({snapshot_id:s.snapshot_id,index:row.index,source_version:row.source_version,part:0,offset,limit}),token);
 const cleanup=async()=>{await new Promise(r=>server.close(r));await close();fs.rmSync(dir,{recursive:true,force:true});};
 return {pool,query,add,module,request,page,t,other,denied,cleanup,dir};
}
const tables=['inspirations','idea_modules','quests','quest_inspirations','quest_events','market_quadrant_assessments','market_quadrant_ai_estimates'];
async function state(c,excludeRaw=[],excludeModules=[]){
 const out={};
 for(const table of tables){
  const drop=table==='inspirations'?excludeRaw:table==='idea_modules'?excludeModules:[];
  out[table]=(await c.query('SELECT to_jsonb(t)::text AS row FROM '+table+' t'+(drop.length?' WHERE NOT (id=ANY($1::text[]))':'')+' ORDER BY row',drop.length?[drop]:[])).rows.map(x=>x.row);
 }
 return out;
}
async function task(c,taskId,moduleId,rawId){
 await c.query("INSERT INTO quests(id,title,instruction,acceptance,quest_type,project,deliverable_type,deliverable_desc,module_id,status,require_human_review) VALUES($1,'合成待审','合成指令','合成验收','side','合成项目','report','合成报告',$2,'pending_approval',true)",[taskId,moduleId]);
 if(rawId)await c.query('INSERT INTO quest_inspirations(quest_id,inspiration_id) VALUES($1,$2)',[taskId,rawId]);
 await c.query("INSERT INTO quest_events(id,quest_id,actor,event_type) VALUES($1,$2,'owner','created')",['event-'+taskId,taskId]);
}
async function review(c,mid){
 await c.query("INSERT INTO market_quadrant_assessments(kind,id,module_id,status,basis,confidence,revision,actor) VALUES('module',$1,$1,'not_applicable','合成人工评估','low',7,'owner')",[mid]);
}
test('target list is explicit, canonical, bounded and rejects non-UUIDs/duplicates',()=>{
 assert.deepEqual(ready.parseTargetIds([id(2),id(1)]),[id(1),id(2)]);
 for(const v of [null,[],[id(1),id(1).toUpperCase()],['not-uuid'],Array.from({length:101},(_,i)=>id(i))])
  assert.throws(()=>ready.parseTargetIds(v),{status:400});
});
test('real HTTP+SQL target distillation: 21 selected / 61 held, exactly 2 selected, 19 and held61 and task/review state intact',{skip:!PGLITE},async()=>{
 const h=await harness(),{query,request,add,module,t,other,denied}=h;
 try{
  // 17 already grouped in six ordinary eligible AI clusters (legacy GET intentionally reselects).
  for(let i=0;i<6;i++)await module('old-'+i,'ai');
  for(let i=0;i<17;i++)await add(fixture(1+i,{module_id:'old-'+Math.floor(i/3)}));
  const held1='合成原始媒体链接 https://www.youtube.com/watch?v=targethold1';
  const held2='合成另一原始媒体链接 https://www.youtube.com/watch?v=targethold2';
  await add(fixture(18,{detail:'看看这个怎么做出来的',context:{nearby_hint:held1}}));
  await add(fixture(19,{detail:'把这个总结一下',context:{nearby_hint:held2}}));
  const a='我想做一个晴雨出游的小工具',b='专门提供这样一个平台让大家知道哪里散步看花';
  await module('new-a');await module('new-b');
  await add(fixture(20,{detail:a,context:{nearby_hint:b},module_id:'new-a'}));
  await add(fixture(21,{detail:b,context:{nearby_hint:a},module_id:'new-b'}));
  await module('held');
  for(let i=0;i<61;i++){
   const detail=i===0?held1:i===1?held2:'合成尚无转写来源 '+i;
   await add(fixture(100+i,{detail,kind:'video',urls:['https://www.youtube.com/watch?v=held'+i],module_id:'held'}));
  }
  await module('protected-manual','manual');await add(fixture(300,{module_id:'protected-manual'}));await task(h.pool,'protected-task','protected-manual',id(300));
  await module('protected-review');await add(fixture(301,{module_id:'protected-review'}));await review(h.pool,'protected-review');
  await add(fixture(302,{kind:'radar'}));
  await add(fixture(303,{kind:'technology'}));
  const before=await state(h.pool);
  const full=await request(endpoint+'?ready_only=1');
  assert.equal(full.status,200,JSON.stringify(full.json));assert.equal(full.json.selected_count,21);assert.equal(full.json.held.length,61);
  assert.equal(full.json.selection_mode,undefined);
  for(const p of [endpoint+'?target_ids='+id(20),endpoint+'?ready_only=0&target_ids='+id(20),urlFor([id(20),id(20)]),urlFor(['not-uuid']),urlFor([id(20)])+'&target_ids='+id(21),endpoint+'?ready_only=1&ready_only=0&target_ids='+id(20)])
   assert.equal((await request(p)).status,400,p);
  for(const target of [[id(9999)],[id(1)],[id(18),id(19)],[id(100)],[id(20)],[id(300)],[id(301)],[id(302)],[id(303)]])
   assert.equal((await request(urlFor(target))).status,409,target.join(','));
  assert.equal((await request(urlFor([id(20),id(21)]),denied)).status,403);
  assert.equal((await request(urlFor([id(20),id(21)]),null)).status,401);
  const g=await request(urlFor([id(21),id(20)]));assert.equal(g.status,200,JSON.stringify(g.json));const s=g.json;
  assert.deepEqual(s.target_ids,[id(20),id(21)]);assert.equal(s.selection_mode,'targets');assert.equal(s.pending_scope,'targets');
  assert.equal(s.selected_count,2);assert.equal(s.pending_count,0);assert.equal(s.held.length,0);
  assert.deepEqual(s.items.map(i=>[i.index,i.id,i.text]),[[0,id(20),a],[1,id(21),b]]);
  assert.deepEqual(s.dependency_edges,[{from:id(20),to:id(21),kind:'nearby_hint'},{from:id(21),to:id(20),kind:'nearby_hint'}]);
  assert.deepEqual(s.existing_modules.map(m=>m.id),['new-a','new-b']);
  for(const item of s.items){assert.equal(item.full_source_required,false);assert.equal(item.source_parts[0].sha256,ready.hash(item.text));}
  const invalid=[{...submit(s),target_ids:undefined},{...submit(s),ready_only:false},{...submit(s),target_ids:[id(20),id(20)]},{...submit(s),target_ids:[id(20),id(22)]},{...submit(s),groups:group([0])},{...submit(s),groups:group([0,0])},{...submit(s),groups:group([0,2])},{...submit(s),groups:[...group([0]),...group([1])]}];
  for(const wrong of invalid){const r=await request(endpoint,t,wrong);assert.ok([400,409].includes(r.status),JSON.stringify(r.json));}
  assert.equal((await request(endpoint,other,submit(s))).status,409);
  assert.equal((await request(endpoint,t,{snapshot_id:full.json.snapshot_id,ready_only:true,target_ids:[id(20),id(21)],groups:group(full.json.items.map(i=>i.index))})).status,400);
  assert.equal((await request(endpoint,t,{snapshot_id:full.json.snapshot_id,ready_only:false,target_ids:[id(20),id(21)],groups:group([0,1])})).status,400);
  const wall=Date.now;try{Date.now=()=>wall()+31*60*1000;assert.equal((await request(endpoint,t,submit(s))).status,409);}finally{Date.now=wall;}
  assert.deepEqual(await state(h.pool),before);
  // Module/member source drift, actor-reviewed assessments, and dependency ambiguity all abort.
  let snap=(await request(urlFor([id(20),id(21)]))).json;
  await query('UPDATE inspirations SET detail=$2 WHERE id=$1',[id(20),a+'补充变更']);
  const bodyModified=await state(h.pool);
  assert.equal((await request(endpoint,t,submit(snap))).status,409);assert.deepEqual(await state(h.pool),bodyModified);
  await query('UPDATE inspirations SET detail=$2 WHERE id=$1',[id(20),a]);
  snap=(await request(urlFor([id(20),id(21)]))).json;
  await add(fixture(304,{module_id:'new-a'}));const added=await state(h.pool);
  assert.equal((await request(endpoint,t,submit(snap))).status,409);assert.deepEqual(await state(h.pool),added);
  await query('DELETE FROM inspirations WHERE id=$1',[id(304)]);
  snap=(await request(urlFor([id(20),id(21)]))).json;await review(h.pool,'new-a');
  const assessed=await state(h.pool);assert.equal((await request(endpoint,t,submit(snap))).status,409);assert.deepEqual(await state(h.pool),assessed);
  await query("DELETE FROM market_quadrant_assessments WHERE kind='module' AND id='new-a'");
  snap=(await request(urlFor([id(20),id(21)]))).json;
  await query(`INSERT INTO market_quadrant_ai_estimates(kind,id,module_id,input_version,payload,payload_digest,actor) VALUES('module','new-a','new-a','synthetic-v1','{"status":"not_applicable"}'::jsonb,'synthetic-digest','synthetic')`);
  const aiEstimated=await state(h.pool);assert.equal((await request(endpoint,t,submit(snap))).status,409);assert.deepEqual(await state(h.pool),aiEstimated);
  await query("DELETE FROM market_quadrant_ai_estimates WHERE kind='module' AND id='new-a'");
  snap=(await request(urlFor([id(20),id(21)]))).json;await task(h.pool,'new-draft','new-a',id(20));
  const taskAdded=await state(h.pool);assert.equal((await request(endpoint,t,submit(snap))).status,409);assert.deepEqual(await state(h.pool),taskAdded);
  await query("DELETE FROM quests WHERE id='new-draft'"); // Synthetic fixture only.
  snap=(await request(urlFor([id(20),id(21)]))).json;await add(fixture(305,{detail:a}));
  const duplicate=await state(h.pool);assert.equal((await request(endpoint,t,submit(snap))).status,409);assert.deepEqual(await state(h.pool),duplicate);
  await query('DELETE FROM inspirations WHERE id=$1',[id(305)]);
  // Genuine SQL exception after dissolution proves all row/module changes rollback.
  await query("CREATE FUNCTION synthetic_fail_group() RETURNS trigger LANGUAGE plpgsql AS $$BEGIN IF NEW.clustered_by='ai-targeted' THEN RAISE EXCEPTION 'synthetic write failure'; END IF; RETURN NEW; END$$");
  await query("CREATE TRIGGER synthetic_group_failure BEFORE INSERT ON idea_modules FOR EACH ROW EXECUTE FUNCTION synthetic_fail_group()");
  snap=(await request(urlFor([id(20),id(21)]))).json;
  const preRollback=await state(h.pool);assert.ok((await request(endpoint,t,submit(snap))).status>=400);assert.deepEqual(await state(h.pool),preRollback);
  await query('DROP TRIGGER synthetic_group_failure ON idea_modules');await query('DROP FUNCTION synthetic_fail_group()');
  // Real successful target-only commit. No other record or task may be changed.
  snap=(await request(urlFor([id(20),id(21)]))).json;
  const outside=await state(h.pool,[id(20),id(21)],['new-a','new-b']);
  const rawBefore=(await query("SELECT id,(to_jsonb(i)-'module_id'-'updated_at')::text AS body FROM inspirations i WHERE id=ANY($1::text[]) ORDER BY id",[[id(20),id(21)]])).rows;
  const r=await request(endpoint,t,submit(snap));assert.equal(r.status,200,JSON.stringify(r.json));
  assert.equal(r.json.items_assigned,2);assert.equal(r.json.modules_created,1);assert.equal(r.json.dissolved_modules,2);
  assert.equal(r.json.source_delivery_verified,true);assert.equal(r.json.selection_mode,'targets');assert.equal(r.json.index_repaired,0);
  const rawAfter=(await query("SELECT id,module_id,triage_status,(to_jsonb(i)-'module_id'-'updated_at')::text AS body FROM inspirations i WHERE id=ANY($1::text[]) ORDER BY id",[[id(20),id(21)]])).rows;
  assert.deepEqual(rawAfter.map(({id,body})=>({id,body})),rawBefore);
  assert.equal(rawAfter[0].module_id,rawAfter[1].module_id);assert.ok(rawAfter.every(x=>x.triage_status==='unprocessed'));
  const mid=rawAfter[0].module_id;
  assert.equal((await query('SELECT clustered_by FROM idea_modules WHERE id=$1',[mid])).rows[0].clustered_by,'ai-targeted');
  assert.deepEqual(await state(h.pool,[id(20),id(21)],[mid]),outside);
  const backup=JSON.parse(fs.readFileSync(r.json.backup));assert.deepEqual(backup.target_ids,[id(20),id(21)]);
  assert.deepEqual(backup.assignments.map(x=>x.inspiration_id).sort(),[id(20),id(21)]);
  assert.equal((await request(endpoint,t,submit(snap))).status,409);
  assert.equal((await request(urlFor([id(20),id(21)]))).status,409); // No repeated fresh target rewrite.
  const again=(await request(endpoint+'?ready_only=1')).json;
  assert.equal(again.selected_count,19);assert.equal(again.held.length,61);
  assert.ok(!again.items.some(x=>[id(20),id(21)].includes(x.id)));
  // Existing owner GET readback of the new module, and long source proof remains enforced.
  const moduleRead=await request('/api/v2/inspirations/'+id(20),t);
  assert.equal(moduleRead.status,200);assert.equal(moduleRead.json.inspiration.module_id,mid);
  const long='合成完整文本用于测试不允许截断原始材料。'.repeat(90)+'终点';
  await add(fixture(306,{detail:long}));
  const ls=(await request(urlFor([id(306)]))).json;assert.equal(ls.items[0].full_source_required,true);
  assert.equal((await request(endpoint,t,submit(ls))).json.code,'SOURCE_READ_INCOMPLETE');
  assert.equal((await h.page(ls,ls.items[0],0,500,other)).status,409);
  assert.equal((await h.page(ls,ls.items[0],20,500)).json.code,'SOURCE_PAGE_GAP');
  let offset=0,assembled='';
  do{const p=await h.page(ls,ls.items[0],offset,500);assert.equal(p.status,200,JSON.stringify(p.json));assembled+=p.json.text;offset=p.json.next_offset;}while(offset!==null);
  assert.equal(assembled,long);assert.equal(ready.hash(assembled),ls.items[0].source_parts[0].sha256);
  assert.equal((await request(endpoint,t,submit(ls))).status,200);
  await add(fixture(307));await task(h.pool,'direct-raw-task',null,id(307));
  assert.equal((await request(urlFor([id(307)]))).status,409);
 }finally{await h.cleanup()}
});
test('native PostgreSQL MVCC: targeted POST waits competing module/member/task transaction and rejects; duplicate submits and deadlock roll back',{skip:!PG_URL},async()=>{
 const h=await harness(true),{query,request,add,module,pool,t}=h;
 const waitLock=async(pattern)=>{
  for(let i=0;i<100;i++){
   const q=await query("SELECT count(*)::int n FROM pg_stat_activity WHERE datname=current_database() AND wait_event_type='Lock' AND query LIKE $1",[pattern]);
   if(q.rows[0].n>0)return;
   await new Promise(r=>setTimeout(r,20));
  }
  assert.fail('targeted transaction did not wait on an actual PostgreSQL lock');
 };
 try{
  await module('race-module');await add(fixture(400,{module_id:'race-module'}));await add(fixture(401,{module_id:'race-module'}));
  const s=(await request(urlFor([id(400),id(401)]))).json;
  const c=await pool.connect();
  try{
   await c.query('BEGIN');
   await c.query("SELECT id FROM idea_modules WHERE id='race-module' FOR UPDATE");
   await c.query("SELECT id FROM inspirations WHERE module_id='race-module' ORDER BY id FOR UPDATE");
   await task(c,'racing-task','race-module',id(400));
   const expected=await state(c);
   const pending=request(endpoint,t,submit(s));
   await waitLock('%FROM idea_modules WHERE id=ANY%FOR UPDATE%');
   await c.query('COMMIT');
   const r=await pending;assert.equal(r.status,409,JSON.stringify(r.json));assert.deepEqual(await state(pool),expected);
  }finally{await c.query('ROLLBACK').catch(()=>{});c.release();}
  // Concurrent exact snapshot submission: one commit, one stale conflict.
  await add(fixture(402));await add(fixture(403));
  const next=(await request(urlFor([id(402),id(403)]))).json;
  const pair=await Promise.all([request(endpoint,t,submit(next)),request(endpoint,t,submit(next))]);
  assert.deepEqual(pair.map(r=>r.status).sort(),[200,409]);
  assert.equal((await query('SELECT count(DISTINCT module_id)::int n FROM inspirations WHERE id=ANY($1::text[])',[[id(402),id(403)]])).rows[0].n,1);
  // Real deadlock: T2 has raw-member lock, targeted T1 has module lock. Let
  // T1's shorter deadlock timeout select its own transaction for rollback.
  await module('deadlock-module');await add(fixture(404,{module_id:'deadlock-module'}));await add(fixture(405,{module_id:'deadlock-module'}));
  const dead=(await request(urlFor([id(404),id(405)]))).json,original=await state(pool);
  const c2=await pool.connect();
  try{
   await c2.query('BEGIN');await c2.query("SET LOCAL deadlock_timeout='5s'");
   await c2.query('SELECT id FROM inspirations WHERE id=$1 FOR UPDATE',[id(404)]);
   const waiting=request(endpoint,t,submit(dead));
   await waitLock('%FROM inspirations WHERE id=ANY%FOR UPDATE%');
   await c2.query("SELECT id FROM idea_modules WHERE id='deadlock-module' FOR UPDATE");
   const rr=await waiting;assert.equal(rr.status,409,JSON.stringify(rr.json));assert.equal(rr.json.code,'STALE_READY_SNAPSHOT');
   await c2.query('ROLLBACK');assert.deepEqual(await state(pool),original);
  }finally{await c2.query('ROLLBACK').catch(()=>{});c2.release();}
 }finally{await h.cleanup()}
});
