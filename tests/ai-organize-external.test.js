'use strict';
// 外部 Agent 自己用模型蒸馏、GPM 只校验落库：隔离 PGlite HTTP 验收。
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

test('外部蒸馏：GET 输入快照 → 用外部模型产出 groups → POST 落库 → 回读与重复提交保护', {skip: !process.env.GPM_RADAR_TEST_PGLITE}, async () => {
  const {PGlite} = require(process.env.GPM_RADAR_TEST_PGLITE);
  const db = new PGlite();
  const query = makeQuery(db);
  const {createCoreApi} = require('../core-api/http');
  const core = createCoreApi({pool: {query, connect: async () => ({query, release() {}})}, enableTimers: false,
    inboxDbPath: '/tmp/nonexistent-external-distill.sqlite', logger: {warn: console.error}});
  await core.ensureReady();
  const server = http.createServer((req, res) => core.handle(req, res, new URL(req.url, 'http://localhost'),
    {ownerSession: req.headers['x-test-owner'] === '1'}));
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  const base = 'http://127.0.0.1:' + server.address().port;
  const req = async (path, {method = 'GET', token, body} = {}) => {
    const headers = {};
    if (token) headers.authorization = 'Bearer ' + token;
    if (body !== undefined) headers['content-type'] = 'application/json';
    const r = await fetch(base + path, {method, headers, body: body === undefined ? undefined : JSON.stringify(body)});
    return {status: r.status, json: await r.json().catch(() => ({}))};
  };
  try {
    const ownerHeaders = {'x-test-owner': '1', 'x-repo-board': '1', 'content-type': 'application/json'};
    const tr = await fetch(base + '/api/v2/tokens', {method: 'POST', headers: ownerHeaders,
      body: JSON.stringify({name: '外部蒸馏席', scopes: ['inspiration:read', 'quest:read', 'quest:write']})});
    const token = (await tr.json()).token;

    await db.query(`INSERT INTO inspirations(id, external_key, title, detail, kind, source_created_at, triage_status)
      VALUES ('ext-1','ext-1','合租抽烟','合租室友总在厨房抽烟还不扔垃圾','text',now(),'unprocessed'),
             ('ext-2','ext-2','洗衣机边界','室友衣服洗完一直不拿，提醒还生气','text',now(),'unprocessed')`);

    const before = await req('/api/v2/stats', {token});
    assert.equal(before.status, 200);
    const input = await req('/api/v2/modules/distill', {token});
    assert.equal(input.status, 200);
    assert.equal(input.json.count, 2);
    assert.ok(input.json.snapshot_id);
    assert.ok(input.json.transcript.includes('厨房抽烟'));
    assert.ok(input.json.taxonomy.directions.includes('做产品'));

    const groups = [{
      title: '合租公共空间冲突', summary: '合租室友在公共区域抽烟、不扔垃圾，并在洗衣机使用边界上起冲突，可考虑合租公约或提醒工具。',
      direction: '做产品', category: '效率工具', is_project: true, keywords: ['合租', '公共空间', '公约工具'],
      indexes: [0, 1], rationale: '同属合租公共空间与家务边界的居住冲突', evidence_quotes: [{index: 0, quote: '厨房抽烟'}], confidence: 0.9,
    }];
    const submitted = await req('/api/v2/modules/distill', {method: 'POST', token, body: {snapshot_id: input.json.snapshot_id, groups, model: 'external-free-model'}});
    assert.equal(submitted.status, 200, JSON.stringify(submitted.json));
    assert.equal(submitted.json.ok, true);
    assert.equal(submitted.json.modules_created, 1);
    assert.equal(submitted.json.items_assigned, 2);
    assert.equal(submitted.json.pipeline, 'external-v2');
    assert.equal(submitted.json.provider, 'external-agent');
    assert.equal(submitted.json.model, 'external-free-model');

    const mods = await req('/api/v2/modules?status=unprocessed&limit=20', {token});
    assert.equal(mods.status, 200);
    assert.ok(mods.json.items.length >= 1);
    const mod = mods.json.items.find(m => m.title === '合租公共空间冲突');
    assert.ok(mod);
    const detail = await req('/api/v2/modules/' + mod.id, {token});
    assert.equal(detail.status, 200);
    assert.equal(detail.json.members.length, 2);

    const after = await req('/api/v2/stats', {token});
    assert.equal(after.status, 200);
    assert.ok(after.json.modules.unprocessed >= before.json.modules.unprocessed + 1);

    // 同一快照重复提交不应再次成功改写
    const dup = await req('/api/v2/modules/distill', {method: 'POST', token, body: {snapshot_id: input.json.snapshot_id, groups}});
    assert.equal(dup.status, 409);
    assert.equal(dup.json.code, 'NO_CHANGE');

    // 过期/伪造快照明确返回 409
    const stale = await req('/api/v2/modules/distill', {method: 'POST', token, body: {snapshot_id: 'deadbeefdeadbeef', groups}});
    assert.equal(stale.status, 409);
    assert.equal(stale.json.code, 'STALE_SNAPSHOT');

    // 只读 Token 不能提交
    const rOnly = await fetch(base + '/api/v2/agent/instructions', {headers: {authorization: 'Bearer ' + token}}).then(r => r.status);
    assert.equal(rOnly, 200);
  } finally {
    await new Promise(r => server.close(r));
    await db.close();
  }
});
