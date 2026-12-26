'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),http=require('node:http'),{createHash}=require('node:crypto');
const {DatabaseSync}=require('node:sqlite');
const {mediaPendingReason,verifiedImageInsight,evidenceText}=require('../core-api/stream-input');
const {singleDigest}=require('../core-api/image-evidence');
const sha=x=>createHash('sha256').update(x).digest('hex');
const noteA='真实图A中出现具体项目流程编号与金额',noteB='真实图B中出现独立价格和验收条件';
test('per-image proof is bound to current resource bytes; legacy only exact single attachment; aggregate digest not proof',()=>{
 const a={image_id:sha('img_a'),ordinal:1,content_version:sha('A')},b={image_id:sha('img_b'),ordinal:2,content_version:sha('B')},source_id=sha('message');
 const make=(expected,evidence=[],aggregate=noteA)=>({kind:'post',context:{image_source:{source_id,message_version:'v1',expected},image_evidence:evidence,image_insight:aggregate}});
 const ea={source_id,...a,text:noteA},eb={source_id,...b,text:noteB};
 assert.equal(mediaPendingReason(make([a,b],[ea])),'image');assert.equal(mediaPendingReason(make([a,{...b,content_version:''}],[ea,eb])),'image');
 assert.equal(mediaPendingReason(make([a,b],[ea,{...eb,source_id:sha('other')}])),'image');
 assert.equal(mediaPendingReason(make([a,b],[ea,eb])),'');assert.match(verifiedImageInsight(make([a,b],[ea,eb])),/真实图B/);
 assert.equal(mediaPendingReason(make([a,{...b,content_version:sha('B2')}],[ea,eb])),'image');
 assert.match(verifiedImageInsight(make([a,{...b,content_version:sha('B2')}],[ea,eb])),/真实图A/);
 assert.equal(mediaPendingReason({kind:'post',attachments:['a.png','b.png'],context:{image_insight:noteA}}),'image');
 assert.equal(mediaPendingReason({kind:'post',attachments:['a.png'],context:{image_insight:noteA}}),'image');
 assert.equal(mediaPendingReason({kind:'post',tags:['飞书收件'],attachments:[],context:{}}),'image');
 assert.equal(mediaPendingReason({kind:'text',tags:['飞书收件'],attachments:[],context:{}}),'');
 assert.equal(mediaPendingReason({kind:'image',attachments:[],context:{image_insight:noteA}}),'image');
 assert.equal(mediaPendingReason({kind:'image',attachments:['a.png'],context:{image_insight:noteA}}),'');
 const row={id:'ref',digest:1};const digest=(refs,markdown)=>({digests:new Map([[1,{refs:JSON.stringify(refs),markdown}]])});
 assert.equal(singleDigest(row,digest(['ref'],'素材证据\n图1：'+noteA),1,evidenceText),noteA);
 assert.equal(singleDigest(row,digest(['ref','other'],'素材证据\n图1：'+noteA),1,evidenceText),'');
 assert.equal(singleDigest(row,digest(['ref'],'素材证据\n无法读取实际图片'),1,evidenceText),'');
 assert.equal(singleDigest(row,digest(['ref'],'素材证据\n图1：截图未下载'),1,evidenceText),'');
});

