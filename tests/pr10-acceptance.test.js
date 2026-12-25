'use strict';
// PR #10 验收回归：单 Token 组合权限、雷达隔离/人工审核门禁、消费者线索负例。
// 全部为合成数据 + 内存 PGlite，不接触生产库、真实 Token 或外部网络。
// 运行：GPM_RADAR_TEST_PGLITE=/path/to/@electric-sql/pglite node --test tests/pr10-acceptance.test.js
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
const ago = n => new Date(Date.now() - n * 86400000).toISOString().slice(0, 10);
function radarFixture(id, originUrl, shopUrl, listingKey, key) {
  const c = {
    id, title: '合成雷达候选 ' + id, topic: '服务', use: 'pilot', reason: '合成证据，不代表真实商机', next_check: '48小时内验证三单订金',
    sources: [
      {id: 'origin', label: '合成线索', url: originUrl, role: 'origin', access: 'readable', observed_at: ago(0)},
      {id: 'shop', label: '合成产品页', url: shopUrl, role: 'corroboration', access: 'readable', observed_at: ago(0)},
      {id: 'bench', label: '合成基准', url: 'https://market.example.com/bench', role: 'context', access: 'readable', observed_at: ago(0)},
      {id: 'risk', label: '合成趋势资料', url: 'https://market.example.com/risk', role: 'context', access: 'readable', observed_at: ago(0)},
    ], claims: [],
  };
  const scope = {seller: '合成商户', listing_key: listingKey, variant: '标准款'};
  c.market = {
    listing_status: 'on_sale', listing_source_id: 'shop', listing_note: '合成在售',
    listing_proof: {...scope, excerpt: `合成商户 ${listingKey} 标准款 在售`, locator: '商品' + listingKey},
    min_units_per_window: 90, benchmark_source_id: 'bench', benchmark_note: '合成类目基准',
    benchmark_excerpt: '类目每周基准 90 件', benchmark_locator: '合成榜单',
    sales_windows: [], ai_risk: 'low', ai_rationale: '合成实体履约', ai_source_ids: ['risk'],
    ai_excerpt: '合成实体履约', ai_locator: '合成报告',
  };
  for (const [s, e, v] of [[ago(16), ago(10), 110], [ago(9), ago(3), 100]]) {
    const period = s + '/' + e;
    c.market.sales_windows.push({claim_index: c.claims.length, start: s, end: e});
    c.claims.push({subject: '同款', metric: 'sales_units', value: v, currency: null, comparator: 'eq', period,
      source_level: 'platform', verified: 'verified', source_id: 'shop', note: '合成期间',
      evidence: {...scope, excerpt: `合成商户 ${listingKey} 标准款 ${period} 销量 ${v}`, locator: '销量 ' + period}});
  }
  const ev = (claim, source_ids) => ({claim, source_ids, locator: '合成出处位置'});
  const blue_ocean = {
    audience: ev('模拟付费受众', ['shop']), saturation: ev('模拟品类饱和度', ['bench']), pain: ev('模拟痛点', ['origin']),
    competition: ev('模拟竞品和普通/失败对照', ['bench']), trend: ev('模拟趋势与AI替代风险', ['risk']),
    cost: {team_size: 2, budget_cny: 50, plan: '合成低成本计划：1–2人能力边界/获客/交付/复用', evidence: ev('合成成本依据', ['risk'])},
    validation: {hours: 48, action: '合成同类访谈', pass: '三单订金', fail: '零付费则停止'},
  };
  return {case: c, blue_ocean, idempotency_key: key};
}

async function boot(PGlite) {
  const db = new PGlite();
  const query = makeQuery(db);
  const {createCoreApi} = require('../core-api/http');
  const core = createCoreApi({pool: {query, connect: async () => ({query, release() {}})}, enableTimers: false,
    inboxDbPath: '/tmp/nonexistent-pr10-acceptance.sqlite', logger: {warn: console.error}});
  await core.ensureReady();
  const server = http.createServer((req, res) => core.handle(req, res, new URL(req.url, 'http://localhost'),
    {ownerSession: req.headers['x-test-owner'] === '1'}));
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  const base = 'http://127.0.0.1:' + server.address().port;
  const api = async (path, {owner = false, token, body} = {}) => {
    const headers = owner ? {'x-test-owner': '1', 'x-repo-board': '1'} : {};
    if (token) headers.authorization = 'Bearer ' + token;
    if (body !== undefined) headers['content-type'] = 'application/json';
    const r = await fetch(base + path, {method: body === undefined ? 'GET' : 'POST', headers,
      body: body === undefined ? undefined : JSON.stringify(body)});
    return {status: r.status, json: await r.json().catch(() => ({}))};
  };
  const issue = async (name, scopes, extra = {}) => (await api('/api/v2/tokens', {owner: true, body: {name, scopes, ...extra}}));
  const token = async (scopes, name = 'synthetic') => (await issue(name, scopes)).json.token;
  return {db, query, core, server, api, issue, token, close: async () => { await new Promise(r => server.close(r)); await db.close(); }};
}

