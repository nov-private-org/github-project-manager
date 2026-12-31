'use strict';
// A coordinator records actual dispatch/report events. No process is launched
// from an HTTP request, no heartbeat is inferred from elapsed time, and no
// record claims a worker is alive unless a real event was observed.
const {randomUUID}=require('node:crypto');
const {getProfile}=require('./owner-profile');
const ROLES=Object.freeze([
 {id:'01',role:'AI Coding、AI Agent、自动化'},
 {id:'02',role:'Rust、运行时、底层基础设施'},
 {id:'03',role:'跨平台、移动端、桌面端、Web'},
 {id:'04',role:'全栈工程、DevOps、数据库、云计算'},
 {id:'05',role:'AI 应用架构、RAG、模型、推理'},
 {id:'06',role:'独立开发者、产品工程、技术商业化'},
]);
const fail=(message,status=400)=>{throw Object.assign(new Error(message),{status})};
const obj=x=>x&&typeof x==='object'&&!Array.isArray(x);
function only(body,keys){if(!obj(body)||Object.keys(body).some(k=>!keys.includes(k)))fail('技术调度字段不合法');}
function string(x,max,min=1){if(typeof x!=='string'||x.trim().length<min||x.length>max)fail('技术调度字符串长度不合法');return x.trim();}
const hex=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
function secret(s){return /(?:gpm_live_[A-Za-z0-9_-]{12,}|Authorization\s*:\s*Bearer\s+\S+|sk-[a-zA-Z0-9_-]{20,}|ghp_[A-Za-z0-9]{20,}|-----BEGIN [A-Z ]*PRIVATE KEY-----)/i.test(s);}
const stable=x=>JSON.stringify(x,Object.keys(x).sort());
function receipt(raw){
 only(raw,['summary','source_count','project_ids','evidence_hash']);
 const summary=string(raw.summary,1500);
 if(secret(summary)||!Number.isSafeInteger(raw.source_count)||raw.source_count<0||raw.source_count>10000||
    !Array.isArray(raw.project_ids)||raw.project_ids.length>30||raw.project_ids.some(p=>typeof p!=='string'||!p.length||p.length>160||secret(p)))fail('技术汇报收据不合法');
 if(raw.evidence_hash!==undefined&&!hex(raw.evidence_hash))fail('证据摘要无效');
 return {summary,source_count:raw.source_count,project_ids:[...new Set(raw.project_ids)],...(raw.evidence_hash?{evidence_hash:raw.evidence_hash}:{})};
}
async function tx(pool,fn){const client=await pool.connect();try{await client.query('BEGIN');const result=await fn(client);await client.query('COMMIT');return result;}catch(e){await client.query('ROLLBACK').catch(()=>{});throw e;}finally{client.release();}}
function principalId(principal){if(!principal?.id)fail('需要明确调度者',403);return principal.id;}
async function view(db,run){const seats=(await db.query('SELECT seat_id,role,state,task_ref,dispatched_at,reported_at,receipt FROM tech_intel_run_seats WHERE run_id=$1 ORDER BY seat_id',[run.id])).rows;
 const {created_by:_,idempotency_key:__,...out}=run;
 return {...out,seats,notice:'派发与回报是主 Agent 提交的实际事件回执，不是进程实时心跳；最终任务仍需主人审核。'};
}
async function listRuns(pool,{limit=10}={}){const n=Math.max(1,Math.min(20,Number(limit)||10));const rows=(await pool.query('SELECT * FROM tech_intel_runs ORDER BY created_at DESC,id DESC LIMIT $1',[n])).rows;return {items:await Promise.all(rows.map(r=>view(pool,r)))};}
async function createRun(pool,body,principal){
 const actor=principalId(principal);
 only(body,['idempotency_key','profile_revision','profile_digest']);
 const key=string(body.idempotency_key,150,8);
 if(secret(key)||!Number.isSafeInteger(body.profile_revision)||body.profile_revision<1||!hex(body.profile_digest))fail('调度须携当前画像版本和摘要');
 return tx(pool,async db=>{
  await db.query("SELECT pg_advisory_xact_lock(hashtext('technology_run_create'))");
  const prior=(await db.query('SELECT * FROM tech_intel_runs WHERE idempotency_key=$1',[key])).rows[0];
  if(prior){if((principal.type!=='owner'&&prior.created_by!==actor)||prior.profile_revision!==body.profile_revision||prior.profile_digest!==body.profile_digest)fail('调度幂等键冲突',409);return view(db,prior);}
  const p=await getProfile(db,{lock:true});if(!p||p.revision!==body.profile_revision||p.digest!==body.profile_digest)fail('STALE_OWNER_PROFILE',409);
  const run=(await db.query('INSERT INTO tech_intel_runs(id,idempotency_key,profile_revision,profile_digest,created_by) VALUES($1,$2,$3,$4,$5) RETURNING *',[randomUUID(),key,p.revision,p.digest,actor])).rows[0];
  for(const role of ROLES)await db.query("INSERT INTO tech_intel_run_seats(run_id,seat_id,role,state) VALUES($1,$2,$3,'planned')",[run.id,role.id,role.role]);
  return view(db,run);
 });
}
async function recordSeat(pool,runId,body,principal){
 const actor=principalId(principal);only(body,['seat_id','state','task_ref','receipt']);
 const id=string(runId,100);const task=string(body.task_ref,180);
 if(!/^[A-Za-z0-9_.:/-]+$/.test(task)||secret(task)||!ROLES.some(r=>r.id===body.seat_id)||!['dispatched','reported','failed'].includes(body.state))fail('席位或实际派发引用无效');
 if(body.state==='dispatched'&&body.receipt!==undefined)fail('派发时不能虚构结果');
 const data=body.state==='dispatched'?{}:receipt(body.receipt);
 return tx(pool,async db=>{
  const run=(await db.query('SELECT * FROM tech_intel_runs WHERE id=$1 FOR UPDATE',[id])).rows[0];
  if(!run||(principal.type!=='owner'&&run.created_by!==actor))fail('技术调度不存在',404);
  const seat=(await db.query('SELECT * FROM tech_intel_run_seats WHERE run_id=$1 AND seat_id=$2 FOR UPDATE',[id,body.seat_id])).rows[0];
  if(!seat)fail('技术席位不存在',404);
  if(seat.state===body.state){if(seat.task_ref!==task||stable(seat.receipt)!==stable(data))fail('已记录事件不可覆盖',409);return view(db,run);}
  if(body.state==='dispatched'){
   if(seat.state!=='planned')fail('该席已派发，不得重复派工',409);
   const p=await getProfile(db,{lock:true});if(!p||p.revision!==run.profile_revision||p.digest!==run.profile_digest)fail('STALE_OWNER_PROFILE',409);
   if((await db.query('SELECT 1 FROM tech_intel_run_seats WHERE run_id=$1 AND task_ref=$2',[id,task])).rows.length)fail('同一实际任务不能冒充多个席位',409);
   await db.query("UPDATE tech_intel_run_seats SET state='dispatched',task_ref=$3,dispatched_at=now() WHERE run_id=$1 AND seat_id=$2",[id,body.seat_id,task]);
  }else{
   if(seat.state!=='dispatched'||seat.task_ref!==task)fail('必须先有同一实际派发回执',409);
   await db.query('UPDATE tech_intel_run_seats SET state=$3,receipt=$4::jsonb,reported_at=now() WHERE run_id=$1 AND seat_id=$2',[id,body.seat_id,body.state,JSON.stringify(data)]);
  }
  return view(db,run);
 });
}
module.exports={ROLES,listRuns,createRun,recordSeat};
