import {test} from 'node:test';
import assert from 'node:assert/strict';
import {normalize,inbox} from '../draft-comments.js';
const sample={author:'读者',content:'支持导出吗',link:'https://x.com/demo/status/1',platform:'X'};
test('comment intake separates posts and rejects untrusted links',()=>{
  const a=normalize(sample);
  assert.equal(a.category,'需求');
  assert.equal(a.id,normalize({...sample,author:' 读者 '}).id);
  assert.notEqual(a.id,normalize({...sample,link:sample.link+'2'}).id);
  assert.equal(normalize({...sample,content:'sponsorship'}).category,'商务');
  for(const link of ['javascript:alert(1)','https://x.com.example.org','https://u@x.com','https://youtube.com'])
    assert.throws(()=>normalize({...sample,link}));
});
test('inbox rejects partial batches, never sends and protects concurrent edits',async()=>{
  let calls=0;
  const pool={query:async()=>({rowCount:calls++?0:1})};
  await assert.rejects(inbox(pool,{action:'import',rows:[sample,{}]}));
  await assert.rejects(inbox(pool,{action:'send'}));
  assert.equal(calls,0);
  assert.deepEqual(await inbox(pool,{action:'import',rows:[sample,sample]}),{added:1,duplicates:1});
  await assert.rejects(inbox(pool,{action:'save',...normalize(sample),revision:1,done:true}),{status:409});
});
