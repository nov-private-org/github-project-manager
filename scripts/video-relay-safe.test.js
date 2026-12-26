const test=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {DatabaseSync}=require('node:sqlite');
const {mergeCloudUnfinished}=require('../idea-library');
const {create:panelCreate}=require('../video');
const {createHistory}=require('../video-history');
const {create:relayCreate,idOf}=require('../idea-relay');
const {mapQueueRow}=require('../core-api/inbox-sync');
const {candidates,writer}=require('../video-router');
const valid='https://www.bilibili.com/video/BV1bP41177cf';
const dy=n=>'https://www.douyin.com/video/'+(12345000+n);
const owner={owner:'owner',device:'cloud',tag:'fixture-verified-by-caller'};
const placeholder='（该视频未识别到语音内容，可能是纯音乐或无人声画面）';
function temp(t){const dir=fs.mkdtempSync(path.join(os.tmpdir(),'gpm-video-safe-'));t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));return dir;}
function sourceDb(t,kind='valid',withMedia=true){
 const file=path.join(temp(t),'inbox.sqlite3'),db=new DatabaseSync(file);
 db.exec('CREATE TABLE queue(payload TEXT,created INTEGER,digest INTEGER,retry_at INTEGER);');
 if(kind!=='missing'){
   db.exec('CREATE TABLE source(id INTEGER,chat TEXT,uid TEXT,start INTEGER,cursor INTEGER)');
   const put=db.prepare('INSERT INTO source VALUES(?,?,?,?,?)');
   put.run(1,kind==='malformed'?'bad':'oc_fixture', 'ou_fixture',1,2);
   if(kind==='multiple')put.run(2,'oc_other','ou_other',1,2);
 }
 if(withMedia)db.exec('CREATE TABLE media(url TEXT,detail TEXT)');
 const old=process.env.GPM_INBOX_DB;process.env.GPM_INBOX_DB=file;
 t.after(()=>{if(old===undefined)delete process.env.GPM_INBOX_DB;else process.env.GPM_INBOX_DB=old;});
 t.after(()=>db.close());
 return {file,db,add:(links,digest=null,retry=0)=>db.prepare('INSERT INTO queue VALUES(?,?,?,?)').run(JSON.stringify({type:'video_followup',text:'DO_NOT_EXPOSE_TEXT',links}),Date.now(),digest,retry)};
}
test('already-authorized single Feishu source, no Mac needed, pending URL and real evidence dedupe',t=>{
 const {file,db,add}=sourceDb(t);
 add([valid+'?tracking=1',valid,dy(1),'https://localhost/','https://www.bilibili.com.bad/video/BV1bP41177cf']);
 add([dy(2),dy(3),dy(4),dy(5),dy(6)]);
 add([dy(7)],1); add([dy(8)],null,Math.floor(Date.now()/1000)+3600);
 const put=db.prepare('INSERT INTO media VALUES(?,?)');
 put.run(dy(2),JSON.stringify({title:'title',text:'transcript only'}));
 put.run(dy(3),JSON.stringify({title:'title',summary:'summary only'}));
 put.run(dy(4),JSON.stringify({title:'title',text:'real transcript',summary:'real summary'}));
 put.run(dy(5),JSON.stringify({title:'title',text:placeholder,summary:'old summary'}));
 put.run(dy(6),JSON.stringify({title:'title',text:'real transcript',summary:'title'}));
 const result=mergeCloudUnfinished({offline:true,unfinished:[valid,dy(4),dy(9)]},file,owner,'owner');
 assert.equal(result.localScan.state,'ready');
 assert.deepEqual(new Set(result.unfinished),new Set([valid,dy(1),dy(2),dy(3),dy(5),dy(6),dy(9)]));
 assert.equal(result.localScan.alreadyMedia,1);
 assert.doesNotMatch(JSON.stringify(result),/oc_fixture|ou_fixture|DO_NOT_EXPOSE_TEXT/);
});
for(const kind of ['missing','multiple','malformed'])test('invalid source '+kind+' blocks local URLs but retains authenticated peer',t=>{
 const {file,add}=sourceDb(t,kind,false);add([dy(1)]);
 const result=mergeCloudUnfinished({unfinished:[valid]},file,owner,'owner');
 assert.deepEqual(result.unfinished,[valid]);assert.equal(result.localScan.state,'blocked');
 assert.doesNotMatch(JSON.stringify(result),/oc_fixture|ou_fixture/);
});
test('wrong owner/device/path fail closed; cloud pure collector works with no media table',t=>{
 const {file,add}=sourceDb(t,'valid',false);add([dy(1)]);
 assert.deepEqual(mergeCloudUnfinished({unfinished:[valid]},file,owner,'other').unfinished,[]);
 assert.deepEqual(mergeCloudUnfinished({unfinished:[valid]},file,{...owner,device:'desktop'},'owner').unfinished,[]);
 assert.deepEqual(mergeCloudUnfinished({unfinished:[valid]},file+'.other',owner,'owner').unfinished,[valid]);
 assert.equal(mergeCloudUnfinished({},file,owner,'owner').unfinished[0],dy(1));
});
test('GPM context never labels title/transcript fallback as summary or no-voice as transcript',()=>{
 const row={id:'fixture',created:1,payload:JSON.stringify({type:'video_followup',links:[valid]})};
 for(const [payload,transcript,summary] of [
   [{title:'T'},false,false],[{title:'T',text:'original'},true,false],
   [{title:'T',text:'original',summary:'T'},true,false],
   [{title:'T',text:'original',summary:'original'},true,false],
   [{title:'T',text:placeholder,summary:'note'},false,true],
   [{title:'T',text:'original',summary:'actual note'},true,true]]){
   const idx={digests:new Map(),byId:new Map(),withText:[],media:new Map([[valid,payload]])};
   const [v]=mapQueueRow(row,new Map(),'/tmp',idx).context.videos;
   assert.equal(v.transcript_available,transcript);assert.equal(v.summary_available,summary);
   assert.equal(v.summary,summary?payload.summary:'');
 }
});
const item={id:'BV1bP41177cf',url:valid,title:'fixture'};
const done=()=>new Promise(resolve=>setImmediate(resolve));
function fixture(t,{text='real transcript',summarize,archive}={}){
 const history=createHistory(temp(t));let asr=0,llm=0,archives=0;
 const panel=panelCreate({history,run:async(action,url,emit)=>{
   if(action==='single')emit({kind:'overview',main:item});
   else {asr++;emit({kind:'text',text});}
 },summarize:async(...args)=>{llm++;return summarize?summarize(...args):'summary';},
 archive:async(...args)=>{archives++;return archive?archive(...args):'https://github.com/example/notes';}});
 let state={},now=1000000;
 const relay=relayCreate({panel,history,pool:{videoReports:()=>({})},read:()=>state,save:(_,s)=>state=s,now:()=>now});
 return {panel,history,relay,counts:()=>[asr,llm,archives],row:()=>state[idOf(valid)],advance:()=>now+=301000};
}
test('no-voice placeholder never triggers model, archive or done; ordinary auto relay does not loop it',async t=>{
 const f=fixture(t,{text:placeholder}),s={unfinished:[valid]};
 await f.relay.tick('owner',s);await done();await f.relay.tick('owner',s);
 assert.equal(f.row().done,false);assert.equal(f.row().blocked,true);
 f.advance();await f.relay.tick('owner',s);assert.deepEqual(f.counts(),[1,0,0]);
 assert.equal(f.history.index('owner').get(item.id).hasText,false);
});
test('failure retry after cooldown reuses real transcript and then only completes with saved summary',async t=>{
 let n=0;const f=fixture(t,{summarize:()=>++n===1?undefined:'actual summary'}),s={unfinished:[valid]};
 await f.relay.tick('owner',s);await done();await f.relay.tick('owner',s);
 assert.equal(f.row().done,false);assert.equal(f.row().failed,true);assert.deepEqual(f.counts(),[1,1,0]);
 await f.relay.tick('owner',s);assert.deepEqual(f.counts(),[1,1,0]);
 f.advance();await f.relay.tick('owner',s);await done();await f.relay.tick('owner',s);
 assert.equal(f.row().done,true);assert.equal(f.history.get('owner',item.id).summary,'actual summary');
 await f.relay.tick('owner',s);assert.deepEqual(f.counts(),[1,2,1]);
});
test('archive failure stays pending; retry does not transcribe or summarize again',async t=>{
 let n=0;const f=fixture(t,{archive:()=>++n===1?undefined:'https://github.com/example/notes'}),s={unfinished:[valid]};
 await f.relay.tick('owner',s);await done();await f.relay.tick('owner',s);assert.equal(f.row().done,false);
 assert.deepEqual(f.counts(),[1,1,1]);f.advance();await f.relay.tick('owner',s);await done();await f.relay.tick('owner',s);
 assert.equal(f.row().done,true);assert.deepEqual(f.counts(),[1,1,2]);
});
test('summary-only imported archive does not claim a full video; re-read actual transcript before completion',async t=>{
 const f=fixture(t);f.history.save('owner',{item,summary:'old archive summary',saved:'https://github.com/example/old'});
 assert.equal(f.history.index('owner').get(item.id).videoComplete,false);
 const queued=await f.panel('owner','inboxVideo',{url:valid});assert.notEqual(queued.status,'完成');
 await done();const r=f.panel('owner','inboxProgress',{videoId:item.id});
 assert.equal(r.status,'完成');assert.equal(r.hasText,true);assert.equal(r.hasSummary,true);assert.equal(r.videoComplete,true);
 assert.equal(f.history.get('owner',item.id).legacy.summary,'old archive summary');
 assert.deepEqual(f.counts(),[1,1,1]);
});
test('old archived relay missing current transcript is not counted or silently reprocessed',async t=>{
 const history=createHistory(temp(t));history.save('owner',{item,summary:'legacy only',saved:'https://github.com/example'});
 let state={[idOf(valid)]:{url:valid,videoId:item.id,archived:true,done:true,stage:'old'}},calls=0;
 const relay=relayCreate({panel:()=>{calls++;throw Error()},history,pool:{videoReports:()=>({})},read:()=>state,save:(_,s)=>state=s});
 await relay.tick('owner',{unfinished:[valid]});
 assert.equal(state[idOf(valid)].done,false);assert.equal(calls,0);
});
test('default video route excludes WorkBuddy and paid/unknown monetary probes; explicit gateway still needs positive budget',async()=>{
 const {sources}=require('../provider-probe'),{gatewayModels}=require('../daily-drafts');
 const config={free:true,freeModels:gatewayModels,dailyLimit:100};
 const p=sources.slice(0,2).map(s=>({id:s.id,enabled:true,apiKey:'fixture',dailyLimit:100,baseUrl:s.base,free:true,freeModels:['m'],models:['m']}));
 const probes={modelscope:{ok:true,model:'m'},zhipu:{ok:true,model:'m',delta:1}};
 assert.deepEqual(candidates(config,p,probes).map(r=>r.id),['modelscope']);
 assert.deepEqual(candidates(config,p,{...probes,zhipu:{ok:true,model:'m'}}).map(r=>r.id),['modelscope']);
 assert.deepEqual(candidates(config,p.map(x=>({...x,free:false})),probes),[]);
 let calls=0;const run=writer({reserve:()=>true,routes:candidates(config,[],{},{allowWorkBuddy:true}),active:new Set(),workbuddy:async()=>({tokens:undefined,balance:0}),chat:async()=>{calls++;return {texts:'pass'};}});
 assert.equal(await run([],()=>true,()=>()=>{}),undefined);assert.equal(calls,0);
});

