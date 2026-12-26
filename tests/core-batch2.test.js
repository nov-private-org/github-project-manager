'use strict';
/* 第二批：灵感模块自动聚类 + 模块优先 Agent API + 统计口径测试。
   全程使用临时启动的本机 Postgres 集群与随机 gpm_test_* 临时库，不连生产库、不 require dbstore。 */
const { test, before, beforeEach, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const net = require('node:net');
const crypto = require('node:crypto');
const { execFileSync } = require('node:child_process');

const PG_BIN = process.env.TEST_PG_BIN || '/usr/lib/postgresql/14/bin';
const { Pool, Client } = require('../core-api/node_modules/pg');
const { createCoreApi } = require('../core-api/http');
const { migrate } = require('../core-api/db');
const cluster = require('../core-api/cluster');
const { createInboxSync } = require('../core-api/inbox-sync');

let tmpRoot, pgDir, pgPort, dbName, testUrl, pool, core, httpServer, baseUrl;

function freePort() {
  return new Promise((resolve, reject) => {
    const s = net.createServer();
    s.once('error', reject);
    s.listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => resolve(p)); });
  });
}

async function api(pathname, { token, owner = false, body, method } = {}) {
  const headers = {};
  if (token) headers.authorization = `Bearer ${token}`;
  if (owner) { headers['x-test-owner'] = '1'; headers['x-repo-board'] = '1'; }
  if (body !== undefined) headers['content-type'] = 'application/json';
  const res = await fetch(baseUrl + pathname, { method: method || (body !== undefined ? 'POST' : 'GET'), headers, body: body !== undefined ? JSON.stringify(body) : undefined });
  const json = await res.json().catch(() => ({}));
  return { status: res.status, json };
}

function draft(over = {}) {
  return {
    ref: 'q1', quest_type: 'side', title: '模块任务草稿', project: 'github-project-manager',
    instruction: '基于模块素材输出验证报告', acceptance: '报告包含素材要点与结论',
    deliverable_type: 'report', deliverable_desc: 'Markdown 报告', ...over,
  };
}

async function resetDb() {
  await pool.query(`TRUNCATE quest_events, quest_inspirations, quest_deps, quests, quest_arcs, inspirations, idea_modules, api_tokens, inspiration_sync_state CASCADE`);
}

async function insertInsp(over = {}) {
  const id = over.id || crypto.randomUUID();
  const row = {
    id, external_key: over.external_key || ('ext-' + id),
    title: over.title || '素材标题', summary: over.summary || over.title || '素材摘要',
    detail: over.detail || over.summary || over.title || '素材正文', urls: JSON.stringify(over.urls || []),
    tags: over.tags || ['飞书收件'], kind: over.kind || 'text', attachments: JSON.stringify(over.attachments || []),
    source_created_at: over.source_created_at || new Date().toISOString(),
    triage_status: over.triage_status || 'unprocessed',
  };
  await pool.query(
    `INSERT INTO inspirations (id, external_key, title, summary, detail, urls, tags, kind, attachments, source_created_at, triage_status)
     VALUES ($1,$2,$3,$4,$5,$6::jsonb,$7,$8,$9::jsonb,$10,$11)`,
    [row.id, row.external_key, row.title, row.summary, row.detail, row.urls, row.tags, row.kind, row.attachments, row.source_created_at, row.triage_status]
  );
  return row;
}

before(async () => {
  tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'gpm-batch2-test-'));
  pgDir = path.join(tmpRoot, 'pgdata');
  execFileSync(`${PG_BIN}/initdb`, ['-D', pgDir, '-U', 'postgres', '--auth=trust', '--no-locale', '-E', 'UTF8'], { stdio: 'pipe' });
  pgPort = await freePort();
  execFileSync(`${PG_BIN}/pg_ctl`, ['-D', pgDir, '-o', `-p ${pgPort} -k ${tmpRoot} -c listen_addresses=127.0.0.1`, '-l', path.join(tmpRoot, 'pg.log'), 'start', '-w'], { stdio: 'pipe', timeout: 60000 });
  const admin = new Client({ connectionString: `postgres://postgres@127.0.0.1:${pgPort}/postgres` });
  await admin.connect();
  dbName = 'gpm_test_' + crypto.randomBytes(6).toString('hex');
  assert.ok(dbName.startsWith('gpm_test_'));
  await admin.query(`CREATE DATABASE "${dbName}"`);
  await admin.end();
  testUrl = `postgres://postgres@127.0.0.1:${pgPort}/${dbName}`;
  pool = new Pool({ connectionString: testUrl, max: 20 });
  await migrate(pool);
  core = createCoreApi({ pool, inboxDbPath: path.join(tmpRoot, 'no-inbox.sqlite3'), enableTimers: false, logger: { warn: () => {} } });
  httpServer = http.createServer((req, res) => {
    const url = new URL(req.url, 'http://127.0.0.1');
    void core.handle(req, res, url, { ownerSession: req.headers['x-test-owner'] === '1', actor: 'test-owner' });
  });
  await new Promise(r => httpServer.listen(0, '127.0.0.1', r));
  baseUrl = `http://127.0.0.1:${httpServer.address().port}`;
});

