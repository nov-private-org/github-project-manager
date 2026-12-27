const test=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {createHistory}=require('../video-history');
const {create:panelCreate}=require('../video');
const {create:relayCreate,idOf}=require('../idea-relay');
const item={id:'BV1bP41177cf',url:'https://www.bilibili.com/video/BV1bP41177cf',title:'fixture'};
const owner='owner',complete={item,text:'original words',summary:'verified summary',saved:'https://github.com/example/private-note'};
const step=()=>new Promise(resolve=>setImmediate(resolve));
function setup(t,{beforeASR,afterASR,afterSummary,afterArchive,read}={}){
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'gpm-durable-test-'));
 t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
 let unavailable=false,asr=0,llm=0,archives=0;
 const fail=()=>unavailable=true;
 const history=createHistory(root,{readCommitted:async target=>{
   assert.equal(target,path.join(root,'video-history',owner,item.id+'.json'));
   if(unavailable)throw Error('mock PG disconnected');
   if(read){const override=read();if(override!==undefined)return override;}
   try{return fs.readFileSync(target);}catch(e){if(e.code==='ENOENT')return null;throw e;}
 }});
 const panel=panelCreate({history,run:async(action,url,emit)=>{
   if(action==='single'){emit({kind:'overview',main:item});beforeASR?.(fail);}
   else {asr++;emit({kind:'text',text:complete.text});afterASR?.(fail);}
 },summarize:async()=>{llm++;afterSummary?.(fail);return complete.summary;},
 archive:async()=>{archives++;afterArchive?.(fail);return complete.saved;}});
 const enqueue=()=>panel(owner,'inboxVideo',{url:item.url});
 const progress=()=>panel(owner,'inboxProgress',{videoId:item.id});
 return {root,history,panel,enqueue,progress,recover:()=>unavailable=false,fail,counts:()=>[asr,llm,archives]};
}
test('a PG cache miss is not absent; read failure prohibits ASR until recovered',async t=>{
 let first=true;const f=setup(t,{beforeASR:fail=>{if(first){first=false;fail();}}});
 await f.enqueue();await step();
 assert.equal((await f.progress()).status,'GPM保存待同步');
 assert.deepEqual(f.counts(),[0,0,0]);
 f.recover();await f.enqueue();await step();
 assert.equal((await f.progress()).videoComplete,true);
 assert.deepEqual(f.counts(),[1,1,1]);
});
test('ASR or summary checkpoint not committed: pause before next stage; resume without repeated work',async t=>{
 for(const hook of ['afterASR','afterSummary']){
   let first=true;const f=setup(t,{[hook]:fail=>{if(first){first=false;fail();}}});
   await f.enqueue();await step();
   assert.equal((await f.progress()).status,'GPM保存待同步');
   assert.deepEqual(f.counts(),hook==='afterASR'?[1,0,0]:[1,1,0]);
   f.recover();await f.enqueue();await step();
   assert.equal((await f.progress()).videoComplete,true);
   assert.deepEqual(f.counts(),[1,1,1]);
 }
});
test('private archive success with failed PG final readback stays pending, then confirms without repeating archive',async t=>{
 const f=setup(t,{afterArchive:fail=>fail()});
 await f.enqueue();await step();
 let r=await f.progress();assert.equal(r.status,'GPM保存待同步');assert.equal(r.videoComplete,false);
 assert.equal(f.history.index(owner).get(item.id).videoComplete,false);
 assert.deepEqual(f.counts(),[1,1,1]);
 f.recover();r=await f.progress();assert.equal(r.status,'完成');assert.equal(r.videoComplete,true);
 assert.equal(f.history.index(owner).get(item.id).videoComplete,true);
 assert.deepEqual(f.counts(),[1,1,1]);
});
test('complete durable cache-miss prevents repeating existing transcript, summary or archive',async t=>{
 const f=setup(t,{read:()=>Buffer.from(JSON.stringify(complete))});
 await f.enqueue();await step();
 assert.equal((await f.progress()).videoComplete,true);
 assert.deepEqual(f.counts(),[0,0,0]);
});
test('committed transcript / summary / archive reference must match, not just be nonempty',async t=>{
 let override;const f=setup(t,{read:()=>override});
 f.history.save(owner,complete);
 for(const field of ['text','summary','saved']){
   override=Buffer.from(JSON.stringify({...complete,[field]:'different'}));
   assert.equal(await f.history.confirmComplete(owner,complete),false);
   assert.equal(f.history.isConfirmed(owner,complete),false);
 }
 override=undefined;
 assert.equal(await f.history.confirmComplete(owner,complete),true);
 f.fail();assert.equal(await f.history.confirmComplete(owner,complete),false);
 assert.equal(f.history.index(owner).get(item.id).videoComplete,false);
});
test('relay marks complete only after direct durable confirmation; old summary-only stays blocked',async t=>{
 const f=setup(t);f.history.save(owner,complete);f.fail();
 let state={[idOf(item.url)]:{url:item.url,videoId:item.id,done:true,archived:true,stage:'old'}};
 const relay=relayCreate({panel:f.panel,history:f.history,pool:{videoReports:()=>({})},read:()=>state,save:(_,next)=>state=next});
 await relay.tick(owner,{unfinished:[item.url]});
 assert.equal(state[idOf(item.url)].done,false);assert.deepEqual(f.counts(),[0,0,0]);
 f.recover();await relay.tick(owner,{unfinished:[item.url]});
 assert.equal(state[idOf(item.url)].done,true);assert.deepEqual(f.counts(),[0,0,0]);
});
