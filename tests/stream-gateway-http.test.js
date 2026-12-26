'use strict';
// Actual A2 HTTP handler + real schema and SQL, synthetic PGlite and local mocks only.
// No live model, provider key, production DB, or real HOME is touched.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs=require('node:fs');
const os=require('node:os');
const path=require('node:path');
const http=require('node:http');

test('A2真实HTTP入口：共享免费预算/冷却，失败不落库，已分组稳定续跑，不重复历史任务', {skip:!process.env.GPM_RADAR_TEST_PGLITE}, async()=>{
  const home=fs.mkdtempSync(path.join(os.tmpdir(),'gpm-a2-mock-'));
  process.env.REPO_BOARD_HOME=home;
  const {PGlite}=require(process.env.GPM_RADAR_TEST_PGLITE);
  const {createCoreApi}=require('../core-api/http');
  const {createStreamChat,reserveCounters}=require('../core-api/stream-gateway');
  const {gatewayModels}=require('../daily-drafts');
  const db=new PGlite();
  const query=async(s,p)=>{
    if(!p&&s.includes('CREATE TABLE IF NOT EXISTS api_tokens')){await db.exec(s);return {rows:[],rowCount:0};}
    const r=await db.query(s,p);return {...r,rowCount:r.affectedRows??r.rows.length};
  };
  const pool={query,connect:async()=>({query,release(){}})};
  const day='2026-12-26';
  let data={[day]:{}}, cool={}, mode='normal', clock=1_800_000_000_000;
  let config={writer:{free:true,dailyLimit:0,freeModels:[gatewayModels[0]]}};
  const gateway={baseUrl:'http://127.0.0.1:3425/v1',apiKey:'synthetic'};
  const attempts=[];
  const group=(indexes)=>({indexes,title:'合成行业工作流',summary:'合成素材共同意图',direction:'做产品',category:'效率工具',noise:false,is_project:true});
  const draft=(index)=>({index,quest_type:'side',title:'验证合成工作流',project:'创业雷达',instruction:'核验真实付费需求',
    deliverable_type:'report',deliverable_desc:'一份合成验证报告',acceptance:'48小时验证，无支付意向则停止'});
  let core;
  const streamChat=createStreamChat({
    readConfig:()=>config,gateway,now:()=>clock,readQuota:()=>({tokens:{remaining:100000},credits:{remaining:100}}),
    reserve(limits,ids){const next=reserveCounters(data,day,limits,ids);if(!next)return false;data=next;return true;},
    readCooldowns:()=>({...cool}),saveCooldowns:r=>{cool={...r};},
    async chat(p,model,messages){
      const prompt=messages[0].content;
      const isTask=prompt.includes('创业项目拆解员');
      const indexes=Array.from(prompt.matchAll(isTask?/^\[(\d+)\] 标题：/gm:/^\[(\d+)\].*类型:/gm),m=>Number(m[1]));
      attempts.push({model,isTask,indexes});
      assert.deepEqual(indexes,indexes.map((_,i)=>i),'batch headers must be unique local indexes');
      if(mode==='throttle')throw Object.assign(Error('mock rate limit'),{upstream:429,retryAfter:'120'});
      if(mode==='stale-group'&&!isTask)await query("UPDATE inspirations SET detail='新的真实付费需求' WHERE id='stale-group-0'");
      if(mode==='contradiction'&&!isTask)return JSON.stringify({groups:[{...group(indexes),direction:'待定',category:'情绪与噪音',noise:false,is_project:true}]});
      if(mode==='placeholder-task'&&isTask)return JSON.stringify({tasks:indexes.map(i=>({...draft(i),instruction:'?',acceptance:'?'}))});
      if(mode==='stale-task'&&isTask)await query("UPDATE inspirations SET detail='更新后的任务证据' WHERE id='stale-task-0'");
      if(mode==='bad-groups'&&!isTask)return '{"groups":[]}';
      if(isTask&&mode==='bad-tasks')return '{"tasks":[]}';
      if(isTask&&mode==='concurrent-owner'){
        const pending=(await query("SELECT id FROM idea_modules WHERE clustered_by='stream' AND status='unprocessed' AND NOT EXISTS(SELECT 1 FROM quests q WHERE q.module_id=idea_modules.id)")).rows;
        assert.equal(pending.length,1);
        await core.service.triage({module_id:pending[0].id,action:'create_quests',quests:[draft(0)],idempotency_key:'owner-created'},'owner',true);
      }
      if(isTask)return JSON.stringify({tasks:indexes.map(draft)});
      const groups=[];
      for(let i=0;i<indexes.length;i+=2)groups.push(group(indexes.slice(i,i+2)));
      return JSON.stringify({groups});
    },
  });
  core=createCoreApi({pool,enableTimers:false,logger:{warn(){},log(){}},
    inboxDbPath:path.join(home,'missing.sqlite'),ai:{streamChat,chatWithFallback:()=>{throw Error('A2不得回退泛网关')},parseJsonLoose:JSON.parse}});
  await core.ensureReady();
  const server=http.createServer((req,res)=>core.handle(req,res,new URL(req.url,'http://localhost'),{ownerSession:true,actor:'synthetic-owner'}));
  await new Promise(r=>server.listen(0,'127.0.0.1',r));
  const base='http://127.0.0.1:'+server.address().port;
  async function req(p,body){
    const r=await fetch(base+p,{method:body===undefined?'GET':'POST',headers:{'x-repo-board':'1','content-type':'application/json'},body:body===undefined?undefined:JSON.stringify(body)});
    return {status:r.status,json:await r.json()};
  }
  const run=(body={})=>req('/api/v2/modules/stream-organize',{async:false,...body});
  const status=()=>req('/api/v2/modules/stream-organize');
  const stats=()=>req('/api/v2/stats');
  async function seed(prefix,count=2, gap=false){
    for(let i=0;i<count;i++)await query("INSERT INTO inspirations(id,external_key,title,detail,kind,source_created_at,triage_status) VALUES ($1,$1,$2,$3,'text',$4,'unprocessed')",
      [prefix+i,'合成材料'+i,'合成素材'+i,new Date(Date.UTC(2026,11,25,0,gap?Math.floor(i/2)*60+i%2:i)).toISOString()]);
  }
  const rows=async prefix=>(await query("SELECT id,module_id,triage_status,needs_retry FROM inspirations WHERE id LIKE $1 ORDER BY id",[prefix+'%'])).rows;
  const tasks=async()=>(await query("SELECT id,module_id,status,idempotency_key FROM quests ORDER BY created_at")).rows;
  try{
    await seed('initial-');
    let r=await run();
    assert.equal(r.status,503,JSON.stringify(r.json));
    assert.equal(r.json.code,'STREAM_GATEWAY_UNAVAILABLE');
    assert.equal(attempts.length,0);
    assert.equal((await tasks()).length,0);
    assert.ok((await rows('initial-')).every(x=>x.module_id===null && x.needs_retry));
    assert.match((await status()).json.last.error,/额度为0/);

    config.writer.dailyLimit=40; mode='throttle';
    r=await run();assert.equal(r.status,503,JSON.stringify(r.json));
    assert.equal(attempts.length,1);
    assert.equal((await status()).json.last.retry_at,new Date(clock+120000).toISOString());
    r=await run();assert.equal(r.status,503);assert.equal(attempts.length,1);
    assert.ok((await rows('initial-')).every(x=>x.module_id===null && x.needs_retry));
    clock+=120000;
    mode='bad-groups';
    r=await run(); assert.equal(r.status,503,JSON.stringify(r.json));
    assert.equal((await tasks()).length,0);
    assert.ok((await rows('initial-')).every(x=>x.module_id===null && x.needs_retry));

    mode='normal';
    r=await run(); assert.equal(r.status,200,JSON.stringify(r.json)); assert.equal(r.json.ok,true,JSON.stringify(r.json));
    assert.equal(r.json.modules_created,1);assert.equal(r.json.tasks_created,1);
    let q=await tasks();assert.equal(q.length,1);assert.equal(q[0].status,'pending_approval');
    const original=q[0].module_id;
    assert.ok((await rows('initial-')).every(x=>x.module_id===original && !x.needs_retry));
    let count=attempts.length;
    r=await run();assert.equal(r.json.modules_created,0); assert.equal(r.json.tasks_created,0);
    assert.equal(attempts.length,count);assert.equal((await tasks()).length,1);

    await seed('checkpoint-');mode='bad-tasks';
    r=await run();assert.equal(r.status,200,JSON.stringify(r.json));assert.equal(r.json.ok,false,JSON.stringify(r.json));
    assert.equal(r.json.modules_created,1);assert.equal(r.json.tasks_created,0);
    assert.ok((await rows('checkpoint-')).every(x=>x.needs_retry && x.module_id));
    const checkpoint=(await rows('checkpoint-'))[0].module_id;
    assert.equal((await tasks()).length,1);
    assert.equal((await stats()).json.raw.retry,2);
    assert.match((await status()).json.last.error,/结构校验/);

    mode='normal';count=attempts.length;
    r=await run();assert.equal(r.json.ok,true,JSON.stringify(r.json));
    assert.equal(r.json.modules_created,0);assert.equal(r.json.tasks_created,1);
    assert.equal(attempts.length,count+1);assert.equal(attempts.at(-1).isTask,true);
    assert.ok((await rows('checkpoint-')).every(x=>x.module_id===checkpoint && !x.needs_retry));
    q=await tasks();assert.equal(q.length,2);assert.ok(q.every(x=>x.status==='pending_approval'));
    assert.equal(q[1].module_id,checkpoint);
    count=attempts.length;
    r=await run();assert.equal(r.json.tasks_created,0);assert.equal(attempts.length,count);

    await seed('race-'); mode='concurrent-owner';
    r=await run();assert.equal(r.json.ok,false,JSON.stringify(r.json));
    assert.equal(r.json.tasks_created,0);
    q=await tasks();assert.equal(q.length,3);assert.equal(q.filter(x=>x.idempotency_key.startsWith('owner-created')).length,1);
    assert.ok((await rows('race-')).every(x=>!x.needs_retry&&x.triage_status==='draft_pending'));

    mode='normal'; await seed('batch-',14,true);count=attempts.length;
    r=await run({createTasks:false});assert.equal(r.json.ok,true,JSON.stringify(r.json));assert.equal(r.json.modules_created,7);
    assert.equal(attempts.length,count+2);
    assert.deepEqual(attempts.slice(-2).map(x=>x.indexes.length),[12,2]);
    assert.equal(new Set((await rows('batch-')).map(x=>x.module_id)).size,7);
    count=attempts.length;
    r=await run({createTasks:false});assert.equal(r.json.modules_created,0);assert.equal(attempts.length,count);
    assert.equal((await tasks()).length,3);
    // Reject old linked raw inspirations even when a historical rejection left
    // module_id NULL and status unprocessed.
    await seed('historic-',1);
    await core.service.triage({inspiration_id:'historic-0',action:'create_quests',quests:[draft(0)],idempotency_key:'historic-quest'},'owner',true);
    await query("UPDATE quests SET status='rejected' WHERE idempotency_key LIKE 'historic-quest%'");
    await query("UPDATE inspirations SET triage_status='unprocessed' WHERE id='historic-0'");
    count=attempts.length;r=await run({createTasks:false});
    assert.equal(r.json.modules_created,0);assert.equal(attempts.length,count);
    assert.equal((await rows('historic-'))[0].module_id,null);

    // Partial old modules cannot move even a single selected member. Full
    // regroup must durably write a backup in the same transaction as deletion.
    await query("INSERT INTO idea_modules(id,title,summary,status,clustered_by,direction,category,is_project) VALUES('old-m','旧组','旧摘要','unprocessed','auto','做产品','效率工具',true)");
    await seed('old-member-',2);
    await query("UPDATE inspirations SET module_id='old-m' WHERE id LIKE 'old-member-%'");
    count=attempts.length;r=await run({createTasks:false,maxItems:1});
    assert.equal(r.json.ok,false,JSON.stringify(r.json));assert.equal(attempts.length,count);
    assert.ok((await rows('old-member-')).every(x=>x.module_id==='old-m'));
    assert.equal(r.json.oversized_modules,1);
    await seed('older-raw-',1);
    await query("UPDATE inspirations SET source_created_at='2026-12-24T00:00:00Z' WHERE id='older-raw-0'");
    const available=await require('../core-api/stream-organize').collectCandidates(pool,1);
    assert.deepEqual(available.rows.map(x=>x.id),['older-raw-0']);
    assert.equal(available.oversized,1);
    await query("UPDATE inspirations SET triage_status='dismissed' WHERE id='older-raw-0'");
    r=await run({createTasks:false,maxItems:2});assert.equal(r.status,500,JSON.stringify(r.json));
    assert.ok((await rows('old-member-')).every(x=>x.module_id==='old-m'));
    await db.exec("CREATE TABLE blobs(key text PRIMARY KEY,content text,encoding text,size integer,updated_at timestamptz)");
    r=await run({createTasks:false,maxItems:2});
    assert.equal(r.json.ok,true,JSON.stringify(r.json));assert.equal(r.json.dissolved_modules,1);
    assert.equal((await query("SELECT count(*)::int AS n FROM blobs WHERE key LIKE 'stream-organize-backup-%'")).rows[0].n,1);
    assert.ok((await rows('old-member-')).every(x=>x.module_id!=='old-m'));

    // Two two-member groups interleave chronologically; a per-row LIMIT 2
    // selected both group's newest members and never made progress.
    for(const pair of ['a','b']){
      await query("INSERT INTO idea_modules(id,title,summary,status,clustered_by,direction,category,is_project) VALUES($1,'旧组','旧摘要','unprocessed','auto','做产品','效率工具',true)",['interleave-'+pair]);
      await seed('interleave-'+pair+'-',2);
      await query("UPDATE inspirations SET module_id=$1,source_created_at=CASE WHEN id LIKE '%-0' THEN $2::timestamptz ELSE $3::timestamptz END WHERE id LIKE $4",
        ['interleave-'+pair,'2026-12-26T00:0'+(pair==='a'?'1':'2')+':00Z','2026-12-26T00:0'+(pair==='a'?'3':'4')+':00Z','interleave-'+pair+'-%']);
    }
    r=await run({createTasks:false,maxItems:2});
    assert.equal(r.json.ok,true,JSON.stringify(r.json));assert.equal(r.json.dissolved_modules,1);
    assert.ok((await rows('interleave-a-')).every(x=>x.module_id==='interleave-a'));
    assert.ok((await rows('interleave-b-')).every(x=>x.module_id!=='interleave-b'));
    r=await run({createTasks:false,maxItems:2});
    assert.equal(r.json.ok,true,JSON.stringify(r.json));assert.equal(r.json.dissolved_modules,1);
    assert.ok((await rows('interleave-a-')).every(x=>x.module_id!=='interleave-a'));

    await seed('stale-group-',2);mode='stale-group';
    r=await run({createTasks:false});assert.equal(r.status,409,JSON.stringify(r.json));
    assert.equal(r.json.code,'STREAM_STALE_INPUT');
    assert.ok((await rows('stale-group-')).every(x=>!x.module_id&&x.triage_status==='unprocessed'));
    assert.match((await query("SELECT detail FROM inspirations WHERE id='stale-group-0'")).rows[0].detail,/真实付费需求/);
    mode='contradiction';
    r=await run({createTasks:false});assert.equal(r.status,503,JSON.stringify(r.json));
    assert.ok((await rows('stale-group-')).every(x=>!x.module_id&&x.triage_status==='unprocessed'));
    mode='normal';r=await run({createTasks:false});assert.equal(r.json.ok,true,JSON.stringify(r.json));

    // Existing batch and older valid groups still await tasks; isolate the
    // task stale-member scenario by marking those synthetic groups processed.
    await query("UPDATE idea_modules SET status='processed' WHERE clustered_by='stream' AND status='unprocessed'");
    await seed('stale-task-',2); mode='placeholder-task';
    r=await run();assert.equal(r.json.ok,false,JSON.stringify(r.json));
    const same=(await rows('stale-task-'))[0].module_id;
    assert.ok(same);assert.equal((await tasks()).length,4);
    mode='stale-task';
    r=await run();assert.equal(r.json.ok,false,JSON.stringify(r.json));
    assert.equal(r.json.tasks_created,0);assert.ok((await rows('stale-task-')).every(x=>x.module_id===same&&x.needs_retry));
    mode='normal';r=await run();assert.equal(r.json.ok,true,JSON.stringify(r.json));assert.equal(r.json.tasks_created,1);
    assert.ok((await rows('stale-task-')).every(x=>x.module_id===same&&!x.needs_retry));
    assert.equal(data[day]['stream-magpie'],attempts.length);
    assert.equal(data[day]['daily-magpie'],attempts.length);
  }finally{
    await new Promise(r=>server.close(r));await db.close();
    fs.rmSync(home,{recursive:true,force:true});
  }
});