beforeEach(async () => { await resetDb(); });

after(async () => {
  if (httpServer) await new Promise(r => httpServer.close(r));
  if (pool) await pool.end().catch(() => {});
  if (pgDir && fs.existsSync(pgDir)) {
    try { execFileSync(`${PG_BIN}/pg_ctl`, ['-D', pgDir, 'stop', '-m', 'fast', '-w'], { stdio: 'pipe', timeout: 30000 }); } catch {}
  }
  if (tmpRoot && tmpRoot.startsWith(path.join(os.tmpdir(), 'gpm-batch2-test-'))) fs.rmSync(tmpRoot, { recursive: true, force: true });
});

test('纯函数聚类：相关关键词/图片邻接/链接重合合并，不相关分开，跨天需高重合，孤立成模块', () => {
  const base = Date.UTC(2026, 11, 24, 8, 0, 0);
  const mk = (id, title, over = {}) => ({
    id, title, summary: over.summary || title, detail: over.detail || title,
    urls: over.urls || [], kind: over.kind || 'text', attachments: over.attachments || [],
    source_created_at: new Date(over.at ?? base).toISOString(),
  });
  const items = [
    mk('a1', '给独立开发者做合规体检工具', { at: base }),
    mk('a2', '合规体检工具按次收费面向独立开发者', { at: base + 10 * 60000 }),
    mk('a3', '[图片消息]', { kind: 'image', attachments: ['img.jpg'], at: base + 12 * 60000 }),
    mk('b1', '健身app记录增肌食谱和训练计划', { at: base + 5 * 3600000 }),
    mk('c1', '分享工具链接', { urls: ['https://example.com/tool'], at: base }),
    mk('c2', '另一个链接', { urls: ['https://example.com/tool'], at: base + 100 * 3600000 }),
    mk('d1', '远程图片消息', { kind: 'image', at: base + 3 * 3600000 }),
    mk('e1', '合规工具法律咨询', { at: base + 100 * 3600000 }),
    mk('e2', '合规工具法律咨询服务方案', { at: base + 100 * 3600000 + 60000 }),
  ];
  const groups = cluster.clusterItems(items);
  const groupOf = id => groups.find(g => g.items.some(i => i.id === id));
  assert.equal(groupOf('a1'), groupOf('a2'));
  assert.equal(groupOf('a1'), groupOf('a3'), '15 分钟内相邻图片并入文本模块');
  assert.notEqual(groupOf('a1'), groupOf('b1'), '不相关主题分开');
  assert.equal(groupOf('c1'), groupOf('c2'), '同 URL 跨天仍合并');
  assert.notEqual(groupOf('d1'), groupOf('b1'), '60 分钟外的图片不与无关文本合并');
  assert.notEqual(groupOf('a1'), groupOf('e1'), '超过 72h 仅少量关键词重合不合并');
  assert.equal(groupOf('e1'), groupOf('e2'), '同时间高关键词重合合并');
  const lone = cluster.clusterItems([mk('x1', '完全孤立的一条想法记录', { at: base })])[0];
  assert.equal(lone.items.length, 1);
  assert.ok(lone.title.length > 0 && lone.summary.includes('共 1 条素材'));
  const img = cluster.clusterItems([mk('img1', '[图片消息]', { kind: 'image', at: base })])[0];
  assert.ok(img.title.startsWith('图片素材'));
  // 纯图片不应带 [图片消息] 占位关键词，也不能作为桥把两个无关文本模块串起来
  assert.equal(cluster.extractFeatures({ id: 'imgx', title: '[图片消息]', summary: '[图片消息]', detail: '', kind: 'image', urls: [], attachments: [] }).keywords.size, 0);
  const bridge = cluster.clusterItems([
    mk('t1', '健身app增肌食谱训练计划', { at: base }),
    mk('imgb', '[图片消息]', { kind: 'image', at: base + 5 * 60000 }),
    mk('t2', '完全无关的股市量化交易策略回测', { at: base + 10 * 60000 }),
  ]);
  const bof = id => bridge.find(g => g.items.some(i => i.id === id));
  assert.notEqual(bof('t1'), bof('t2'), '图片不能桥接两个无关文本模块');
  assert.ok(bof('imgb') === bof('t1') || bof('imgb') === bof('t2'));
  // 单模块上限，防止链式合并吞掉收件箱
  const many = Array.from({ length: 30 }, (_, i) => mk('m' + i, '同一个话题的合规体检工具讨论', { at: base + i * 60000 }));
  const capped = cluster.clusterItems(many);
  assert.ok(capped.length >= 2 && capped.every(g => g.items.length <= cluster.MAX_CLUSTER_SIZE));
});