test('PR10-1 单 Token 组合：请求与回读一致、同一 Bearer 可访问两类接口、未授权不自动扩权', {skip: !process.env.GPM_RADAR_TEST_PGLITE}, async () => {
  const {PGlite} = require(process.env.GPM_RADAR_TEST_PGLITE);
  const h = await boot(PGlite);
  try {
    const all = ['inspiration:read', 'quest:read', 'quest:write', 'quest:execute', 'radar:read', 'radar:write'];
    const issued = await h.issue('混合席', [...all, 'radar:write']); // 重复项去重
    assert.equal(issued.status, 200);
    assert.deepEqual(issued.json.token_record.scopes, all);
    assert.equal(issued.json.token_record.status, 'active');
    const mixed = issued.json.token;
    // 同一 Bearer 同时访问已勾选的两类接口
    for (const p of ['/api/v2/stats', '/api/v2/modules', '/api/v2/quests', '/api/v2/radar/plan?topic=合成', '/api/v2/taxonomy'])
      assert.equal((await h.api(p, {token: mixed})).status, 200, p);
    const plan = await h.api('/api/v2/radar/plan?topic=合成', {token: mixed});
    assert.ok(plan.json.prompt.includes('POST /api/v2/radar/inbox'));
    const f = radarFixture('mixed-case', 'https://www.douyin.com/video/31001', 'https://item.taobao.com/item.htm?id=31001', '31001', 'mixed:1');
    const sub = await h.api('/api/v2/radar/inbox', {token: mixed, body: f});
    assert.equal(sub.status, 200);
    assert.equal(sub.json.status, 'unprocessed');
    assert.equal((await h.api('/api/v2/radar/inbox/mixed-case', {token: mixed})).status, 200);
    // 只读/只写组合不隐含对方权限
    const readOnly = await h.token(['radar:read'], '雷达只读');
    const roPlan = await h.api('/api/v2/radar/plan', {token: readOnly});
    assert.equal(roPlan.status, 200);
    assert.ok(!roPlan.json.prompt.includes('POST /api/v2/radar/inbox'));
    assert.equal((await h.api('/api/v2/radar/inbox', {token: readOnly, body: radarFixture('ro', 'https://www.douyin.com/video/31002', 'https://item.taobao.com/item.htm?id=31002', '31002', 'ro:1')})).status, 403);
    const writeOnly = await h.token(['radar:write'], '雷达只写');
    assert.equal((await h.api('/api/v2/radar/plan', {token: writeOnly})).status, 403);
    const woBody = radarFixture('wo-case', 'https://www.douyin.com/video/31003', 'https://item.taobao.com/item.htm?id=31003', '31003', 'wo:1');
    const woSub = await h.api('/api/v2/radar/inbox', {token: writeOnly, body: woBody});
    assert.equal(woSub.status, 200);
    assert.deepEqual(Object.keys(woSub.json).sort(), ['case_id', 'module_id', 'ok', 'review_required', 'status', 'submission_status']);
    assert.ok(!woSub.json.payload && !woSub.json.current_gate);
    assert.equal((await h.api('/api/v2/radar/inbox/wo-case', {token: writeOnly})).status, 403);
    // owner 管理接口 Token 永不通过
    assert.equal((await h.api('/api/v2/tokens', {token: mixed, body: {name: 'x', scopes: all}})).status, 403);
    assert.equal((await h.api('/api/v2/quests/approve', {token: mixed, body: {ids: []}})).status, 403);
  } finally { await h.close(); }
});

