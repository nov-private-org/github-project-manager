const test=require('node:test');
const assert=require('node:assert/strict');
const {create,cleanUrl}=require('../video');
const url='https://www.bilibili.com/video/BV1bP41177cf';
test('只接受支持的视频页面，保留分 P',()=>{
  assert.equal(cleanUrl(url+'?p=2&tracking=1'),url+'?p=2');
  assert.equal(cleanUrl('复制 https://v.douyin.com/a123/ 到浏览器'),'https://v.douyin.com/a123/');
  for(const bad of ['https://127.0.0.1/','https://www.bilibili.com.bad/video/BV1bP41177cf','https://a:b@b23.tv/abc'])assert.equal(cleanUrl(bad),undefined);
});
test('未勾选不转写，限制当前账号与已解析条目，复用完成的任务',async()=>{
  let calls=0;
  const item={url,title:'作品',id:'BV1bP41177cf'};
  const panel=create({run:async(action,u,emit)=>{
    if(action==='inspect'){emit({kind:'overview',main:item,season:[item],parts:[]});emit({kind:'works',items:[item]});}
    else {calls++;emit({kind:'text',text:'原文'});}
  },summarize:async()=>'摘要',archive:async()=>'https://github.com/'});
  const {id}=panel('me','inspect',{url});
  assert.equal(calls,0);
  assert.throws(()=>panel('other','status',{id}));
  assert.throws(()=>panel('me','run',{id,ids:['malicious']}));
  const batch={id,ids:[item.id,item.id]};
  panel('me','run',batch);
  await new Promise(resolve=>setImmediate(resolve));
  const state=panel('me','run',batch);
  assert.equal(calls,1);
  assert.equal(state.jobs[0].status,'完成');
  assert.equal(state.jobs[0].summary,'摘要');
});