test('增量聚类幂等 + 新消息并入已有 auto 模块 + 强制重聚类保护已处理/手动/有任务模块', async () => {
  const base = Date.UTC(2026, 11, 24, 8, 0, 0);
  await insertInsp({ id: 'i1', title: '独立开发者合规体检工具', source_created_at: new Date(base).toISOString() });
  await insertInsp({ id: 'i2', title: '合规体检工具定价按次收费', source_created_at: new Date(base + 5 * 60000).toISOString() });
  await insertInsp({ id: 'i3', title: '健身app增肌食谱和训练记录', source_created_at: new Date(base + 3600000).toISOString() });

  const r1 = await cluster.persistIncremental(pool);
  assert.equal(r1.items_assigned, 3);
  assert.equal(r1.modules_created, 2);
  const r2 = await cluster.persistIncremental(pool);
  assert.equal(r2.modules_created, 0);
  assert.equal(r2.items_assigned, 0, '重复增量聚类幂等');
  const mods = (await pool.query(`SELECT id, member_count FROM (${`SELECT m.id, (SELECT count(*)::int FROM inspirations i WHERE i.module_id=m.id) AS member_count FROM idea_modules m`}) t ORDER BY member_count DESC`)).rows;
  assert.equal(mods[0].member_count, 2);
  const relatedMod = mods[0].id;

  // 新相关消息自动并入已有 auto 模块
  await insertInsp({ id: 'i4', title: '合规体检工具面向独立开发者', source_created_at: new Date(base + 20 * 60000).toISOString() });
  const r3 = await cluster.persistIncremental(pool);
  assert.equal(r3.modules_created, 0);
  assert.equal(r3.modules_reused, 1);
  assert.equal((await pool.query(`SELECT module_id FROM inspirations WHERE id='i4'`)).rows[0].module_id, relatedMod);
  assert.equal(Number((await pool.query(`SELECT count(*)::int n FROM inspirations WHERE module_id=$1`, [relatedMod])).rows[0].n), 3);

  // 手动模块 + 已处理模块 + 有任务模块
  await insertInsp({ id: 'm1', title: '手动模块素材甲', source_created_at: new Date(base + 2 * 3600000).toISOString() });
  await insertInsp({ id: 'm2', title: '手动模块素材乙', source_created_at: new Date(base + 2 * 3600000 + 1000).toISOString() });
  await insertInsp({ id: 'p1', title: '已处理模块素材', source_created_at: new Date(base + 3 * 3600000).toISOString() });
  await insertInsp({ id: 'q1', title: '有任务模块素材', source_created_at: new Date(base + 4 * 3600000).toISOString() });
  await pool.query(`INSERT INTO idea_modules (id,title,summary,status,clustered_by) VALUES ('mod-manual','手动模块','手动','unprocessed','owner')`);
  await pool.query(`UPDATE inspirations SET module_id='mod-manual' WHERE id IN ('m1','m2')`);
  await pool.query(`INSERT INTO idea_modules (id,title,summary,status,clustered_by) VALUES ('mod-processed','已处理模块','已处理','processed','auto')`);
  await pool.query(`UPDATE inspirations SET module_id='mod-processed', triage_status='collected' WHERE id='p1'`);
  await pool.query(`INSERT INTO idea_modules (id,title,summary,status,clustered_by) VALUES ('mod-quest','有任务模块','任务','unprocessed','auto')`);
  await pool.query(`UPDATE inspirations SET module_id='mod-quest' WHERE id='q1'`);
  await pool.query(`INSERT INTO quests (id,title,instruction,acceptance,quest_type,project,deliverable_type,deliverable_desc,module_id) VALUES ('quest-x','x','x','x','side','p','doc','d','mod-quest')`);

  const beforeIds = (await pool.query(`SELECT id FROM idea_modules ORDER BY id`)).rows.map(r => r.id);
  const re = await cluster.reclusterAll(pool, {});
  assert.ok(re.modules_created >= 2);
  const afterIds = (await pool.query(`SELECT id FROM idea_modules ORDER BY id`)).rows.map(r => r.id);
  assert.ok(afterIds.includes('mod-manual'), '默认不动手动模块');
  assert.ok(afterIds.includes('mod-processed'), '默认不动已处理模块');
  assert.ok(afterIds.includes('mod-quest'), '绝不动有任务模块');
  assert.ok(!afterIds.includes(relatedMod), 'auto 未处理模块被重聚类重建');
  assert.ok(beforeIds.includes(relatedMod));

  const reManual = await cluster.reclusterAll(pool, { includeManual: true, includeProcessed: true });
  const afterIds2 = (await pool.query(`SELECT id FROM idea_modules ORDER BY id`)).rows.map(r => r.id);
  assert.ok(!afterIds2.includes('mod-manual'), 'include_manual 后可重聚类手动模块');
  assert.ok(afterIds2.includes('mod-processed'), 'processed 模块因含非 unprocessed 成员仍受保护');
  assert.ok(afterIds2.includes('mod-quest'));
  assert.ok(reManual.items_assigned >= 1);
});

