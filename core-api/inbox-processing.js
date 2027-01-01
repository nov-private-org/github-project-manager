'use strict';
const { randomUUID } = require('node:crypto');

async function enabled(pool) {
  return (await pool.query('SELECT enabled FROM inbox_processing WHERE singleton')).rows[0]?.enabled === true;
}

async function record(pool, ids, stage, reply, outcome) {
  if (!ids.length) return;
  await pool.query(`INSERT INTO inbox_conversions(inspiration_id, request_id, stage, provider, model, channel, outcome)
    SELECT id,$2,$3,$4,$5,$6,$7 FROM (SELECT DISTINCT unnest($1::text[]) AS id) sources`,
    [ids, randomUUID(), stage, reply?.provider || '', reply?.model || '', reply?.group || '', outcome]);
}

async function history(pool, id) {
  return (await pool.query(`SELECT stage,provider,model,channel,outcome,created_at FROM inbox_conversions
    WHERE inspiration_id=$1 ORDER BY created_at DESC`, [id])).rows;
}

function local(req) {
  return process.platform === 'darwin' && !!req.socket && require('../site-gate').localBypass(req)
    && /^(127\.0\.0\.1|localhost)(:\d+)?$/.test(req.headers.host || '');
}

async function control(pool, req, body) {
  if (body) {
    if (typeof body.enabled !== 'boolean') throw Object.assign(Error('请选择开或关'), {status:400});
    await pool.query('UPDATE inbox_processing SET enabled=$1, changed_at=now() WHERE singleton', [body.enabled]);
  }
  return {enabled: await enabled(pool), local:local(req)};
}

module.exports = { enabled, record, history, control, local };
