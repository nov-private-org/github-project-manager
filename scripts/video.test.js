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

const {createHistory}=require('../video-history');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const fake={id:'BV1bP41177cf',title:'样本视频',url};
function temp(t) {
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'gpm-test-'));
  t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
  return root;
}
test('千条作者作品先排序再分页，按标题筛选，合集末页，状态不返回全表',()=>{
  const works=Array.from({length:1015},(_,i)=>({...fake,id:String(i+1),title:'第'+i+'条',likes:i,views:2000-i}));
  const panel=create({run:async(_,u,emit)=>{
    emit({kind:'overview',main:fake,season:works.slice(0,18),parts:[]});
    emit({kind:'works',items:works});
  }});
  const first=panel('me','inspect',{url});
  assert.equal(first.rows.length,10);
  const id=first.id;
  const last=panel('me','status',{id,page:2});
  assert.equal(last.rows.length,8);
  const second=panel('me','status',{id,list:'works',page:2});
  assert.equal(second.rows[0].likes,1004);
  assert.equal(second.works,undefined);
  assert.equal(second.matchCount,1015);
  assert.equal(panel('me','status',{id,list:'works',page:1,sort:'views'}).rows[0].views,2000);
  assert.equal(panel('me','status',{id,list:'works',filter:'第1014条',page:10}).rows.length,1);
});
test('仅转写不调用模型，重启后可复用原文补总结，按账号隔离',async t=>{
  const root=temp(t);
  let calls=0,summaries=0;
  const make=()=>create({history:createHistory(root),run:async(action,u,emit)=>{
    if(action==='inspect')emit({kind:'overview',main:fake,author:'作者甲',season:[],parts:[]});
    else {calls++;emit({kind:'text',text:'完整内容',method:'平台字幕'});}
  },summarize:async()=>{summaries++;return '精华内容';},archive:async()=>'https://github.com/'});
  let panel=make();
  for(const mode of ['text','summary']){
    const {id}=panel('me','inspect',{url});
    panel('me','run',{id,ids:[fake.id],mode});
    await new Promise(r=>setImmediate(r));
    assert.equal(summaries,mode==='text'?0:1);
    assert.equal(calls,1);
    panel=make();
    const history=panel('me','history',{filter:'作者甲'});
    assert.equal(history.total,1);
    assert.equal(history.rows[0].text,undefined);
    const record=panel('me','detail',{videoId:fake.id});
    assert.equal(record.text,'完整内容');
    assert.equal(record.summary,mode==='text'?undefined:'精华内容');
    assert.equal(panel('other','history',{}).total,0);
    assert.throws(()=>panel('me','detail',{videoId:'../settings'}));
  }
});
test('兼容旧版总结，无历史原文时明确保留缺失状态',t=>{
  const h=createHistory(temp(t));
  h.importNote('me',fake.id,'# 原标题\n\n[查看原作]('+url+')\n\n旧笔记\n','https://github.com/old');
  assert.equal(h.list('me').rows[0].hasText,false);
  assert.equal(h.get('me',fake.id).summary,'旧笔记');
});
test('私仓断线仍可读归档，再试同步不重复转写或调用总结',async t=>{
  const history=createHistory(temp(t));
  let transcripts=0,summaries=0,uploads=0;
  const panel=create({history,run:async(action,u,emit)=>{
    if(action==='inspect')emit({kind:'overview',main:fake,season:[],parts:[]});
    else{transcripts++;emit({kind:'text',text:'原文'});}
  },summarize:async()=>{summaries++;return '摘要';},archive:async()=>{
    if(!uploads++)throw Error('network');
    return 'https://github.com/ok';
  }});
  const {id}=panel('me','inspect',{url});
  for(const expected of ['已归档，私仓待同步','完成']){
    panel('me','run',{id,ids:[fake.id],mode:'summary'});
    await new Promise(r=>setImmediate(r));
    assert.equal(panel('me','status',{id}).jobs[0].status,expected);
    assert.equal(history.get('me',fake.id).summary,'摘要');
  }
  assert.deepEqual([transcripts,summaries,uploads],[1,1,2]);
});

test('归档按北京时间分日、跨月，补总结及重试不移动日期',t=>{
  const dir=temp(t);
  const h=createHistory(dir);
  const stamp=Date.parse('2026-12-31T15:59:59.999Z');
  const note=(id,updated)=>({item:{...fake,id},updated,text:'原文'});
  h.save('me',note('100001',stamp));
  h.save('me',note('100002',stamp+1));
  h.save('me',{...note('100001',stamp+99999),summary:'补充笔记'});
  const reloaded=createHistory(dir);
  const latest=reloaded.list('me',{day:'latest'});
  assert.equal(latest.day,'2027-01-01');
  assert.deepEqual(latest.days,[{date:'2027-01-01',count:1},{date:'2026-12-31',count:1}]);
  assert.equal(latest.rows[0].item.id,'100002');
  assert.equal(reloaded.list('me',{day:'2026-12-31',filter:'补充'}).total,1);
  assert.equal(reloaded.get('me','100001').at,stamp);
  assert.equal(reloaded.list('other').archiveTotal,0);
});
test('先以日期筛选再分页，搜索不会改写每日总数，旧导入不冒充今天',t=>{
  const h=createHistory(temp(t));
  const at=Date.parse('2026-12-20T03:00Z');
  for(let i=0;i<16;i++)h.save('me',{item:{...fake,id:String(200000+i)},updated:at+i,text:'原文'});
  h.importNote('me',fake.id,'# 原标题\n\n[查看原作]('+url+')\n\n旧笔记\n','https://github.com/old');
  const list=h.list('me',{day:'2026-12-20',page:2});
  assert.equal(list.rows.length,6);
  assert.equal(list.total,16);
  assert.equal(list.archiveTotal,17);
  assert.deepEqual(list.days,[{date:'2026-12-20',count:16},{date:'unknown',count:1}]);
  assert.equal(h.list('me',{day:'unknown'}).rows[0].at,0);
  const empty=h.list('me',{day:'2026-12-20',filter:'不存在的标题'});
  assert.equal(empty.total,0);
  assert.deepEqual(empty.days,list.days);
});
