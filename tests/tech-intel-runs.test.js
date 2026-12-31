'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {createRun,recordSeat,listRuns}=require('../core-api/tech-intel-runs');
const {putProfile}=require('../core-api/owner-profile');
test('real SQL technology run receipts: six planned distinct seats, idempotent actual dispatch, no invented completion', {skip:!process.env.GPM_RADAR_TEST_PGLITE}, async()=>{
 const {PGlite}=require(process.env.GPM_RADAR_TEST_PGLITE),db=new PGlite();
 const query=async(s,p)=>{const r=await db.query(s,p);return {...r,rowCount:r.affectedRows??r.rows.length};};
 const pool={query,connect:async()=>({query,release(){}})};
 try{
 await db.exec(fs.readFileSync(path.join(__dirname,'../core-api/migrations.sql'),'utf8'));
 const profile={version:1,profile:{statements:[{id:'maxStartupCny',category:'synthetic',statement:'Synthetic only',kind:'explicit',confidence:1,source:'synthetic fixture',asOf:null,value:1000}]}};
 const p=await putProfile(pool,profile,{expectedRevision:0,actor:'fixture'});
 const principal={type:'token',id:'fixture',scopes:['inspiration:read','quest:write']};
 const payload={idempotency_key:'fixture-tech-run',profile_revision:p.revision,profile_digest:p.digest};
 const run=await createRun(pool,payload,principal);
 assert.equal(run.seats.length,6);assert.ok(run.seats.every(s=>s.state==='planned'&&s.task_ref===null));
 assert.equal((await createRun(pool,payload,principal)).id,run.id);
 await assert.rejects(createRun(pool,{...payload,profile_digest:'0'.repeat(64)},principal),{status:409});
 await assert.rejects(recordSeat(pool,run.id,{seat_id:'01',state:'reported',task_ref:'task-01',receipt:{summary:'not dispatched',source_count:0,project_ids:[]}},principal),{status:409});
 for(const seat of run.seats){
  const event={seat_id:seat.seat_id,state:'dispatched',task_ref:'/root/fixture-'+seat.seat_id};
  await recordSeat(pool,run.id,event,principal);
  assert.equal((await recordSeat(pool,run.id,event,principal)).seats.find(s=>s.seat_id===seat.seat_id).state,'dispatched');
 }
 await assert.rejects(recordSeat(pool,run.id,{seat_id:'01',state:'dispatched',task_ref:'/root/fixture-02'},principal),{status:409});
 const data={summary:'Synthetic test result',source_count:1,project_ids:['fixture-project']};
 await recordSeat(pool,run.id,{seat_id:'01',state:'reported',task_ref:'/root/fixture-01',receipt:data},principal);
 assert.equal((await recordSeat(pool,run.id,{seat_id:'01',state:'reported',task_ref:'/root/fixture-01',receipt:data},principal)).seats[0].state,'reported');
 await assert.rejects(recordSeat(pool,run.id,{seat_id:'01',state:'reported',task_ref:'/root/fixture-01',receipt:{...data,summary:'changed'}},principal),{status:409});
 await recordSeat(pool,run.id,{seat_id:'02',state:'failed',task_ref:'/root/fixture-02',receipt:{summary:'Synthetic actual failure',source_count:0,project_ids:[]}},principal);
 const listed=(await listRuns(pool,{})).items[0];assert.equal(listed.seats.length,6);assert.equal(listed.seats.filter(s=>s.state==='reported').length,1);assert.equal(listed.seats.filter(s=>s.state==='failed').length,1);
 const second=await createRun(pool,{...payload,idempotency_key:'fixture-second-run'},principal);
 await recordSeat(pool,second.id,{seat_id:'01',state:'dispatched',task_ref:'/root/fixture-a'},principal);
 await assert.rejects(recordSeat(pool,second.id,{seat_id:'02',state:'dispatched',task_ref:'/root/fixture-a'},principal),{status:409});
 const p2=await putProfile(pool,profile,{expectedRevision:1,actor:'fixture'});
 assert.equal(p2.revision,2);
 await assert.rejects(recordSeat(pool,second.id,{seat_id:'02',state:'dispatched',task_ref:'/root/fixture-b'},principal),{status:409});
 }finally{await db.close();}
});
