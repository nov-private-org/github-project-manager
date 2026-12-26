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

const {summarize,chunks,evidenceLines,validated}=require('../video-summary');
const {parseNote}=require('../web/src/components/video-note.ts');
const star={s:'背景',t:'问题',a:['查证','3.14 元'],r:'实际结果未披露'};
test('长稿完整分段，两轮核对，合并不丢中间的例外，模型切换可见',async()=>{
  const text='甲'.repeat(5600)+'只有试用期满才有资格。'+'乙'.repeat(28500)+'😀';
  assert.equal(chunks(text).map(c=>c.source).join(''),text);
  const seen=[],progress=[];
  const result=await summarize('标题',text,async(messages,accept,onModel)=>{
    const data=JSON.parse(messages[1].content);
    const model=data.draft?'backup':'first';
    onModel(model);
    if(!data.source){
      assert.ok(data.every(p=>p.star.t==='问题'));
      const texts={overview:'全文导读',star};
      assert.ok(accept(texts));
      assert.ok(!accept(['旧版导读']));
      return {model,texts};
    }
    seen.push(data.source.map(v=>v[1]).join(''));
    const line=data.source.find(v=>v[1].includes('试用期'))?.[0]||1;
    const texts={overview:'前提',star,points:[{detail:'注意限制',line}]};
    assert.ok(accept(texts));
    return {model,texts};
  },null,(_,p)=>progress.push(p));
  assert.equal(seen.filter((_,i)=>i%2===0).join(''),text);
  assert.equal(seen.filter((_,i)=>i%2).join(''),text);
  const {guide,blocks}=parseNote(result.summary);
  assert.equal(guide.overview,'全文导读');
  assert.equal(blocks.filter(b=>b.quote).length,result.summaryInfo.quotes);
  assert.equal(blocks.filter(b=>b.detail.startsWith('第 ')).length,result.summaryInfo.sections);
  assert.match(result.summary,/只有试用期满才有资格/);
  assert.deepEqual(result.summaryInfo.models,['first','backup']);
  assert.ok(progress.some(p=>p.stage==='对照原文复查'&&p.model==='backup'));
  assert.ok(progress.some(p=>p.stage==='合并各段'&&p.done===p.total));
});

test('不能引用不存在的段落，恢复任务时不重复提取',async()=>{
  const lines=evidenceLines('原话');
  const texts={overview:'摘录',star,points:[{detail:'内容',line:1}]};
  assert.ok(!validated({...texts,points:[{line:2,detail:'虚构'}]},lines));
  let state,n=0;
  const write=async()=>++n===2?undefined:{model:'fixture',texts};
  const save=s=>state=structuredClone(s);
  assert.equal(await summarize('标题','原话',write,null,save),undefined);
  const r=await summarize('标题','原话',write,state,save);
  assert.equal(n,3);
  assert.match(r.summary,/原文「原话」/);
});

test('旧归档精读直接用已有原文，失败保留旧稿并隐藏草稿，重试保存来源',async t=>{
  const history=createHistory(temp(t));
  history.save('me',{item:fake,text:'转写',summary:'旧稿',saved:'old',updated:1234});
  let calls=0;
  const panel=create({history,run:()=>assert.fail(),archive:async job=>job.legacy.saved+'-new',
    summarize:async(_title,_text,previous,save)=>{
      if(!calls++){save({hash:'x'},{stage:'复查'});return;}
      assert.equal(previous.hash,'x');
      return {summary:'精读结果',summaryInfo:{models:['demo']}};
    }});
  const params={videoId:fake.id};
  assert.throws(()=>panel('other','refine',params));
  const read=()=>panel('me','detail',params);
  panel('me','refine',params);
  await new Promise(resolve=>setImmediate(resolve));
  assert.equal(read().summary,'旧稿');
  assert.ok(!read().summaryDraft);
  panel('me','refine',params);
  await new Promise(resolve=>setImmediate(resolve));
  assert.equal(read().at,1234);
  assert.equal(read().saved,'old-new');
  assert.deepEqual(history.get('me',fake.id).summaryInfo.models,['demo']);
  assert.equal(history.get('me',fake.id).legacy.summary,'旧稿');
});

