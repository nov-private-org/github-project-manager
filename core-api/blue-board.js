'use strict';
const {randomUUID}=require('node:crypto');
const {clock,uuid}=require('./blue-history');
const {receipt}=require('./blue-delivery');
const defaults={minutes:15,actions:80,reserve:50};
const fail=(message,status=400)=>{throw Object.assign(Error(message),{status});};
const alive=({heartbeat},now)=>!!heartbeat&&Math.abs(now-new Date(heartbeat).getTime()/1000)<35;
function limitsOf(value){
  const {minutes,actions,reserve}=value||{};
  if(![minutes,actions,reserve].every(Number.isInteger)||minutes<1||minutes>60||actions<5||actions>200||reserve<50||reserve>95)fail('限时 1～60 分钟，工具调用 5～200 次，保留额度 50%～95%');
  return {minutes,actions,reserve};
}
function guard(turn,limits,quota,now){
  if(turn?.status!=='running')return '';
  if(now-turn.startedAt>=limits.minutes*60)return 'time';
  if(turn.actions>=limits.actions)return 'actions';
  if(quota&&now-quota.at<=120&&quota.periods.some(w=>w.remaining<=limits.reserve&&(!w.reset||w.reset>now)))return 'quota';
  return '';
}
function commandState(item,command,now){
  if(!command||!item)return null;
  const t=item.turns.find(t=>t.id===command.turnId);
  if(!t)return null;
  let {state}=command;
  if(t.status==='interrupted')state='confirmed';
  else if(t.completedAt)state='finished';
  else if(now>=command.expires && ['queued','sending','requested'].includes(state))state='expired';
  return {...command,state};
}
function response(row,now=clock()){
  const {items=[],quota=null,desktop='offline'}=row.snapshot;
  const online=alive(row,now);
  return {now,online,desktop,heartbeat:row.heartbeat,limits:row.limits,quota,dispatch:row.snapshot.dispatch===1,
    items:items.map(item=>({...item,delivery:receipt(item,row.deliveries?.[item.questId],now),command:commandState(item,row.commands[item.questId],now)}))};
}
function requestStops(row,targets,now=clock()){
  if(!Array.isArray(targets)||!targets.length||targets.length>20)fail('请选择要停止的执行轮次');
  if(!alive(row,now)||row.snapshot.desktop!=='available')fail('本机控制端离线或不可用，未发出停止指令',409);
  const result={};
  for(const obj of targets){
    const {questId,turnId}=obj||{};
    if(typeof questId!=='string'||!uuid.test(questId)||typeof turnId!=='string'||!uuid.test(turnId)||result[questId])fail('无效或重复的执行轮次');
    const item=row.snapshot.items?.find(i=>i.questId===questId);
    const t=item?.turns.at(-1);
    if(!t||t.id!==turnId||t.status!=='running'||item.status!=='running')fail('该轮已结束或进度已变，请刷新后重选',409);
    const old=commandState(item,row.commands[questId],now);
    if(old?.turnId===turnId&&['queued','sending','requested'].includes(old.state))continue;
    if(old?.turnId===turnId&&now-old.created<8)fail('刚刚已请求，请稍后再核对',409);
    result[questId]={id:randomUUID(),turnId,state:'queued',reason:'manual',created:now,expires:now+60};
  }
  return result;
}
async function list(pool){
  const {rows}=await pool.query('SELECT * FROM blue_run_board WHERE id=1');
  return response(rows[0]);
}
async function stop(pool,body){
  const client=await pool.connect();
  try{
    await client.query('BEGIN');
    const {rows}=await client.query('SELECT * FROM blue_run_board WHERE id=1 FOR UPDATE');
    const patch=requestStops(rows[0],body?.targets);
    const queued=Object.keys(patch).length;
    if(queued)await client.query('UPDATE blue_run_board SET commands=commands||$1::jsonb WHERE id=1',[patch]);
    await client.query('COMMIT');
    return {queued};
  }catch(error){await client.query('ROLLBACK').catch(()=>{});throw error;}
  finally{client.release();}
}
async function limits(pool,body){
  const settings=limitsOf(body);
  const r=await pool.query('UPDATE blue_run_board SET limits=$1 WHERE id=1 AND heartbeat>now()-interval \'35 seconds\' RETURNING limits',[settings]);
  if(!r.rowCount)fail('控制端不在线，保留原有边界',409);
  return r.rows[0];
}
// A claimed command is never re-dispatched, even after process restart.
async function claim(pool,questId,command){
  const result=await pool.query("UPDATE blue_run_board SET commands=jsonb_set(commands,ARRAY[$1::text],$2::jsonb) WHERE id=1 AND commands->$1::text->>'id'=$3 AND commands->$1::text->>'state'='queued' AND (commands->$1::text->>'expires')::bigint>EXTRACT(EPOCH FROM now()) RETURNING id",
    [questId,{...command,state:'sending'},command.id]);
  return result.rowCount===1;
}
async function record(pool,questId,command){
  const result=await pool.query("UPDATE blue_run_board SET commands=jsonb_set(commands,ARRAY[$1::text],$2::jsonb) WHERE id=1 AND ((commands->$1::text->>'id'=$3 AND commands->$1::text->>'state'='sending') OR ($4::boolean AND COALESCE(commands->$1::text->>'turnId','')<>$5 AND EXISTS(SELECT 1 FROM jsonb_array_elements(snapshot->'items') i WHERE i->>'questId'=$1 AND i->'turns'->-1->>'id'=$5))) RETURNING id",
    [questId,command,command.id,command.reason!=='manual',command.turnId]);
  return result.rowCount===1;
}
module.exports={defaults,limitsOf,guard,commandState,response,requestStops,list,stop,limits,claim,record};