test('模块 API 全流程：列表/详情/统计、按模块建草稿关联全部成员、审批执行闭环、collect_only/dismiss、旧接口兼容', async () => {
  const base = Date.UTC(2026, 11, 24, 8, 0, 0);
  const imgName = 'aaaaaaaaaaaaaaaaaaaaaaaa.jpg';
  await insertInsp({ id: 'r1', title: '合规体检工具第一段讨论', source_created_at: new Date(base).toISOString(), urls: ['https://example.com/compliance'] });
  await insertInsp({ id: 'r2', title: '合规体检工具第二段讨论', source_created_at: new Date(base + 4 * 60000).toISOString() });
  await insertInsp({ id: 'r3', title: '[图片消息]', kind: 'image', attachments: [imgName], source_created_at: new Date(base + 6 * 60000).toISOString() });
  // Synthetic legacy single-picture note: eligible positive triage needs real visual evidence.
  await pool.query("UPDATE inspirations SET context=$1::jsonb WHERE id='r3'",[JSON.stringify({image_insight:'合成图片中明确显示合规核验流程及验收表格'})]);
  await insertInsp({ id: 'u1', title: '完全无关的烹饪食谱想法', source_created_at: new Date(base + 10 * 3600000).toISOString() });
  await cluster.persistIncremental(pool);

  const triageTok = (await core.service.createToken({ name: 'agent-triage', scopes: ['inspiration:read', 'quest:read', 'quest:write'], expiresDays: 1 })).token;
  const execTok = (await core.service.createToken({ name: 'agent-exec', scopes: ['quest:read', 'quest:execute'], expiresDays: 1 })).token;
  const readTok = (await core.service.createToken({ name: 'agent-read', scopes: ['inspiration:read'], expiresDays: 1 })).token;

  // 列表与 counts
  const list = await api('/api/v2/modules?status=unprocessed&limit=20', { token: triageTok });
  assert.equal(list.status, 200);
  assert.equal(list.json.items.length, 2);
  assert.equal(list.json.counts.raw.total, 4);
  assert.equal(list.json.counts.raw.unprocessed, 0);
  assert.equal(list.json.counts.raw.grouped, 4);
  assert.equal(list.json.counts.modules.unprocessed, 2);
  assert.equal(list.json.counts.quests.pending_approval, 0);
  const related = list.json.items.find(m => m.member_count === 3);
  assert.ok(related);
  assert.equal(related.text_count, 2);
  assert.equal(related.image_count, 1);
  assert.equal(related.link_count, 1);
  assert.equal(related.linked_quest_count, 0);
  assert.ok(related.source_time_range.from && related.source_time_range.to);

  // 权限与统计
  assert.equal((await api('/api/v2/modules?status=unprocessed', { token: execTok })).status, 200, 'quest:read 也可读模块列表');
  assert.equal((await api('/api/v2/stats', { token: execTok })).status, 403, 'stats 需要 inspiration:read 或 owner');
  assert.equal((await api('/api/v2/stats', { token: readTok })).status, 200);
  assert.equal((await api('/api/v2/stats', { owner: true })).status, 200);

  // 详情
  const detail = await api(`/api/v2/modules/${related.id}`, { token: readTok });
  assert.equal(detail.status, 200);
  assert.equal(detail.json.members.length, 3);
  assert.ok(detail.json.notice.includes('不可信'));
  assert.ok(detail.json.untrusted_fields.includes('members[].detail'));
  const imgMember = detail.json.members.find(m => m.id === 'r3');
  assert.deepEqual(imgMember.attachment_urls, ['/inbox-attachment/' + imgName]);
  assert.equal(imgMember.handling_state, 'grouped');

  // 按模块提交 create_quests：关联全部成员、模块 processed、成员 draft_pending
  const tri = await api('/api/v2/triage', {
    token: triageTok, body: { module_id: related.id, action: 'create_quests', idempotency_key: 'mod-e2e', quests: [draft({ title: '模块拆解草稿', inspiration_ids: ['r1', 'r2', 'r3'] })] },
  });
  assert.equal(tri.status, 200, JSON.stringify(tri.json));
  const q = tri.json.results[0].quests[0];
  assert.equal(q.status, 'pending_approval');
  assert.equal(q.module_id, related.id);
  assert.equal(tri.json.results[0].module_status, 'processed');
  assert.equal(Number((await pool.query(`SELECT count(*)::int n FROM quest_inspirations WHERE quest_id=$1`, [q.id])).rows[0].n), 3, '模块全部成员关联任务');
  assert.ok((await pool.query(`SELECT triage_status FROM inspirations WHERE id = ANY($1)`, [['r1', 'r2', 'r3']])).rows.every(r => r.triage_status === 'draft_pending'));
  assert.equal((await pool.query(`SELECT status FROM idea_modules WHERE id=$1`, [related.id])).rows[0].status, 'processed');
  const stats1 = (await api('/api/v2/stats', { token: readTok })).json;
  assert.equal(stats1.raw.in_tasks, 3);
  assert.equal(stats1.modules.processed, 1);
  assert.equal(stats1.quests.pending_approval, 1);

  // 幂等重放不重复建任务/不改状态
  const triAgain = await api('/api/v2/triage', {
    token: triageTok, body: { module_id: related.id, action: 'create_quests', idempotency_key: 'mod-e2e', quests: [draft({ title: '模块拆解草稿', inspiration_ids: ['r1', 'r2', 'r3'] })] },
  });
  assert.equal(triAgain.status, 200);
  assert.equal(triAgain.json.results[0].quests[0].id, q.id);
  assert.equal(Number((await pool.query(`SELECT count(*)::int n FROM quests`)).rows[0].n), 1);

  // owner 审批 → 执行 → 闭环
  assert.equal((await api('/api/v2/quests/approve', { owner: true, body: { ids: [q.id], decision: 'approve' } })).status, 200);
  const claim = await api('/api/v2/quests/claim', { token: execTok, body: { quest_id: q.id, lease_seconds: 600 } });
  assert.equal(claim.status, 200);
  const detailQ = await api(`/api/v2/quests/${q.id}`, { token: execTok });
  assert.equal(detailQ.status, 200);
  assert.equal(detailQ.json.module.id, related.id);
  assert.equal(detailQ.json.module_members.length, 3, '执行 Agent 领取后可查看模块背景');
  const sub = await api('/api/v2/quests/submit', {
    token: execTok, body: { quest_id: q.id, claim_token: claim.json.claim_token, result_summary: '模块任务完成', pr_urls: ['https://github.com/org/repo/pull/9'] },
  });
  assert.equal(sub.status, 200);
  assert.equal(sub.json.status, 'completed');
  const inspAfter = (await pool.query(`SELECT triage_status, jsonb_array_length(outcomes) AS oc FROM inspirations WHERE id = ANY($1)`, [['r1', 'r2', 'r3']])).rows;
  assert.ok(inspAfter.every(r => r.triage_status === 'landed' && r.oc === 1), '模块全部成员 landed 且 outcomes 回写');
  const stats2 = (await api('/api/v2/stats', { token: readTok })).json;
  assert.equal(stats2.raw.landed, 3);
  assert.equal(stats2.raw.in_tasks, 0);
  const modDetail2 = await api(`/api/v2/modules/${related.id}`, { token: readTok });
  assert.equal(modDetail2.json.module.linked_quest_count, 1);
  assert.equal(modDetail2.json.module.quest_progress.completed, 1);

  // 旧单条接口不返回已转任务项，并带 module 字段
  const legacyList = await api('/api/v2/inspirations/unprocessed?limit=50', { token: readTok });
  assert.ok(!legacyList.json.items.some(i => ['r1', 'r2', 'r3'].includes(i.id)), '旧 unprocessed 不返回已转任务的模块成员');
  const free = legacyList.json.items.find(i => i.id === 'u1');
  assert.equal(free.module_id, list.json.items.find(m => m.member_count === 1).id);
  assert.equal(free.handling_state, 'grouped');

  // 新建模块测 collect_only / dismiss（通过 group create 手动新建）
  await insertInsp({ id: 'c1', title: '待收藏素材' });
  await insertInsp({ id: 'd1', title: '待丢弃素材' });
  const gc1 = await api('/api/v2/modules/group', { owner: true, body: { action: 'create', inspiration_ids: ['c1'], title: '收藏测试模块' } });
  const gc2 = await api('/api/v2/modules/group', { token: triageTok, body: { action: 'create', inspiration_ids: ['d1'], title: '丢弃测试模块' } });
  assert.equal(gc1.status, 200);
  assert.equal(gc2.status, 200);
  assert.equal(gc1.json.module.clustered_by, 'owner');
  assert.equal(gc2.json.module.clustered_by, 'agent:agent-triage');
  const col = await api('/api/v2/triage', { token: triageTok, body: { module_id: gc1.json.module.id, action: 'collect_only' } });
  assert.equal(col.status, 200);
  assert.equal(col.json.results[0].module_status, 'processed');
  assert.equal((await pool.query(`SELECT triage_status FROM inspirations WHERE id='c1'`)).rows[0].triage_status, 'collected');
  const dis = await api('/api/v2/triage', { token: triageTok, body: { module_id: gc2.json.module.id, action: 'dismiss' } });
  assert.equal(dis.status, 200);
  assert.equal(dis.json.results[0].module_status, 'archived');
  assert.equal((await pool.query(`SELECT triage_status FROM inspirations WHERE id='d1'`)).rows[0].triage_status, 'dismissed');
  const stats3 = (await api('/api/v2/stats', { token: readTok })).json;
  assert.equal(stats3.raw.collected, 1);
  assert.equal(stats3.raw.dismissed, 1);
  assert.equal(stats3.modules.archived, 1);

  // 旧单条 inspiration_id triage 兼容，且同步模块状态
  await insertInsp({ id: 's1', title: '单条兼容素材甲' });
  await insertInsp({ id: 's2', title: '单条兼容素材乙' });
  const gs = await api('/api/v2/modules/group', { owner: true, body: { action: 'create', inspiration_ids: ['s1', 's2'], title: '单条兼容模块' } });
  const triSingle = await api('/api/v2/triage', { token: triageTok, body: { inspiration_id: 's1', action: 'create_quests', idempotency_key: 'legacy-single', quests: [draft({ title: '旧单条草稿' })] } });
  assert.equal(triSingle.status, 200);
  assert.equal(triSingle.json.results[0].quests[0].module_id, gs.json.module.id);
  assert.equal((await pool.query(`SELECT status FROM idea_modules WHERE id=$1`, [gs.json.module.id])).rows[0].status, 'unprocessed');
});

