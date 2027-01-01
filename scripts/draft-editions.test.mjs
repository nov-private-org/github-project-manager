import {test} from 'node:test';
import assert from 'node:assert/strict';
import {bytes,desk,validate} from '../draft-editions.js';
import {digest} from '../drafts.js';

test('video seeking clamps bounds and rejects invalid ranges',()=>{
  assert.deepEqual(bytes(undefined,40),[0,39]);
  assert.deepEqual(bytes('bytes=0-1',40),[0,1]);
  assert.deepEqual(bytes('bytes=30-49',40),[30,39]);
  assert.deepEqual(bytes('bytes=-10',40),[30,39]);
  for(const range of ['bytes=40-','bytes=2-1','bytes=0-4,8-9','bytes=-'])assert.equal(bytes(range,40),null);
});
test('editions preserve C and require all eight outputs with no inherited approval',()=>{
  const png=Buffer.concat([Buffer.from('89504e470d0a1a0a','hex'),Buffer.alloc(36)]);
  const mp4=Buffer.concat([Buffer.from('0000ftyp'),Buffer.alloc(36)]);
  const read=n=>n.endsWith('mp4')?mp4:png;
  const hashes=Array(3).fill(digest(png)+'.png');
  const items=Object.entries({bili:'B站',wechat:'公众号',xhs:'小红书',toutiao:'今日头条',toutiaoVideo:'今日头条',baijia:'百家号',baijiaVideo:'百家号',douyin:'抖音'})
    .map(([id,platform])=>({id,platform,title:'标题',body:'正文',status:'已审阅',guide:'先核对',cover:'a.png',images:['a.png','b.png','c.png'],video:'clip.mp4',script:'讲解'}));
  const data={date:'2027-01-01',source:'标题\n\n正文',hashes,items};
  const source={index:2,text:data.source,verifiedAt:'today',slots:hashes.map(image=>({image}))};
  assert.ok(validate(data,source,read).payload.items.every(i=>i.status==='待审核'));
  assert.throws(()=>validate(data,{...source,text:'改了'},read));
  assert.throws(()=>validate({...data,items:items.slice(1)},source,read));
  const extended=[...items,{...items[0],id:'youtube',platform:'YouTube'},{...items[0],id:'x',platform:'X'}];
  assert.equal(validate({...data,items:extended},source,read).payload.items.length,10);
  extended[9].body='x'.repeat(281);
  assert.throws(()=>validate({...data,items:extended},source,read));
  items[0].cover='../a.png';
  assert.throws(()=>validate(data,source,read));
});
test('review only updates a matching revision and editing reopens review',async()=>{
  const pool={query:async sql=>sql.startsWith('SELECT')?{rows:[{payload:{items:[{id:'bili',status:'已审阅',title:'标题',body:'旧稿'}]},revision:5}]}:{rowCount:1}};
  const patch={id:'bili',status:'已审阅',title:'标题',body:'新稿',comment:'',revision:5};
  const result=await desk(pool,'2027-01-01',patch);
  assert.equal(result.items[0].status,'待审核');
  await assert.rejects(desk(pool,'2027-01-01',{...patch,revision:2}),{status:409});
  await assert.rejects(desk(pool,'2027-01-01',{...patch,status:'已发布'}));
});
