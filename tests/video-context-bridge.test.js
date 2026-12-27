'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),http=require('node:http');
const {DatabaseSync}=require('node:sqlite');
const {createCoreApi}=require('../core-api');
const {create:panelCreate}=require('../video');
const {createHistory}=require('../video-history');
const {create:relayCreate,idOf}=require('../idea-relay');
const {create:bridgeCreate,sourceSignature}=require('../video-context-bridge');
const {mediaPendingReason}=require('../core-api/stream-input');
const owner='fixture-owner',url='https://www.bilibili.com/video/BV1bP41177cf',short='https://b23.tv/fixture99';
const item={id:'BV1bP41177cf',url,title:'合成公开视频的完整标题',origin:'feishu'};
const transcript='这是已经实际转写的合成测试原文：客户说要验证实际流程。',summary='依据本视频内容核对业务需求。',saved='https://github.com/example/private/notes';
async function setup(t){
  const {PGlite}=require(process.env.GPM_RADAR_TEST_PGLITE);
  const pg=new PGlite();
  await pg.exec('CREATE TABLE blobs(key text PRIMARY KEY,content text,encoding text,size integer,updated_at timestamptz)');
  async function query(s,p){if(!p&&s.includes('CREATE TABLE IF NOT EXISTS api_tokens')){await pg.exec(s);return {rows:[],rowCount:0};}const r=await pg.query(s,p);return {...r,rowCount:r.affectedRows??r.rows.length};}
  const pool={query,connect:async()=>({query,release(){}})};
  const home=fs.mkdtempSync(path.join(os.tmpdir(),'gpm-video-bridge-')),file=path.join(home,'inbox.sqlite3');
  const sqlite=new DatabaseSync(file);
  sqlite.exec('CREATE TABLE source(id INTEGER,chat TEXT,uid TEXT,start INTEGER,cursor INTEGER); CREATE TABLE queue(id TEXT,created INTEGER,version TEXT,payload TEXT,digest INTEGER,retry_at INTEGER,attempts INTEGER); CREATE TABLE media(url TEXT,detail TEXT);');
  sqlite.prepare('INSERT INTO source VALUES(?,?,?,?,?)').run(1,'oc_synthetic','ou_synthetic',1,2);
  function queue(id,links){sqlite.prepare('INSERT INTO queue VALUES(?,?,?,?,?,?,?)').run(id,Date.now(),'v1',JSON.stringify({type:'video_followup',text:'待解析视频材料',links}),null,0,0);}
  const source=()=>sourceSignature(sqlite);
  let writes=Promise.resolve();
  async function store(key,obj){const b=Buffer.from(JSON.stringify(obj));await query(`INSERT INTO blobs VALUES($1,$2,'base64',$3,now()) ON CONFLICT(key) DO UPDATE SET content=EXCLUDED.content,size=EXCLUDED.size,updated_at=now()`,[key,b.toString('base64'),b.length]);}
  async function read(key){await writes;const r=await query('SELECT content FROM blobs WHERE key=$1',[key]);return r.rows.length?Buffer.from(r.rows[0].content,'base64'):null;}
  const history=createHistory(home,{readCommitted:target=>read(path.relative(home,target))}),save=history.save;
  history.save=(who,job)=>{save(who,job);const key='video-history/'+who+'/'+job.item.id+'.json';const record=JSON.parse(fs.readFileSync(path.join(home,key),'utf8'));writes=writes.then(()=>store(key,record));};
  let binding={owner,activeOwner:owner,device:'cloud',tag:'test-bound'},asr=0,llm=0,archives=0,state={};
  const panel=panelCreate({history,run:async(action,_url,emit)=>{if(action==='single')emit({kind:'overview',main:item});else{asr++;emit({kind:'text',text:transcript,method:'fixture-asr'});}},
    summarize:async()=>{llm++;return summary;},archive:async()=>{archives++;return saved;}});
  const relay=relayCreate({panel,history,pool:{videoReports:()=>({})},read:()=>state,save:(_,next)=>{state=next;const snapshot=JSON.parse(JSON.stringify(next));writes=writes.then(()=>store('idea-relay-'+owner+'.json',snapshot));}});
  const bridge=bridgeCreate({history,configuredFile:file,activeBinding:async()=>binding,readRelay:async who=>{const b=await read('idea-relay-'+who+'.json');return b?JSON.parse(String(b)):{};}});
  const core=createCoreApi({pool,enableTimers:false,inboxDbPath:file,resolveVideoEvidence:bridge,logger:{warn(){},log(){}}});
  await core.ensureReady();
  t.after(async()=>{await writes;sqlite.close();await pg.close();fs.rmSync(home,{recursive:true,force:true});});
  return {file,sqlite,source,queue,store,read,history,relay,bridge,core,pool,counts:()=>[asr,llm,archives],binding:v=>{binding=v;},
    async tick(){await relay.tick(owner,{unfinished:[short]});for(let i=0;i<30;i++){await new Promise(r=>setImmediate(r));await writes;if(state[idOf(short)]?.archived)break;await relay.tick(owner,{unfinished:[short]});}await writes;},
    async resolve(urls){return bridge({file,source:source(),urls});},
    async inspiration(id){return (await query('SELECT * FROM inspirations WHERE external_key=$1',[id])).rows[0];}};
}
const opts={skip:!process.env.GPM_RADAR_TEST_PGLITE};
test('actual SQLite queue → existing mock ASR/summary/archive relay → committed PG blobs → real sync → A2-ready material, idempotent and owner read-back',opts,async t=>{
  const f=await setup(t);f.queue('fixture-row',[short]);
  let modelCalls=0;
  f.core.setAI({streamChat:async(messages,options)=>{
    modelCalls++;assert.match(messages[0].content,/客户说要验证实际流程/);
    const text=JSON.stringify({groups:[{indexes:[0],title:'真实视频验证',summary:'核对业务需求及实际流程',direction:'做产品',category:'效率工具',noise:false,is_project:true}]});
    assert.ok(options.acceptText(text));return {text,model:'fixture',provider:'fixture'};
  },parseJsonLoose:JSON.parse});
  const server=http.createServer((req,res)=>f.core.handle(req,res,new URL(req.url,'http://localhost'),{ownerSession:true,actor:'fixture-owner'}));
  await new Promise(r=>server.listen(0,'127.0.0.1',r));
  t.after(()=>new Promise(r=>server.close(r)));
  const run=async(syncFirst=false)=>{const response=await fetch('http://127.0.0.1:'+server.address().port+'/api/v2/modules/stream-organize',{
    method:'POST',headers:{'x-repo-board':'1','content-type':'application/json'},body:JSON.stringify({async:false,maxItems:1,createTasks:false,syncFirst})});
    assert.equal(response.status,200);return response.json();};
  await f.core.syncInbox();let r=await f.inspiration('fixture-row');
  assert.equal(mediaPendingReason(r),'video');assert.equal(r.context?.videos,undefined);
  const waiting=await run();assert.equal(waiting.media_waiting,1);assert.equal(modelCalls,0);
  await f.tick();assert.deepEqual(f.counts(),[1,1,1]);
  const durable=JSON.parse(String(await f.read('video-history/'+owner+'/'+item.id+'.json')));
  assert.equal(durable.text,transcript);assert.equal(durable.summary,summary);assert.equal(durable.saved,saved);
  // A pseudo-transcript containing only URLs must not suppress recovery.
  f.sqlite.prepare('INSERT INTO media VALUES(?,?)').run(short,JSON.stringify({title:item.title,text:'https://example.test/a https://example.test/b',summary:'旧伪证摘要'}));
  const resumed=await run(true);assert.equal(resumed.media_waiting,0);assert.equal(resumed.modules_created,1);assert.equal(modelCalls,1);
  r=await f.inspiration('fixture-row');
  assert.equal(mediaPendingReason(r),'');assert.equal(r.context.videos[0].url,short);assert.equal(r.context.videos[0].transcript,transcript);
  assert.equal(r.context.videos[0].summary,summary);assert.equal(r.context.videos[0].evidence_source,'gpm-history');
  assert.doesNotMatch(JSON.stringify(r.context),/ou_synthetic|oc_synthetic|private\/notes|fixture-owner/);
  const module=await f.core.service.getModuleDetail(r.module_id,true);
  assert.equal(module.members.find(m=>m.id===r.id).video_summaries[0].transcript,transcript);
  const again=await f.core.syncInbox();assert.equal(again.written,0);assert.deepEqual(f.counts(),[1,1,1]);
  f.sqlite.prepare("UPDATE queue SET payload=?,version='v2' WHERE id='fixture-row'").run(JSON.stringify({type:'video_followup',links:['https://www.douyin.com/video/12345678']}));
  await f.core.syncInbox();const edited=await f.inspiration('fixture-row');
  assert.equal(mediaPendingReason(edited),'video');assert.deepEqual(edited.context.videos,[]);
});
test('no cross-owner, title-only, missing archive, wrong part, mismatched short mapping, missing or changed source',opts,async t=>{
  const f=await setup(t),fixture={item,text:transcript,summary,saved};
  const key='video-history/'+owner+'/'+item.id+'.json';
  await f.store('video-history/other-owner/'+item.id+'.json',fixture);
  assert.equal((await f.resolve([url])).size,0);
  for(const bad of [{...fixture,text:item.title},{...fixture,text:url},{...fixture,saved:''},{...fixture,summary:transcript},{...fixture,item:{...item,origin:'panel'}},{...fixture,item:{...item,url:url+'?p=2'}}]){
    await f.store(key,bad);assert.equal((await f.resolve([url])).size,0);
  }
  await f.store(key,fixture);assert.equal((await f.resolve([url])).size,1);
  assert.equal((await f.resolve([short])).size,0);
  await f.store('idea-relay-'+owner+'.json',{[idOf(short)]:{url:'https://b23.tv/not-the-same',videoId:item.id,done:true}});
  assert.equal((await f.resolve([short])).size,0);
  await f.store('idea-relay-'+owner+'.json',{[idOf(short)]:{url:short,videoId:item.id,done:true}});
  assert.equal((await f.resolve([short])).size,1);
  for(const ambiguous of [url+'?p=2',url+'?p=abc',url+'?p=1&p=2',url+'?cid=5678',short+'?p=2'])assert.equal((await f.resolve([ambiguous])).size,0);
  f.binding({owner,activeOwner:'other',device:'cloud',tag:'test-bound'});assert.equal((await f.resolve([url])).size,0);
  f.binding({owner,activeOwner:owner,device:'cloud',tag:'test-bound'});
  f.sqlite.prepare('INSERT INTO source VALUES(?,?,?,?,?)').run(2,'oc_other','ou_other',1,2);
  f.queue('blocked-row',[url]);await f.core.syncInbox();const r=await f.inspiration('blocked-row');
  assert.equal(mediaPendingReason(r),'video');assert.equal((await f.resolve([url])).size,0);
});