test('PR10-2 权限边界：普通无雷达、纯雷达无普通、未知 scope/撤销/过期拒绝', {skip: !process.env.GPM_RADAR_TEST_PGLITE}, async () => {
  const {PGlite} = require(process.env.GPM_RADAR_TEST_PGLITE);
  const h = await boot(PGlite);
  try {
    const ordinary = await h.token(['inspiration:read', 'quest:read', 'quest:write', 'quest:execute'], '普通');
    const radar = await h.token(['radar:read', 'radar:write'], '雷达');
    assert.equal((await h.api('/api/v2/radar/plan', {token: ordinary})).status, 403);
    assert.equal((await h.api('/api/v2/radar/inbox/x', {token: ordinary})).status, 403);
    for (const p of ['/api/v2/stats', '/api/v2/modules', '/api/v2/modules/x', '/api/v2/quests', '/api/v2/taxonomy', '/api/v2/research/plan', '/api/v2/research/cases', '/api/v2/inspirations/unprocessed'])
      assert.equal((await h.api(p, {token: radar})).status, 403, p);
    assert.equal((await h.api('/api/v2/triage', {token: radar, body: {module_id: 'x', action: 'dismiss'}})).status, 403);
    assert.equal((await h.api('/api/v2/quests/claim', {token: radar, body: {quest_id: 'x'}})).status, 403);
    // 未知 scope 拒绝
    assert.equal((await h.issue('bad', ['radar:read', 'admin:all'])).status, 400);
    assert.equal((await h.issue('bad2', ['owner'])).status, 400);
    // 撤销后 401
    const revRec = await h.issue('待撤', ['radar:read']);
    assert.equal((await h.api('/api/v2/radar/plan', {token: revRec.json.token})).status, 200);
    assert.equal((await h.api('/api/v2/tokens/revoke', {owner: true, body: {id: revRec.json.token_record.id}})).status, 200);
    assert.equal((await h.api('/api/v2/radar/plan', {token: revRec.json.token})).status, 401);
    // 过期后 401
    const expRec = await h.issue('过期', ['radar:read'], {expiresDays: 1});
    assert.equal((await h.api('/api/v2/radar/plan', {token: expRec.json.token})).status, 200);
    await h.query("UPDATE api_tokens SET expires_at=now()-interval '1 day' WHERE id=$1", [expRec.json.token_record.id]);
    assert.equal((await h.api('/api/v2/radar/plan', {token: expRec.json.token})).status, 401);
  } finally { await h.close(); }
});

