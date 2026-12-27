'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {randomUUID}=require('node:crypto');
const history=require('../core-api/blue-history');
const board=require('../core-api/blue-board');
const relay=require('../core-api/blue-delivery');
const {processOne}=require('../core-api/blue-queue');
const {authorize}=require('../core-api/access');
const now=history.clock();
const quota={at:now,periods:[{remaining:78}]};
function sample(){
 const items=[1,2].map(n=>({questId:randomUUID(),threadId:randomUUID(),slug:n===1?'jobs':'resume',title:'0'+n+' 例子 · 测试',status:'completed',
   turns:[{id:randomUUID(),status:'completed',completedAt:now-20}]}));
 const row={snapshot:{items,desktop:'available',dispatch:1,quota},heartbeat:new Date(now*1000),limits:board.defaults,commands:{},deliveries:{}};
 const body={batch:randomUUID(),tasks:items.map(i=>({questId:i.questId,after:i.turns[0].id,text:i.slug+' 添加导出'}))};
 return {row,items,body};
}
test('owner only, exact pair and terminal turn, no stale web request, no accidental duplicate',()=>{
 for(const method of ['assign','withdraw']){assert.ok(!authorize({type:'token',scopes:['quest:execute','quest:write','*']},'POST','/api/v2/blue-runs/'+method).ok)}
 const {row,items,body}=sample();
 const t=body.tasks[0];
 for(const changed of [{after:randomUUID()},{questId:randomUUID()},{text:'secret=example'},{text:''},{text:'x'.repeat(1201)}]){
   assert.throws(()=>relay.prepare(row,{...body,tasks:[{...t,...changed}]}));
 }
 assert.throws(()=>relay.prepare(row,{...body,tasks:[t,t]}));
 assert.throws(()=>relay.prepare({...row,heartbeat:null},body));
 assert.throws(()=>relay.prepare({...row,snapshot:{...row.snapshot,dispatch:0}},body));
 assert.throws(()=>relay.prepare(row,body,now+50));
 items[1].status='running';assert.throws(()=>relay.prepare(row,body));
 items[1].status='completed';row.deliveries=relay.prepare(row,body);
 assert.equal(Object.keys(row.deliveries).length,2);
 assert.deepEqual(relay.prepare(row,body),{});
 assert.throws(()=>relay.prepare(row,{...body,batch:randomUUID()}));
 const publicData=board.response(row);
 assert.equal(publicData.items[0].delivery.state,'waiting');
 assert.ok(!JSON.stringify(publicData).includes('添加导出'));
});
test('only authenticated fresh balances above every reserve are allowed',()=>{
 assert.ok(relay.hasBudget(quota,50));
 for(const value of [null,{...quota,at:now-121},{...quota,periods:[]},{...quota,periods:[{remaining:84},{remaining:50}]},
   {...quota,periods:[{remaining:70,reset:now-1}]}])assert.ok(!relay.hasBudget(value,50));
});
test('correlates only the receipt marker, not another user turn or the content',()=>{
 const state=history.initial(),id=randomUUID(),tag=randomUUID();
 const put=(type,payload)=>history.project(state,{timestamp:new Date().toISOString(),type,payload});
 put('event_msg',{type:'task_started',turn_id:id});
 put('response_item',{type:'message',role:'user',content:[{type:'input_text',text:'someone else'}]});
 assert.equal(state.turns[0].deliveryId,undefined);
 put('response_item',{type:'message',role:'user',content:[{type:'input_text',text:'【GPM 派单 '+tag+'】\nprivate example'}]});
 assert.equal(state.turns[0].deliveryId,tag);
 assert.ok(!JSON.stringify(state).includes('private example'));
 assert.equal(relay.receipt(state,{id:tag,state:'queued'}).turnId,id);
});
function fixture(){
 const {row,items,body}=sample(),item=items[0],pair={...item};
 const f={current:relay.prepare(row,body)[item.questId],queue:[],calls:[],balance:quota,add:0};
 const rpc={init:async()=>{},close(){},async call(method,params){
   assert.equal(params.threadId,item.threadId);f.calls.push(method);
   if(method==='thread/turns/list')return {data:item.turns.slice(-1)};
   if(method==='thread/queue/list')return {data:f.queue};
   if(method==='thread/queue/delete'){
     assert.equal(params.queuedSubmissionId,f.queue[0].id);f.queue=[];return {deleted:true};
   }
   if(method==='thread/queue/add'){
     f.add++;const queuedSubmission={...params,id:randomUUID()};f.queue.push(queuedSubmission);
     if(f.lost)throw Error('disconnected');
     return {queuedSubmission};
   }
   throw Error('unapproved method');
 }};
 f.run=async(job=f.current,at=now)=>processOne({job,pair,item,limits:board.defaults,desktop:'available',closed:()=>false,read:async()=>item,onQuota(){},
   save:async(before,state,details)=>{
     if(f.current.state!==before.state)return null;
     const {text,...other}=before;
     return f.current={...other,state,...details};
   }},{connect:()=>rpc,identify:async()=>{},budget:async()=>f.balance,now:()=>at});
 return f;
}
test('one exact user-approved queue item, CAS lost response reconciliation, expiry and cancellation',async()=>{
 const f=fixture();const request=f.current; f.lost=true;
 await f.run();assert.equal(f.current.state,'offering');assert.equal(f.current.text,undefined);
 await f.run(request);assert.equal(f.add,1);
 assert.ok(f.queue[0].input[0].text.includes('jobs 添加导出'));
 assert.ok(!f.queue[0].input[0].text.includes('resume 添加导出'));
 await f.run(f.current,now+11);assert.equal(f.current.state,'queued');
 f.current.state='withdrawing';await f.run();assert.equal(f.current.state,'withdrawn');assert.equal(f.queue.length,0);
 const g=fixture();await g.run();await g.run(g.current,now+99);assert.equal(g.current.state,'expired');assert.equal(g.queue.length,0);
});
test('never overwrites another queued item or submits on reserve, missing quota, changed turn or expiry',async()=>{
 for(const q of [null,{at:now,periods:[{remaining:50}]}]){
   const f=fixture();f.balance=q;await f.run();assert.equal(f.current.state,'blocked');assert.equal(f.add,0);
 }
 const f=fixture();f.queue.push({id:'other'});await f.run();assert.equal(f.current.reason,'busy');assert.equal(f.queue.length,1);
 const g=fixture();g.current.after=randomUUID();await g.run();assert.equal(g.current.reason,'changed');
 const h=fixture();await h.run(h.current,now+110);assert.equal(h.current.state,'expired');assert.equal(h.add,0);
});
test('isolated PostgreSQL relay persists scoped jobs and clears text on claim and withdrawal',
 {skip:process.env.GPM_TEST_PG!=='1'},async t=>{
 const pool=require('../core-api/db').createPool(),client=await pool.connect();
 t.after(async()=>{client.release(true);await pool.end()});
 await client.query('CREATE TEMP TABLE blue_run_board (LIKE public.blue_run_board INCLUDING ALL)');
 await client.query("ALTER TABLE pg_temp.blue_run_board ADD COLUMN IF NOT EXISTS deliveries jsonb NOT NULL DEFAULT '{}'::jsonb");
 const db={query:client.query.bind(client),connect:async()=>({query:client.query.bind(client),release(){}})};
 const {row,body,items}=sample();
 await client.query('INSERT INTO pg_temp.blue_run_board(id,snapshot,heartbeat) VALUES (1,$1,now())',[row.snapshot]);
 assert.equal((await relay.assign(db,body)).count,2);
 assert.equal((await relay.assign(db,body)).count,0);
 const get=async()=>(await db.query('SELECT deliveries FROM pg_temp.blue_run_board')).rows[0].deliveries;
 const initial=await get(),[a,b]=items.map(i=>i.questId);
 assert.ok(await relay.transition(db,a,initial[a],'offering'));
 assert.equal(await relay.transition(db,a,initial[a],'offering'),null);
 await relay.withdraw(db,{questId:b,id:initial[b].id});
 assert.equal((await get())[b].state,'withdrawn');
 await assert.rejects(relay.withdraw(db,{questId:b,id:initial[b].id}));
 assert.ok(!JSON.stringify(await get()).includes('添加导出'));
});

test('an old low balance cannot become permission with age or without a new check',()=>{
 const {row,body}=sample();
 row.snapshot.quota={at:now-150,periods:[{remaining:50,reset:now+1000}]};
 assert.throws(()=>relay.prepare(row,body,now),/额度/);
 row.snapshot.quota.periods[0].reset=now-1;
 assert.equal(Object.keys(relay.prepare(row,body,now)).length,2);
 assert.equal(relay.hasBudget(row.snapshot.quota,50,now),false);
});
