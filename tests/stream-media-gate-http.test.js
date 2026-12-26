'use strict';
// Synthetic cases model the shape, not the content, of the three production
// failures. No real original message, token, video, image or model is accessed.
const test=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),http=require('node:http');
const {mediaPendingReason,protectFromNoise}=require('../core-api/stream-input');
const url='https://www.bilibili.com/video/BVsynthetic';
const other='https://v.douyin.com/synthetic/';
const complete=u=>({url:u,title:'视频标题',transcript:'实际转写正文：我记录用户操作和具体业务需求，下一步逐项验证。',summary:'实证摘要：作者依次展示业务问题、处理办法和验证步骤',transcript_available:true,summary_available:true});
test('media evidence is precise, not title/caption/digest, and all video URLs must match',()=>{
  const row=(kind,context,extra={})=>({kind,context,...extra});
  assert.equal(mediaPendingReason(row('video_followup',{}, {urls:[url],detail:'仅视频链接'})),'video');
  assert.equal(mediaPendingReason(row('video_followup',{videos:[{...complete(url),transcript_available:false}]},{urls:[url]})),'video');
  assert.equal(mediaPendingReason(row('video_followup',{videos:[{...complete(url),transcript:undefined}]},{urls:[url]})),'video');
  assert.equal(mediaPendingReason(row('video_followup',{videos:[{...complete(url),transcript:complete(url).summary}]},{urls:[url]})),'video');
  assert.equal(mediaPendingReason(row('video_followup',{videos:[{...complete(url),transcript:'（未识别到语音内容，可能是纯音乐或无人声画面）'}]},{urls:[url]})),'video');
  assert.equal(mediaPendingReason(row('video_followup',{videos:[{...complete(url),summary:'[待总结]'}]},{urls:[url]})),'video');
  for(const transcript of [complete(url).title,url,'https://example.test/only-link',url+' '+other]){
    const invalid={...complete(url),transcript};
    assert.equal(mediaPendingReason(row('video_followup',{videos:[invalid]},{urls:[url]})),'video');
    assert.equal(require('../core-api/stream-input').checkedVideoEvidence(invalid).transcript_available,false);
  }
  assert.equal(mediaPendingReason(row('video_followup',{videos:[{...complete(url),summary:url}]},{urls:[url]})),'video');
  assert.equal(mediaPendingReason(row('image',{image_insight:'[图片消息]'})),'image');
  const fixture={id:'upstream-test',created:1,payload:JSON.stringify({type:'video_followup',links:[url]})};
  const upstream={digests:new Map(),byId:new Map(),withText:[],media:new Map([[url,{title:complete(url).title,text:complete(url).transcript,summary:complete(url).summary,apiKey:'DO_NOT_LEAK_FIXTURE_SECRET',raw_response:{private_header:'DO_NOT_LEAK_FIXTURE_HEADER'}}]])};
  const actual=require('../core-api/inbox-sync').mapQueueRow(fixture,new Map(),'/tmp',upstream);
  assert.equal(actual.context.videos[0].transcript,complete(url).transcript);
  assert.equal(actual.context.videos[0].summary,complete(url).summary);
  assert.doesNotMatch(JSON.stringify(actual.context),/DO_NOT_LEAK_FIXTURE/);
  assert.equal(mediaPendingReason(actual),'');
  assert.equal(mediaPendingReason(row('text',{videos:[{...complete(url),summary:'视频标题'}]},{detail:url})),'video');
  assert.equal(mediaPendingReason(row('text',{videos:[complete(url)]},{urls:[url,other]})),'video');
  assert.equal(mediaPendingReason(row('text',{videos:[complete(url)]},{urls:[url+'?p=2']})),'video');
  assert.equal(mediaPendingReason(row('text',{videos:[complete(url),complete(other)]},{urls:[url,other]})),'');
  assert.equal(mediaPendingReason(row('image',{digest_evidence:'普通蒸馏'},{detail:'用户写的文字说明',attachments:['file.jpg']})),'image');
  assert.equal(mediaPendingReason(row('image_followup',{image_insight:'无法读取实际图片'})),'image');
  assert.equal(mediaPendingReason(row('post',{image_insight:'画面展示表格、起止时间和实际金额'},{attachments:['synthetic.png']})),'image');
  assert.equal(mediaPendingReason(row('text',{}, {detail:'普通网页 https://example.test/info'})),'');
  assert.equal(protectFromNoise(row('post',{}, {detail:'实质项目计划'.repeat(400)})),true);
  assert.equal(protectFromNoise(row('text',{}, {detail:'哈哈'})),false);
});