test('PR10-3 合格候选一候选一模块零任务、幂等不覆盖、未审核不得绕过', {skip: !process.env.GPM_RADAR_TEST_PGLITE}, async () => {
  const {PGlite} = require(process.env.GPM_RADAR_TEST_PGLITE);
  const h = await boot(PGlite);
  try {
    const radar = await h.token(['radar:read', 'radar:write'], '雷达');
    const mixed = await h.token(['inspiration:read', 'quest:read', 'quest:write', 'quest:execute', 'radar:read', 'radar:write'], '混合');
    await h.query("INSERT INTO inspirations(id,external_key,title,detail) VALUES('daily-1','daily-1','日常灵感','合成日常')");
    const f = radarFixture('cand-a', 'https://www.douyin.com/video/32001', 'https://item.taobao.com/item.htm?id=32001', '32001', 'cand-a:1');
    const first = await h.api('/api/v2/radar/inbox', {token: radar, body: f});
    assert.equal(first.status, 200, JSON.stringify(first.json));
    assert.equal(first.json.submission_status, 'inserted');
    assert.equal(first.json.status, 'unprocessed');
    assert.equal(first.json.is_project, false);
    // 重复（相同请求键）、重放（新请求键 + case_id）、并发都不重复不覆盖
    const replay = await h.api('/api/v2/radar/inbox', {token: radar, body: {...f, idempotency_key: 'cand-a:replay'}});
    assert.equal(replay.status, 200);
    assert.equal(replay.json.submission_status, 'duplicate_no_overwrite');
    assert.equal(replay.json.module_id, first.json.module_id);
    const concurrent = await Promise.all([1, 2, 3].map(i => h.api('/api/v2/radar/inbox', {
      token: radar, body: {case_id: f.case.id, idempotency_key: 'cand-a:concurrent-' + i, blue_ocean: f.blue_ocean},
    })));
    assert.ok(concurrent.every(r => r.status === 200 && r.json.module_id === first.json.module_id));
    assert.equal(Number((await h.query('SELECT count(*)::int AS n FROM radar_inbox WHERE case_id=$1', [f.case.id])).rows[0].n), 1);
    assert.equal(Number((await h.query("SELECT count(*)::int AS n FROM idea_modules WHERE radar_case_id=$1", [f.case.id])).rows[0].n), 1);
    assert.equal(Number((await h.query("SELECT count(*)::int AS n FROM inspirations WHERE kind='radar' AND module_id=$1", [first.json.module_id])).rows[0].n), 1);
    assert.equal(Number((await h.query('SELECT count(*)::int AS n FROM quests')).rows[0].n), 0);
    // 原帖 / SKU 冲突
    const dupOrigin = radarFixture('cand-origin', 'https://www.douyin.com/video/32001', 'https://item.taobao.com/item.htm?id=32002', '32002', 'origin:1');
    assert.equal((await h.api('/api/v2/radar/inbox', {token: radar, body: dupOrigin})).status, 409);
    const dupSku = radarFixture('cand-sku', 'https://www.douyin.com/video/32003', 'https://item.taobao.com/item.htm?id=32001', '32001', 'sku:1');
    assert.equal((await h.api('/api/v2/radar/inbox', {token: radar, body: dupSku})).status, 409);
    // 未审核候选不可被普通接口/聚类/旧研究/任务拆解绕过（含混合 Token、source=all/daily/radar）
    const mid = first.json.module_id;
    const member = (await h.query('SELECT id FROM inspirations WHERE module_id=$1', [mid])).rows[0].id;
    assert.equal((await h.api('/api/v2/modules?source=all', {token: mixed})).json.items.some(m => m.id === mid), false);
    assert.equal((await h.api('/api/v2/modules?source=radar', {token: mixed})).json.items.length, 0);
    assert.deepEqual((await h.api('/api/v2/modules?source=daily', {token: mixed})).json.items, []);
    assert.equal((await h.api('/api/v2/modules/' + mid, {token: mixed})).status, 404);
    assert.equal((await h.api('/api/v2/inspirations/unprocessed?triage_status=all&module_id=' + mid, {token: mixed})).json.items.length, 0);
    assert.equal((await h.api('/api/v2/inspirations/' + member, {token: mixed})).status, 404);
    assert.equal((await h.api('/api/v2/research/cases', {token: mixed})).json.items.length, 0);
    assert.equal((await h.api('/api/v2/research/cases/' + f.case.id + '/observations', {token: mixed})).status, 404);
    assert.equal((await h.api('/api/v2/research/cases', {token: mixed, body: f.case})).status, 409);
    for (const body of [
      {module_id: mid, action: 'dismiss'},
      {module_id: mid, action: 'collect_only'},
      {module_id: mid, action: 'create_quests', quests: [{quest_type: 'side', title: '绕过', project: 'p', instruction: 'i', acceptance: 'a', deliverable_type: 'doc', deliverable_desc: 'd'}]},
    ]) assert.equal((await h.api('/api/v2/triage', {token: mixed, body})).status, 403, JSON.stringify(body));
    assert.equal((await h.api('/api/v2/modules/group', {token: mixed, body: {action: 'project_kind', module_id: mid, is_project: true}})).status, 403);
    assert.equal((await h.api('/api/v2/modules/status', {token: mixed, body: {module_id: mid, status: 'processed'}})).status, 403);
    assert.equal((await h.api('/api/v2/modules/classify', {token: mixed, body: {action: 'auto', ids: [mid]}})).status, 403);
    assert.equal((await h.api('/api/v2/modules/group', {token: mixed, body: {action: 'merge', module_ids: [mid, (await h.query('SELECT id FROM idea_modules WHERE radar_case_id IS NULL LIMIT 1')).rows[0]?.id || 'x']}})).status >= 400, true);
    // 统计口径：raw 只算日常，modules 含全部，radar 单列
    const ownerStats = (await h.api('/api/v2/stats', {owner: true})).json;
    assert.equal(ownerStats.raw.total, 1);
    assert.equal(ownerStats.modules.total, 1);
    assert.equal(ownerStats.radar.total, 1);
    assert.equal(Number(ownerStats.quests.total), 0);
    const mixedStats = (await h.api('/api/v2/stats', {token: mixed})).json;
    assert.equal(mixedStats.raw.total, 1);
    assert.ok(!mixedStats.radar);
    assert.equal(Number((await h.query('SELECT count(*)::int AS n FROM quests')).rows[0].n), 0);
  } finally { await h.close(); }
});