test('模块重组 API：merge/split/move/rename/create、状态设置、权限与重聚类接口', async () => {
  await insertInsp({ id: 'g1', title: '重组素材一' });
  await insertInsp({ id: 'g2', title: '重组素材二' });
  await insertInsp({ id: 'g3', title: '重组素材三' });
  await insertInsp({ id: 'g4', title: '重组素材四' });
  await insertInsp({ id: 'g5', title: '重组素材五' });
  const writeTok = (await core.service.createToken({ name: 'writer', scopes: ['inspiration:read', 'quest:read', 'quest:write'], expiresDays: 1 })).token;
  const readOnlyTok = (await core.service.createToken({ name: 'reader', scopes: ['inspiration:read'], expiresDays: 1 })).token;

  assert.equal((await api('/api/v2/modules/group', { token: readOnlyTok, body: { action: 'create', inspiration_ids: ['g1'] } })).status, 403, '缺 quest:write 不能重组');
  assert.equal((await api('/api/v2/modules/status', { token: writeTok, body: { module_id: 'x', status: 'archived' } })).status, 403, '模块状态仅 owner');
  assert.equal((await api('/api/v2/modules/recluster', { token: writeTok, body: {} })).status, 403, '重聚类仅 owner');

  const a = await api('/api/v2/modules/group', { owner: true, body: { action: 'create', inspiration_ids: ['g1', 'g2'], title: '模块A' } });
  const b = await api('/api/v2/modules/group', { owner: true, body: { action: 'create', inspiration_ids: ['g3'], title: '模块B' } });
  const c = await api('/api/v2/modules/group', { token: writeTok, body: { action: 'create', inspiration_ids: ['g4'], title: '模块C' } });
  assert.equal(a.status, 200); assert.equal(b.status, 200); assert.equal(c.status, 200);
  const A = a.json.module.id, B = b.json.module.id, C = c.json.module.id;
  assert.equal(c.json.module.clustered_by, 'agent:writer');

  // merge
  const merged = await api('/api/v2/modules/group', { owner: true, body: { action: 'merge', module_ids: [A, B], title: '合并后的AB' } });
  assert.equal(merged.status, 200);
  assert.equal(merged.json.module.id, A);
  assert.equal(merged.json.module.title, '合并后的AB');
  assert.equal(merged.json.module.member_count, 3);
  assert.equal((await pool.query(`SELECT count(*)::int n FROM idea_modules WHERE id=$1`, [B])).rows[0].n, 0);
  const mergedAgain = await api('/api/v2/modules/group', { owner: true, body: { action: 'merge', module_ids: [A, B], title: '合并后的AB' } });
  assert.equal(mergedAgain.status, 200);
  assert.equal(mergedAgain.json.already_merged, true, 'merge 重试幂等');

  // split
  const split = await api('/api/v2/modules/group', { owner: true, body: { action: 'split', module_id: A, inspiration_ids: ['g3'], title: '拆出模块' } });
  assert.equal(split.status, 200);
  const S = split.json.module.id;
  assert.equal(split.json.module.member_count, 1);
  assert.equal(split.json.source_module.member_count, 2);

  // move
  const moved = await api('/api/v2/modules/group', { owner: true, body: { action: 'move', inspiration_ids: ['g2'], target_module_id: C } });
  assert.equal(moved.status, 200);
  assert.equal(moved.json.module.id, C);
  assert.equal(moved.json.module.member_count, 2);
  assert.equal(moved.json.module.clustered_by, 'owner');
  assert.equal((await pool.query(`SELECT module_id FROM inspirations WHERE id='g2'`)).rows[0].module_id, C);
  // move 走 A 最后一条成员，空模块被删除
  const moved2 = await api('/api/v2/modules/group', { owner: true, body: { action: 'move', inspiration_ids: ['g1'], target_module_id: C } });
  assert.equal(moved2.status, 200);
  assert.equal((await pool.query(`SELECT count(*)::int n FROM idea_modules WHERE id=$1`, [A])).rows[0].n, 0, '空模块自动删除');

  // rename
  const renamed = await api('/api/v2/modules/group', { owner: true, body: { action: 'rename', module_id: C, title: '重命名模块C', summary: '手动摘要' } });
  assert.equal(renamed.status, 200);
  assert.equal(renamed.json.module.title, '重命名模块C');
  assert.equal(renamed.json.module.summary, '手动摘要');

  // status：archived / 回到 unprocessed
  await api('/api/v2/triage', { token: writeTok, body: { module_id: S, action: 'collect_only' } });
  assert.equal((await pool.query(`SELECT triage_status FROM inspirations WHERE id='g3'`)).rows[0].triage_status, 'collected');
  const stArch = await api('/api/v2/modules/status', { owner: true, body: { module_id: C, status: 'archived' } });
  assert.equal(stArch.status, 200);
  assert.equal(stArch.json.module.status, 'archived');
  const stUn = await api('/api/v2/modules/status', { owner: true, body: { module_id: S, status: 'unprocessed' } });
  assert.equal(stUn.status, 200);
  assert.equal(stUn.json.module.status, 'unprocessed');
  assert.equal((await pool.query(`SELECT triage_status FROM inspirations WHERE id='g3'`)).rows[0].triage_status, 'collected', '回到未处理不重置用户单独收藏的 collected 成员');

  // dismissed 模块恢复时，只还原被联动标记为 dismissed 的未关联任务成员
  await insertInsp({ id: 'g6', title: '待恢复素材' });
  const dMod = await api('/api/v2/modules/group', { owner: true, body: { action: 'create', inspiration_ids: ['g6'], title: '模块D' } });
  const D = dMod.json.module.id;
  await api('/api/v2/modules/status', { owner: true, body: { module_id: D, status: 'dismissed' } });
  assert.equal((await pool.query(`SELECT triage_status FROM inspirations WHERE id='g6'`)).rows[0].triage_status, 'dismissed');
  await api('/api/v2/modules/status', { owner: true, body: { module_id: D, status: 'unprocessed' } });
  assert.equal((await pool.query(`SELECT triage_status FROM inspirations WHERE id='g6'`)).rows[0].triage_status, 'unprocessed', '恢复模块时还原被联动丢弃的 dismissed 成员');

  // 手工模块 + recluster 接口：默认不覆盖 owner 手动模块
  await insertInsp({ id: 'free1', title: '游离素材甲' });
  await insertInsp({ id: 'free2', title: '游离素材乙' });
  const rc = await api('/api/v2/modules/recluster', { owner: true, body: {} });
  assert.equal(rc.status, 200);
  assert.ok(rc.json.modules_created >= 1);
  const modsLeft = (await pool.query(`SELECT id FROM idea_modules`)).rows.map(r => r.id);
  assert.ok(modsLeft.includes(C), '手动重命名/移动的模块默认不被重聚类覆盖');
  assert.ok(modsLeft.includes(S), '手动创建模块默认不被覆盖');
  const freeAssigned = (await pool.query(`SELECT count(*)::int n FROM inspirations WHERE id IN ('free1','free2') AND module_id IS NOT NULL`)).rows[0].n;
  assert.equal(freeAssigned, 2);
});

