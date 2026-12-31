'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),http=require('node:http');
const ready=require('../core-api/distill-ready'),source=require('../core-api/distill-source');
const ai=require('../core-api/ai-organize'),{videoNote}=require('../core-api/video-feedback');
const {createHistory}=require('../video-history');
const {mapQueueRow}=require('../core-api/inbox-sync');
const url='https://www.youtube.com/watch?v=abcdefghijk',id='yt-abcdefghijk';
const wrongUrl='https://www.youtube.com/watch?v=abcdefghijx',wrongId='yt-abcdefghijx';
const end='末尾哨兵：最终验证条件不能遗漏。🧪';
const long='前文'.repeat(859)+'。'+end;
const text='合成视频原话，逐条核对证据与输出。'.repeat(135)+end;
const summary='总结应包含实际方法、目标与局限。'.repeat(30)+'独立总结末尾：不能虚构结论。';
const record={item:{id,title:'合成视频',url,private_metadata:'NOT_A_SOURCE_FIELD'},text,summary,method:'ASR'};
const fixture=(id,more={})=>({id,title:'合成测试题',detail:'这是可以实际核对的短原文。',summary:'测试摘要',kind:'text',urls:[],attachments:[],context:{},module_id:null,triage_status:'unprocessed',...more});
function mediaRow(rowId,u,rec,more={}){
  return fixture(rowId,{kind:'video',detail:'查看实际视频。',urls:[u],context:{videos:[videoNote(rec,u)]},...more});
}
test('regression: old preview clips long stored detail and archived transcript; full-source manifest does not',async()=>{
  const r=fixture('long',{detail:long,source_created_at:'2026-01-01T00:00:00Z'});
  assert.ok(!ai.buildTranscript([r],true).includes(end));
  const v=videoNote(record,url);assert.ok(v.sourceHash&&v.noteHash);
  assert.ok(!JSON.stringify(v).includes(end));
  const d=await source.makeReader({loadArchive:()=>record}).resolve(mediaRow('v',url,record));
  assert.equal(d.parts.find(p=>p.kind==='video_transcript').text,text);
  assert.equal(d.parts.find(p=>p.kind==='video_summary').text,summary);
  assert.equal(d.required,true);
  assert.match(d.parts.find(p=>p.kind==='video_transcript').text,/末尾哨兵/);
  assert.ok(!JSON.stringify(d).includes('NOT_A_SOURCE_FIELD'));
  const clipped=fixture('legacy-truncated',{detail:'测试'.repeat(15000)});
  await assert.rejects(source.makeReader().resolve(clipped),e=>e.sourceReason==='full_original_missing');
  const mapped=mapQueueRow({id:'synthetic',created:Date.now(),payload:JSON.stringify({text:'可核对的实际内容'.repeat(5000)})},new Map(),'');
  assert.ok(mapped.detail.length>30000);
  assert.equal(mapped.context.source_text.sha256,ready.hash(mapped.detail));
  assert.equal(mapped.context.source_text.complete,true);
});
test('actual SQLite keyed source lookup: full upstream article and ASR+summary, missing or hash changed held',async()=>{
  const {DatabaseSync}=require('node:sqlite');
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'distill-source-sqlite-')),dbPath=path.join(dir,'fixture.sqlite'),db=new DatabaseSync(dbPath);
  const article='https://example.org/article',body='实际作者正文，说明工作分段的具体原理。'.repeat(50)+end;
  try{
    db.exec('CREATE TABLE media(url TEXT PRIMARY KEY,detail TEXT)');
    const a={method:'图文正文',title:'作者合成文章',text:body};
    const b={method:'ASR',title:'合成字幕',text,summary};
    const insert=db.prepare('INSERT INTO media(url,detail) VALUES(?,?)');
    insert.run(article,JSON.stringify(a));insert.run(url,JSON.stringify(b));
    const map=(kind,u,m)=>({...fixture('x'),...mapQueueRow({id:'x',created:Date.now(),payload:JSON.stringify({type:kind,links:[u],text:'原始附言'})},new Map(),'',{media:new Map([[u,m]]),digests:new Map(),byId:new Map(),withText:[]})});
    const reader=source.makeReader({inboxDbPath:dbPath});
    assert.equal((await reader.resolve(map('text',article,a))).parts.find(p=>p.kind==='source_body').text,body);
    const v=await reader.resolve(map('video',url,b));
    assert.equal(v.parts.find(p=>p.kind==='video_transcript').sha256,ready.hash(text));
    assert.equal(v.parts.find(p=>p.kind==='video_summary').text,summary);
    db.prepare('UPDATE media SET detail=? WHERE url=?').run(JSON.stringify({...a,text:body+'已变'}),article);
    await assert.rejects(reader.resolve(map('text',article,a)),e=>e.sourceReason==='full_source_hash_mismatch');
    db.prepare('DELETE FROM media WHERE url=?').run(url);
    await assert.rejects(reader.resolve(map('video',url,b)),e=>e.sourceReason==='full_media_missing');
  }finally{db.close();fs.rmSync(dir,{recursive:true,force:true});}
});
test('real HTTP+SQL: complete page delivery, exact Unicode/hashes, separate archive texts, scope, atomic hold',{skip:!process.env.GPM_RADAR_TEST_PGLITE},async()=>{
  const {PGlite}=require(process.env.GPM_RADAR_TEST_PGLITE),db=new PGlite();
  const query=async(s,p)=>!p&&s.includes('CREATE TABLE IF NOT EXISTS api_tokens')?(await db.exec(s),{rows:[],rowCount:0}):db.query(s,p);
  const pool={query,connect:async()=>({query,release(){}})};
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'distill-source-http-'));
  const archive=createHistory(dir),owner='testowner',lookedUp=new Set();
  archive.save(owner,record);
  const otherRecord={...record,item:{id:wrongId,url:wrongUrl,title:'不应归档材料'},text:text+'变更后的其他原文'};
  // Archive and stored receipt disagree. Its old auto-group must stay intact.
  archive.save(owner,otherRecord);
  const core=require('../core-api/http').createCoreApi({pool,enableTimers:false,inboxDbPath:path.join(dir,'missing.sqlite'),logger:{warn(){}},distillBackupDir:path.join(dir,'backups'),loadDistillArchive:vid=>{lookedUp.add(vid);return archive.get(owner,vid);}});
  await core.ensureReady();
  const t=await core.service.createToken({name:'synthetic source reader',scopes:['quest:write']});
  const other=await core.service.createToken({name:'other synthetic',scopes:['quest:write']});
  const denied=await core.service.createToken({name:'radar-only',scopes:['radar:read']});
  const add=async(r)=>query(`INSERT INTO inspirations(id,external_key,title,summary,detail,kind,urls,attachments,context,module_id,triage_status)
 VALUES($1,$1,$2,$3,$4,$5,$6::jsonb,$7::jsonb,$8::jsonb,$9,$10)`,[r.id,r.title,r.summary,r.detail,r.kind,JSON.stringify(r.urls),JSON.stringify(r.attachments),JSON.stringify(r.context),r.module_id,r.triage_status]);
  await query("INSERT INTO idea_modules(id,title,clustered_by) VALUES('blocked','synthetic group','auto')");
  const badNote=videoNote({...record,item:{...record.item,id:wrongId,url:wrongUrl}},wrongUrl);
  for(const r of [fixture('long',{detail:long}),fixture('short'),mediaRow('video',url,record),fixture('blocked-good',{module_id:'blocked'}),fixture('blocked-video',{module_id:'blocked',kind:'video',urls:[wrongUrl],context:{videos:[badNote]}})])await add(r);
  const server=http.createServer((req,res)=>core.handle(req,res,new URL(req.url,'http://localhost'),{ownerSession:false,trustedBoard:false}));
  await new Promise(r=>server.listen(0,'127.0.0.1',r));
  const base='http://127.0.0.1:'+server.address().port,route='/api/v2/modules/distill';
  const request=async(p,token=t,body)=>{const r=await fetch(base+p,{method:body?'POST':'GET',headers:{...(token?{authorization:'Bearer '+token.token}:{}),...(body?{'content-type':'application/json'}:{})},body:body?JSON.stringify(body):undefined});return {status:r.status,json:await r.json()};};
  const take=()=>request(route+'?ready_only=1');
  const page=(s,item,part,offset=0,limit=8000,token=t,more={})=>request(route+'/source?'+new URLSearchParams({snapshot_id:s.snapshot_id,index:item.index,source_version:item.source_version,part,offset,limit,...more}),token);
  const payload=s=>({snapshot_id:s.snapshot_id,groups:[{title:'Synthetic test',summary:'Test-only text',direction:'做产品',category:'效率工具',indexes:s.items.map(i=>i.index)}]});
  const state=async()=>JSON.stringify((await query('SELECT id,module_id,triage_status FROM inspirations ORDER BY id')).rows);
  async function readAll(s,verify,filter=()=>true){
    for(const item of s.items.filter(i=>i.full_source_required)){
      for(const part of item.source_parts.filter(filter)){
        let offset=0,assembled='';
        do{
          const r=await page(s,item,part.part,offset,1000);assert.equal(r.status,200,JSON.stringify(r.json));
          assert.equal(r.json.offset,offset);assert.equal(r.json.receipt,'server_delivery_only');
          assembled+=r.json.text;offset=r.json.next_offset;
        }while(offset!==null);
        assert.equal(Array.from(assembled).length,part.chars);
        assert.equal(ready.hash(assembled),part.sha256);
        if(verify)verify(item,part,assembled);
      }
    }
  }
  try {
    const before=await state(),first=await take();
    assert.equal(first.status,200);const s=first.json;
    assert.equal(s.selected_count,3);assert.equal(s.pending_count,2);assert.ok(s.transcript_preview_only);
    assert.ok(s.held.some(h=>h.id==='blocked-video'&&h.reasons.includes('full_source_hash_mismatch')));
    assert.ok(s.held.some(h=>h.id==='blocked-good'&&h.reasons.includes('cluster_member_not_ready')));
    const l=s.items.find(i=>i.id==='long'),v=s.items.find(i=>i.id==='video');
    assert.equal(l.full_source_required,true);assert.equal(v.full_source_required,true);
    assert.ok(!l.text.includes(end));assert.ok(!s.transcript.includes(end));
    assert.equal(s.items.find(i=>i.id==='short').full_source_required,false);
    assert.equal((await page(s,l,0,0,1000,other)).status,409);
    assert.equal((await page(s,l,0,0,1000,denied)).status,403);
    assert.equal((await page(s,l,0,0,1000,null)).status,401);
    assert.equal((await page(s,l,0,0,1000,t,{source_version:'wrong'})).status,409);
    for(const params of [{index:999},{part:999},{offset:-1},{offset:999999},{limit:12001},{videoId:'yt-zzzzzzzzzzz'}])assert.equal((await page(s,l,0,0,1000,t,params)).status,400);
    assert.equal((await page(s,l,0,100,1000)).json.code,'SOURCE_PAGE_GAP');
    await query("UPDATE inspirations SET detail='素材正文已经变更' WHERE id='long'");
    assert.equal((await page(s,l,0,0,1000)).json.code,'STALE_READY_SNAPSHOT');
    await query("UPDATE inspirations SET detail=$1 WHERE id='long'",[long]);
    const now=Date.now;
    try{Date.now=()=>now()+31*60*1000;assert.equal((await page(s,l,0,0,1000)).status,409);}
    finally{Date.now=now;}
    assert.equal((await request(route,t,payload(s))).json.code,'SOURCE_READ_INCOMPLETE');
    const partial=await page(s,l,0,0,1000);assert.equal(partial.status,200);
    assert.equal((await request(route,t,payload(s))).json.code,'SOURCE_READ_INCOMPLETE');assert.equal(await state(),before);
    const retried=await page(s,l,0,0,1000);assert.equal(retried.json.text,partial.json.text);
    await readAll(s,(item,part,data)=>{
      if(item.id==='long'&&part.kind==='stored_message')assert.equal(data,long);
      if(part.kind==='video_transcript')assert.equal(data,text);
      if(part.kind==='video_summary')assert.equal(data,summary);
      assert.ok(!data.includes('NOT_A_SOURCE_FIELD'));
    },part=>part.kind!=='video_summary');
    assert.equal((await request(route,t,payload(s))).json.code,'SOURCE_READ_INCOMPLETE'); // Only the summary is missing.
    await readAll(s,(_,part,data)=>assert.equal(data,summary),part=>part.kind==='video_summary');
    archive.save(owner,{...record,summary:summary+'归档发生变化'});
    const stale=await request(route,t,payload(s));assert.equal(stale.status,409);assert.equal(await state(),before);
    archive.save(owner,record);
    const fresh=(await take()).json;await readAll(fresh);
    const stored=await request(route,t,payload(fresh));
    assert.equal(stored.status,200,JSON.stringify(stored.json));
    assert.equal(stored.json.items_assigned,3);assert.equal(stored.json.source_delivery_verified,true);assert.equal(stored.json.source_receipt,'server_delivery_only');
    assert.deepEqual((await query("SELECT id,module_id FROM inspirations WHERE id LIKE 'blocked-%' ORDER BY id")).rows.map(r=>[r.id,r.module_id]),[['blocked-good','blocked'],['blocked-video','blocked']]);
    assert.equal((await page(fresh,l,0,0,1000)).status,409);
    assert.deepEqual([...lookedUp].sort(),[id,wrongId].sort()); // No arbitrary archive IDs supplied by requests.
    const legacy=await request(route);assert.equal(legacy.status,200);assert.equal(legacy.json.ready_only,undefined);
    assert.equal(legacy.json.items.some(i=>i.full_source_required!==undefined),false);
  }finally{
    await new Promise(r=>server.close(r));await db.close();
    fs.rmSync(dir,{recursive:true,force:true});
  }
});
