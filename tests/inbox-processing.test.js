'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const processing = require('../core-api/inbox-processing');
const { draft } = require('../core-api/inbox-draft');
const stream = require('../core-api/stream-organize');
const { authorize } = require('../core-api/access');

test('ordinary agents cannot change cloud automation or start a local CLI', () => {
  for (const path of ['inbox-processing','inbox-draft']) {
    assert.equal(authorize({type:'token',scopes:['quest:write','inspiration:read']},'POST','/api/v2/owner/'+path).ok,false);
  }
  assert.equal(processing.local({headers:{host:'localhost'},socket:{remoteAddress:'192.0.2.1'}}),false);
});

test('pause survives reload, preserves original and gates automatic and local work', {skip:!process.env.GPM_RADAR_TEST_PGLITE}, async t => {
  const { PGlite }=require(process.env.GPM_RADAR_TEST_PGLITE);
  const db=new PGlite();
  t.after(()=>db.close());
  const query=async(s,p)=>{
    if (!p && s.includes('CREATE TABLE IF NOT EXISTS api_tokens')) return db.exec(s);
    const r=await db.query(s,p);
    return {...r,rowCount:r.affectedRows || r.rows.length};
  };
  const pool={query,connect:async()=>({query,release(){}})};
  const core=require('../core-api/http').createCoreApi({pool});
  await core.ensureReady();
  await query("INSERT INTO inspirations(id,external_key,detail) VALUES ('a','om_a','保留原文'),('b','om_b','另一条')");
  const req={headers:{}};
  const data={title:'整理',instruction:'写一份记录',acceptance:'可核对',deliverable_desc:'文档'};
  const invoke=async text=>{ assert.equal(text,'保留原文'); return {data,provider:'Codex CLI',model:'sample'}; };
  const body={id:'a',mode:'codex'};
  await assert.rejects(draft(pool,core.service,body,invoke),/先关闭/);
  await processing.control(pool,req,{enabled:false});
  assert.equal((await processing.control(pool,req)).enabled,false);
  assert.equal((await stream.autoTick({pool,aiDeps:{chatWithFallback:assert.fail}})).skipped,'paused');
  await draft(pool,core.service,body,invoke);
  await assert.rejects(draft(pool,core.service,body,invoke),/已处理/);
  const a=await core.service.getInspiration('a');
  assert.equal(a.inspiration.detail,'保留原文');
  assert.equal(a.quests.length,1);
  assert.equal(a.quests[0].status,'pending_approval');
  assert.equal((await processing.history(pool,'a'))[0].model,'sample');
  assert.deepEqual(await processing.history(pool,'b'),[]);
  await assert.rejects(draft(pool,core.service,{id:'b',mode:'paste',json:'{}'}),/缺少/);
  await processing.control(pool,req,{enabled:true});
  let calls=0;
  const res=await stream.run({pool,service:core.service,parseJsonLoose:JSON.parse,
    chatWithFallback:async(_,opts)=>{
      assert.equal(opts.freeOnly,true);
      calls++;
      const result=calls===1 ? {groups:[{title:'归类',indexes:[0],summary:'摘要'}]} :
        {tasks:[{...data,index:0,sources:[0]}]};
      return {text:JSON.stringify(result),provider:'magpie',model:'m'+calls,group:'test'};
    }});
  assert.equal(res.tasks_created,1);
  assert.deepEqual((await processing.history(pool,'b')).map(r=>r.model),['m2','m1']);
});
