'use strict';
const { randomUUID } = require('node:crypto');

const device = process.platform === 'darwin' ? 'mac' : 'cloud';

async function read(pool) {
  const row=(await pool.query("SELECT coalesce(mode,CASE WHEN enabled THEN 'cloud' ELSE 'off' END) AS mode,revision,workers,receipt FROM inbox_processing WHERE singleton")).rows[0];
  if (!row) throw Error('无法确认收件箱状态');
  return row;
}

async function guard(pool, revision) {
  const state=await read(pool);
  if(state.mode!==device || (revision!==undefined && revision!==state.revision))
    throw Object.assign(Error('收件箱处理方式已切换或已暂停'),{status:409});
  return state.revision;
}

async function heartbeat(pool,blocked,receipt,dotStatus) {
  await pool.query(`UPDATE inbox_processing SET workers=workers || jsonb_build_object($1::text,$2::jsonb),
    receipt=CASE WHEN $1::text='cloud' THEN $3::jsonb ELSE receipt END WHERE singleton`,
    [device,JSON.stringify({at:Date.now(),blocked,dotStatus}),receipt?JSON.stringify(receipt):null]);
}

function audit(reply) {
  const pick=q=>Object.fromEntries(['input','output','total','credits','balance','left','limit','calls','used']
    .filter(k=>Number.isFinite(q?.[k])).map(k=>[k,q[k]]));
  return {device,usage:pick(reply?.usage),before:pick(reply?.before),after:pick(reply?.after),
    receiptHash:/^[a-f0-9]{64}$/.test(reply?.usage?.receipt)?reply.usage.receipt:undefined,reportedModel:reply?.reportedModel,freeOnly:reply?.provider==='magpie'};
}

async function record(pool, ids, stage, reply, outcome, requestId=randomUUID()) {
  if (!ids.length) return;
  await pool.query(`INSERT INTO inbox_conversions(inspiration_id, request_id, stage, provider, model, channel, outcome, audit)
    SELECT id,$2,$3,$4,$5,$6,$7,$8::jsonb FROM (SELECT DISTINCT unnest($1::text[]) AS id) sources`,
    [ids, requestId, stage, reply?.provider || '', reply?.model || '', reply?.group || '', outcome,JSON.stringify(audit(reply))]);
}

async function history(pool, id) {
  return (await pool.query(`SELECT request_id,audit,stage,provider,model,channel,outcome,created_at FROM inbox_conversions
    WHERE inspiration_id=$1 ORDER BY created_at DESC`, [id])).rows;
}

function local(req) {
  return process.platform === 'darwin' && !!req.socket && require('../site-gate').localBypass(req)
    && /^(127\.0\.0\.1|localhost)(:\d+)?$/.test(req.headers.host || '');
}

async function control(pool, req, body) {
  const here=local(req);
  if (body) {
    const mode=body.mode ?? (typeof body.enabled==='boolean' ? (body.enabled?'cloud':'off') : '');
    if (!['cloud','mac','dot','off'].includes(mode)) throw Object.assign(Error('无效处理方式'), {status:400});
    if (['mac','dot'].includes(mode) && (!here || req.headers.origin!=='http://'+req.headers.host))
      throw Object.assign(Error('请在 Mac 本机开启'),{status:403});
    const current=await read(pool);
    if (['mac','dot'].includes(current.mode) && (!here || req.headers.origin!=='http://'+req.headers.host))
      throw Object.assign(Error('本机正在接管，请在 Mac 本机切换'),{status:403});
    const rev=body.mode===undefined ? current.revision : body.revision;
    if (!Number.isInteger(rev)) throw Object.assign(Error('请刷新开关'),{status:400});
    const result=await pool.query(`UPDATE inbox_processing SET enabled=$1,mode=$2,revision=revision+1,changed_at=now()
      WHERE singleton AND revision=$3 RETURNING revision`,[mode==='cloud',mode,rev]);
    if(!result.rows.length) throw Object.assign(Error('另一端已切换，请刷新'),{status:409});
  }
  const {mode,revision,workers}=await read(pool);
  const worker=workers[mode];
  const blocked=mode==='dot'?(Date.now()-workers.mac?.at<150000 && workers.mac.dotStatus || '等待 Mac 核实订阅，未发送灵感'):
    mode==='off'?'':!worker||Date.now()-worker.at>150000?'处理端未连接或状态过期':worker.blocked;
  return {mode,revision,enabled:mode==='cloud',local:here,blocked};
}

module.exports = { read, guard, heartbeat, device, record, history, control, local };
