'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),http=require('node:http');
test('v7 external distill + legacy ai-organize + token triage share media/longtext guard; owner explicit action survives', {skip:!process.env.GPM_RADAR_TEST_PGLITE},async()=>{
 const {PGlite}=require(process.env.GPM_RADAR_TEST_PGLITE),{createCoreApi}=require('../core-api/http');
 const db=new PGlite(),promptLog=[];
 const query=async(s,p)=>{
  if(!p&&s.includes('CREATE TABLE IF NOT EXISTS api_tokens')){await db.exec(s);return {rows:[],rowCount:0};}
  const r=await db.query(s,p);return {...r,rowCount:r.affectedRows??r.rows.length};
 };
 const pool={query,connect:async()=>({query,release(){}})};
 const video='https://www.bilibili.com/video/BVsynthetic',doc='一整段真实长文本需求'.repeat(160)+'TAIL_FULL_TEXT';
 const complete={url:video,title:'标题',transcript:'实际正文：记录场地预约和验收规则',summary:'实证摘要：场地预约时段验收',transcript_available:true,summary_available:true};
 let mode='normal';
 const groups=(indexes,noise=false)=>[{indexes,title:noise?'闲聊':'实际场景验证',summary:'从完整素材归纳共同意图',direction:noise?'待定':'做产品',category:noise?'情绪与噪音':'效率工具',is_project:!noise,noise,keywords:['场景']}];
 const core=createCoreApi({pool,enableTimers:false,inboxDbPath:'/tmp/not-real-legacy-media-fixture.sqlite',logger:{log(){},warn(){}},ai:{
   chatWithFallback:async(messages)=>{
     const prompt=messages[0].content;promptLog.push(prompt);
     const nums=[...prompt.matchAll(/^\[(\d+)\]/gm)].map(m=>Number(m[1]));
     let result;
     if(prompt.includes('灵感记录员'))result={cards:nums.map(i=>({index:i,core:'实际需求',speech_act:'idea',noise:false,confidence:1}))};
     else if(prompt.includes('质检编辑'))result={verdict:'pass',groups:groups(nums.length?nums:[0],mode==='noise')};
     else result={groups:groups(nums.length?nums:[0],mode==='noise')};
     return {text:JSON.stringify(result),model:'fixture',provider:'fixture'};
   },parseJsonLoose:JSON.parse}});
 await core.ensureReady();await db.exec('CREATE TABLE blobs(key text PRIMARY KEY,content text,encoding text,size integer,updated_at timestamptz)');
 const server=http.createServer((req,res)=>core.handle(req,res,new URL(req.url,'http://localhost'),{ownerSession:req.headers['x-owner']==='yes'}));
 await new Promise(r=>server.listen(0,'127.0.0.1',r));
 const base='http://127.0.0.1:'+server.address().port;
 let token,reader;
 async function req(p,body,who='token'){
  const headers={'content-type':'application/json'};
  if(who==='owner'){headers['x-owner']='yes';headers['x-repo-board']='1';}
  else if(who!=='none')headers.authorization='Bearer '+(who==='reader'?reader:token);
  const r=await fetch(base+p,{method:body===undefined?'GET':'POST',headers,body:body===undefined?undefined:JSON.stringify(body)});
  return {status:r.status,json:await r.json()};
 }
 const read=async id=>(await query('SELECT id,module_id,triage_status,needs_retry,detail FROM inspirations WHERE id=$1',[id])).rows[0];
 const tasks=async()=>(await query('SELECT id,module_id,status FROM quests')).rows;
 const seed=async(id,kind,detail,ctx={},urls=[],moduleId=null,minutes=1,attachments=[])=>query(
 `INSERT INTO inspirations(id,external_key,title,detail,kind,context,urls,module_id,source_created_at,triage_status,attachments)
 VALUES($1,$1,$1,$2,$3,$4::jsonb,$5::jsonb,$6,$7,'unprocessed',$8::jsonb)`,
 [id,detail,kind,JSON.stringify(ctx),JSON.stringify(urls),moduleId,new Date(Date.UTC(2026,11,26,0,minutes)).toISOString(),JSON.stringify(attachments)]);
 const old=async(id,status='unprocessed')=>query("INSERT INTO idea_modules(id,title,summary,status,clustered_by,direction,category,is_project) VALUES($1,'旧组','原摘要',$2,'auto','做产品','效率工具',true)",[id,status]);
 const draft={title:'真实工作流验证',quest_type:'side',project:'测试项目',instruction:'核对实际素材和需求',deliverable_type:'report',deliverable_desc:'一份验证报告',acceptance:'48小时复核；证据不足停止'};
 const distill=()=>req('/api/v2/modules/distill');
 const submit=(snap,g,who='token')=>req('/api/v2/modules/distill',{snapshot_id:snap.snapshot_id,groups:g,model:'synthetic'},who);
 try{
   token=(await req('/api/v2/tokens',{name:'test',scopes:['inspiration:read','quest:read','quest:write']},'owner')).json.token;
   reader=(await req('/api/v2/tokens',{name:'reader',scopes:['inspiration:read']},'owner')).json.token;
   assert.ok(token&&reader);
   await old('pending-old');await old('ready-old');await old('archived-old','archived');
   await seed('pending-media','video_followup','标题不能取代转写',{},[video],'pending-old',60);
   await seed('pending-sibling','text','完整旧组不得搬迁',{},[],'pending-old',59);
   await seed('ready-a','text','可用旧组A',{},[],'ready-old',1);
   await seed('ready-b','text','可用旧组B',{},[],'ready-old',2);
   await seed('archived-a','text','已处理历史',{},[],'archived-old',61);
   await seed('long','post',doc,{},[],null,62);
   await seed('raw-image','image','短附言并未真实OCR',{},[],null,63,['missing.png']);
   await seed('ready-video','video_followup','已转写且总结',{videos:[complete]},[video],null,4);
   // Read-only token may see full raw material but cannot submit.
   let input=await distill();assert.equal(input.status,200);let snap=input.json;
   assert.deepEqual(snap.items.map(i=>i.id).sort(),['long','ready-a','ready-b','ready-video']);
   assert.ok(snap.transcript.includes('TAIL_FULL_TEXT'));assert.equal(snap.items.find(i=>i.id==='long').text,doc);
   assert.equal(snap.items.find(i=>i.id==='ready-video').context.videos[0].transcript,complete.transcript);
   assert.equal(snap.media_waiting,2);assert.equal(snap.media_waiting_modules,1);
   assert.equal((await submit(snap,groups(snap.items.map(i=>i.index)),'reader')).status,403);
   const noise=snap.items.find(i=>i.id==='long').index;
   let r=await submit(snap,groups([noise],true));assert.equal(r.status,409,JSON.stringify(r.json));assert.equal(r.json.code,'PROTECTED_INPUT');
   assert.equal((await read('long')).module_id,null);assert.equal((await read('pending-media')).needs_retry,true);
   assert.equal((await read('ready-a')).module_id,'ready-old');
   r=await submit(snap,groups(snap.items.map(i=>i.index).filter(i=>i!==noise)));
   assert.equal(r.status,409);assert.equal(r.json.code,'INVALID_GROUP_INDEXES');
   r=await submit(snap,groups([...snap.items.map(i=>i.index),noise]));
   assert.equal(r.status,409);assert.equal(r.json.code,'INVALID_GROUP_INDEXES');
   assert.equal((await read('long')).module_id,null);
   // Snapshot cannot be reused after body changes, even if IDs remain unchanged.
   await query("UPDATE inspirations SET detail=detail||'new' WHERE id='long'");
   r=await submit(snap,groups(snap.items.map(i=>i.index)));assert.equal(r.status,409);
   assert.equal((await read('ready-a')).module_id,'ready-old');
   input=await distill();assert.notEqual(input.json.snapshot_id,snap.snapshot_id);snap=input.json;
   r=await submit(snap,groups(snap.items.map(i=>i.index)));assert.equal(r.status,200,JSON.stringify(r.json));
   assert.equal(r.json.items_assigned,4);assert.equal(r.json.dissolved_modules,1);assert.ok(r.json.backup);
   const m=(await read('ready-a')).module_id;assert.notEqual(m,'ready-old');assert.equal((await read('ready-b')).module_id,m);
   assert.equal((await read('pending-sibling')).module_id,'pending-old');assert.equal((await read('archived-a')).module_id,'archived-old');
   const mod=await req('/api/v2/modules/'+m);assert.equal(mod.status,200);assert.equal(mod.json.members.length,4);
   assert.equal((await submit(snap,groups(snap.items.map(i=>i.index)))).status,409);
   // Token cannot route incomplete evidence into any terminal or draft status.
   for(const action of ['collect_only','dismiss','create_quests']){
     r=await req('/api/v2/triage',{module_id:'pending-old',action,quests:[{...draft,inspiration_ids:['pending-media','pending-sibling']}]});
     assert.equal(r.status,409,JSON.stringify(r.json));assert.equal((await read('pending-sibling')).triage_status,'unprocessed');
   }
   r=await req('/api/v2/triage',{inspiration_id:'raw-image',action:'create_quests',quests:[draft]});
   assert.equal(r.status,409);assert.equal((await read('raw-image')).needs_retry,true);assert.equal((await tasks()).length,0);
   r=await req('/api/v2/triage',{inspiration_id:'long',action:'dismiss'});assert.equal(r.status,409);
   r=await req('/api/v2/triage',{inspiration_id:'ready-video',action:'create_quests',quests:[draft],idempotency_key:'normal'});
   assert.equal(r.status,200,JSON.stringify(r.json));assert.equal((await tasks()).length,1);
   // Explicit owner decision is allowed and remains visible.
   r=await req('/api/v2/triage',{inspiration_id:'raw-image',action:'collect_only'},'owner');
   assert.equal(r.status,200,JSON.stringify(r.json));assert.equal((await read('raw-image')).triage_status,'collected');
   // Legacy model route also rejects a protected noise assignment and preserves the pending group.
   await seed('legacy-long','post',doc,{},[],null,65);
   mode='noise';r=await req('/api/v2/modules/ai-organize',{},'owner');assert.equal(r.status,409,JSON.stringify(r.json));
   assert.equal((await read('legacy-long')).module_id,null);assert.equal((await read('pending-sibling')).module_id,'pending-old');
   assert.ok(promptLog.some(p=>p.includes('TAIL_FULL_TEXT')));
   assert.ok(promptLog.every(p=>!p.includes('标题不能取代转写')&&!p.includes('完整旧组不得搬迁')));
   mode='normal';r=await req('/api/v2/modules/ai-organize',{},'owner');
   assert.equal(r.status,200,JSON.stringify(r.json));assert.ok(r.json.items_assigned>0);assert.ok((await read('legacy-long')).module_id);
   assert.equal((await read('pending-sibling')).module_id,'pending-old');
   await seed('over-limit','post','全文超限不可截断'.repeat(10000),{},[],null,66);
   const beforeCalls=promptLog.length;
   r=await req('/api/v2/modules/ai-organize',{},'owner');
   assert.equal(r.status,409,JSON.stringify(r.json));assert.equal(r.json.code,'LEGACY_INPUT_TOO_LARGE');
   assert.equal(promptLog.length,beforeCalls);assert.equal((await read('over-limit')).module_id,null);
 } finally{await new Promise(r=>server.close(r));await db.close();}
});
