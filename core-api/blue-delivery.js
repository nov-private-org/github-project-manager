'use strict';
const {randomUUID}=require('node:crypto');
const {uuid,clock}=require('./blue-history');

const pending=new Set(['waiting','offering','queued','withdrawing']);
const fail=(message,status=400)=>{throw Object.assign(new Error(message),{status});};
const knownId=s=>typeof s==='string'&&uuid.test(s);
const idle=(item,after)=>{
  const last=item?.turns?.at(-1);
  return last?.id===after&&item.status===last.status&&['completed','interrupted','failed'].includes(last.status)&&!!last.completedAt;
};
function safeText(text){
  if(typeof text!=='string'||!text.trim()||text.length>1200||
   /[\u0000-\u0008\u000b-\u001f\u007f\u200b-\u200f\u202a-\u202e\u2066-\u2069]|【GPM 派单/.test(text))fail('每条任务请填 1～1200 字的普通文本');
  if(/(?:密钥|口令|密码|password|secret|api[-_ ]?key|cookie|authorization|access[_-]?token)\s*[:=：]\s*\S|(?:bearer\s+|sk-|gh[pousr]_|github_pat_|xox[baprs]-)[a-z0-9._-]{12,}|-----BEGIN .*PRIVATE KEY/i.test(text))fail('请移除密钥或登录信息后再分发');
  return text.trim();
}
function hasBudget(quota,reserve,now=clock()){
  return !!quota&&Number.isFinite(quota.at)&&Math.abs(now-quota.at)<=120&&Array.isArray(quota.periods)&&quota.periods.length>0&&
    Number.isInteger(reserve)&&reserve>=50&&reserve<=95&&quota.periods.every(p=>Number.isFinite(p.remaining)&&p.remaining>reserve&&p.remaining<=100&&(!p.reset||p.reset>now));
}
// Return metadata only. Pending text never appears on the status endpoint.
function receipt(item,job,now=clock()){
  if(!job)return null;
  const {id,batch,created,expires}=job;
  const turn=item.turns?.find(t=>t.deliveryId===id);
  const state=turn?'received':job.state==='waiting'&&expires<=now?'expired':job.state;
  return {id,batch,state,created,expires,reason:job.reason,turnId:turn?.id||job.turnId};
}
function prepare(row,body,now=clock()){
  if(!row.heartbeat||Math.abs(now-new Date(row.heartbeat).getTime()/1000)>=35||
     row.snapshot?.desktop!=='available'||row.snapshot?.dispatch!==1)fail('本机分发服务未连接，未发送',409);
  if(!knownId(body?.batch)||!Array.isArray(body.tasks)||!body.tasks.length||body.tasks.length>20)fail('请确认 1～20 条会话任务');
  const changes={},seen=new Set();
  for(const task of body.tasks){
    const {questId,after,text}=task||{};
    if(!knownId(questId)||!knownId(after)||seen.has(questId))fail('无效或重复的会话');
    seen.add(questId);
    const item=row.snapshot.items.find(i=>i.questId===questId);
    const old=row.deliveries?.[questId];
    if(old?.batch===body.batch)continue;
    if(!idle(item,after))fail('会话正在运行或已发生变化，请刷新后确认',409);
    if(old&&(pending.has(receipt(item,old,now).state)||now-old.created<10||old.state==='unknown'&&old.after===after))fail('已有任务待核对，请勿重复提交',409);
    changes[questId]={id:randomUUID(),batch:body.batch,after,created:now,expires:now+90,state:'waiting',text:safeText(text)};
  }
  const quota=row.snapshot.quota;
  const low=quota?.periods?.some(p=>p.remaining<=row.limits.reserve&&(!p.reset||p.reset>now));
  if(Object.keys(changes).length&&quota&&(low||now-quota.at<=120&&!hasBudget(quota,row.limits.reserve,now)))
    fail('账户额度不足或读数不可用，未发送',409);
  return changes;
}
async function assign(pool,body){
  const client=await pool.connect();
  try{
    await client.query('BEGIN');
    const {rows:[row]}=await client.query('SELECT * FROM blue_run_board WHERE id=1 FOR UPDATE');
    const changes=prepare(row,body);
    const count=Object.keys(changes).length;
    if(count)await client.query('UPDATE blue_run_board SET deliveries=deliveries||$1::jsonb WHERE id=1',[changes]);
    await client.query('COMMIT');
    return {count,batch:body.batch};
  }catch(e){await client.query('ROLLBACK').catch(()=>{});throw e;}
  finally{client.release();}
}
async function withdraw(pool,body){
  const {questId,id}=body||{};
  if(!knownId(questId)||!knownId(id))fail('无效任务');
  const r=await pool.query(
    "UPDATE blue_run_board SET deliveries=jsonb_set(deliveries,ARRAY[$1::text],"+
    "((deliveries->$1::text)-'text') || jsonb_build_object('state',CASE WHEN deliveries->$1::text->>'state'='waiting' THEN 'withdrawn' ELSE 'withdrawing' END)) "+
    "WHERE id=1 AND deliveries->$1::text->>'id'=$2 AND deliveries->$1::text->>'state' IN ('waiting','queued')",
    [questId,id]);
  if(!r.rowCount)fail('该请求状态已变，若已开工请点停止',409);
  return {ok:true};
}
async function transition(pool,key,job,state,details={}){
  const {text,...data}=job;
  const next={...data,...details,state};
  const r=await pool.query({
    text:"UPDATE blue_run_board SET deliveries=jsonb_set(deliveries,ARRAY[$1::text],$2::jsonb) "+
      "WHERE id=1 AND deliveries->$1::text->>'id'=$3 AND deliveries->$1::text->>'state'=$4 "+
      (state==='offering'?"AND (deliveries->$1::text->>'expires')::bigint>EXTRACT(EPOCH FROM now()) ":"")+
      "RETURNING id",values:[key,next,job.id,job.state],query_timeout:4500});
  return r.rowCount===1?next:null;
}
module.exports={prepare,assign,withdraw,transition,receipt,pending,hasBudget,idle,safeText};
