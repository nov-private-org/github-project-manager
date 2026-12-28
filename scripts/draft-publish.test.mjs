import test from 'node:test';
import assert from 'node:assert/strict';
import queue from '../draft-publish.js';
import drafts from '../drafts.js';
import worker from './xhs-publisher.js';
import {createRequire} from 'node:module';
const date='2026-12-01',revision='r1',session='local1',title='发布测试',body='仅测试\n模拟图文';
const part={date,model:'demo',topic:'test',facts:[],platforms:{xiaohongshu:[]}};
const state={date,platform:'xiaohongshu',revision,approvedAt:'ok',slots:[{status:'ready',acceptedAt:true,image:'a'.repeat(64)+'.png'}],
 text:title+'\n'+body,source:drafts.digest(JSON.stringify([[],[],'test']))};
test('only final verified images and matching revision can be published',()=>{
  assert.equal(queue.payload(state,revision,date).body,body);
  for(const diff of [{approvedAt:null},{revision:'old'},{slots:[]},{text:'太长'.repeat(14)+'\n内容'},{slots:[{image:'test.png'}]}]){
    assert.throws(()=>queue.payload({...state,...diff},revision,date));
  }
});
test('private isolated PG - scheduling, duplicate, cancellation, concurrency and revocation',{skip:!process.env.XHS_TEST_SOCKET},async t=>{
  const socket=process.env.XHS_TEST_SOCKET;
  assert.match(socket,/^\/tmp\/xhs-test[.][a-zA-Z0-9]+$/);
  const pool=new (createRequire(import.meta.url)('../core-api/node_modules/pg').Pool)({host:socket,database:'postgres'});
  t.after(()=>pool.end());
  await pool.query('create table blobs(key text primary key,content text)');
  await pool.query(queue.schema);
  await pool.query("UPDATE gpm_xhs_device SET seen=now(),session='local1'");
  for(const [name,item] of [['reviews/'+date+'-xiaohongshu',state],['daily/video-transcriber-'+date,part],['daily/xiaohongshu/video-transcriber-'+date,part]])
    await pool.query('insert into blobs values($1,$2)',['drafts/'+name+'.json',Buffer.from(JSON.stringify(item)).toString('base64')]);
  const input={action:'schedule',date,revision,session,confirmed:true,title,body,at:null};
  for(const diff of [{confirmed:false},{title:'不同'},{session:'wrong'},{at:'2020-01-01'}])
    await assert.rejects(queue.handle(pool,{...input,...diff}));
  const {job}=await queue.handle(pool,{...input,at:new Date(Date.now()+3600000).toISOString()});
  assert.equal(await queue.claim(pool),undefined);
  await assert.rejects(queue.handle(pool,input));
  await queue.handle(pool,{action:'cancel',ticket:job.ticket,date});
  await queue.handle(pool,input);
  const claimed=await Promise.all([queue.claim(pool),queue.claim(pool)]);
  assert.equal(claimed.filter(Boolean).length,1);
  await pool.query("delete from blobs where key like 'drafts/reviews/%'");
  await assert.rejects(queue.load(pool,date,revision));
});
test('offline mock creator UI - verify image, exact text, single click and stop on revocation',{skip:!process.env.XHS_BROWSER_TEST},async t=>{
  const {chromium}=createRequire(import.meta.url)(process.env.HOME+'/.local/share/gpm-xhs/node_modules/playwright-core');
  const browser=await chromium.launch({channel:'chrome',headless:true,chromiumSandbox:true});
  t.after(()=>browser.close());
  const p=await browser.newPage();
  await p.route('**/*',r=>r.fulfill({contentType:'text/html',body:`<meta charset="utf-8"><div class="creator-tab">上传图文</div>
    <input type="file" class="upload-input"><div class="img-preview-area"><p class="pr">预览</p></div>
    <div class="d-input"><input></div><div role="textbox" contenteditable="true"></div>
    <div class="publish-page-publish-btn"><button class="bg-red" onclick="document.querySelector('output').innerText='发布成功'">发布</button></div><output></output>`}));
  await p.goto('https://creator.xiaohongshu.com/publish/publish');
  let n=0;
  const run=check=>worker.fill(p,{title,body},[{name:'test.png',mimeType:'image/png',buffer:Buffer.from('test')}],check,()=>n++);
  await assert.rejects(run(async()=>{throw Error('撤销')}),/撤销/);
  assert.equal(n,0);
  await run(async()=>true);
  assert.equal(n,1);
  assert.equal(await p.locator('input[type=file]').evaluate(e=>e.files.length),1);
});