test('收件同步后自动增量聚类 + inboxStatus 富化模块归属/处理状态/统计', async () => {
  const inboxDir = path.join(tmpRoot, 'inbox-b2');
  fs.mkdirSync(inboxDir, { recursive: true });
  const inboxDbPath = path.join(inboxDir, 'inbox.sqlite3');
  const { DatabaseSync } = require('node:sqlite');
  const db = new DatabaseSync(inboxDbPath);
  db.exec(`CREATE TABLE queue (id TEXT PRIMARY KEY, created INTEGER, version TEXT, payload TEXT, digest INTEGER, retry_at INTEGER DEFAULT 0, attempts INTEGER DEFAULT 0);`);
  const now = Date.now();
  const ins = db.prepare('INSERT INTO queue (id, created, version, payload, digest) VALUES (?,?,?,?,?)');
  ins.run('om_b2_1', now - 60000, 'v1', JSON.stringify({ type: 'text', text: '给独立开发者做合规体检工具，自动检查隐私政策', links: ['https://example.com/compliance'], resources: [] }), null);
  ins.run('om_b2_2', now - 30000, 'v2', JSON.stringify({ type: 'text', text: '合规体检工具按次收费，面向独立开发者', links: [], resources: [] }), null);
  db.close();
  const inbox = createInboxSync({ pool, inboxDbPath });
  const r = await inbox.syncOnce({ limit: 200 });
  assert.equal(r.synced, 2);
  assert.ok(r.clustered && r.clustered.modules_created === 1, '同步后自动聚类成一个模块');
  const rows = (await pool.query(`SELECT external_key, module_id, triage_status FROM inspirations ORDER BY external_key`)).rows;
  assert.equal(rows.length, 2);
  assert.ok(rows[0].module_id && rows[0].module_id === rows[1].module_id);
  const mod = (await pool.query(`SELECT * FROM idea_modules WHERE id=$1`, [rows[0].module_id])).rows[0];
  assert.equal(mod.status, 'unprocessed');
  assert.equal(mod.clustered_by, 'auto');
  const enriched = await core.service.enrichInboxStatus({
    recent: [
      { id: 'om_b2_1', at: now - 60000, kind: '文字', text: '...' },
      { id: 'om_b2_2', at: now - 30000, kind: '文字', text: '...' },
    ],
  });
  assert.equal(enriched.recent[0].module_id, rows[0].module_id);
  assert.equal(enriched.recent[0].module_title, mod.title);
  assert.equal(enriched.recent[0].handling_state, 'grouped');
  assert.equal(enriched.recent[0].triage_status, 'unprocessed');
  assert.equal(enriched.stats.raw.grouped, 2);
  assert.equal(enriched.stats.modules.unprocessed, 1);
  // 再同步一次幂等，不重复建模块/不重复归组
  const r2 = await inbox.syncOnce({ limit: 200 });
  assert.equal(r2.clustered.modules_created, 0);
  assert.equal(r2.clustered.items_assigned, 0);
});