test('source message edit during durable history lookup never attaches stale media',opts,async t=>{
  const f=await setup(t);f.queue('race-edit',[url]);
  await f.store('video-history/'+owner+'/'+item.id+'.json',{item,text:transcript,summary,saved});
  f.core.setVideoEvidenceResolver(async input=>{
    const entries=await f.bridge(input);
    assert.equal(entries.size,1);
    f.sqlite.prepare("UPDATE queue SET payload=?,version='v2' WHERE id='race-edit'").run(JSON.stringify({type:'video_followup',links:['https://www.douyin.com/video/12345678']}));
    return entries;
  });
  await f.core.syncInbox();assert.equal((await f.inspiration('race-edit')).context.videos,undefined);
  f.core.setVideoEvidenceResolver(f.bridge);await f.core.syncInbox();
  const edited=await f.inspiration('race-edit');assert.equal(edited.context.videos,undefined);assert.equal(mediaPendingReason(edited),'video');
});

test('owner/account switch during actual committed-history read discards complete batch',opts,async t=>{
  const f=await setup(t);f.queue('owner-race',[url]);
  await f.store('video-history/'+owner+'/'+item.id+'.json',{item,text:transcript,summary,saved});
  const committed=f.history.committed;
  f.history.committed=async(...args)=>{const record=await committed(...args);f.binding({owner:'another',activeOwner:'another',device:'cloud',tag:'other-tag'});return record;};
  await f.core.syncInbox();
  const r=await f.inspiration('owner-race');assert.equal(mediaPendingReason(r),'video');assert.equal(r.context.videos,undefined);
});
