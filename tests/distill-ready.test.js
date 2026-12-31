'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const ready=require('../core-api/distill-ready');
const ai=require('../core-api/ai-organize');
const {mapQueueRow}=require('../core-api/inbox-sync');
const fixture=(id,more={})=>({id,title:'合成产品想法',detail:'我希望建立一个可独立检验的新工具。',kind:'text',summary:'示例摘要',urls:[],attachments:[],context:{},source_created_at:'2026-01-01T00:00:00Z',module_id:null,triage_status:'unprocessed',...more});
const url='https://example.org/post',video='https://www.youtube.com/watch?v=example';
const transcript='这是一段用于验证完整转写和摘要两种独立资料的合成内容，包含例子和条件。';
const summary='总结：完整来源需要核实输入、处理过程以及真实输出，而不是标题。';
const media=(u=video,more={})=>({url:u,title:'合成视频',summary,videoId:'synthetic',method:'ASR',sourceHash:'a'.repeat(64),noteHash:'b'.repeat(64),...more});
test('ready-only requires content, not title, link preview, filler or unverified media summary',()=>{
 assert.deepEqual(ready.reasons(fixture('text')),[]);
 assert.deepEqual(ready.reasons(fixture('tiny',{detail:'想做宠物工具'})),[]);
 assert.ok(ready.reasons(fixture('title',{detail:'',summary:'标题很长但是没有读过原文'})).includes('source_body_missing'));
 assert.ok(ready.reasons(fixture('link',{detail:'你看看这是什么？',urls:[url]})).includes('source_body_missing'));
 assert.ok(ready.reasons(fixture('inline',{detail:'你看看 https://example.org/post'})).includes('source_body_missing'));
 assert.ok(ready.reasons(fixture('video',{kind:'video',urls:[video],context:{videos:[{url:video,title:'视频标题',summary}]}})).includes('transcript_summary_missing'));
 assert.ok(ready.reasons(fixture('filler',{kind:'video',urls:[video],context:{videos:[media(video,{summary:'啦啦啦啦啦啦啦啦啦啦啦啦啦啦啦'})]}})).includes('transcript_summary_missing'));
 assert.ok(ready.reasons(fixture('voice',{kind:'voice',detail:transcript})).includes('transcript_summary_missing'));
 assert.ok(ready.reasons(fixture('two',{kind:'video',urls:[video,url],context:{videos:[media()]}})).includes('transcript_summary_missing'));
 assert.deepEqual(ready.reasons(fixture('verified',{kind:'video',urls:[video],context:{videos:[media()]}})),[]);
 assert.ok(ready.reasons(fixture('pic',{kind:'image',attachments:['synthetic.png']})).includes('image_evidence_missing'));
 assert.deepEqual(ready.reasons(fixture('picread',{kind:'image',context:{image_insight:'图片显示真实表格的列名与两行合成内容。'}})),[]);
});
test('upstream sync marks receipt only when original transcript plus independent summary OR actual author body is present',()=>{
 const map=(kind,u,detail)=>mapQueueRow({id:'synthetic',created:Date.now(),payload:JSON.stringify({type:kind,links:[u],text:'查看来源'})},new Map(),'',{media:new Map([[u,detail]]),digests:new Map(),byId:new Map(),withText:[]});
 const v=map('video',video,{method:'ASR',title:'源标题',text:transcript,summary});assert.equal(v.context.videos[0].readReceipt.kind,'transcript_and_summary');
 assert.deepEqual(ready.reasons({...fixture('valid'),...v,triage_status:'unprocessed'}),[]);
 const bad=map('video',video,{method:'ASR',title:'源标题',summary});assert.equal(bad.context.videos[0].readReceipt,undefined);
 const badCopy=map('video',video,{method:'ASR',title:'源标题',text:transcript,summary:transcript});assert.equal(badCopy.context.videos[0].readReceipt,undefined);
 const merelyTitle=map('text',url,{method:'图文正文',title:transcript,text:transcript});assert.equal(merelyTitle.context.videos[0].readReceipt,undefined);
 const article=map('video_followup',url,{method:'图文正文',title:'作者公开说明',text:transcript});assert.equal(article.context.videos[0].readReceipt.kind,'source_body');
 assert.deepEqual(ready.reasons({...fixture('article'),...article,triage_status:'unprocessed'}),[]);
 const wrong=map('video',video,{method:'图文正文',title:'不是视频转写',text:transcript});assert.ok(ready.reasons({...fixture('wrong'),...wrong,triage_status:'unprocessed'}).includes('transcript_summary_missing'));
 assert.match(ai.buildTranscript([{...fixture('article'),...article,triage_status:'unprocessed'}],true),/已读取来源正文/);
});
test('73 synthetic items: incomplete whole old cluster held; unrelated 68 ready; no group cut at 400',()=>{
 const good=Array.from({length:68},(_,i)=>fixture('good-'+i));
 const rows=[...good,fixture('link',{detail:'只提供链接',urls:[url]}),fixture('voice',{kind:'voice'}),fixture('missing',{kind:'video',module_id:'old',urls:[video]}),fixture('same-cluster',{module_id:'old'}),fixture('filler',{kind:'video',urls:[video],context:{videos:[media(video,{summary:'啦啦啦'})]}})];
 const s=ready.selectReadyRows(rows,['old'],400);
 assert.equal(s.rows.length,68);assert.equal(s.pending_count,5);assert.deepEqual(s.eligible,[]);
 assert.deepEqual(s.held.find(r=>r.id==='same-cluster').reasons,['cluster_member_not_ready']);
 const tooMany=Array.from({length:399},(_,i)=>fixture('x'+i));
 const after=ready.selectReadyRows([...tooMany,fixture('p1',{module_id:'old'}),fixture('p2',{module_id:'old'}),fixture('free')],['old'],400);
 assert.equal(after.rows.length,400);assert.equal(after.deferred.length,2);assert.deepEqual(after.eligible,[]);
});
test('strict coverage rejects omissions, repeats, non-number indices and out-of-range, while legacy still repairs',()=>{
 for(const indexes of [[0],[0,0],[0,'1'],[0,2],[-1,1]])assert.throws(()=>ready.strictCoverage([{indexes}],2,80),e=>e.status===400);
 assert.doesNotThrow(()=>ready.strictCoverage([{indexes:[0,1]}],2,80));
 assert.ok(ai.planGroups({groups:[{indexes:[0]}]},[fixture('a'),fixture('b')]).repaired>=1);
});
test('real SQL/HTTP filtered snapshots: complete selection and clusters, source/owner changes reject atomically, old API unchanged',{skip:!process.env.GPM_RADAR_TEST_PGLITE},async()=>{
 const {PGlite}=require(process.env.GPM_RADAR_TEST_PGLITE),db=new PGlite();
 const query=async(s,p)=>!p&&s.includes('CREATE TABLE IF NOT EXISTS api_tokens')?(await db.exec(s),{rows:[],rowCount:0}):db.query(s,p);
 const pool={query,connect:async()=>({query,release(){}})};
 const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),http=require('node:http');
 const backupDir=fs.mkdtempSync(path.join(os.tmpdir(),'distill-ready-fixture-'));
 const core=require('../core-api/http').createCoreApi({pool,enableTimers:false,inboxDbPath:'/tmp/nonexistent-ready-distill.sqlite',logger:{warn(){}},distillBackupDir:backupDir});
 await core.ensureReady();
 const t=await core.service.createToken({name:'synthetic writer',scopes:['quest:write']});
 const other=await core.service.createToken({name:'other synthetic',scopes:['quest:write']});
 const add=async(r)=>query(`INSERT INTO inspirations(id,external_key,title,summary,detail,kind,urls,attachments,context,module_id,triage_status)
 VALUES($1,$1,$2,$3,$4,$5,$6::jsonb,$7::jsonb,$8::jsonb,$9,$10)`,[r.id,r.title,r.summary,r.detail,r.kind,JSON.stringify(r.urls),JSON.stringify(r.attachments),JSON.stringify(r.context),r.module_id,r.triage_status]);
 await query("INSERT INTO idea_modules(id,title,clustered_by) VALUES('hold','mixed auto','auto'),('whole','ready auto','auto'),('manual','manual group','manual'),('reviewed','owner-reviewed','auto')");
 await query("INSERT INTO market_quadrant_assessments(kind,id,module_id,status,basis,confidence,actor) VALUES('module','reviewed','reviewed','not_applicable','owner review','low','owner')");
 for(const r of [
  fixture('free'),fixture('a',{module_id:'whole'}),fixture('b',{module_id:'whole'}),
  fixture('c',{module_id:'hold'}),fixture('d',{module_id:'hold',kind:'video',urls:[video]}),
  fixture('m',{module_id:'manual'}),fixture('rev',{module_id:'reviewed'}),fixture('x',{detail:'这个链接如何理解？',urls:[url]}),
  fixture('y',{kind:'voice'}),fixture('z',{kind:'video',urls:[video],context:{videos:[media(video,{summary:'啦啦啦啦啦啦'})]}})
 ])await add(r);
 const server=http.createServer((req,res)=>core.handle(req,res,new URL(req.url,'http://localhost'),{ownerSession:false,trustedBoard:false}));
 await new Promise(r=>server.listen(0,'127.0.0.1',r));
 const base='http://127.0.0.1:'+server.address().port,route='/api/v2/modules/distill';
 const request=async(path,token=t,body)=>{const r=await fetch(base+path,{method:body?'POST':'GET',headers:{authorization:'Bearer '+token.token,...(body?{'content-type':'application/json'}:{})},body:body?JSON.stringify(body):undefined});return {status:r.status,json:await r.json()};};
 const group=indexes=>[{title:'Synthetic test',summary:'Test-only text',direction:'做产品',category:'效率工具',indexes}];
 const state=async()=>JSON.stringify((await query("SELECT id,module_id,triage_status FROM inspirations ORDER BY id")).rows);
 try{
  const before=await state();
  const legacy=await request(route);assert.equal(legacy.status,200);assert.equal(legacy.json.count,9);assert.equal(legacy.json.ready_only,undefined);
  const take=()=>request(route+'?ready_only=1');
  const f=await take();assert.equal(f.status,200);assert.equal(f.json.selected_count,3);assert.equal(f.json.pending_count,5);
  assert.deepEqual(f.json.items.map(i=>i.id).sort(),['a','b','free']);assert.ok(f.json.held.some(h=>h.id==='c'&&h.reasons.includes('cluster_member_not_ready')));
  for(const indexes of [[0,1],[0,1,1],[0,1,3]])assert.equal((await request(route,t,{snapshot_id:f.json.snapshot_id,groups:group(indexes)})).status,400);
  assert.equal((await request(route,other,{snapshot_id:f.json.snapshot_id,groups:group([0,1,2])})).status,409);
  assert.equal(await state(),before);
  assert.equal((await request(route,t,{snapshot_id:legacy.json.snapshot_id,ready_only:true,groups:group([0,1,2])})).status,409);
  const originalNow=Date.now;
  try{Date.now=()=>originalNow()+31*60*1000;assert.equal((await request(route,t,{snapshot_id:f.json.snapshot_id,groups:group([0,1,2])})).status,409);}
  finally{Date.now=originalNow;}
  let metadata=await take();await query("UPDATE idea_modules SET title='user revised module title' WHERE id='whole'");
  assert.equal((await request(route,t,{snapshot_id:metadata.json.snapshot_id,groups:group([0,1,2])})).status,409);
  assert.equal(await state(),before);
  metadata=await take();
  await query("UPDATE inspirations SET detail='改过正文后需要重新获取快照' WHERE id='free'");
  assert.equal((await request(route,t,{snapshot_id:metadata.json.snapshot_id,groups:group([0,1,2])})).status,409);
  assert.equal(await state(),before);
  let current=await take();await add(fixture('newmember',{module_id:'whole',detail:'',summary:'只有标题'}));
  assert.equal((await request(route,t,{snapshot_id:current.json.snapshot_id,groups:group([0,1,2])})).status,409);
  assert.equal((await query("SELECT module_id FROM inspirations WHERE id='a'")).rows[0].module_id,'whole');
  await query("UPDATE inspirations SET detail='新增成员现有完整原文，已具备可读证据' WHERE id='newmember'");
  current=await take();assert.equal(current.json.selected_count,4);
  const result=await request(route,t,{snapshot_id:current.json.snapshot_id,ready_only:true,groups:group(current.json.items.map(x=>x.index))});
  assert.equal(result.status,200,JSON.stringify(result.json));assert.equal(result.json.items_assigned,4);assert.equal(result.json.dissolved_modules,1);assert.equal(result.json.index_repaired,0);assert.equal(result.json.snapshot_pending_count,5);
  const held=await query("SELECT id,module_id,triage_status FROM inspirations WHERE id IN ('c','d','m','rev','x','y','z') ORDER BY id");
  assert.deepEqual(held.rows.map(r=>[r.id,r.module_id,r.triage_status]),[['c','hold','unprocessed'],['d','hold','unprocessed'],['m','manual','unprocessed'],['rev','reviewed','unprocessed'],['x',null,'unprocessed'],['y',null,'unprocessed'],['z',null,'unprocessed']]);
  assert.equal((await query("SELECT count(*)::int AS n FROM idea_modules WHERE id='hold'")).rows[0].n,1);
  assert.equal((await request(route,t,{snapshot_id:current.json.snapshot_id,groups:group([0,1,2,3])})).status,409);
 }finally{await new Promise(r=>server.close(r));await db.close();}
});