test('existing Magpie or direct free configuration uses the shared reservation; no limit, missing reserve, or exhausted quota cannot call',async()=>{
 const {sources}=require('../provider-probe'),{gatewayModels}=require('../daily-drafts');
 const config={free:true,freeModels:gatewayModels,dailyLimit:3};
 const provider={id:'modelscope',enabled:true,apiKey:'fixture',dailyLimit:2,baseUrl:sources[0].base,free:true,freeModels:['m'],models:['m']};
 const probes={modelscope:{ok:true,model:'m'}};
 assert.equal(candidates({...config,dailyLimit:0},[],{},{allowWorkBuddy:true}).length,0);
 assert.equal(candidates(config,[{...provider,dailyLimit:0}],probes).length,0);
 let models=[],reservations=[];
 const reserve=(limits,counters)=>{reservations.push({limits,counters});return true;};
 const base={active:new Set(),workbuddy:async()=>({tokens:20,balance:10}),
   read:async()=>({balance:20}),wait:async()=>{},chat:async(route)=>{models.push(route.id);return {texts:'ok'};}};
 const gatewayRoutes=candidates(config,[],{},{allowWorkBuddy:true}),apiRoutes=candidates({},[provider],probes);
 assert.deepEqual(gatewayRoutes[0].counters,['daily-magpie','video-magpie']);
 assert.equal((await writer({...base,routes:gatewayRoutes,reserve})([],()=>true,()=>()=>{})).model,gatewayModels[0]);
 assert.equal((await writer({...base,routes:apiRoutes,reserve})([],()=>true,()=>()=>{})).model,'modelscope/m');
 assert.deepEqual(models,['workbuddy-ai','modelscope']);
 assert.deepEqual(reservations,[{limits:{'daily-magpie':3},counters:['daily-magpie','video-magpie']},{limits:{modelscope:2},counters:['modelscope']}]);
 await writer({...base,routes:gatewayRoutes})([],()=>true,()=>()=>{});
 await writer({...base,routes:gatewayRoutes,reserve:()=>false})([],()=>true,()=>()=>{});
 await writer({...base,routes:gatewayRoutes,workbuddy:async()=>({tokens:0,balance:0}),reserve})([],()=>true,()=>()=>{});
 assert.equal(models.length,2);assert.equal(reservations.length,2);
});
test('every failed or repair attempt reserves shared limit; no rollback and 429 cannot select second Magpie model',async()=>{
 const {gatewayModels}=require('../daily-drafts');
 const config={free:true,freeModels:gatewayModels,dailyLimit:2};
 const routes=candidates(config,[],{},{allowWorkBuddy:true});
 let used=0,calls=0;
 const reserve=()=>used<2?(used++,true):false;
 const run=writer({routes,active:new Set(),reserve,workbuddy:async()=>({tokens:20,balance:10}),chat:async()=>{calls++;return {texts:'invalid'};}});
 assert.equal(await run([{role:'user',content:'fake'}],()=>false,()=>()=>{}),undefined);
 assert.equal(used,2);assert.equal(calls,2);
 await run([{role:'user',content:'fake'}],()=>true,()=>()=>{});assert.equal(calls,2);
 let errors=0,charged=0;
 const limited=writer({routes,active:new Set(),reserve:()=>{charged++;return true;},workbuddy:async()=>({tokens:20,balance:10}),chat:async()=>{errors++;throw Object.assign(Error('429'),{upstream:429});}});
 await limited([],()=>true,()=>()=>{});assert.equal(errors,1);assert.equal(charged,1);
});

