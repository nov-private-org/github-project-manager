'use strict';
const {digest,validDay,today}=require('./drafts');
const {randomUUID}=require('node:crypto');
const fail=message=>{throw Object.assign(Error(message),{status:409})};
const schema=`
CREATE TABLE IF NOT EXISTS gpm_xhs_device (
 id boolean PRIMARY KEY DEFAULT true CHECK(id), seen timestamptz, session text, login timestamptz, info text
);
INSERT INTO gpm_xhs_device(id) VALUES(true) ON CONFLICT DO NOTHING;
CREATE TABLE IF NOT EXISTS gpm_xhs_jobs (
 day text PRIMARY KEY, revision text NOT NULL, session text NOT NULL, ticket text UNIQUE NOT NULL,
 due timestamptz NOT NULL, state text NOT NULL, changed timestamptz DEFAULT now(), info text
);`;
function payload(state,revision,day){
  if(!state?.approvedAt||state.date!==day||state.platform!=='xiaohongshu'||!revision||state.revision!==revision)
    fail('终审版本已变化或正在同步，请刷新后重试');
  if(!state.slots?.length||state.slots.length>5||state.slots.some(s=>!s.acceptedAt||s.status!=='ready'||!/^[a-f0-9]{64}\.png$/.test(s.image)))
    fail('需要 1 至 5 张已验收的图片');
  const [first,...lines]=state.text.trim().split('\n');
  const title=first.trim(),body=lines.join('\n').trim();
  if(!title||[...title].length>20||!body||body.length>1000)fail('第一行请写 1 至 20 字标题，换行写正文，最多 1000 字');
  return {title,body,images:state.slots.map(s=>s.image)};
}
async function load(db,day,revision){
  const name='video-transcriber-'+day+'.json';
  const keys=['reviews/'+day+'-xiaohongshu.json','daily/'+name,'daily/xiaohongshu/'+name].map(k=>'drafts/'+k);
  const {rows}=await db.query('SELECT key,content FROM blobs WHERE key=ANY($1)',[keys]);
  const [state,base,part]=keys.map(k=>JSON.parse(Buffer.from(rows.find(r=>r.key===k)?.content||'bnVsbA==','base64')));
  const data=payload(state,revision,day);
  if(!part?.model||part.date!==day||base?.date!==day||base.topic!==part.topic||
     digest(JSON.stringify([part.platforms.xiaohongshu,part.facts,part.topic]))!==state.source)fail('素材已变化，请重新核验');
  return data;
}
async function handle(db,input){
  const {action,date,revision,ticket,session}=input;
  if(!validDay(date)||date>today())fail('日期无效');
  const device=(await db.query("SELECT seen>now()-interval '50 seconds' AS online, session, info FROM gpm_xhs_device")).rows[0];
  if(action==='login'){
    if(!device?.online)fail('请先启动桌面发布服务');
    await db.query('UPDATE gpm_xhs_device SET login=now() WHERE login IS NULL');
  }else if(action==='cancel'){
    const r=await db.query("UPDATE gpm_xhs_jobs SET state='cancelled',changed=now() WHERE day=$1 AND ticket=$2 AND state='queued'",[date,ticket]);
    if(!r.rowCount)fail('任务已变更或进入执行，请刷新');
  }else if(action==='schedule'){
    if(input.confirmed!==true||!device?.online||!session||session!==device.session)fail('请先登录并确认当前桌面账号');
    const due=input.at===null?Date.now():Date.parse(input.at);
    if(!Number.isFinite(due)||due<Date.now()-1000||due>Date.now()+30*86400000)fail('请选择未来 30 天内的时间');
    const data=await load(db,date,revision);
    if(data.title!==input.title||data.body!==input.body)fail('正文与终审稿不一致');
    const r=await db.query(`INSERT INTO gpm_xhs_jobs(day,revision,session,ticket,due,state) VALUES($1,$2,$3,$4,$5,'queued')
      ON CONFLICT(day) DO UPDATE SET revision=$2,session=$3,ticket=$4,due=$5,state='queued',changed=now(),info=NULL
      WHERE gpm_xhs_jobs.state IN ('cancelled','failed','expired')`,[date,revision,session,randomUUID(),new Date(due)]);
    if(!r.rowCount)fail('这期稿件已安排或已提交，请勿重复发布');
  }else if(action!=='status')fail('不支持的操作');
  const job=(await db.query(`SELECT ticket, due, revision, info, CASE
    WHEN state='queued' AND due<now()-interval '5 minutes' THEN 'expired'
    WHEN state='running' AND changed<now()-interval '5 minutes' THEN 'unknown' ELSE state END state
    FROM gpm_xhs_jobs WHERE day=$1`,[date])).rows[0];
  return {device,job};
}
async function claim(db){
  await db.query(`UPDATE gpm_xhs_jobs SET state='expired' WHERE state='queued' AND due<now()-interval '5 minutes'`);
  return (await db.query(`UPDATE gpm_xhs_jobs SET state='running', changed=now()
    WHERE ticket=(SELECT ticket FROM gpm_xhs_jobs WHERE state='queued' AND due<=now() AND due>=now()-interval '5 minutes'
    ORDER BY due LIMIT 1 FOR UPDATE SKIP LOCKED) RETURNING *`)).rows[0];
}
let pool,ready;
async function api(input){
  pool??=require('./core-api/db').createPool();
  ready??=pool.query(schema).catch(e=>{ready=null;throw e});
  await ready;
  return handle(pool,input);
}
module.exports={api,handle,payload,schema,load,claim};
