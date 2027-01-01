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
  const history=require('../core-api/model-history');
  const read=async()=>({vt:{log:[{at:2,model:'demo',kind:'magpie',total:14,extra:'private'}]},gpm:{log:[]}});
  await query('CREATE TABLE IF NOT EXISTS blobs(key text,content text,encoding text)');
  await query("INSERT INTO blobs(key,content,encoding) VALUES('model-routes.private.json',$1,'base64')",
    [Buffer.from(JSON.stringify(await read())).toString('base64')]);
  const log=await history.list(pool,read);
  assert.equal(log.logs.length,1);
  assert.equal(log.logs[0].total,14);
  assert.equal(log.logs[0].extra,undefined);
  assert.equal(authorize({type:'token',scopes:['quest:write']},'GET','/api/v2/owner/model-history').ok,false);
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
  const local={headers:{origin:'http://localhost:8935',host:'localhost:8935'},socket:{remoteAddress:'127.0.0.1'}};
  const rev=(await processing.read(pool)).revision;
  await assert.rejects(processing.control(pool,req,{mode:'dot',revision:rev}),/本机/);
  await assert.rejects(processing.control(pool,req,{mode:'off',revision:rev-1}),/另一端/);
  if(processing.device==='mac'){
    const dot=await processing.control(pool,local,{mode:'dot',revision:rev});
    assert.equal(dot.enabled,false);
    for(const body of [{enabled:false},{mode:'cloud',revision:dot.revision},{mode:'off',revision:dot.revision}])
      await assert.rejects(processing.control(pool,req,body),{status:403});
    assert.equal((await processing.read(pool)).mode,'dot');
    await assert.rejects(processing.guard(pool),/已切换/);
    await assert.rejects(draft(pool,core.service,{...body,id:'b'},invoke),/先关闭/);
    await processing.control(pool,local,{mode:'mac',revision:dot.revision});
    await assert.rejects(processing.guard(pool,rev),/已切换/);
  }
  await processing.heartbeat(pool,'测试暂停',null);
  assert.equal((await processing.control(pool,req)).blocked,'测试暂停');
  let calls=0;
  const res=await stream.run({pool,service:core.service,parseJsonLoose:JSON.parse,
    chatWithFallback:async(_,opts)=>{
      assert.equal(opts.freeOnly,true);
      await opts.beforeSend();
      calls++;
      const result=calls===1 ? {groups:[{title:'归类',indexes:[0],summary:'摘要'}]} :
        {tasks:[{...data,index:0,sources:[0]}]};
      return {text:JSON.stringify(result),provider:'magpie',model:'m'+calls,group:'test',usage:{input:12,output:5,credits:0},before:{balance:100,secret:'excluded'},after:{balance:100}};
    }});
  assert.equal(res.tasks_created,1);
  const [entry]=await processing.history(pool,'b');
  assert.deepEqual(entry.audit.before,{balance:100});
  assert.equal(entry.audit.usage.input,12);
  const pilot=require('../core-api/inbox-sample');
  let requests=0, requestId;
  const mock=async(messages,opts)=>{
    assert.equal(opts.freeOnly,true);
    assert.equal(opts.probeGroup,'free-only');
    await opts.beforeSend();
    requestId=opts.inboxRequest;
    requests++;
    opts.inboxReceipt({verified:true});
    return {text:JSON.stringify(data),provider:'magpie',model:'test',usage:{credits:0,total:10}};
  };
  assert.equal((await pilot.run(pool,core.service,mock)).status,'pending_approval');
  await assert.rejects(pilot.run(pool,core.service,mock),/不重复/);
  assert.equal(requests,1);
  const pilotRow=(await history.list(pool,read)).inbox.find(r=>r.inspiration_id===pilot.id);
  assert.ok(requestId);
  assert.equal(pilotRow.request_id,requestId);
  assert.equal(pilotRow.tasks[0].status,'pending_approval');
  assert.equal((await core.service.getInspiration(pilot.id)).inspiration.triage_status,'draft_pending');
  await query("UPDATE quests SET created_at='2026-12-25' WHERE id IN (SELECT quest_id FROM quest_inspirations WHERE inspiration_id='a')");
  const sql=require('node:fs').readFileSync(require.resolve('../scripts/backfill-inbox-history.sql'),'utf8');
  await query(sql);
  await query(sql);
  const recovered=(await processing.history(pool,'a')).filter(r=>r.audit.historical);
  assert.equal(recovered.length,1);
  assert.equal(recovered[0].model,'');
  assert.equal((await processing.history(pool,pilot.id)).length,1);
  assert.deepEqual((await processing.history(pool,'b')).map(r=>r.model),['m2','m1']);
});

test('unread images and video links wait for evidence',()=>{
  const url='https://b23.tv/abc';
  const row={urls:[url],attachments:['sample'],context:{}};
  assert.equal(stream.mediaReady(row),false);
  row.context.image_insight='图片文字';
  assert.equal(stream.mediaReady(row),false);
  row.context.videos=[{url,summary:'摘录'}];
  assert.equal(stream.mediaReady(row),true);
});

test('Dot starts only a single tunnel and never dispatches an event',()=>{
  const {EventEmitter}=require('node:events');
  let starts=0,stops=0;
  const worker=require('../core-api/inbox-dot').manager((bin,args)=>{
    starts++;
    assert.ok(args.includes('run'));
    assert.ok(!args.includes('send'));
    return Object.assign(new EventEmitter(),{kill(){stops++;}});
  },{GPM_DOT_TUNNEL_ID:'test',CONTROL_PLANE_API_KEY:'test'});
  worker.reconcile({mode:'dot',revision:1});
  worker.reconcile({mode:'dot',revision:1});
  worker.reconcile({mode:'cloud',revision:2});
  assert.deepEqual([starts,stops],[1,1]);
});

test('legacy sample requires a unique receipt and never becomes a verified request',()=>{
  const {markLegacyCandidates}=require('../core-api/model-history');
  const usage={input:76,output:63,total:139,credits:0};
  const row={app:'gpm',at:10000,status:200,model:'demo',device:'mac',kind:'magpie',...usage};
  const conversion={stage:'脱敏试跑',request_id:'sample',created_at:new Date(36000).toISOString(),
    provider:'magpie',model:'demo',audit:{usage,device:'mac',receiptHash:'hash'}};
  const one={...row};
  markLegacyCandidates([one],[conversion]);
  assert.equal(one.candidate,'sample');
  assert.equal(one.request,undefined);
  for(const other of [{...row},{...row,request:'verified'}]){
    markLegacyCandidates([row,other],[conversion]);
    assert.equal(row.candidate,undefined);
  }
  for(const change of [{app:'vt'},{input:77},{at:100000},{device:'cloud'},{request:'another'}]){
    const unrelated={...row,...change};
    markLegacyCandidates([unrelated],[conversion]);
    assert.equal(unrelated.candidate,undefined);
  }
});
