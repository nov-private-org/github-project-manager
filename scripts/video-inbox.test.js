const test=require('node:test');
const assert=require('node:assert/strict');
const {create}=require('../video');
const {createHistory}=require('../video-history');
const {videoCalls}=require('../video-ledger');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const item={id:'BV1bP41177cf',title:'原视频',url:'https://www.bilibili.com/video/BV1bP41177cf'};
function fixture(t){
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'inbox-test-'));
  t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
  const history=createHistory(root),actions=[];
  const panel=create({history,run:async(action,url,emit)=>{
    actions.push(action);
    if(action==='single'||action==='inspect')emit({kind:'overview',main:item});
    else emit({kind:'text',text:'测试转写'});
  },summarize:async()=>({summary:'已总结',summaryInfo:{usage:[{at:Date.now(),model:'workbuddy-ai/deepseek-v4.1-flash'}]}}),
  archive:async()=> 'https://github.com/example/example'});
  return {panel,actions,history};
}
const done=()=>new Promise(resolve=>setImmediate(resolve));
test('灵感只处理原视频，归档和跨设备流水保留首次来源，重复投递复用',async t=>{
  const {panel,history,actions}=fixture(t);
  await panel('user','inboxVideo',item);
  await done();
  assert.equal(panel('user','inboxProgress',{videoId:item.id}).status,'完成');
  assert.equal(panel('user','history',{}).rows[0].item.origin,'feishu');
  assert.equal(history.activity('user',{}).rows[0].item.origin,'feishu');
  assert.equal(videoCalls(history.index('user'),'desktop')[0].item.origin,'feishu');
  await panel('user','inboxVideo',item);
  assert.deepEqual(actions,['single','text','single']);
  assert.throws(()=>panel('other','inboxProgress',{videoId:item.id}));
});
test('面板首次归档不会被飞书复用覆盖',async t=>{
  const {panel,actions}=fixture(t);
  const {id}=panel('user','inspect',item);
  panel('user','run',{id,ids:[item.id]});
  await done();
  const r=await panel('user','inboxVideo',item);
  assert.equal(r.item.origin,'panel');
  assert.equal(actions.filter(x=>x==='text').length,1);
});
test('附件仅允许本地散列文件名，跨端使用记录不带路径',async t=>{
  const {panel,history}=fixture(t);
  await assert.rejects(panel('user','inboxVideo',{attachment:'../a'}));
  await assert.rejects(panel('user','inboxVideo',{url:'http://localhost'}));
  await panel('user','inboxVideo',{attachment:'a'.repeat(24)+'.mp4'});
  await done();
  const row=videoCalls(history.index('user'),'desktop')[0];
  assert.equal(row.item.url,'');
  assert.equal(row.item.origin,'feishu');
  assert.equal(row.item.id,'fs-'+'a'.repeat(24));
});
test('跨端私仓笔记还原飞书来源',t=>{
  const {history}=fixture(t);
  history.importNote('user',item.id,'# 视频\n\n[查看原作]('+item.url+')\n\n摘要\n\n来源：飞书群聊 · 灵感收件箱\n','https://github.com/example/example');
  assert.equal(history.get('user',item.id).item.origin,'feishu');
});
test('飞书筛选与平台、日期交集，复用保留首来源', async t=>{
  const {panel,history}=fixture(t);
  history.save('user',{item:{...item,origin:'panel'},summary:'面板'});
  history.save('user',{item:{...item,id:'1234567890123',origin:'feishu'},summary:'飞书'});
  const list=opts=>panel('user','history',{origin:'feishu',...opts});
  assert.equal(list({}).archiveTotal,1);
  assert.equal(list({platform:'bili'}).total,0);
  assert.equal(list({platform:'douyin'}).days[0].count,1);
  assert.equal(list({platform:'douyin',day:'2000-01-01'}).total,0);
  assert.equal(list({platform:'bili',inboxEntries:[{id:item.id,at:Date.now()}]}).total,1);
  assert.equal(list({origin:'panel'}).total,1);
  const remote=list({platform:'bili',inboxEntries:[{id:'BV1NDk4zGEFV',title:'远程',at:Date.now(),origin:'feishu'}]});
  assert.equal(remote.rows[0].desktop,true);
  assert.equal(remote.rows[0].text,undefined);
});
test('重试区分视频读取、复查超时和未同步，隐藏未验证错误',()=>{
  const {retryInfo}=require('../video-inbox');
  const index=new Map([[item.id,{hasText:true,calls:[{reason:'请求超时'}]}]]);
  assert.match(retryInfo(item.url,index),/已转写.*请求超时/);
  index.get(item.id).calls.push({reason:'private'});
  assert.doesNotMatch(retryInfo(item.url,index),/private/);
  index.get(item.id).hasSummary=true;
  assert.match(retryInfo(item.url,index),/等待私仓归档/);
  assert.match(retryInfo('https://v.douyin.com/abc',index),/短链/);
});

test('两个工作台共用归档时，本机打开过列表后仍能读到云端新增原文和后补总结',t=>{
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'video-sync-'));
  t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
  const desktop=createHistory(root),cloud=createHistory(root);
  assert.equal(desktop.list('user',{}).total,0);
  const job={item:{...item,origin:'feishu'},updated:Date.now(),text:'原文'};
  cloud.save('user',job);
  assert.equal(desktop.list('user',{origin:'feishu'}).rows[0]?.hasText,true);
  assert.equal(desktop.activity('user',{}).total,0);
  cloud.save('user',{...job,summary:'总结',summaryInfo:{usage:[{at:Date.now(),model:'example'}]}});
  assert.equal(desktop.list('user',{}).rows[0]?.hasSummary,true);
  assert.equal(desktop.activity('user',{}).total,1);
  assert.equal(desktop.index('other').size,0);
});

test('未识别到人声时保留原作入口，提示语不会作为转写原文或送去总结',async t=>{
  const {history}=fixture(t);
  let calls=0;
  const panel=create({history,run:async(action,url,emit)=>{
    if(action==='single')emit({kind:'overview',main:item});
    else emit({kind:'text',text:'未识别到人声',method:'未识别到语音'});
  },summarize:async()=>{calls++}});
  await panel('user','inboxVideo',item);
  await done();
  assert.equal(calls,0);
  assert.equal(history.list('user',{}).rows[0].hasText,false);
  assert.equal(history.activity('user',{}).total,0);
  assert.throws(()=>panel('user','refine',{videoId:item.id}),/没有原文/);
});
