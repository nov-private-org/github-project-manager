const test=require('node:test');
const assert=require('node:assert/strict');
const {DatabaseSync}=require('node:sqlite');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {library}=require('../idea-library');
const preview=require('../video-preview');
test('归档按笔记绑定结果并剔除私人原文，标题变化时不误挂',t=>{
  const folder=fs.mkdtempSync(path.join(os.tmpdir(),'ideas-'));
  t.after(()=>fs.rmSync(folder,{recursive:true,force:true}));
  const db=new DatabaseSync(path.join(folder,'inbox.sqlite3'));
  db.exec(`CREATE TABLE digests(id,title,lesson,created,markdown,urls);
    CREATE TABLE media(url, detail);
    INSERT INTO digests VALUES(49,'标题','结论',12,'已归档','["https://v.douyin.com/abcdefgh/"]');
    INSERT INTO media VALUES('https://v.douyin.com/abcdefgh/','{"method":"抽帧","text":"私有转写"}');`);
  const [a]=library(folder);
  assert.equal(a.videos[0].method,'抽帧');
  assert.ok(!JSON.stringify(a).includes('私有转写'));
  fs.writeFileSync(path.join(folder,'outcomes.json'),JSON.stringify({[a.key]:{outcomes:[{title:'方案'}]}}));
  assert.equal(library(folder)[0].outcomes.length,1);
  db.exec("UPDATE digests SET title='新记录'");
  assert.equal(library(folder)[0].outcomes.length,0);
  db.close();
});
test('预览只接受平台对应的公开媒体域名',async()=>{
  assert.ok(preview.allowed('https://cdn.bilivideo.com/path',true));
  assert.ok(preview.allowed('https://v.douyinvod.com/path',false));
  for(const url of ['http://cdn.bilivideo.com/','https://cdn.bilivideo.com.test/','https://localhost/','https://v.douyinvod.com/'])
    assert.equal(preview.allowed(url,true),false);
  await assert.rejects(preview.issue('user','https://example.org/file.mp4'));
});
const {create,idOf}=require('../idea-relay');
const url='https://www.bilibili.com/video/BV1bP41177cf';
test('旧快照的接管失败进入退避，不再派发 Dot，已有回报仍按原链接挂靠',async()=>{
  let state={},tries=0,dot=0;
  const pool={offerVideo:async()=>++dot,videoReports:()=>({[idOf(url)]:{status:'待复核',result:'原文证据'}})};
  const panel=async()=>{tries++;throw Error()};
  const deps={panel,pool,read:()=>structuredClone(state),save:(_,s)=>{state=s}};
  const a=create(deps),s={offline:false,unfinished:[url],ideas:[{videos:[{url}]}]};
  await a.tick('one',s);assert.equal(tries,1);
  assert.equal(state[idOf(url)].failed,true);
  s.offline=true;
  await Promise.all([a.tick('one',s),a.tick('one',s)]);
  assert.equal(tries,1);assert.equal(dot,0);
  await a.tick('one',s);await create(deps).tick('one',s);
  assert.equal(dot,0);assert.equal(tries,1);
  assert.equal(a.view('one',s).ideas[0].videos[0].transfer.result,'原文证据');
});
test('云端原件接管不调用总结，Mac 恢复后同一素材只转写一次',async t=>{
  const folder=fs.mkdtempSync(path.join(os.tmpdir(),'native-'));
  t.after(()=>fs.rmSync(folder,{recursive:true,force:true}));
  const file=path.join(folder,'inbox.sqlite3');
  const db=new DatabaseSync(file);
  db.exec("CREATE TABLE source(id,uid,chat);INSERT INTO source VALUES(1,'self','room');CREATE TABLE queue(id,created,payload)");
  db.prepare('INSERT INTO queue VALUES(?,?,?)').run('om_test',Date.now(),JSON.stringify({links:[url]}));
  db.close();
  let state={},asr=0,llm=0;
  const panel=require('../video').create({run:async(action,u,emit)=>{
    if(action==='single')emit({kind:'overview',main:{id:'BV1bP41177cf',title:'视频',url}});
    else{asr++;emit({kind:'text',text:'字幕'});}
  },summarize:async()=>{llm++;return '总结';},archive:async()=>'saved'});
  const a=create({panel,pool:{},read:()=>state,save:(_,v)=>{state=v}});
  const s={offline:true,unfinished:[url]};
  await a.tick('owner',s,file);await new Promise(setImmediate);await a.tick('owner',s,file);
  assert.equal(state[idOf(url)].done,true);
  assert.equal(llm,0);
  await panel('owner','inboxVideo',{url});await new Promise(setImmediate);
  assert.equal(asr,1);assert.equal(llm,1);
});
test('已归档和已缓存的消息不进入接管队列',t=>{
  const folder=fs.mkdtempSync(path.join(os.tmpdir(),'relay-'));
  t.after(()=>fs.rmSync(folder,{recursive:true,force:true}));
  const db=new DatabaseSync(path.join(folder,'inbox.sqlite3'));
  db.exec('CREATE TABLE queue(payload,created,digest);CREATE TABLE media(url,detail)');
  for(let n=0;n<10;n++)db.prepare('INSERT INTO queue VALUES(?,?,?)').run(JSON.stringify({links:['https://www.douyin.com/video/123456'+n]}),n,n<2?1:null);
  assert.equal(require('../idea-library').unfinished(folder).length,8);
  db.prepare('INSERT INTO media VALUES(?,?)').run('https://www.douyin.com/video/1234562','{"summary":"有记录"}');
  assert.equal(require('../idea-library').unfinished(folder).length,7);
  db.close();
});
test('Mac 心跳过期后不沿用执行中的旧状态',()=>{
  const status=require('../video-inbox').handle({device:'cloud',tag:'unit'},{at:Date.now()-310000,inbox:{running:true,recent:[{active:true}]}},false);
  assert.equal(status.offline,true);
  assert.equal(status.running,false);
  assert.equal(status.recent[0].active,false);
});