test('两台机器的精读不同就另存，重试不覆盖也不重复',async()=>{
  const {uploadNote}=require('../video-history');
  const files=new Map();
  const gh=async(method,file,opts)=>{
    if(method==='GET')return files.get(file);
    assert.equal(opts.body.sha,undefined);
    if(files.has(file))throw Object.assign(Error(),{status:422});
    files.set(file,{content:opts.body.content,html_url:file});
    return {content:{html_url:file}};
  };
  const save=note=>uploadNote(gh,'example.reading.md',note,fake.id);
  const first=await save('本机');
  const second=await save('云端');
  assert.notEqual(first,second);
  assert.equal(await save('本机'),first);
  assert.equal(await save('云端'),second);
  assert.equal(files.size,2);
});

test('额度区分本地次数、上游估算、已有归档、尚未转写与续跑用量',()=>{
  const {quota}=require('../video-summary');
  const cfg={dailyLimit:16,free:true,freeModels:['workbuddy-ai/deepseek-v4.1-flash']};
  const at=new Date().toISOString();
  const cache={one:{at,quota:{provider:'workbuddy-ai',user:'private',windows:[
    {name:'Total credits',unit:'credits',limit:160,used:25},
    {name:'deepseek-v4.1-flash tokens (est.)',limit:10000,amount:160}]}}};
  const records=[{text:'甲'.repeat(12500)},{summary:'已生成',text:'原文'},undefined,
    {text:'待复查',summaryDraft:{draft:{},parts:[]}}];
  const q=quota(cfg,10,cache,records);
  assert.equal(q.remaining,undefined);
  assert.equal(q.needed,8);
  assert.equal(q.estimated,true);
  assert.equal(q.credits.remaining,120);
  assert.equal(q.tokens.remaining,9840);
  assert.ok(!JSON.stringify(q).includes('private'));
  assert.equal(quota(cfg,17,{}).enabled,true);
  assert.equal(quota(cfg,0,cache,[],false,Date.now()+1800001).credits,undefined);
  assert.equal(quota(cfg,0,{...cache,two:cache.one}).tokens,undefined);
  assert.equal(quota({...cfg,free:false},0,cache).enabled,false);
  assert.equal(quota(cfg,1,cache,[records[1]],true).needed,2);
});

const {meter,totals,rollup}=require('../video-usage');
test('用响应编号对账，不能拿并发请求的积分相抵，缓存不重复计算',()=>{
  const model='workbuddy-ai/deepseek-v4.1-flash',started=Date.now();
  const row={t:new Date(started).toISOString(),response_id:'a',provider:'workbuddy-ai',req:model,
    in:100,out:25,cache_read:15,credits:0,user:'private'};
  const d={id:'a',usage:{prompt_tokens:115,completion_tokens:25,total_tokens:140}};
  const charge=meter(d,model,started,[{...row,response_id:'b',credits:5},row],started+200);
  assert.deepEqual(charge,{input:115,output:25,total:140,ms:200,cached:15,credits:0});
  const unknown=meter(d,model,started,[row,row]);
  assert.equal(unknown.credits,undefined);
  assert.equal(unknown.total,140);
  assert.equal(totals([unknown]).credits,null);
  assert.equal(totals([charge]).credits,0);
  assert.deepEqual(rollup(new Map([['a',{usage:totals([charge,{},unknown])}],['b',{}]])),
    {videos:1,attempts:3,measured:2,total:280});
});
test('总结用量分阶段记录，换模型失败也记录尝试次数',async()=>{
  const r=await summarize('标题','原文',async(_,accept,onModel)=>{
    onModel('failed');
    const finish=onModel('free');
    finish({input:50,output:20,total:70,credits:0});
    return {model:'free',texts:{overview:'主要内容',star,points:[{detail:'结论',line:1}]}};
  },null,()=>{});
  assert.equal(r.summaryInfo.calls,4);
  assert.equal(totals(r.summaryInfo.usage).total,140);
  assert.equal(r.summaryInfo.usage[3].stage,'对照原文复查');
});