test('SQLite resources A+B: missing B, downloaded B not parsed, actual independent receipts, then only B edited; A2 HTTP waits without blocking text',{skip:!process.env.GPM_RADAR_TEST_PGLITE},async t=>{
 const home=fs.mkdtempSync(path.join(os.tmpdir(),'gpm-image-proof-')),file=path.join(home,'inbox.sqlite3');
 const sqlite=new DatabaseSync(file),{PGlite}=require(process.env.GPM_RADAR_TEST_PGLITE),pg=new PGlite();
 sqlite.exec('CREATE TABLE queue(id text primary key,created integer,version text,payload text,digest integer,retry_at integer,attempts integer);CREATE TABLE digests(id integer primary key,title text,lesson text,markdown text,refs text);');
 await pg.exec('CREATE TABLE blobs(key text primary key,content text,encoding text,size integer,updated_at timestamptz)');
 const query=async(s,p)=>{if(!p&&s.includes('CREATE TABLE IF NOT EXISTS api_tokens')){await pg.exec(s);return {rows:[],rowCount:0};}const r=await pg.query(s,p);return {...r,rowCount:r.affectedRows??r.rows.length};};
 const pool={query,connect:async()=>({query,release(){}})};let calls=[];
 const core=require('../core-api/http').createCoreApi({pool,enableTimers:false,inboxDbPath:file,logger:{log(){},warn(){}},ai:{async streamChat(messages,opts){
   const prompt=messages[0].content;calls.push(prompt);const indexes=Array.from(prompt.matchAll(/^\[(\d+)\].*类型:/gm),m=>+m[1]);
   const text=JSON.stringify({groups:indexes.map(i=>({indexes:[i],title:'实证素材',summary:'核验原始证据',direction:'做产品',category:'效率工具',noise:false,is_project:true}))});assert.ok(opts.acceptText(text));return {text,provider:'fixture',model:'fixture'};
 }}});await core.ensureReady();
 const server=http.createServer((req,res)=>core.handle(req,res,new URL(req.url,'http://localhost'),{ownerSession:true,actor:'fixture'}));await new Promise(r=>server.listen(0,'127.0.0.1',r));
 t.after(async()=>{await new Promise(r=>server.close(r));sqlite.close();await pg.close();fs.rmSync(home,{recursive:true,force:true});});
 const base='http://127.0.0.1:'+server.address().port,run=async()=>{const r=await fetch(base+'/api/v2/modules/stream-organize',{method:'POST',headers:{'x-repo-board':'1','content-type':'application/json'},body:JSON.stringify({async:false,createTasks:false,syncFirst:true,maxItems:10})});assert.equal(r.status,200);return r.json();};
 const mk=(id,version,type,text,resources,digest=null,minute=0)=>sqlite.prepare('INSERT OR REPLACE INTO queue VALUES(?,?,?,?,?,?,?)').run(id,Date.UTC(2026,11,26,0,minute),version,JSON.stringify({type,text,resources,links:[]}),digest,0,0);
 const row=async id=>(await query('SELECT * FROM inspirations WHERE external_key=$1',[id])).rows[0];
 const fixtureFile=(key,content)=>fs.writeFileSync(path.join(home,sha(key).slice(0,24)+'.png'),content);
 const patchEvidence=async (id,ctx)=>query('UPDATE inspirations SET context=$1::jsonb WHERE external_key=$2',[JSON.stringify(ctx),id]);
 // Actual resource keys in SQLite; only A exists on disk. Upstream aggregate
 // legitimately references A but contains no source-bound per-picture record.
 mk('post','v1','post','完整原始富文本：讨论验收规则和具体费用',['img_a','img_b'],1,100);
 mk('text','v1','text','完全不同的纯文字业务需求',[],null,1);
 sqlite.prepare('INSERT INTO digests VALUES(?,?,?,?,?)').run(1,'图片想法','观点','素材证据\n图1：'+noteA,JSON.stringify(['post']));
 fixtureFile('img_a','synthetic bytes A');await core.syncInbox();let r=await row('post');
 assert.equal(r.context.image_source.expected.length,2);assert.equal(r.attachments.length,1);assert.equal(r.context.image_source.expected[1].content_version,'');
 assert.equal(mediaPendingReason(r),'image');assert.equal(r.context.image_evidence.length,0);
 const ea={source_id:r.context.image_source.source_id,...r.context.image_source.expected[0],text:noteA,evidence_source:'synthetic-direct'};
 await patchEvidence('post',{...r.context,image_evidence:[ea],image_insight:noteA});
 let outcome=await run();assert.ok(outcome.media_waiting>=1);assert.ok(calls.some(x=>x.includes('完全不同的纯文字业务需求')));assert.ok(!calls.some(x=>x.includes('完整原始富文本')));
 r=await row('post');assert.equal(r.triage_status,'unprocessed');assert.match(r.context.image_insight,/真实图A/);
 // Download alone is not successful visual recognition.
 fixtureFile('img_b','synthetic bytes B');await core.syncInbox();r=await row('post');assert.equal(r.attachments.length,2);assert.equal(mediaPendingReason(r),'image');assert.equal(r.context.image_evidence.length,1);
 const eb={source_id:r.context.image_source.source_id,...r.context.image_source.expected[1],text:noteB,evidence_source:'synthetic-direct'};
 await patchEvidence('post',{...r.context,image_evidence:[...r.context.image_evidence,eb]});
 await core.syncInbox();r=await row('post');assert.equal(mediaPendingReason(r),'');assert.match(r.context.image_insight,/真实图B/);
 assert.equal((await run()).media_waiting,0);assert.ok(calls.some(x=>x.includes('真实图A')&&x.includes('真实图B')&&x.includes('完整原始富文本')));
 // Parent message version changes; same A key/bytes must retain its receipt,
 // same B key but revised content loses only its receipt.
 fixtureFile('img_b','synthetic revised bytes B');mk('post','v2','post','完整原始富文本：修改图B，其他信息保留',['img_a','img_b'],null,100);
 await core.syncInbox();r=await row('post');assert.equal(r.context.image_source.message_version,'v2');assert.equal(r.context.image_evidence.length,1);assert.equal(r.context.image_evidence[0].image_id,ea.image_id);assert.equal(mediaPendingReason(r),'image');assert.match(r.context.image_insight,/真实图A/);assert.doesNotMatch(r.context.image_insight,/真实图B/);assert.match(r.detail,/其他信息保留/);
 assert.doesNotMatch(JSON.stringify(r.context),/img_a|img_b/);
 // Single-image real-current digest (only exact source ref and image ordinal)
 // still produces verifiable legacy-compatible evidence; no arbitrary caption.
 mk('single','v1','image','唯一单图',['img_single'],2,200);fixtureFile('img_single','synthetic single');
 sqlite.prepare('INSERT INTO digests VALUES(?,?,?,?,?)').run(2,'单图','结论','素材证据\n图1：单图真实展示工序和实际成本',JSON.stringify(['single']));
 await core.syncInbox();assert.equal(mediaPendingReason(await row('single')),'');
});
