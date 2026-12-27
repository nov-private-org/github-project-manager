const test=require('node:test');
const assert=require('node:assert/strict');
const {DatabaseSync}=require('node:sqlite');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {create,idOf}=require('../idea-relay');
const {cloudVideos}=require('../idea-library');
const url='https://b23.tv/sample',other='https://v.douyin.com/other/';
const start=Date.now()-60000;

function inbox(t){
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'feishu-test-'));
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
  const file=path.join(dir,'inbox.sqlite3');
  const db=new DatabaseSync(file);
  db.exec("CREATE TABLE source(id,uid,chat);INSERT INTO source VALUES(1,'user','room');CREATE TABLE queue(id,created,payload,digest)");
  const add=(id,delta,links,digest=null)=>db.prepare('INSERT INTO queue VALUES(?,?,?,?)').run(id,start+delta,JSON.stringify({links,text:'private'}),digest);
  add('om_old',-1,['https://b23.tv/old']);
  add('vid_copy',1,['https://b23.tv/skip']);
  add('om_a',2,[url+'?token=private','https://example.org/a','https://b23.tv.evil/foo'],42);
  add('om_b',3,[url,other]);
  db.close();
  return file;
}

test('绑定云端原件，只选断点后的公开作品，已有占位摘要不代表已转写',t=>{
  const file=inbox(t);
  assert.deepEqual(cloudVideos(file,start),[{url,receivedAt:start+2},{url:other,receivedAt:start+3}]);
  const db=new DatabaseSync(file);
  db.exec('DELETE FROM source');
  db.close();
  assert.throws(()=>cloudVideos(file,start));
});

function setup(panel){
  const states={};
  const deps={panel,read:key=>structuredClone(states[key]||{}),save:(key,state)=>{states[key]=structuredClone(state)}};
  return {states,deps,relay:create(deps)};
}
const status={snapshotAt:start,offline:true,unfinished:[]};
test('空电脑快照也能接收云端链接，串行认领，按账号展示，不触发总结',async t=>{
  const file=inbox(t),called=[];
  const {deps,relay}=setup(async(owner,action,body)=>{
    called.push([action,body.textOnly]);
    return {item:{id:body.url===url?'BV1bP41177cf':'1234567',title:'标题'},status:'完成',text:'private',method:body.url===url?'平台字幕':'图文正文'};
  });
  await Promise.all([relay.tick('a',status,file),relay.tick('a',status,file)]);
  await create(deps).tick('a',{...status,unfinished:[other],snapshotAt:Date.now()},file);
  assert.deepEqual(called,[['inboxVideo',true],['inboxVideo',true]]);
  const rows=relay.activity('a');
  assert.equal(rows.length,2);
  assert.equal(rows[0].method,'图文正文');
  assert.equal(rows[1].method,'平台字幕');
  assert.ok(rows.every(r=>r.done));
  assert.doesNotMatch(JSON.stringify(rows),/private/);
  assert.deepEqual(relay.activity('b'),[]);
});
test('失败不挡下一条，退避后重提，重启复用已存正文',async t=>{
  const file=inbox(t),calls=[];
  const {states,deps,relay}=setup(async(_,action,body)=>{
    calls.push(action);
    if(body.url===url)throw Error('private');
    return {item:{id:'1234567'},status:'正在转写'};
  });
  await relay.tick('a',status,file);
  assert.equal(calls.length,2);
  assert.ok(states.a[idOf(url)].failed);
  const recovered=create({...deps,history:{get:()=>({item:{id:'1234567'},text:'ok',method:'腾讯云语音识别'})}});
  await recovered.tick('a',status,file);
  assert.equal(calls.length,2);
  assert.equal(recovered.activity('a')[0].done,true);
  states.a[idOf(url)].failedAt=Date.now()-310000;
  await recovered.tick('a',status,file);
  assert.equal(calls.length,3);
  assert.equal(states.a[idOf(url)].attempts,2);
  assert.doesNotMatch(JSON.stringify(recovered.activity('a')),/private/);
});