test('research case workflow: owner/Bearer scopes, archive, dedupe, list and no quest creation', async () => {
  const payload = {
    id:'research-fixture-'+crypto.randomBytes(5).toString('hex'),title:'合成案例',topic:'垂类工具',use:'explain',
    reason:'原帖自报、官网证明产品存在，经营数字待核验；比较普通样本。',next_check:'48小时内验证意愿',
    sources:[
      {id:'post',label:'原帖',url:'https://www.douyin.com/video/'+Date.now()+'?utm_source=test',role:'origin',access:'indexed',observed_at:'2026-12-24'},
      {id:'official',label:'开发商官网',url:'https://product.example.com/case',role:'corroboration',access:'readable',observed_at:'2026-12-24'}
    ],
    claims:[{subject:'样本',metric:'sales',value:15,currency:'USD',comparator:'eq',period:'30天',source_level:'self_report',verified:'pending',source_id:'post',note:'销售额不是利润'}]
  };
  const read = (await api('/api/v2/tokens',{owner:true,body:{name:'case-read',scopes:['inspiration:read']}})).json.token;
  const write = (await api('/api/v2/tokens',{owner:true,body:{name:'case-write',scopes:['quest:write']}})).json.token;
  const unauthorized=await api('/api/v2/research/plan');assert.equal(unauthorized.status,401);
  assert.equal((await api('/api/v2/research/plan',{token:read})).status,200);
  assert.equal((await api('/api/v2/research/cases',{token:read,body:payload})).status,403);
  assert.equal((await api('/api/v2/research/cases',{token:write})).status,403);
  const invalid=structuredClone(payload);invalid.claims[0].verified='verified';
  assert.equal((await api('/api/v2/research/cases',{token:write,body:{cases:[payload,invalid]}})).status,400);
  const start=await api('/api/v2/research/cases',{token:read});assert.ok(!start.json.items.some(x=>x.id===payload.id));
  const created=await api('/api/v2/research/cases',{token:write,body:payload});assert.equal(created.status,200);assert.equal(created.json.inserted,1);
  const replay=await api('/api/v2/research/cases',{token:write,body:{...payload,id:payload.id+'-other',title:'重复来源'}});
  assert.equal(replay.json.duplicates,1);
  const list=await api('/api/v2/research/cases',{owner:true});const c=list.json.items.find(x=>x.id===payload.id);
  assert.equal(c.title,payload.title);assert.equal(c.claims[0].verified,'pending');
  assert.equal(c.sources[0].url.includes('utm_'),false);
  const revised=structuredClone(payload);revised.claims[0].value=16;revised.claims[0].note='新一期观察';
  const observation=await api('/api/v2/research/cases',{token:write,body:revised});assert.equal(observation.json.observations,1);
  const repeat=await api('/api/v2/research/cases',{token:write,body:revised});assert.equal(repeat.json.duplicates,1);
  const after=await api('/api/v2/research/cases',{owner:true});const latest=after.json.items.find(x=>x.id===payload.id);
  assert.equal(latest.observation_count,2);assert.equal(latest.claims[0].value,16);
  const history=await api('/api/v2/research/cases/'+payload.id+'/observations',{token:read});
  assert.equal(history.json.original.claims[0].value,15);assert.equal(history.json.items[0].claims[0].value,16);
  assert.equal(Number((await pool.query('SELECT count(*) FROM quests')).rows[0].count),0);
});

test('多意图模块按草稿关联，拒绝缺失、越界与重放改绑', async () => {
  for (const id of ['a','b','c']) await insertInsp({ id });
  const group = await api('/api/v2/modules/group', { owner: true, body: { action: 'create', inspiration_ids: ['a','b','c'], title: '多意图' } });
  const submit = ids => core.service.triage({ module_id: group.json.module.id, action: 'create_quests',
    idempotency_key: 'exact-sources', quests: [draft({ inspiration_ids: ids }), draft({ ref: 'q2', inspiration_ids: ['b'] })] }, 'test');
  await assert.rejects(submit(undefined), /inspiration_ids/);
  await assert.rejects(submit(['foreign']), /超出/);
  const result = (await submit(['a'])).results[0];
  assert.equal(result.module_status, 'unprocessed');
  await assert.rejects(submit(['c']), /幂等键/);
  const links = (await pool.query('SELECT inspiration_id FROM quest_inspirations ORDER BY 1')).rows;
  assert.deepEqual(links.map(r => r.inspiration_id), ['a','b']);
  assert.equal((await pool.query("SELECT triage_status FROM inspirations WHERE id='c'")).rows[0].triage_status, 'unprocessed');
});
