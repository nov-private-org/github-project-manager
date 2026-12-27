'use strict';
// Entirely synthetic sources. No production credentials, databases or models.
const test=require('node:test'),assert=require('node:assert/strict'),http=require('node:http');
test('HTTP exact-source triage/A2: partial coverage, replay, omitted groups and media safety', {skip:!process.env.GPM_RADAR_TEST_PGLITE},async()=>{
  const {PGlite}=require(process.env.GPM_RADAR_TEST_PGLITE);
  const {createCoreApi}=require('../core-api/http');
  const db=new PGlite(),promptLog=[];
  const query=async(s,p)=>{
    if(!p&&s.includes('CREATE TABLE IF NOT EXISTS api_tokens')){await db.exec(s);return {rows:[],rowCount:0};}
    const r=await db.query(s,p);return {...r,rowCount:r.affectedRows??r.rows.length};
  };
  const pool={query,connect:async()=>({query,release(){}})};
  const shape=(index,sources,title='验证真实独立素材')=>({index,sources,title,quest_type:'side',project:'创业雷达',
    instruction:'核验业务需求和原始证据',deliverable_type:'report',deliverable_desc:'一份完整复核报告',acceptance:'48小时核对；无证据停止'});
  const group=indexes=>({indexes,title:'实际独立项目',summary:'依据实际原始素材',direction:'做产品',category:'效率工具',is_project:true,noise:false});
  let mode='partial',modelCalls=0;
  const core=createCoreApi({pool,enableTimers:false,inboxDbPath:'/tmp/nonexistent-gpm-source-fixture.sqlite',logger:{log(){},warn(){}},ai:{
    async streamChat(messages,opts){
      modelCalls++;const prompt=messages[0].content;promptLog.push(prompt);
      const isTask=prompt.includes('创业项目拆解员');
      const nums=Array.from(prompt.matchAll(isTask?/^\[(\d+)\] 标题：/gm:/^\[(\d+)\].*类型:/gm),m=>Number(m[1]));
      let result;
      if(isTask) {
        if(mode==='partial'){
          assert.equal(nums.length,1);assert.match(prompt,/  #0 [^\n]+\n  原文：素材A/);assert.match(prompt,/  #1 [^\n]+\n  原文：素材B/);assert.match(prompt,/  #2 [^\n]+\n  原文：素材C/);
          result={tasks:[shape(0,[0],'验证A独立依据'),shape(0,[2],'验证C独立依据')]};
        }else if(mode==='invalid-sources')result={tasks:[shape(0,[999])]};
        else result={tasks:[]};
      } else {
        if(mode==='omit')result={groups:[group([nums[0]])]};
        else result={groups:[group(nums)]};
      }
      const text=JSON.stringify(result);
      if(!opts.acceptText(text))throw Object.assign(Error('fixture invalid source'),{status:503});
      return {text,provider:'fixture',model:'fixture'};
    }
  }});
  await core.ensureReady();await db.exec('CREATE TABLE blobs(key text PRIMARY KEY,content text,encoding text,size integer,updated_at timestamptz)');
  const server=http.createServer((req,res)=>core.handle(req,res,new URL(req.url,'http://localhost'),{ownerSession:req.headers['x-owner']==='yes'}));
  await new Promise(r=>server.listen(0,'127.0.0.1',r));
  const base='http://127.0.0.1:'+server.address().port;
  let token;
  async function req(path,body,owner=false){
    const headers={'content-type':'application/json'};
    if(owner){headers['x-owner']='yes';headers['x-repo-board']='1';}
    else headers.authorization='Bearer '+token;
    const r=await fetch(base+path,{method:body===undefined?'GET':'POST',headers,body:body===undefined?undefined:JSON.stringify(body)});
    return {status:r.status,json:await r.json()};
  }
  const addModule=async(id,by='stream')=>query("INSERT INTO idea_modules(id,title,summary,status,clustered_by,direction,category,is_project) VALUES($1,'合成项目','独立来源验证','unprocessed',$2,'做产品','效率工具',true)",[id,by]);
  const seed=async(id,detail,{kind='text',urls=[],module=null,at=0,status='unprocessed',context={}}={})=>query(
    "INSERT INTO inspirations(id,external_key,title,detail,kind,context,urls,module_id,source_created_at,triage_status) VALUES($1,$1,$1,$2,$3,$4::jsonb,$5::jsonb,$6,$7,$8)",
    [id,detail,kind,JSON.stringify(context),JSON.stringify(urls),module,new Date(Date.UTC(2026,11,26,0,at)).toISOString(),status]);
  const read=async id=>(await query('SELECT id,module_id,triage_status,needs_retry,detail FROM inspirations WHERE id=$1',[id])).rows[0];
  const tasks=async()=>(await query("SELECT q.id,q.module_id,q.status,q.title,array_agg(qi.inspiration_id ORDER BY qi.inspiration_id) AS links FROM quests q JOIN quest_inspirations qi ON qi.quest_id=q.id GROUP BY q.id ORDER BY q.title")).rows;
  const run=body=>req('/api/v2/modules/stream-organize',{async:false,...body},true);
  const draft=(ids,title='验证独立工作流')=>({...shape(0,[0],title),inspiration_ids:ids});
  const triage=(module,ids,key,owner=false)=>req('/api/v2/triage',{module_id:module,action:'create_quests',quests:[draft(ids)],idempotency_key:key},owner);
  try{
    token=(await req('/api/v2/tokens',{name:'source-fixture',scopes:['inspiration:read','quest:read','quest:write']},true)).json.token;
    assert.ok(token);
    await addModule('mixed');
    await seed('text-ok','纯文本的独立需求',{module:'mixed',at:2});
    await seed('unread-video','仅标题的未转写视频',{kind:'video_followup',urls:['https://www.bilibili.com/video/BVsynthetic'],module:'mixed',at:3});
    await seed('unread-image','无实际图片解析',{kind:'image',module:'mixed',at:4});
    // Historical media is never silently restored/reclassified by automatic paths.
    await seed('old-dismissed','旧人工丢弃的媒体',{kind:'video_followup',urls:['https://v.douyin.com/syntheticOld/'],status:'dismissed',at:5});
    await addModule('other');
    await seed('other-text','另一模块原始文本',{module:'other',at:1});
    let r=await triage('mixed',['unread-video'],'invalid-video');assert.equal(r.status,409);
    r=await triage('mixed',['unread-image'],'invalid-image');assert.equal(r.status,409);
    r=await triage('mixed',['other-text'],'invalid-cross');assert.equal(r.status,409);
    assert.equal((await tasks()).length,0);
    r=await triage('mixed',['text-ok'],'safe-text');assert.equal(r.status,200,JSON.stringify(r.json));
    assert.equal(r.json.results[0].module_status,'unprocessed');
    assert.deepEqual((await tasks())[0].links,['text-ok']);
    for(const id of ['unread-video','unread-image']){
      assert.equal((await read(id)).triage_status,'unprocessed');assert.equal((await read(id)).needs_retry,true);
    }
    const qid=(await tasks())[0].id;
    r=await triage('mixed',['text-ok'],'safe-text');assert.equal(r.status,200);assert.equal(r.json.results[0].quests[0].id,qid);
    r=await triage('other',['other-text'],'safe-text');assert.equal(r.status,409);
    assert.equal((await read('other-text')).triage_status,'unprocessed');assert.equal((await tasks()).length,1);
    // Keep this second unrelated checkpoint out of the A2 selection via explicit human decision.
    r=await req('/api/v2/triage',{module_id:'other',action:'collect_only'},true);assert.equal(r.status,200);
    await seed('a','素材A 商用功能',{at:10});await seed('b','素材B 未覆盖',{at:11});await seed('c','素材C 独立需求',{at:12});
    r=await run({maxItems:3,maxTasks:3});assert.equal(r.status,200,JSON.stringify(r.json));
    assert.equal(r.json.tasks_created,2,JSON.stringify(r.json));assert.equal(r.json.task_uncovered_items,1);assert.equal(r.json.ok,false);
    const rows=await tasks();
    assert.deepEqual(rows.find(q=>q.title==='验证A独立依据').links,['a']);
    assert.deepEqual(rows.find(q=>q.title==='验证C独立依据').links,['c']);
    assert.equal((await read('b')).triage_status,'unprocessed');assert.equal((await read('b')).needs_retry,true);
    const am=(await read('a')).module_id;
    assert.equal((await read('b')).module_id,am);assert.equal((await read('c')).module_id,am);
    assert.equal((await query('SELECT status FROM idea_modules WHERE id=$1',[am])).rows[0].status,'unprocessed');
    const before=modelCalls;
    r=await run({maxItems:3,maxTasks:3});assert.equal(r.status,200);assert.equal(r.json.tasks_created,0);
    assert.equal(modelCalls,before);assert.equal((await tasks()).length,3);
    assert.equal((await read('old-dismissed')).triage_status,'dismissed');
    // Group omissions are preserved independently and never folded into a
    // neighbouring group or tasked as an implied member.
    mode='omit';await seed('om-a','独立素材先项',{at:30});await seed('om-b','独立素材漏项',{at:31});
    r=await run({createTasks:false,maxItems:2});assert.equal(r.status,200,JSON.stringify(r.json));
    assert.equal(r.json.group_omitted_items,1);assert.equal(r.json.ok,false);
    assert.notEqual((await read('om-a')).module_id,(await read('om-b')).module_id);
    assert.equal((await read('om-b')).triage_status,'unprocessed');assert.equal((await read('om-b')).needs_retry,true);
    // Strict invalid task source does not produce default or invented quests.
    mode='invalid-sources';r=await run({maxItems:2,maxTasks:2});assert.equal(r.status,200);assert.equal(r.json.tasks_created,0);
    assert.equal((await tasks()).length,3);assert.equal((await read('om-b')).triage_status,'unprocessed');
    assert.ok(promptLog.every(p=>!p.includes('仅标题的未转写视频')&&!p.includes('无实际图片解析')&&!p.includes('旧人工丢弃的媒体')));
    // Replayed rejected single-source task preserves original state.
    await seed('single','单条人工任务来源',{at:45});
    const single={inspiration_id:'single',action:'create_quests',quests:[draft(['single'])],idempotency_key:'single-replay'};
    r=await req('/api/v2/triage',single);assert.equal(r.status,200);
    const id=r.json.results[0].quests[0].id;
    r=await req('/api/v2/quests/approve',{ids:[id],decision:'reject'},true);assert.equal(r.status,200);
    assert.equal((await read('single')).triage_status,'unprocessed');
    r=await req('/api/v2/triage',single);assert.equal(r.status,200);assert.equal(r.json.results[0].quests[0].id,id);
    assert.equal((await read('single')).triage_status,'unprocessed');assert.equal((await tasks()).find(q=>q.id===id).status,'rejected');
  }finally{await new Promise(r=>server.close(r));await db.close();}
});
