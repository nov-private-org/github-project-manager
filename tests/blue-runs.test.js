'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs/promises');
const path=require('node:path');
const os=require('node:os');
const {randomUUID}=require('node:crypto');
const history=require('../core-api/blue-history');
const board=require('../core-api/blue-board');
const {interrupt}=require('../core-api/desktop-stop');
const {authorize}=require('../core-api/access');
const pair={slot:1,slug:'example',title:'01 示例 · 验证',brief:'示例',questId:randomUUID(),threadId:randomUUID()};
const now=history.clock();
const event=(type,props={},category='event_msg')=>({timestamp:new Date(now*1000).toISOString(),type:category,payload:{type,...props}});
const start=id=>event('task_started',{turn_id:id,started_at:now-2});
const note=(text,role='assistant',phase='commentary')=>event('message',{role,phase,content:[{type:'output_text',text}]},'response_item');
const fixture=()=>{
  const id=randomUUID();
  const turn={id,startedAt:now-2,status:'running',actions:2};
  const item={...pair,status:'running',turns:[turn]};
  const row={heartbeat:new Date(now*1000),snapshot:{items:[item],desktop:'available'},commands:{},limits:board.defaults};
  const target={questId:pair.questId,turnId:id};
  return {row,item,turn,target};
};
test('pairings are explicit, unique and bounded to 20 slots',()=>{
  assert.deepEqual(history.validate([{...pair,extra:'discard'}]),[pair]);
  assert.throws(()=>history.validate([pair,pair]));
  for(const bad of [{threadId:'x'},{questId:'not valid'},{slot:21},{title:'other'},{slug:'../../unrelated'}]){
    assert.throws(()=>history.validate([{...pair,...bad}]));
  }
});
test('only user-visible assistant messages and counters pass the projection',()=>{
  const id=randomUUID(),state=history.initial();
  const entries=[
    start(id),note('never show user','user'),note('never show reasoning','assistant','analysis'),
    event('reasoning',{text:'never show reasoning'},'response_item'),
    event('custom_tool_call',{input:'never show command'},'response_item'),
    event('custom_tool_call_output',{output:'never show output'},'response_item'),
    note('进度 [验证](/Users/never/test) Bearer never-cookie API_KEY=never-show'),
    note('回报','assistant','final_answer'),
    event('token_count',{info:{total_token_usage:{input_tokens:31,cached_input_tokens:7,output_tokens:2}},rate_limits:{limit_id:'codex',primary:{used_percent:31,window_minutes:10080}}}),
    event('turn_aborted',{turn_id:randomUUID()}),
  ];
  entries.forEach(r=>history.project(state,r));
  assert.equal(state.turns[0].steps.length,1);
  assert.equal(state.turns[0].result,'回报');
  assert.equal(state.turns[0].actions,1);
  assert.equal(state.turns[0].status,'running');
  assert.doesNotMatch(JSON.stringify(state),/never/);
  assert.deepEqual(state.tokens,{input:31,cached:7,output:2});
  assert.equal(state.quota.periods[0].remaining,69);
  history.project(state,event('turn_aborted',{turn_id:id}));
  assert.equal(state.turns[0].status,'interrupted');
  history.project(state,event('task_complete',{turn_id:id}));
  assert.equal(state.turns[0].status,'interrupted');
  history.project(state,start(randomUUID()));
  assert.equal(state.total,2);
});
test('incremental reads wait for complete UTF-8 lines, do not double-count, and handle truncation',async t=>{
  const root=await fs.mkdtemp(path.join(os.tmpdir(),'blue-reader-'));
  t.after(()=>fs.rm(root,{recursive:true,force:true}));
  const file=path.join(root,'test.jsonl'),id=randomUUID(),read=history.reader(file);
  await fs.writeFile(file,JSON.stringify(start(id))+'\n');
  const bytes=Buffer.from(JSON.stringify(note('第一步'))+'\n');
  const split=bytes.indexOf(Buffer.from('第'))+1;
  assert.equal((await read()).total,1);
  await fs.appendFile(file,bytes.subarray(0,split));
  assert.equal((await read()).turns[0].steps.length,0);
  await fs.appendFile(file,bytes.subarray(split));
  await read();
  assert.deepEqual((await read()).turns[0].steps.map(s=>s.message),['第一步']);
  await fs.writeFile(file,JSON.stringify(start(randomUUID()))+'\n');
  assert.equal((await read()).turns[0].steps.length,0);
});
test('stale snapshots and wrong turns cannot issue stops, duplicate requests are idempotent',()=>{
  const {row,target,item,turn}=fixture();
  const cmd=board.requestStops(row,[target],now);
  const c=cmd[target.questId];
  assert.equal(c.state,'queued');
  row.commands=cmd;
  assert.deepEqual(board.requestStops(row,[target],now),{});
  assert.throws(()=>board.requestStops(row,[{...target,turnId:randomUUID()}],now),{status:409});
  assert.throws(()=>board.requestStops(row,[{...target,questId:randomUUID()}],now),{status:409});
  assert.throws(()=>board.requestStops(row,[target],now+45),{status:409});
  assert.equal(board.commandState(item,c,now+61).state,'expired');
  assert.equal(board.commandState(item,{...c,state:'requested'},now).state,'requested');
  turn.status='completed';turn.completedAt=now;
  assert.equal(board.commandState(item,c,now).state,'finished');
  assert.throws(()=>board.requestStops(row,[target],now),{status:409});
  turn.status='interrupted';
  assert.equal(board.commandState(item,c,now).state,'confirmed');
});
test('all three guards are bounded, stale balances cannot stop a new job',()=>{
  const {turn}=fixture();
  const limits=board.limitsOf(board.defaults);
  assert.throws(()=>board.limitsOf({...limits,reserve:49}));
  assert.throws(()=>board.limitsOf({...limits,minutes:0}));
  assert.throws(()=>board.limitsOf({...limits,actions:201}));
  assert.equal(board.guard(turn,limits,null,now),'');
  assert.equal(board.guard(turn,limits,null,now+900),'time');
  assert.equal(board.guard({...turn,actions:80},limits,null,now),'actions');
  assert.equal(board.guard(turn,limits,{at:now,periods:[{remaining:50}]},now),'quota');
  assert.equal(board.guard(turn,limits,{at:now-300,periods:[{remaining:0}]},now),'');
  assert.equal(board.guard({...turn,status:'completed'},limits,null,now+3000),'');
});
test('a turn that changes after selection prevents the actual click',async()=>{
  const id=randomUUID();
  let checks=0,clicks=0;
  const bridge=async(action,task,check)=>{
    assert.equal(action,'stop');assert.equal(task,pair);
    if(!await check())return 'changed';
    clicks++;return 'requested';
  };
  assert.equal(await interrupt(pair,id,async()=>true,bridge,async()=>++checks===1),'changed');
  assert.equal(clicks,0);
  assert.equal(await interrupt(pair,id,async()=>true,bridge,async()=>true),'requested');
  assert.equal(clicks,1);
});
test('no bearer scopes confer control or inspection rights',()=>{
  for(const [method,tail] of [['GET',''],['POST','/stop'],['POST','/limits']]){
    const token={type:'token',scopes:['quest:read','quest:write','quest:execute']};
    assert.equal(authorize(token,method,'/api/v2/blue-runs'+tail).ok,false);
  }
});
test('postgres relay claims once, rejects stale stops, records automatic guard with scoped keys',
  {skip:process.env.GPM_TEST_PG!=='1'},async t=>{
  const pool=require('../core-api/db').createPool();
  const client=await pool.connect();
  t.after(async()=>{client.release(true);await pool.end();});
  // A session-private table shadows the live one, including across transactions.
  await client.query('CREATE TEMP TABLE blue_run_board (LIKE public.blue_run_board INCLUDING ALL)');
  const fake={connect:async()=>({query:client.query.bind(client),release(){}}),query:client.query.bind(client)};
  const {row,target,item}=fixture();
  await client.query('INSERT INTO pg_temp.blue_run_board(id,snapshot,heartbeat) VALUES (1,$1,now())',[row.snapshot]);
  assert.equal((await board.stop(fake,{targets:[target]})).queued,1);
  const cmd=(await board.list(fake)).items[0].command;
  assert.equal(await board.claim(fake,item.questId,cmd),true);
  assert.equal(await board.claim(fake,item.questId,cmd),false);
  assert.equal(await board.record(fake,item.questId,{...cmd,state:'requested'}),true);
  assert.equal((await board.list(fake)).items[0].command.state,'requested');
  const auto={...cmd,id:randomUUID(),reason:'time',state:'requested'};
  assert.equal(await board.record(fake,item.questId,auto),false);
  await client.query("UPDATE pg_temp.blue_run_board SET commands='{}'");
  assert.equal(await board.record(fake,item.questId,auto),true);
  assert.equal((await board.list(fake)).items[0].command.reason,'time');
  assert.deepEqual(await board.limits(fake,board.defaults),{limits:board.defaults});
});