test('旧 video:true 参数不能绕过共享每日上限或免费白名单',async()=>{
  const {gatewayWrite,gatewayModels}=require('../daily-drafts');
  let calls=0;
  const options={config:{free:true,dailyLimit:16,freeModels:[gatewayModels[0]]},used:()=>99,
    bump:()=>calls++,chat:async()=>({texts:['ok']})};
  const ask=opts=>gatewayWrite(opts,[],()=>true);
  assert.equal(await ask(options),undefined);
  assert.equal(await ask({...options,video:true}),undefined);
  assert.equal(await ask({...options,video:true,config:{free:true,freeModels:['paid']}}),undefined);
  assert.equal(await ask({...options,video:true,config:{free:false,freeModels:gatewayModels}}),undefined);
  assert.equal(calls,0);
});

test('使用记录保留来源和失败请求，按用户过滤、按时间倒序，列表不返回明细',t=>{
  const h=createHistory(temp(t));
  h.save('me',{item:fake,text:'原文',summaryDraft:{usage:[{at:1,model:'zhipu/a'},{at:3,model:'workbuddy-ai/b',ok:false}]}});
  assert.equal(h.activity('other').total,0);
  assert.equal(h.activity('me').rows[0].ok,false);
  assert.equal(h.activity('me',{filter:'zhipu'}).rows[0].item.url,url);
  assert.equal(h.list('me').rows[0].calls,undefined);
});

test('中断时可对照经校验的原文和待复查要点，不泄露中间状态或覆盖旧总结',t=>{
  const history=createHistory(temp(t));
  const draft={parts:[],draft:{texts:{overview:'暂定',points:[{detail:'结论',line:1}]}}};
  const job={item:fake,text:'可核对的原话',summary:'旧稿',summaryDraft:draft};
  history.save('me',job);
  const panel=create({history});
  const read=()=>panel('me','detail',{videoId:fake.id});
  assert.equal(read().summary,'旧稿');
  assert.equal(read().summaryDraft,undefined);
  assert.equal(read().previewPart.points[0].quote,job.text);
  draft.draft.texts.points[0].line=40;
  history.save('me',job);
  assert.equal(read().previewPart,undefined);
});

test('B 站详情和合集的作者字段都能还原，跨作者合集不会误计到作者作品',()=>{
  const {execFileSync}=require('node:child_process');
  execFileSync('python3',['-B','-c',`
import sys, types
sys.path.insert(0,'scripts')
sys.modules['vt_bili']=types.SimpleNamespace(resolve=lambda url:{'bvid':'BV1bP41177cf'},API='',_get_json=lambda url:{})
import video_source as source
source.action="inspect"
def ep(bvid,mid):
    return {'bvid':bvid,'title':'video','arc':{'author':{'mid':mid},'stat':{'like':12}}}
source.view=lambda bvid:{'bvid':bvid,'owner':{'mid':10,'name':'creator'},'ugc_season':{'sections':[
    {'episodes':[ep('BV1UUbGzuEHn',10),ep('BV1CZ421T7ZF',20)]}]}}
source.public_cards=lambda *args:[]
out={}
source.emit=lambda kind,**kw:out.update({kind:kw})
source.explore_bili('https://www.bilibili.com/video/BV1bP41177cf')
assert len(out['overview']['season'])==2
assert [(i['id'],i['likes']) for i in out['works']['items']]==[('BV1bP41177cf',None),('BV1UUbGzuEHn',12)]
`],{cwd:require('node:path').resolve(__dirname,'..')});
});