test('PR10-4 人工确认项目并标已处理后才可建待审批草稿；仍需人工批准；证据降级/过期阻断草稿', {skip: !process.env.GPM_RADAR_TEST_PGLITE}, async () => {
  const {PGlite} = require(process.env.GPM_RADAR_TEST_PGLITE);
  const h = await boot(PGlite);
  try {
    const radar = await h.token(['radar:read', 'radar:write'], '雷达');
    const agent = await h.token(['inspiration:read', 'quest:read', 'quest:write', 'quest:execute'], '普通拆解');
    const f = radarFixture('cand-draft', 'https://www.douyin.com/video/33001', 'https://item.taobao.com/item.htm?id=33001', '33001', 'draft:1');
    const sub = await h.api('/api/v2/radar/inbox', {token: radar, body: f});
    assert.equal(sub.status, 200);
    const mid = sub.json.module_id;
    const draft = {module_id: mid, action: 'create_quests', quests: [{quest_type: 'side', title: '合成草稿', project: '合成项目', instruction: '合成测试', acceptance: '合成验收', deliverable_type: 'doc', deliverable_desc: '合成输出'}]};
    // 仅标项目、未标已处理：仍不可建草稿
    assert.equal((await h.api('/api/v2/modules/group', {owner: true, body: {action: 'project_kind', module_id: mid, is_project: true}})).status, 200);
    assert.equal((await h.api('/api/v2/triage', {token: agent, body: draft})).status, 403);
    // 仅标已处理、未确认项目：仍不可建草稿
    assert.equal((await h.api('/api/v2/modules/group', {owner: true, body: {action: 'project_kind', module_id: mid, is_project: false}})).status, 200);
    assert.equal((await h.api('/api/v2/modules/status', {owner: true, body: {module_id: mid, status: 'processed'}})).status, 200);
    assert.equal((await h.api('/api/v2/triage', {token: agent, body: draft})).status, 403);
    // Owner 确认项目 + 已处理：授权 Agent 建草稿 → 仅 pending_approval
    assert.equal((await h.api('/api/v2/modules/group', {owner: true, body: {action: 'project_kind', module_id: mid, is_project: true}})).status, 200);
    const tri = await h.api('/api/v2/triage', {token: agent, body: draft});
    assert.equal(tri.status, 200, JSON.stringify(tri.json));
    const q = (await h.query('SELECT id,status FROM quests')).rows[0];
    assert.equal(q.status, 'pending_approval');
    // 审批前不可领取；Token 不能自批
    assert.equal((await h.api('/api/v2/quests/approve', {token: agent, body: {ids: [q.id], decision: 'approve'}})).status, 403);
    assert.equal((await h.api('/api/v2/quests/claim', {token: agent, body: {quest_id: q.id}})).status, 409);
    // Owner 批准后可领取
    assert.equal((await h.api('/api/v2/quests/approve', {owner: true, body: {ids: [q.id], decision: 'approve'}})).status, 200);
    assert.equal((await h.api('/api/v2/quests/claim', {token: agent, body: {quest_id: q.id, lease_seconds: 600}})).status, 200);

    // 第二个候选：先项目+已处理，再让最新观察降级（owner 追加观察）→ 建草稿必须 409
    const f2 = radarFixture('cand-degrade', 'https://www.douyin.com/video/33002', 'https://item.taobao.com/item.htm?id=33002', '33002', 'degrade:1');
    const sub2 = await h.api('/api/v2/radar/inbox', {token: radar, body: f2});
    assert.equal(sub2.status, 200);
    const mid2 = sub2.json.module_id;
    assert.equal((await h.api('/api/v2/modules/group', {owner: true, body: {action: 'project_kind', module_id: mid2, is_project: true}})).status, 200);
    assert.equal((await h.api('/api/v2/modules/status', {owner: true, body: {module_id: mid2, status: 'processed'}})).status, 200);
    const degraded = structuredClone(f2.case); degraded.use = 'explain'; degraded.market.ai_risk = 'unknown';
    assert.equal((await h.api('/api/v2/research/cases', {owner: true, body: degraded})).status, 200);
    const gate = (await h.api('/api/v2/radar/inbox/' + f2.case.id, {token: radar})).json.current_gate;
    assert.equal(gate.eligible, false);
    const draft2 = {module_id: mid2, action: 'create_quests', quests: draft.quests.map(q => ({...q, title: '降级后草稿'}))};
    assert.equal((await h.api('/api/v2/triage', {token: agent, body: draft2})).status, 409);
    assert.equal(Number((await h.query("SELECT count(*)::int AS n FROM quests WHERE module_id=$1", [mid2])).rows[0].n), 0);
    // 详情标注阻断原因
    const detail = (await h.api('/api/v2/modules/' + mid2, {owner: true})).json;
    assert.equal(detail.radar_gate.eligible, false);
    assert.ok(detail.radar_gate.reason.length > 0);
  } finally { await h.close(); }
});

