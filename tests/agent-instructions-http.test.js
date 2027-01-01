'use strict';
// 隔离回归：GET /api/v2/agent/instructions 真实 HTTP 鉴权、按 Token scopes 裁剪、不含明文 Token。
const {test} = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');

function makeQuery(db) {
  return async (s, p) => {
    if (!p && s.includes('CREATE TABLE IF NOT EXISTS api_tokens')) { await db.exec(s); return {rows: [], rowCount: 0}; }
    const r = await db.query(s, p);
    return {...r, rowCount: r.affectedRows ?? r.rows.length};
  };
}

test('背景手册端点：Token 鉴权、按 scopes 裁剪、无明文 Token', {skip: !process.env.GPM_RADAR_TEST_PGLITE}, async () => {
  const {PGlite} = require(process.env.GPM_RADAR_TEST_PGLITE);
  const db = new PGlite();
  const query = makeQuery(db);
  const {createCoreApi} = require('../core-api/http');
  const core = createCoreApi({pool: {query, connect: async () => ({query, release() {}})}, enableTimers: false,
    inboxDbPath: '/tmp/nonexistent-agent-instructions.sqlite', logger: {warn: console.error}});
  await core.ensureReady();
  const server = http.createServer((req, res) => core.handle(req, res, new URL(req.url, 'http://localhost'),
    {ownerSession: req.headers['x-test-owner'] === '1'}));
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  const base = 'http://127.0.0.1:' + server.address().port;
  const req = async (path, {owner = false, token} = {}) => {
    const headers = owner ? {'x-test-owner': '1', 'x-repo-board': '1'} : {};
    if (token) headers.authorization = 'Bearer ' + token;
    const r = await fetch(base + path, {headers});
    return {status: r.status, json: await r.json().catch(() => ({}))};
  };
  try {
    const r1 = await fetch(base + '/api/v2/tokens', {method: 'POST', headers: {'x-test-owner': '1', 'x-repo-board': '1', 'content-type': 'application/json'},
      body: JSON.stringify({name: '混合席', scopes: ['inspiration:read', 'quest:read', 'quest:write', 'radar:read', 'radar:write']})});
    const mixed = (await r1.json()).token;
    const r2 = await fetch(base + '/api/v2/tokens', {method: 'POST', headers: {'x-test-owner': '1', 'x-repo-board': '1', 'content-type': 'application/json'},
      body: JSON.stringify({name: '纯雷达', scopes: ['radar:read', 'radar:write']})});
    const radar = (await r2.json()).token;
    let calls=0;
    core.setAI({distillChat:async(messages,opts)=>{
      calls++;
      assert.equal(opts.external429,true);
      assert.equal(opts.freeOnly,true);
      await opts.beforeSend();
      assert.equal(messages[0].content,'test');
      return {group:'group/test',model:'fixture',text:'ok'};
    }});
    const fallback=(token,status,probeGroup)=>fetch(base+'/api/v2/modules/distill/fallback',{
      method:'POST',headers:{authorization:'Bearer '+token},body:JSON.stringify({status,prompt:'test',probeGroup})
    });
    assert.equal((await fallback(radar,429)).status,403);
    assert.equal((await fallback(mixed,500)).status,400);
    assert.equal((await fallback(mixed,429,'free-only')).status,403);
    await query("UPDATE inbox_processing SET mode='off'");
    assert.equal((await fallback(mixed,429)).status,409);
    await query('UPDATE inbox_processing SET mode=$1',[require('../core-api/inbox-processing').device]);
    assert.equal((await fallback(mixed,429)).status,200);
    assert.equal(calls,1);

    assert.equal((await req('/api/v2/agent/instructions')).status, 401);
    assert.equal((await req('/api/v2/agent/instructions', {token: 'gpm_live_invalid'})).status, 401);

    const m = await req('/api/v2/agent/instructions', {token: mixed});
    assert.equal(m.status, 200);
    assert.equal(m.json.ok, true);
    assert.deepEqual(m.json.scopes, ['inspiration:read', 'quest:read', 'quest:write', 'radar:read', 'radar:write']);
    assert.ok(m.json.instructions.includes('/api/v2/modules/distill'));
    assert.ok(m.json.instructions.includes('禁止调用服务端内置'));
    assert.ok(m.json.instructions.includes('/api/v2/radar/inbox'));
    assert.ok(!m.json.instructions.includes(mixed), '不得回显明文 Token');

    const rOnly = await req('/api/v2/agent/instructions?workflow=radar', {token: radar});
    assert.equal(rOnly.status, 200);
    assert.ok(rOnly.json.instructions.includes('/api/v2/radar/plan'));
    assert.ok(!rOnly.json.instructions.includes('/api/v2/stats'));
    assert.ok(!rOnly.json.instructions.includes('/api/v2/modules'));
    assert.ok(!rOnly.json.instructions.includes('/api/v2/triage'));

    const mRadar = await req('/api/v2/agent/instructions?workflow=radar', {token: mixed});
    assert.equal(mRadar.status, 200);
    assert.ok(mRadar.json.instructions.includes('/api/v2/radar/inbox'));
    assert.ok(!mRadar.json.instructions.includes('## 工作流 A'));
  } finally {
    await new Promise(r => server.close(r));
    await db.close();
  }
});