test('复查固定为 STAR，拒绝漏项和空行动，不另发请求，保留原始引文',async()=>{
  let n=0;
  const result=await summarize('标题','第一行\n第二行',async(messages,accept)=>{
    n++;
    const texts={overview:'结论\n一条',points:[{detail:'依据',line:1}]};
    if(n===2){
      assert.match(messages[0].content,/STAR/);
      assert.ok(!accept(texts));
      for(const partial of [{r:''},{a:[]},{a:[' ']},{t:null},{a:'非数组'}]){
        assert.ok(!accept({...texts,star:{...star,...partial}}));
      }
      texts.star=star;
    }
    assert.ok(accept(texts));
    return {model:'demo',texts};
  },null,()=>{});
  assert.equal(n,2);
  const {guide,blocks}=parseNote(result.summary);
  assert.equal(guide.overview,'结论 一条');
  assert.equal(guide.r,star.r);
  assert.deepEqual(guide.actions,star.a);
  assert.deepEqual(blocks,[{detail:'1. 依据',quote:'第一行\n第二行'}]);
  assert.ok(!guide.lead.includes('原文'));
});

test('旧笔记折叠逐行引文，普通文本或不完整格式不丢内容',()=>{
  const old='导读\n\n1. 第一条\n原文「一\n二」\n\n2. 第二条\n原文「三」';
  const {guide,blocks}=parseNote(old);
  assert.equal(guide,null);
  assert.deepEqual(blocks.map(b=>b.quote),['','一\n二','三']);
  const bad='一句话结论\n导读\n\n要点与原文\n\n缺少字段';
  assert.equal(parseNote(bad).blocks[0].detail,bad);
  assert.equal(parseNote('1. 第一条\n原文「未完').blocks[0].detail,'1. 第一条\n原文「未完');
});

test('平台先于日期计数、搜索与分页，飞书转发按视频平台归类，附件只在全部',t=>{
  const h=createHistory(temp(t));
  const at=Date.parse('2026-12-20T03:00Z');
  for(let i=0;i<12;i++)h.save('me',{item:{id:String(300000+i),url:'https://v.douyin.com/demo',title:'示例'+i},updated:at+i,text:'原文'});
  h.save('me',{item:{...fake,url:'https://b23.tv/demo',origin:'feishu',title:'示例'},updated:at+86400000});
  h.save('me',{item:{id:'fs-'+'0'.repeat(24),title:'示例'},updated:at});
  assert.equal(h.list('me').archiveTotal,14);
  const bili=h.list('me',{platform:'bili',day:'latest'});
  assert.equal(bili.archiveTotal,1);
  assert.deepEqual(bili.days,[{date:'2026-12-21',count:1}]);
  assert.equal(bili.rows[0].item.id,fake.id);
  const douyin=h.list('me',{platform:'douyin',day:'latest',page:2});
  assert.equal(douyin.day,'2026-12-20');
  assert.equal(douyin.total,12);
  assert.equal(douyin.rows.length,2);
  assert.equal(douyin.archiveTotal,12);
  const match=h.list('me',{platform:'douyin',filter:'示例11'});
  assert.equal(match.total,1);
  assert.deepEqual(match.days,douyin.days);
  assert.equal(h.list('me',{platform:'bili',day:'2026-12-20'}).total,0);
});
test('合并失败保留已复查的每段结论与原文，明确标记未合并',async()=>{
  const input='字'.repeat(15000);
  const result=await summarize('标题',input,async messages=>{
    const data=JSON.parse(messages[1].content);
    if(!data.source)return;
    return {model:'test',texts:{overview:'结论'+data.part,star,points:[{detail:'细节',line:1}]}};
  },null,()=>{});
  assert.equal(result.summaryInfo.sectionOnly,true);
  assert.equal(result.summaryInfo.quotes,2);
  assert.match(result.summary,/全文合并未通过校验/);
  assert.match(result.summary,/结论2/);
});