test('PR10-5 消费者线索与 V2EX 负例：同作者只算一人、替代建议不算买家、零已核订单仅 explain', () => {
  const {plan, parseCase, normalizedUrl} = require('../core-api/case-radar');
  const {plan: inboxPlan} = require('../core-api/radar-inbox');
  const p = plan('宠物SaaS');
  for (const src of ['v2ex.com', 'smzdm.com', 'chiphell.com', 'reddit.com', 'news.ycombinator.com',
    'douyin.com', 'bilibili.com', 'xiaohongshu.com', 'goofish.com', 'taobao.com']) {
    assert.ok(p.queries.some(q => q.includes(src)), src);
  }
  const prompt = p.prompt + '\n' + inboxPlan('宠物SaaS').prompt;
  assert.ok(/同一作者|同一人/.test(prompt), '需写明同作者多楼层只算一位买家');
  assert.ok(prompt.includes('替代建议') || prompt.includes('替代品') && prompt.includes('不算买家'), '需写明替代建议不算买家');
  assert.ok(prompt.includes('1267197') || prompt.includes('#1/#14/#41') || prompt.includes('零已核订单'), '计划应固化 V2EX 负例口径');

  // 合成负例：v2ex 原帖同作者 #1/#14/#41 三条自述 + #33 仅替代建议，无平台成交/订单。
  const thread = 'https://www.v2ex.com/t/1267197';
  assert.equal(normalizedUrl(thread), thread);
  const e = (claim) => ({claim, source_ids: ['origin'], locator: '楼层'});
  const negative = {
    id: 'v2ex-1267197-neg', title: 'V2EX 同帖同作者负例', topic: '合成负例', use: 'pilot',
    reason: '同帖 #1/#14/#41 为同一作者，仅 1 位买家自述；#33 是替代建议；零已核订单', next_check: '继续找平台实际订单',
    sources: [{id: 'origin', label: 'V2EX 讨论', url: thread, role: 'origin', access: 'readable', observed_at: ago(0)}],
    claims: [
      {subject: '买家自述', metric: 'orders', value: 1, currency: null, comparator: 'eq', period: '2026-12-25',
        source_level: 'self_report', verified: 'pending', source_id: 'origin', note: '同一作者 #1/#14/#41 三楼层只算同一买家一次自述，不能算三人',
        evidence: {seller: '作者A', listing_key: 'thread-1267197', variant: '自述', excerpt: '作者A 发了 3 层但仍是同一位买家', locator: '#1/#14/#41'}},
      {subject: '替代建议', metric: 'sales_units', value: 0, currency: null, comparator: 'eq', period: '2026-12-25',
        source_level: 'self_report', verified: 'pending', source_id: 'origin', note: '#33 只是推荐替代品，不是买家，也不算订单',
        evidence: {seller: '路人B', listing_key: 'thread-1267197', variant: '替代建议', excerpt: '路人B 建议换别的产品，没有购买', locator: '#33'}},
    ],
    market: {listing_status: 'unknown', listing_source_id: null, listing_note: 'V2EX 讨论不是成交平台', listing_proof: null,
      min_units_per_window: null, benchmark_source_id: null, benchmark_note: '无来源类目基准', benchmark_excerpt: null, benchmark_locator: null,
      sales_windows: [], ai_risk: 'unknown', ai_rationale: '未知', ai_source_ids: [], ai_excerpt: null, ai_locator: null},
  };
  let msg = '';
  try { parseCase(negative); } catch (e) { msg = e.message; }
  assert.ok(msg.includes('pilot'), '无平台销量证据的 V2EX 负例不得作为 pilot：' + msg);
  // 允许作为 explain 归档（对照档），且不可入箱
  const explain = parseCase({...negative, use: 'explain'});
  assert.equal(explain.use, 'explain');
  assert.equal(explain.market.eligible, false);
  // 不能拿 V2EX 帖充当在售平台证据
  const fakeShop = structuredClone(explain);
  fakeShop.use = 'pilot';
  fakeShop.market = {listing_status: 'on_sale', listing_source_id: 'origin', listing_note: '合成在售', listing_proof: null,
    min_units_per_window: null, benchmark_source_id: null, benchmark_note: '无', benchmark_excerpt: null, benchmark_locator: null,
    sales_windows: [], ai_risk: 'unknown', ai_rationale: '无', ai_source_ids: [], ai_excerpt: null, ai_locator: null};
  assert.throws(() => parseCase(fakeShop), /pilot/);
});