test('A2 actual HTTP: missing media stays pending and whole old groups defer; protected long post cannot be noisy; verified media and real short noise progress', {skip:!process.env.GPM_RADAR_TEST_PGLITE},async()=>{
  const home=fs.mkdtempSync(path.join(os.tmpdir(),'gpm-media-gate-'));
  process.env.REPO_BOARD_HOME=home;
  const {PGlite}=require(process.env.GPM_RADAR_TEST_PGLITE),{createCoreApi}=require('../core-api/http');
  const db=new PGlite(),prompts=[];
  const query=async(s,p)=>{
    if(!p&&s.includes('CREATE TABLE IF NOT EXISTS api_tokens')){await db.exec(s);return {rows:[],rowCount:0};}
    const r=await db.query(s,p);return {...r,rowCount:r.affectedRows??r.rows.length};
  };
  const pool={query,connect:async()=>({query,release(){}})};
  let mode='normal';
  const group=(i,noise=false)=>({indexes:[i],title:noise?'短闲聊':'证据验证',summary:noise?'用户短闲聊':'从实际素材验证需求',
    direction:noise?'待定':'做产品',category:noise?'情绪与噪音':'效率工具',is_project:!noise,noise});
  const draft=(index,sources=[0])=>({index,sources,quest_type:'side',title:'验证实际素材',project:'创业雷达',instruction:'核对真实需求并复验',
    deliverable_type:'report',deliverable_desc:'一份验证记录',acceptance:'48小时核实；无证据即停止'});
  const longText='合成项目完整需求：'+('用户记录场地时段与组局规则，核算预约成本，检查参与状态。'.repeat(120))+'尾部关键验收标记';
  const core=createCoreApi({pool,enableTimers:false,logger:{warn(){},log(){}},inboxDbPath:path.join(home,'missing.sqlite'),ai:{
    async streamChat(messages,opts){
      const prompt=messages[0].content,task=prompt.includes('创业项目拆解员');
      prompts.push({task,prompt});
      const indexes=Array.from(prompt.matchAll(task?/^\[(\d+)\] 标题：/gm:/^\[(\d+)\].*类型:/gm),m=>Number(m[1]));
      let out;
      if(task){
        if(mode==='media-change-task'&&prompt.includes('竞态截图内容'))
          await query("UPDATE inspirations SET context='{}'::jsonb WHERE id='race-image'");
        const blocks=prompt.split(/(?=^\[\d+\] 标题：)/m);
        out={tasks:indexes.map(i=>draft(i,Array.from((blocks.find(b=>b.startsWith('['+i+'] 标题：'))||'').matchAll(/^  #(\d+) /gm),m=>Number(m[1]))))};
      }
      else if(prompt.includes('尾部关键验收标记')){
        assert.ok(prompt.includes('合成项目完整需求'));assert.equal(indexes.length,1,'protected long item must be read independently');
        out={groups:[group(0,mode==='noise-long')]};
      }else{
        const sections=prompt.split(/(?=^\[\d+\].*类型:)/m);
        out={groups:indexes.map(i=>group(i,sections.some(s=>s.startsWith('['+i+'] ')&&s.includes('真实短闲聊球'))))};
      }
      const text=JSON.stringify(out);
      if(!opts.acceptText(text))throw Object.assign(Error('结构或实质证据冲突'),{status:503,appCode:'STREAM_GATEWAY_UNAVAILABLE'});
      return {text,model:'fixture',provider:'fixture'};
    },parseJsonLoose:JSON.parse}});
  await core.ensureReady();
  const server=http.createServer((req,res)=>core.handle(req,res,new URL(req.url,'http://localhost'),{ownerSession:true,actor:'synthetic-owner'}));
  await new Promise(r=>server.listen(0,'127.0.0.1',r));const base='http://127.0.0.1:'+server.address().port;
  async function run(body={}){const r=await fetch(base+'/api/v2/modules/stream-organize',{method:'POST',headers:{'x-repo-board':'1','content-type':'application/json'},body:JSON.stringify({async:false,...body})});return {status:r.status,json:await r.json()};}
  const read=async id=>(await query("SELECT id,module_id,triage_status,needs_retry FROM inspirations WHERE id=$1",[id])).rows[0];
  const tasks=async()=>(await query("SELECT module_id,status FROM quests")).rows;
  async function item(id,kind,detail,ctx={},urls=[],module_id=null,minute=0,attachments=[]){
    await query(`INSERT INTO inspirations(id,external_key,title,detail,kind,context,urls,module_id,source_created_at,triage_status,attachments)
      VALUES($1,$1,$1,$2,$3,$4::jsonb,$5::jsonb,$6,$7,'unprocessed',$8::jsonb)`,
      [id,detail,kind,JSON.stringify(ctx),JSON.stringify(urls),module_id,new Date(Date.UTC(2026,11,26,0,minute)).toISOString(),JSON.stringify(attachments)]);
  }
  try{
    await db.exec("CREATE TABLE blobs(key text PRIMARY KEY,content text,encoding text,size integer,updated_at timestamptz)");
    for(const [id,by] of [['old-m','auto'],['checkpoint-m','stream']])
      await query("INSERT INTO idea_modules(id,title,summary,status,clustered_by,direction,category,is_project) VALUES($1,'旧组','原摘要','unprocessed',$2,'做产品','效率工具',true)",[id,by]);
    await item('video-missing','video_followup','合成视频待解析标题',{},[url],null,59);
    await item('image-missing','image','用户短描述，不是OCR',{},[],null,58,['missing.png']);
    await item('raw-video-link','text','合成普通文字附视频链接 '+other,{},[],null,57);
    await item('old-media','video_followup','旧组缺视频',{},[other],'old-m',56);
    await item('old-related','text','旧组同伴',{},[],'old-m',55);
    await item('checkpoint-image','image_followup','旧任务组未解析图片',{},[],'checkpoint-m',54,['checkpoint.png']);
    await item('checkpoint-related','text','任务组同伴',{},[],'checkpoint-m',53);
    await item('ready-text','text','可独立验证的短需求',{},[],null,1);
    let r=await run({maxItems:1,maxTasks:1});
    assert.equal(r.status,200,JSON.stringify(r.json));assert.equal(r.json.ok,false);
    assert.equal(r.json.media_waiting,5);assert.equal(r.json.media_waiting_modules,2);
    assert.equal(r.json.modules_created,1);assert.equal(r.json.tasks_created,1);
    assert.equal((await read('ready-text')).triage_status,'draft_pending');
    for(const id of ['video-missing','image-missing','raw-video-link','old-media','checkpoint-image']){
      const v=await read(id);assert.equal(v.triage_status,'unprocessed');assert.equal(v.needs_retry,true);
    }
    assert.equal((await read('video-missing')).module_id,null);
    assert.equal((await read('image-missing')).module_id,null);
    assert.equal((await read('old-related')).module_id,'old-m');
    assert.equal((await read('checkpoint-related')).module_id,'checkpoint-m');
    assert.equal((await tasks()).length,1);
    assert.ok(!prompts.some(x=>/合成视频待解析标题|用户短描述|旧组同伴|任务组同伴/.test(x.prompt)));

    // The long post cannot be classified as noise even when response is formally valid.
    await item('long-post','post',longText,{},[],null,65);
    mode='noise-long';
    r=await run({maxItems:1});
    assert.equal(r.status,503,JSON.stringify(r.json));
    assert.equal((await read('long-post')).module_id,null);
    assert.equal((await read('long-post')).triage_status,'unprocessed');
    assert.equal((await read('long-post')).needs_retry,true);
    assert.equal((await tasks()).length,1);
    mode='normal';
    r=await run({maxItems:1});
    assert.equal(r.status,200,JSON.stringify(r.json));assert.equal(r.json.dismissed_items,0);
    assert.equal((await read('long-post')).triage_status,'draft_pending');
    assert.ok(prompts.some(x=>x.task&&x.prompt.includes('尾部关键验收标记')));
    assert.equal((await tasks()).length,2);

    await item('video-good','video_followup','已验证视频',{videos:[complete(url)]},[url],null,90);
    await item('image-good','image','已验证截图',{image_insight:'图上明确呈现流程和三项费用'},[],null,150,['good.png']);
    await item('true-noise','text','真实短闲聊球',{},[],null,210);
    r=await run({maxItems:3});
    assert.equal(r.status,200,JSON.stringify(r.json));assert.equal(r.json.dismissed_items,1);
    assert.equal((await read('video-good')).triage_status,'draft_pending');
    assert.equal((await read('image-good')).triage_status,'draft_pending');
    assert.equal((await read('true-noise')).triage_status,'dismissed');
    assert.ok(prompts.some(x=>x.task&&x.prompt.includes('实证摘要')&&x.prompt.includes('实际转写正文')));
    const videoModule=(await read('video-good')).module_id;
    const check=await fetch(base+'/api/v2/modules/'+encodeURIComponent(videoModule),{headers:{'x-repo-board':'1'}});
    assert.equal(check.status,200);
    const actual=(await check.json()).members.find(x=>x.id==='video-good').video_summaries[0];
    for(const transcript of [complete(url).title,url]){
      await query("UPDATE inspirations SET context=$1::jsonb WHERE id='video-good'",[JSON.stringify({videos:[{...complete(url),transcript}]})]);
      const wrong=await fetch(base+'/api/v2/modules/'+encodeURIComponent(videoModule),{headers:{'x-repo-board':'1'}});
      const v=(await wrong.json()).members.find(x=>x.id==='video-good').video_summaries[0];
      assert.equal(v.transcript_available,false);assert.equal(v.transcript,'');
    }
    await query("UPDATE inspirations SET context=$1::jsonb WHERE id='video-good'",[JSON.stringify({videos:[complete(url)]})]);
    assert.equal(actual.transcript,complete(url).transcript);assert.equal(actual.summary,complete(url).summary);
    assert.equal(actual.transcript_available,true);assert.equal(actual.summary_available,true);
    assert.ok(prompts.some(x=>x.task&&x.prompt.includes('图上明确呈现流程和三项费用')));
    assert.equal((await tasks()).length,4);

    // Genuine upstream evidence now arrives; only then resume the existing full
    // old grouping and checkpoint without touching still-unparsed raw media.
    await query("UPDATE inspirations SET context=$1::jsonb WHERE id='old-media'",[JSON.stringify({videos:[complete(other)]})]);
    await query("UPDATE inspirations SET context=$1::jsonb WHERE id='checkpoint-image'",[JSON.stringify({image_insight:'图上明确呈现项目需要的验收表格'})]);
    r=await run({maxItems:2,maxTasks:10});
    assert.equal(r.status,200,JSON.stringify(r.json));assert.equal(r.json.dissolved_modules,1);
    assert.notEqual((await read('old-related')).module_id,'old-m');assert.notEqual((await read('old-media')).module_id,'old-m');
    assert.equal((await read('checkpoint-image')).module_id,'checkpoint-m');assert.equal((await read('checkpoint-image')).triage_status,'draft_pending');
    assert.equal((await read('video-missing')).triage_status,'unprocessed');
    assert.equal((await read('image-missing')).triage_status,'unprocessed');
    assert.ok((await tasks()).every(q=>q.status==='pending_approval'));

    // Every old checkpoint member and every video must reach the task prompt,
    // including original positions after the former fixed preview limits.
    await query("INSERT INTO idea_modules(id,title,summary,status,clustered_by,direction,category,is_project) VALUES('whole-checkpoint','完整组','旧摘要','unprocessed','stream','做产品','效率工具',true)");
    for(let i=0;i<4;i++)await item('whole-'+i,'text','普通成员'+i,{},[],'whole-checkpoint',300+i);
    const multiUrls=[1,2,3,4].map(i=>'https://www.bilibili.com/video/BVfour'+i);
    await item('whole-fifth','video_followup','后位关键媒体',{videos:multiUrls.map((u,i)=>({...complete(u),summary:complete(u).summary+' 第'+(i+1)+'个视频全部实证'}))},multiUrls,'whole-checkpoint',305);
    await item('whole-last','post','长文保留'.repeat(100)+'第六成员尾部完整依据',{},[],'whole-checkpoint',306);
    r=await run({maxItems:1,maxTasks:10});
    assert.equal(r.status,200,JSON.stringify(r.json));assert.equal((await read('whole-fifth')).triage_status,'draft_pending');
    const completePrompt=prompts.find(x=>x.task&&x.prompt.includes('第六成员尾部完整依据')).prompt;
    for(const u of multiUrls)assert.ok(completePrompt.includes(u),u);
    assert.ok(completePrompt.includes('第4个视频全部实证'));assert.ok(completePrompt.includes('后位关键媒体'));

    // Media evidence disappears after the task prompt but before owner draft
    // transaction. The checkpoint remains, no task is made from stale evidence.
    await item('race-image','image','竞态截图内容',{image_insight:'验收时读取实际图上数据'},[],null,250,['race.png']);
    mode='media-change-task';
    const before=(await tasks()).length;
    r=await run({maxItems:1,maxTasks:1});
    assert.equal(r.status,200,JSON.stringify(r.json));
    assert.equal(r.json.ok,false);assert.equal(r.json.tasks_created,0);
    assert.equal((await tasks()).length,before);
    assert.equal((await read('race-image')).triage_status,'unprocessed');
    assert.equal((await read('race-image')).needs_retry,true);

    // Oversized source may not be silently truncated or fed to the gateway.
    await item('oversized-text','post','不可截断的原文'.repeat(12000)+'最后有效原话',{},[],null,500);
    mode='normal';const promptCount=prompts.length;
    r=await run({maxItems:1,maxTasks:1});
    assert.equal(r.status,413,JSON.stringify(r.json));assert.equal(prompts.length,promptCount);
    assert.equal((await read('oversized-text')).triage_status,'unprocessed');assert.equal((await read('oversized-text')).needs_retry,true);
  }finally{await new Promise(r=>server.close(r));await db.close();fs.rmSync(home,{recursive:true,force:true});}
});