test('archive reread error never confirms old completed flag',async()=>{
 let state={[idOf(valid)]:{url:valid,videoId:item.id,archived:true,done:true,stage:'old'}},calls=0;
 const relay=relayCreate({panel:()=>{calls++;throw Error()},history:{get(){throw Error('read failure')}},pool:{videoReports:()=>({})},read:()=>state,save:(_,s)=>state=s});
 await relay.tick('owner',{unfinished:[]});assert.equal(calls,0);assert.equal(state[idOf(valid)].done,false);
 assert.match(relay.view('owner',{unfinished:[]}).transfers[0].stage,/回读失败/);
});
test('quota refresh error does not reserve or call that route; other explicitly free provider may continue',async()=>{
 const {sources}=require('../provider-probe'),{gatewayModels}=require('../daily-drafts');
 const config={free:true,freeModels:gatewayModels,dailyLimit:4};
 const p={id:'modelscope',enabled:true,apiKey:'fixture',dailyLimit:3,baseUrl:sources[0].base,free:true,freeModels:['m'],models:['m']};
 const routes=candidates(config,[p],{modelscope:{ok:true,model:'m'}},{allowWorkBuddy:true});let paid=[];
 const run=writer({routes,active:new Set(),workbuddy:async()=>{throw Error('quota unavailable');},reserve:(_,ids)=>{paid.push(ids);return true;},read:async()=>({balance:2}),wait:async()=>{},chat:async(route)=>{assert.equal(route.id,'modelscope');return {texts:'valid'};}});
 assert.equal((await run([],()=>true,()=>()=>{})).model,'modelscope/m');
 assert.deepEqual(paid,[['modelscope']]);
});
