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
