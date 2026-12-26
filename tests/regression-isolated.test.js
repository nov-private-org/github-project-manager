'use strict';
/* 隔离真实回归：临时 Postgres 集群 + 临时 HOME + 合成飞书 sqlite + 子进程 server.js。
   不接触生产库、生产服务、真实 ~/.repo-board 或真实飞书数据。 */
const {test, before, after} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const net = require('node:net');
const http = require('node:http');
const crypto = require('node:crypto');
const {execFileSync, spawn} = require('node:child_process');

const PG_BIN = process.env.TEST_PG_BIN || '/usr/lib/postgresql/14/bin';
const {Pool, Client} = require('../core-api/node_modules/pg');
const {migrate} = require('../core-api/db');
const {createService} = require('../core-api/service');

let tmpRoot, pgDir, pgPort, dbName, testUrl, baseUrl, child, pool, confDir, inboxDir, inboxDbPath;
let ownerCookie = '', settingsPass = 'regression-pass-123';
let logs = '';

function freePort() {
  return new Promise((resolve, reject) => {
    const s = net.createServer();
    s.once('error', reject);
    s.listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => resolve(p)); });
  });
}

function rawReq(method, pathname, {headers = {}, body, external = false} = {}) {
  const h = {...headers};
  if (external) h['x-forwarded-for'] = '203.0.113.9';
  const data = body !== undefined ? JSON.stringify(body) : null;
  if (data) { h['content-type'] = 'application/json'; h['content-length'] = Buffer.byteLength(data); }
  return new Promise((resolve, reject) => {
    const req = http.request({host: '127.0.0.1', port: Number(new URL(baseUrl).port), method, path: pathname, headers: h, timeout: 15000}, res => {
      const chunks = [];
      res.on('data', c => chunks.push(c));
      res.on('end', () => {
        const buf = Buffer.concat(chunks);
        let json = null; try { json = JSON.parse(buf.toString('utf8')); } catch {}
        resolve({status: res.statusCode, headers: res.headers, buf, json, text: buf.toString('utf8')});
      });
    });
    req.on('error', reject);
    req.on('timeout', () => req.destroy(new Error('timeout')));
    if (data) req.write(data);
    req.end();
  });
}

const ownerHeaders = () => ({cookie: ownerCookie, 'x-repo-board': '1'});
async function ownerApi(pathname, body) {
  return rawReq(body === undefined ? 'GET' : 'POST', pathname, {headers: ownerHeaders(), external: true, body});
}
async function tokenApi(token, pathname, body) {
  const headers = {authorization: 'Bearer ' + token};
  return rawReq(body === undefined ? 'GET' : 'POST', pathname, {headers, external: true, body});
}

function radarFixture(id, originUrl, shopUrl, listingKey, key) {
  const ago = n => new Date(Date.now() - n * 86400000).toISOString().slice(0, 10);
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
  for (const [start, end, value] of [[ago(16), ago(10), 110], [ago(9), ago(3), 100]]) {
    const period = start + '/' + end;
    c.market.sales_windows.push({claim_index: c.claims.length, start, end});
    c.claims.push({subject: '同款', metric: 'sales_units', value, currency: null, comparator: 'eq', period, source_level: 'platform', verified: 'verified', source_id: 'shop', note: '合成期间', evidence: {...scope, excerpt: `合成商户 ${listingKey} 标准款 ${period} 销量 ${value}`, locator: '销量 ' + period}});
  }
  const e = (claim, source_ids) => ({claim, source_ids, locator: '合成出处位置'});
  const blue_ocean = {
    audience: e('模拟付费受众', ['shop']), saturation: e('模拟品类饱和度', ['bench']), pain: e('模拟痛点', ['origin']),
    competition: e('模拟竞品和普通/失败对照', ['bench']), trend: e('模拟趋势与AI替代风险', ['risk']),
    cost: {team_size: 2, budget_cny: 50, plan: '合成低成本计划：1–2人能力边界/获客/交付', evidence: e('合成成本依据', ['risk'])},
    validation: {hours: 48, action: '合成同类访谈', pass: '三单订金', fail: '零付费则停止'},
  };
  return {case: c, blue_ocean, idempotency_key: key};
}

function makeInboxDb() {
  const {DatabaseSync} = require('node:sqlite');
  const db = new DatabaseSync(inboxDbPath);
  db.exec(`
    CREATE TABLE queue (id TEXT PRIMARY KEY, created INTEGER, version TEXT, payload TEXT, digest INTEGER, retry_at INTEGER DEFAULT 0, attempts INTEGER DEFAULT 0);
    CREATE TABLE media (url TEXT PRIMARY KEY, detail TEXT);
    CREATE TABLE digests (id INTEGER PRIMARY KEY, title TEXT, lesson TEXT, markdown TEXT, refs TEXT);
  `);
  const now = Date.now();
  const ins = db.prepare('INSERT INTO queue (id, created, version, payload, digest, retry_at, attempts) VALUES (?,?,?,?,?,?,?)');
  ins.run('om_text_1', now - 60000, 'v1', JSON.stringify({type: 'text', text: '给独立开发者做合规体检工具，按次收费，自动检查隐私政策', links: [], resources: []}), 1, 0, 0);
  ins.run('om_text_2', now - 50000, 'v1', JSON.stringify({type: 'text', text: '合规体检工具按次收费，面向独立开发者，支持导出报告', links: [], resources: []}), null, 0, 0);
  ins.run('om_text_3', now - 40000, 'v1', JSON.stringify({type: 'text', text: '健身app记录增肌食谱和训练计划，自动计算蛋白质摄入', links: [], resources: []}), null, 0, 0);
  const imgHash = crypto.createHash('sha256').update('img_key_1').digest('hex').slice(0, 24);
  const imgName = imgHash + '.jpg';
  fs.writeFileSync(path.join(inboxDir, imgName), Buffer.from([0xff, 0xd8, 0xff, 0xd9]));
  ins.run('om_img_1', now - 55000, 'v1', JSON.stringify({type: 'image', text: '', links: [], resources: ['img_key_1']}), 2, 0, 0);
  const videoUrl = 'https://www.bilibili.com/video/BV1Regress01';
  ins.run('om_video_1', now - 45000, 'v1', JSON.stringify({type: 'video', text: '看这个合规工具的视频', links: [videoUrl], resources: []}), null, 0, 0);
  db.prepare('INSERT INTO media (url, detail) VALUES (?, ?)').run(videoUrl, JSON.stringify({
    title: '合规体检工具实测', text: '这是完整视频转写文本：作者演示了合规体检工具如何检查隐私政策。',
    summary: '一句话结论：合规体检工具能节省独立开发者时间。S · 背景：演示三个场景。', method: '平台字幕',
  }));
  db.prepare('INSERT INTO digests (id, title, lesson, markdown) VALUES (?,?,?,?)').run(1, '合规体检痛点', '独立开发者怕隐私合规被下架', '## 素材证据\n独立开发者需要按次付费的合规检查。\n## 待验证问题\n是否愿意付定金');
  // Explicit single-image evidence with the exact current source reference.
  db.prepare('INSERT INTO digests (id,title,lesson,markdown,refs) VALUES (?,?,?,?,?)').run(2,'合成截图','业务核验','## 素材证据\n图1：截图中清楚显示合规工具实际核验流程和费用字段。',JSON.stringify(['om_img_1']));
  db.close();
  return {imgName, videoUrl};
}

before(async () => {
  tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'gpm-regression-test-'));
  pgDir = path.join(tmpRoot, 'pgdata');
  inboxDir = path.join(tmpRoot, 'inbox');
  fs.mkdirSync(inboxDir, {recursive: true});
  inboxDbPath = path.join(inboxDir, 'inbox.sqlite3');
  execFileSync(`${PG_BIN}/initdb`, ['-D', pgDir, '-U', 'postgres', '--auth=trust', '--no-locale', '-E', 'UTF8'], {stdio: 'pipe'});
  pgPort = await freePort();
  execFileSync(`${PG_BIN}/pg_ctl`, ['-D', pgDir, '-o', `-p ${pgPort} -k ${tmpRoot} -c listen_addresses=127.0.0.1`, '-l', path.join(tmpRoot, 'pg.log'), 'start', '-w'], {stdio: 'pipe', timeout: 60000});
  const admin = new Client({connectionString: `postgres://postgres@127.0.0.1:${pgPort}/postgres`});
  await admin.connect();
  dbName = 'gpm_test_' + crypto.randomBytes(6).toString('hex');
  assert.ok(dbName.startsWith('gpm_test_'));
  await admin.query(`CREATE DATABASE "${dbName}"`);
  await admin.end();
  testUrl = `postgres://postgres@127.0.0.1:${pgPort}/${dbName}`;
  pool = new Pool({connectionString: testUrl});
  await pool.query(`CREATE TABLE IF NOT EXISTS blobs (key text PRIMARY KEY, content text, encoding text, size integer, updated_at timestamptz NOT NULL DEFAULT now())`);
  await migrate(pool);
  makeInboxDb();

  const fakeHome = path.join(tmpRoot, 'home');
  confDir = path.join(fakeHome, '.repo-board');
  fs.mkdirSync(confDir, {recursive: true});
  const settingsJson = JSON.stringify({accessPass: settingsPass, gateUser: 'board', clientId: 'Iv1.test'});
  fs.writeFileSync(path.join(confDir, 'settings.json'), settingsJson);
  await pool.query(`INSERT INTO blobs (key, content, encoding, size, updated_at) VALUES ('settings.json', $1, 'base64', $2, now())`,
    [Buffer.from(settingsJson).toString('base64'), Buffer.byteLength(settingsJson)]);

  const port = await freePort();
  baseUrl = `http://127.0.0.1:${port}`;
  child = spawn(process.execPath, ['server.js'], {
    cwd: path.resolve(__dirname, '..'),
    env: {
      PATH: process.env.PATH, HOME: fakeHome, XDG_CONFIG_HOME: path.join(fakeHome, '.config'),
      NODE_USE_ENV_PROXY: '0', NO_COLOR: '1',
      REPO_BOARD_HOME: confDir, PORT: String(port), BIND_HOST: '127.0.0.1',
      DATABASE_URL: testUrl, GPM_PG_URL: testUrl, GPM_INBOX_DB: inboxDbPath, GPM_CORE_API_ENABLE: '1',
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  child.stdout.on('data', d => { logs += d.toString().slice(-6000); });
  child.stderr.on('data', d => { logs += d.toString().slice(-6000); });
  const deadline = Date.now() + 30000;
  for (;;) {
    try {
      const r = await rawReq('GET', '/api/auth/status', {headers: {'x-repo-board': '1'}});
      if (r.status === 200 || r.status === 401) break;
    } catch {}
    if (child.exitCode !== null) throw new Error('server.js 提前退出: ' + logs);
    if (Date.now() > deadline) throw new Error('等待 server.js 启动超时: ' + logs);
    await new Promise(r => setTimeout(r, 300));
  }
});

after(async () => {
  if (child && child.exitCode === null) {
    child.kill('SIGKILL');
    await new Promise(r => child.once('exit', r));
  }
  if (pool) await pool.end().catch(() => {});
  if (pgDir && fs.existsSync(pgDir)) {
    try { execFileSync(`${PG_BIN}/pg_ctl`, ['-D', pgDir, 'stop', '-m', 'fast', '-w'], {stdio: 'pipe', timeout: 30000}); } catch {}
  }
  if (tmpRoot && tmpRoot.startsWith(path.join(os.tmpdir(), 'gpm-regression-test-'))) fs.rmSync(tmpRoot, {recursive: true, force: true});
});

test('隔离回归：站点登录/Token 生命周期与作用域/飞书同步去重/文字图片视频归档与双结果', async () => {
  // 站点登录门禁：未登录外部请求返回登录页或 JSON 拒绝
  const noLogin = await rawReq('GET', '/ideas', {external: true, headers: {'sec-fetch-mode': 'navigate', 'sec-fetch-dest': 'document'}});
  assert.equal(noLogin.status, 401);
  assert.match(noLogin.text, /登录工作台/);
  const wrong = await rawReq('POST', '/site-login', {external: true, headers: {host: new URL(baseUrl).host, origin: 'https://' + new URL(baseUrl).host, 'content-type': 'application/x-www-form-urlencoded'}, body: undefined});
  assert.ok([401, 403].includes(wrong.status));
  const form = new URLSearchParams({username: 'board', password: settingsPass}).toString();
  const login = await new Promise((resolve, reject) => {
    const req = http.request({host: '127.0.0.1', port: Number(new URL(baseUrl).port), method: 'POST', path: '/site-login',
      headers: {host: new URL(baseUrl).host, origin: 'https://' + new URL(baseUrl).host, 'content-type': 'application/x-www-form-urlencoded', 'x-forwarded-for': '203.0.113.9'}}, res => {res.resume(); res.on('end', () => resolve(res));});
    req.on('error', reject); req.end(form);
  });
  assert.equal(login.statusCode, 303);
  ownerCookie = String(login.headers['set-cookie'][0]).split(';')[0];
  // owner Cookie 缺 x-repo-board 被拒；带齐可读
  assert.equal((await rawReq('GET', '/api/v2/quests', {external: true, headers: {cookie: ownerCookie}})).status, 403);
  assert.equal((await ownerApi('/api/v2/quests')).status, 200);

  // Token 签发/作用域/显式组合/列表不泄露哈希
  const badScope = await ownerApi('/api/v2/tokens', {name: 'bad', scopes: ['unknown:scope']});
  assert.equal(badScope.status, 400);
  const mixed = await ownerApi('/api/v2/tokens', {name: 'mixed', scopes: ['radar:write', 'quest:write']});
  assert.equal(mixed.status, 200);
  assert.deepEqual([...mixed.json.token_record.scopes].sort(), ['quest:write', 'radar:write']);
  assert.equal((await tokenApi(mixed.json.token, '/api/v2/stats')).status, 403);
  const reader = (await ownerApi('/api/v2/tokens', {name: 'reader', scopes: ['inspiration:read'], expiresDays: 1})).json;
  const writer = (await ownerApi('/api/v2/tokens', {name: 'writer', scopes: ['inspiration:read', 'quest:read', 'quest:write'], expiresDays: 1})).json;
  const exec = (await ownerApi('/api/v2/tokens', {name: 'exec', scopes: ['quest:read', 'quest:execute'], expiresDays: 1})).json;
  const radar = (await ownerApi('/api/v2/tokens', {name: 'radar', scopes: ['radar:read', 'radar:write'], expiresDays: 1})).json;
  assert.ok(reader.token && writer.token && exec.token && radar.token);
  const list = await ownerApi('/api/v2/tokens');
  assert.ok(!JSON.stringify(list.json).includes('token_hash'));
  assert.equal((await tokenApi(reader.token, '/api/v2/modules')).status, 200);
  assert.equal((await tokenApi(reader.token, '/api/v2/quests')).status, 403);
  assert.equal((await tokenApi(reader.token, '/api/v2/triage', {module_id: 'x', action: 'dismiss'})).status, 403);
  assert.equal((await tokenApi(exec.token, '/api/v2/quests')).status, 200);
  assert.equal((await tokenApi(exec.token, '/api/v2/modules')).status, 200, 'quest:read 可读模块背景');
  assert.equal((await tokenApi(exec.token, '/api/v2/inspirations/unprocessed')).status, 403);
  assert.equal((await tokenApi(exec.token, '/api/v2/triage', {module_id: 'x', action: 'dismiss'})).status, 403);
  assert.equal((await tokenApi(radar.token, '/api/v2/modules')).status, 403);
  assert.equal((await tokenApi(radar.token, '/api/v2/stats')).status, 403);
  // 吊销后立即失效
  const revoked = await ownerApi('/api/v2/tokens/revoke', {id: reader.token_record.id});
  assert.equal(revoked.status, 200);
  assert.equal((await tokenApi(reader.token, '/api/v2/modules')).status, 401);
  // 过期后失效
  const expTok = (await ownerApi('/api/v2/tokens', {name: 'expiring', scopes: ['inspiration:read'], expiresDays: 1})).json;
  await pool.query(`UPDATE api_tokens SET expires_at=now() - interval '1 minute' WHERE id=$1`, [expTok.token_record.id]);
  assert.equal((await tokenApi(expTok.token, '/api/v2/modules')).status, 401);

  // 飞书最新消息同步：文字/图片/视频/摘要/蒸馏；连续两次同步幂等不重复
  const sync1 = await ownerApi('/api/v2/inspirations/sync', {});
  assert.equal(sync1.status, 200, sync1.text);
  assert.equal(sync1.json.synced, 5);
  const rows1 = (await pool.query(`SELECT external_key, kind, attachments, context, triage_status, module_id FROM inspirations ORDER BY external_key`)).rows;
  assert.equal(rows1.length, 5);
  const imgRow = rows1.find(r => r.external_key === 'om_img_1');
  assert.equal(imgRow.kind, 'image');
  assert.equal(imgRow.attachments.length, 1);
  const vidRow = rows1.find(r => r.external_key === 'om_video_1');
  assert.equal(vidRow.kind, 'video');
  assert.ok(Array.isArray(vidRow.context.videos) && vidRow.context.videos[0].title === '合规体检工具实测');
  assert.match(vidRow.context.videos[0].summary, /一句话结论/);
  const digRow = rows1.find(r => r.external_key === 'om_text_1');
  assert.equal(digRow.context.digest_title, '合规体检痛点');
  assert.match(digRow.context.digest_lesson, /隐私合规/);
  // 同步幂等 + 同 id 更新不新增 + 新增消息只加一条
  const sync2 = await ownerApi('/api/v2/inspirations/sync', {});
  assert.equal(sync2.status, 200);
  assert.equal(Number((await pool.query('SELECT count(*) FROM inspirations')).rows[0].count), 5);
  const {DatabaseSync} = require('node:sqlite');
  const db = new DatabaseSync(inboxDbPath);
  db.prepare('UPDATE queue SET payload=? WHERE id=?').run(JSON.stringify({type: 'text', text: '合规体检工具按次收费，面向独立开发者，支持导出报告与团队协作', links: [], resources: []}), 'om_text_2');
  db.prepare('INSERT INTO queue (id, created, version, payload, digest) VALUES (?,?,?,?,NULL)').run('om_text_4', Date.now() - 1000, 'v1', JSON.stringify({type: 'text', text: '独立开发者合规检查工具，按次收费并导出报告', links: [], resources: []}));
  db.close();
  const sync3 = await ownerApi('/api/v2/inspirations/sync', {});
  assert.equal(sync3.status, 200);
  assert.equal(Number((await pool.query('SELECT count(*) FROM inspirations')).rows[0].count), 6);
  const updated = (await pool.query(`SELECT detail FROM inspirations WHERE external_key='om_text_2'`)).rows[0];
  assert.match(updated.detail, /团队协作/);
  // 模块详情回读图片/视频摘要/蒸馏上下文（视频标题+摘要）
  const mods = (await tokenApi(writer.token, '/api/v2/modules?status=unprocessed&limit=100')).json.items;
  assert.ok(mods.length >= 2);
  const complianceMod = mods.find(m => m.title.includes('合规') || m.keywords?.some(k => k.includes('合规')));
  assert.ok(complianceMod, JSON.stringify(mods.map(m => [m.title, m.keywords])));
  const detail = (await tokenApi(writer.token, '/api/v2/modules/' + complianceMod.id)).json;
  const memberKinds = detail.members.map(m => m.kind);
  assert.ok(memberKinds.includes('text') && memberKinds.includes('image') && memberKinds.includes('video'));
  const vidMember = detail.members.find(m => m.kind === 'video');
  assert.ok(vidMember.video_summaries?.length && vidMember.video_summaries[0].title === '合规体检工具实测');
  assert.match(vidMember.video_summaries[0].summary, /一句话结论/);
  assert.ok(detail.members.some(m => m.digest_title === '合规体检痛点'));
  // 图片代理门禁
  const imgName = imgRow.attachments[0];
  assert.equal((await rawReq('GET', '/inbox-attachment/' + imgName, {external: true, headers: {'x-repo-board': '1'}})).status, 403);
  const imgRes = await rawReq('GET', '/inbox-attachment/' + imgName, {external: true, headers: {cookie: ownerCookie}});
  assert.equal(imgRes.status, 200);
  assert.equal(imgRes.headers['content-type'], 'image/jpeg');
  // 视频归档双结果（转写文本 + 总结）直接回读
  const {createHistory} = require('../video-history');
  const hist = createHistory(path.join(tmpRoot, 'video-archive'));
  hist.save('tester', {item: {id: 'BV1Regress01', title: '合规体检工具实测', url: 'https://www.bilibili.com/video/BV1Regress01'}, method: '平台字幕', text: '完整转写文本', summary: '总结摘要', saved: 'https://github.com/example/archive/blob/main/a.md', updated: Date.now()});
  const record = hist.get('tester', 'BV1Regress01');
  assert.equal(record.text, '完整转写文本');
  assert.equal(record.summary, '总结摘要');
  assert.equal(hist.index('tester').get('BV1Regress01').hasText, true);
  assert.equal(hist.index('tester').get('BV1Regress01').hasSummary, true);
  // 保留给后续测试
  globalThis.__reg = {writer: writer.token, exec: exec.token, radar: radar.token, complianceModId: complianceMod.id, detail};
});

test('隔离回归：模块分类/人工归档/任务草稿审批领取执行验收/失败重试/三种计数口径', async () => {
  const {writer, exec, complianceModId, detail} = globalThis.__reg;
  const before = (await ownerApi('/api/v2/stats')).json;
  assert.equal(before.quests.total, 0);
  assert.equal(before.raw.total, 6);
  assert.equal(before.raw.grouped + before.raw.unprocessed, before.raw.total);
  assert.equal(before.modules.total, before.modules.unprocessed + before.modules.processed + before.modules.archived + before.modules.dismissed);

  // 分类：手动改分类 + 自动分类不改雷达（雷达后续测）；分类权限
  const setCls = await tokenApi(writer, '/api/v2/modules/classify', {action: 'set', module_id: complianceModId, direction: '做产品', category: '合规工具'});
  // 分类必须命中 taxonomy；不存在的分类被拒，改用合法分类
  if (setCls.status === 400) {
    const tax = (await ownerApi('/api/v2/taxonomy')).json;
    const dir = '做产品';
    const cat = tax.categories[dir][0];
    const okCls = await tokenApi(writer, '/api/v2/modules/classify', {action: 'set', module_id: complianceModId, direction: dir, category: cat});
    assert.equal(okCls.status, 200, okCls.text);
  } else {
    assert.equal(setCls.status, 200);
  }
  // 模块人工归档 -> 恢复 -> 不考虑（联动 dismissed） -> 恢复（联动 unprocessed），collected 成员不被重置
  const stArch = await ownerApi('/api/v2/modules/status', {module_id: complianceModId, status: 'archived'});
  assert.equal(stArch.status, 200);
  const stBack = await ownerApi('/api/v2/modules/status', {module_id: complianceModId, status: 'unprocessed'});
  assert.equal(stBack.status, 200);
  const stDismiss = await ownerApi('/api/v2/modules/status', {module_id: complianceModId, status: 'dismissed', reason: '回归测试'});
  assert.equal(stDismiss.status, 200);
  assert.ok(stDismiss.json.members_dismissed > 0);
  const stRestore = await ownerApi('/api/v2/modules/status', {module_id: complianceModId, status: 'unprocessed'});
  assert.equal(stRestore.status, 200);
  assert.ok(stRestore.json.members_restored > 0);

  // 任务草稿：按模块建主线+支线（带前置），重复提交幂等不重复建
  const draftBody = {
    module_id: complianceModId, action: 'create_quests', idempotency_key: 'regression-triage-1',
    quests: [
      {ref: 'main1', inspiration_ids: detail.members.map(m => m.id), quest_type: 'main', title: '主线：验证合规体检付费意愿', project: 'compliance-check', instruction: '访谈5位独立开发者并收集定金证据', deliverable_type: 'report', deliverable_desc: '访谈与定金记录', acceptance: '至少3份定金或明确拒绝记录', priority: 1},
      {ref: 'side1', inspiration_ids: detail.members.map(m => m.id), quest_type: 'side', title: '支线：整理竞品定价', project: 'compliance-check', instruction: '整理3家竞品定价与功能', deliverable_type: 'report', deliverable_desc: '竞品对比表', acceptance: '包含3家可访问来源', prereq_refs: ['main1'], priority: 2},
    ],
  };
  const triage1 = await tokenApi(writer, '/api/v2/triage', draftBody);
  assert.equal(triage1.status, 200, triage1.text);
  assert.equal(triage1.json.results[0].quests.length, 2);
  assert.ok(triage1.json.results[0].quests.every(q => q.status === 'pending_approval'));
  const questIds = triage1.json.results[0].quests.map(q => q.id);
  const replay = await tokenApi(writer, '/api/v2/triage', draftBody);
  assert.equal(replay.status, 200);
  assert.deepEqual(replay.json.results[0].quests.map(q => q.id).sort(), [...questIds].sort());
  assert.equal(Number((await pool.query('SELECT count(*) FROM quests')).rows[0].count), 2);
  // 成员进入 draft_pending，模块 processed
  assert.equal((await pool.query(`SELECT status FROM idea_modules WHERE id=$1`, [complianceModId])).rows[0].status, 'processed');
  const membersAfter = (await pool.query(`SELECT triage_status FROM inspirations WHERE module_id=$1`, [complianceModId])).rows;
  assert.ok(membersAfter.every(r => r.triage_status === 'draft_pending'));
  // Agent 不能审批
  assert.equal((await tokenApi(writer, '/api/v2/quests/approve', {ids: questIds, decision: 'approve'})).status, 403);
  // Owner 审批
  const approved = await ownerApi('/api/v2/quests/approve', {ids: questIds, decision: 'approve'});
  assert.equal(approved.status, 200);
  assert.ok(approved.json.quests.every(q => q.status === 'available'));
  // 并发领取主线：只有一个成功
  const mainId = triage1.json.results[0].quests.find(q => q.quest_type === 'main').id;
  const sideId = triage1.json.results[0].quests.find(q => q.quest_type === 'side').id;
  const [c1, c2] = await Promise.all([
    tokenApi(exec, '/api/v2/quests/claim', {quest_id: mainId, lease_seconds: 3600}),
    tokenApi(exec, '/api/v2/quests/claim', {quest_id: mainId, lease_seconds: 3600}),
  ]);
  const claims = [c1, c2];
  assert.equal(claims.filter(x => x.status === 200).length, 1);
  assert.equal(claims.filter(x => x.status === 409).length, 1);
  const mainClaim = claims.find(x => x.status === 200).json;
  assert.ok(mainClaim.claim_token);
  // 前置未完成不能领支线
  assert.equal((await tokenApi(exec, '/api/v2/quests/claim', {quest_id: sideId})).status, 409);
  // 进度续租：错 token 403，对 token 200
  assert.equal((await tokenApi(exec, '/api/v2/quests/progress', {quest_id: mainId, claim_token: 'wrong', note: 'x'})).status, 403);
  assert.equal((await tokenApi(exec, '/api/v2/quests/progress', {quest_id: mainId, claim_token: mainClaim.claim_token, note: '已访谈 2 位'})).status, 200);
  // 提交主线 -> submitted（需人工验收）
  const mainSubmit = await tokenApi(exec, '/api/v2/quests/submit', {quest_id: mainId, claim_token: mainClaim.claim_token, result_summary: '完成访谈并收到 3 份定金', result_urls: ['https://example.com/report']});
  assert.equal(mainSubmit.status, 200);
  assert.equal(mainSubmit.json.status, 'submitted');
  // Owner 验收驳回 -> 回 available，旧 claim_token 失效，可重新领取
  const rejected = await ownerApi('/api/v2/quests/review', {ids: [mainId], decision: 'reject', note: '补充证据'});
  assert.equal(rejected.status, 200);
  assert.equal(rejected.json.quests[0].status, 'available');
  const reclaim1 = await tokenApi(exec, '/api/v2/quests/claim', {quest_id: mainId});
  assert.equal(reclaim1.status, 200);
  const mainSubmit2 = await tokenApi(exec, '/api/v2/quests/submit', {quest_id: mainId, claim_token: reclaim1.json.claim_token, result_summary: '补充证据后提交'});
  assert.equal(mainSubmit2.status, 200);
  assert.equal(mainSubmit2.json.status, 'submitted');
  const reviewed = await ownerApi('/api/v2/quests/review', {ids: [mainId], decision: 'approve', note: '通过'});
  assert.equal(reviewed.status, 200);
  assert.equal(reviewed.json.quests[0].status, 'completed');
  // 主线完成解锁支线：领取/提交（side 提交即 completed）
  const sideClaim = await tokenApi(exec, '/api/v2/quests/claim', {quest_id: sideId});
  assert.equal(sideClaim.status, 200, sideClaim.text);
  const sideSubmit = await tokenApi(exec, '/api/v2/quests/submit', {quest_id: sideId, claim_token: sideClaim.json.claim_token, result_summary: '竞品对比表完成'});
  assert.equal(sideSubmit.status, 200);
  assert.equal(sideSubmit.json.status, 'completed');
  // 所有任务完成后成员 landed，计数口径正确
  const landedMembers = (await pool.query(`SELECT triage_status FROM inspirations WHERE module_id=$1`, [complianceModId])).rows;
  assert.ok(landedMembers.every(r => r.triage_status === 'landed'), JSON.stringify(landedMembers));
  const after = (await ownerApi('/api/v2/stats')).json;
  assert.equal(after.quests.completed, 2);
  assert.equal(after.quests.total, 2);
  assert.equal(after.raw.total, 6);
  assert.equal(after.raw.landed >= 4, true);
  assert.equal(after.modules.total >= 2, true);

  // 失败重试：第二个模块建支线任务 -> 领取 -> 租约过期回收 -> 旧 token 拒绝 -> 重新领取完成
  const mods = (await ownerApi('/api/v2/modules?limit=100')).json.items;
  const other = mods.find(m => m.id !== complianceModId && m.member_count >= 1);
  assert.ok(other);
  const otherMembers = (await ownerApi('/api/v2/modules/' + other.id)).json.members;
  const t2 = await tokenApi(writer, '/api/v2/triage', {module_id: other.id, action: 'create_quests', idempotency_key: 'regression-triage-2', quests: [{ref: 's1', inspiration_ids: otherMembers.map(m => m.id), quest_type: 'side', title: '支线：失败重试任务', project: 'compliance-check', instruction: '验证失败重试', deliverable_type: 'report', deliverable_desc: '记录', acceptance: '可复核'}]});
  assert.equal(t2.status, 200, t2.text);
  const q2 = t2.json.results[0].quests[0].id;
  await ownerApi('/api/v2/quests/approve', {ids: [q2], decision: 'approve'});
  const cl = await tokenApi(exec, '/api/v2/quests/claim', {quest_id: q2});
  assert.equal(cl.status, 200);
  await pool.query(`UPDATE quests SET lease_expires_at=now() - interval '1 minute' WHERE id=$1`, [q2]);
  assert.equal((await tokenApi(exec, '/api/v2/quests/submit', {quest_id: q2, claim_token: cl.json.claim_token, result_summary: '过期提交'})).status, 409);
  const service = createService(pool);
  const reaped = await service.reapExpiredLeases();
  assert.ok(reaped.reclaimed >= 1);
  const cl2 = await tokenApi(exec, '/api/v2/quests/claim', {quest_id: q2});
  assert.equal(cl2.status, 200, cl2.text);
  const sub2 = await tokenApi(exec, '/api/v2/quests/submit', {quest_id: q2, claim_token: cl2.json.claim_token, result_summary: '重试后完成'});
  assert.equal(sub2.status, 200);
  assert.equal(sub2.json.status, 'completed');
  // 任务列表无重复消费：重放建草稿不新增 quests
  const totalQuests = Number((await pool.query('SELECT count(*) FROM quests')).rows[0].count);
  assert.equal(totalQuests, 3);
  globalThis.__reg.otherModuleId = other.id;
});

test('隔离回归：雷达入箱并发幂等/冲突/越权/伪造/人工审核保留/人工确认后仅待审批草稿', async () => {
  const {writer, exec, radar, complianceModId} = globalThis.__reg;
  // 混合 scope 已被拒；旧 read/write token 不能调用雷达接口
  assert.equal((await tokenApi(writer, '/api/v2/radar/plan?topic=x')).status, 403);
  assert.equal((await tokenApi(writer, '/api/v2/radar/inbox', {})).status, 403);
  assert.equal((await tokenApi(radar, '/api/v2/radar/inbox/missing')).status, 404);
  // plan 包含扩展来源与机会要素
  const plan = await tokenApi(radar, '/api/v2/radar/plan?topic=' + encodeURIComponent('宠物SaaS'));
  assert.equal(plan.status, 200);
  assert.ok(plan.json.queries.some(q => q.includes('producthunt.com')));
  assert.ok(plan.json.prompt.includes('TrustMRR'));
  assert.ok(plan.json.prompt.includes('2–3人工作室'));
  assert.ok(plan.json.prompt.includes('48小时试单'));

  // 伪造 eligible / explain / 非 pilot 拒绝
  const forged = radarFixture('synthetic-forged-1', 'https://www.douyin.com/video/111', 'https://item.taobao.com/item.htm?id=11111', '11111', 'forged:1');
  forged.case.market.eligible = true;
  forged.case.market.checks = {recent_on_sale: true, comparable_sales: true, high_sales: true, stable_sales: true, low_ai_risk: true};
  forged.case.market.sales_windows = [];
  forged.case.claims = [];
  assert.equal((await tokenApi(radar, '/api/v2/radar/inbox', forged)).status, 400);
  const explain = radarFixture('synthetic-explain-1', 'https://www.douyin.com/video/222', 'https://item.taobao.com/item.htm?id=22222', '22222', 'explain:1');
  explain.case.use = 'explain';
  assert.equal((await tokenApi(radar, '/api/v2/radar/inbox', explain)).status, 400);

  // 合格 pilot：并发同请求幂等 -> 仅一条 inserted，其余 duplicate_no_overwrite
  const ok = radarFixture('synthetic-pilot-1', 'https://www.douyin.com/video/333', 'https://item.taobao.com/item.htm?id=33333', '33333', 'pilot:1');
  const concurrent = await Promise.all([
    tokenApi(radar, '/api/v2/radar/inbox', ok),
    tokenApi(radar, '/api/v2/radar/inbox', ok),
    tokenApi(radar, '/api/v2/radar/inbox', ok),
  ]);
  const statuses = concurrent.map(r => r.json.submission_status).sort();
  assert.equal(concurrent.filter(r => r.status === 200).length, 3, JSON.stringify(concurrent.map(r => [r.status, r.json])));
  assert.equal(statuses.filter(s => s === 'inserted').length, 1);
  assert.equal(statuses.filter(s => s === 'duplicate_no_overwrite').length, 2);
  const inserted = concurrent.find(r => r.json.submission_status === 'inserted').json;
  assert.equal(inserted.status, 'unprocessed');
  assert.equal(inserted.is_project, false);
  assert.equal(Number((await pool.query('SELECT count(*) FROM radar_inbox')).rows[0].count), 1);
  assert.equal(Number((await pool.query('SELECT count(*) FROM quests')).rows[0].count), 3);
  const moduleId = inserted.module_id;
  const radarMod = (await pool.query(`SELECT id,radar_case_id,status,is_project FROM idea_modules WHERE id=$1`, [moduleId])).rows[0];
  assert.equal(radarMod.radar_case_id, ok.case.id);
  assert.equal(radarMod.status, 'unprocessed');
  assert.equal(radarMod.is_project, false);

  // 旧 scope 旁路：读列表/详情/成员/研究案例/分类/合并/移动/拆出均不可见或拒绝
  assert.equal((await tokenApi(writer, '/api/v2/modules/' + moduleId)).status, 404);
  assert.equal((await tokenApi(writer, '/api/v2/modules?source=radar')).json.items.length, 0);
  const oldModules = (await tokenApi(writer, '/api/v2/modules?limit=100')).json.items;
  assert.ok(!oldModules.some(m => m.id === moduleId));
  const memberId = (await ownerApi('/api/v2/modules/' + moduleId)).json.members[0].id;
  assert.equal((await tokenApi(writer, '/api/v2/inspirations/' + memberId)).status, 404);
  assert.equal((await tokenApi(writer, '/api/v2/inspirations/unprocessed?module_id=' + moduleId)).json.items.length, 0);
  assert.equal((await tokenApi(writer, '/api/v2/research/cases')).json.items.length, 0);
  assert.equal((await tokenApi(writer, '/api/v2/research/cases/' + ok.case.id + '/observations')).status, 404);
  const tax = (await ownerApi('/api/v2/taxonomy')).json;
  assert.equal((await tokenApi(writer, '/api/v2/modules/classify', {action: 'set', module_id: moduleId, direction: '做产品', category: tax.categories['做产品'][0]})).status, 403);
  assert.equal((await tokenApi(writer, '/api/v2/modules/group', {action: 'merge', module_ids: [moduleId, complianceModId]})).status, 409);
  assert.equal((await tokenApi(writer, '/api/v2/modules/group', {action: 'move', inspiration_ids: [memberId], target_module_id: complianceModId})).status, 409);
  assert.equal((await tokenApi(writer, '/api/v2/modules/group', {action: 'split', module_id: moduleId, inspiration_ids: [memberId]})).status, 409);
  assert.equal((await tokenApi(writer, '/api/v2/triage', {module_id: moduleId, action: 'create_quests', quests: [{ref: 'x', quest_type: 'side', title: 'x', project: 'x', instruction: 'x', deliverable_type: 'report', deliverable_desc: 'x', acceptance: 'x'}]})).status, 403);
  assert.equal((await tokenApi(writer, '/api/v2/triage', {module_id: moduleId, action: 'dismiss'})).status, 403);
  assert.equal((await ownerApi('/api/v2/modules/group', {action: 'project_kind', module_id: moduleId, is_project: true})).status, 200);

  // 不同雷达 Token 越权：回查 404；重复提交 409；无回读权限不泄漏
  const radar2 = (await ownerApi('/api/v2/tokens', {name: 'radar2', scopes: ['radar:read', 'radar:write']})).json.token;
  assert.equal((await tokenApi(radar2, '/api/v2/radar/inbox/' + ok.case.id)).status, 404);
  assert.equal((await tokenApi(radar2, '/api/v2/radar/inbox', ok)).status, 409);
  assert.equal((await tokenApi(radar, '/api/v2/radar/inbox/' + ok.case.id)).json.payload.case.sources[0].url, ok.case.sources[0].url);
  assert.equal((await ownerApi('/api/v2/radar/inbox/' + ok.case.id)).status, 200);

  // 原帖 URL 冲突 / 同卖家同SKU冲突
  const urlConflict = radarFixture('synthetic-url-conflict', ok.case.sources[0].url, 'https://item.taobao.com/item.htm?id=44444', '44444', 'url-conflict:1');
  assert.equal((await tokenApi(radar, '/api/v2/radar/inbox', urlConflict)).status, 409);
  const skuConflict = radarFixture('synthetic-sku-conflict', 'https://www.douyin.com/video/555', ok.case.sources[1].url, '33333', 'sku-conflict:1');
  assert.equal((await tokenApi(radar, '/api/v2/radar/inbox', skuConflict)).status, 409);
  // 请求键冲突
  const keyConflict = radarFixture('synthetic-key-conflict', 'https://www.douyin.com/video/666', 'https://item.taobao.com/item.htm?id=66666', '66666', 'pilot:1');
  assert.equal((await tokenApi(radar, '/api/v2/radar/inbox', keyConflict)).status, 409);

  // 人工复核保留：Owner 标不考虑后重复提交仍返回 dismissed，不覆盖
  const dismissed = await ownerApi('/api/v2/modules/status', {module_id: moduleId, status: 'dismissed', reason: '人工不考虑'});
  assert.equal(dismissed.status, 200);
  const replay = await tokenApi(radar, '/api/v2/radar/inbox', {case_id: ok.case.id, idempotency_key: 'pilot:retry-2'});
  assert.equal(replay.status, 200);
  assert.equal(replay.json.submission_status, 'duplicate_no_overwrite');
  assert.equal(replay.json.status, 'dismissed');
  // 普通 AI 聚类/强制重聚类不碰雷达模块
  const beforeRadar = (await pool.query(`SELECT id,status,radar_case_id,clustered_by,updated_at FROM idea_modules WHERE id=$1`, [moduleId])).rows[0];
  const recluster = await ownerApi('/api/v2/modules/recluster', {include_manual: true, include_processed: true});
  assert.equal(recluster.status, 200, recluster.text);
  const afterRadar = (await pool.query(`SELECT id,status,radar_case_id,clustered_by FROM idea_modules WHERE id=$1`, [moduleId])).rows[0];
  assert.deepEqual(afterRadar, {id: beforeRadar.id, status: beforeRadar.status, radar_case_id: beforeRadar.radar_case_id, clustered_by: beforeRadar.clustered_by});
  // 第二个合格候选走完整 Owner 确认 -> 已处理 -> 普通 Agent 拆草稿（仍待审批、不自动执行）
  const ok2 = radarFixture('synthetic-pilot-2', 'https://www.douyin.com/video/777', 'https://item.taobao.com/item.htm?id=77777', '77777', 'pilot:2');
  const sub2 = await tokenApi(radar, '/api/v2/radar/inbox', ok2);
  assert.equal(sub2.status, 200, sub2.text);
  const mid2 = sub2.json.module_id;
  assert.equal((await ownerApi('/api/v2/modules/group', {action: 'project_kind', module_id: mid2, is_project: true})).status, 200);
  assert.equal((await ownerApi('/api/v2/modules/status', {module_id: mid2, status: 'processed'})).status, 200);
  // 未处理前普通 Token 不可读；处理后可见
  assert.equal((await tokenApi(writer, '/api/v2/modules/' + mid2)).status, 200);
  const draft = await tokenApi(writer, '/api/v2/triage', {module_id: mid2, action: 'create_quests', idempotency_key: 'radar-draft-1', quests: [{ref: 'q1', quest_type: 'side', title: '雷达拆解草稿', project: 'synthetic-pilot-2', instruction: '按人工确认结论起草执行', deliverable_type: 'report', deliverable_desc: '验证报告', acceptance: '人工复核'}]});
  assert.equal(draft.status, 200, draft.text);
  assert.equal(draft.json.results[0].quests[0].status, 'pending_approval');
  const questsBefore = Number((await pool.query('SELECT count(*) FROM quests')).rows[0].count);
  assert.equal(questsBefore, 4);
  // 雷达 Token 仍不能审批/领取/执行
  const qid = draft.json.results[0].quests[0].id;
  assert.equal((await tokenApi(radar, '/api/v2/quests/approve', {ids: [qid], decision: 'approve'})).status, 403);
  assert.equal((await tokenApi(radar, '/api/v2/quests/claim', {quest_id: qid})).status, 403);
  // 统计口径：raw 仍是日常消息，modules 含雷达整体，radar 单列
  const stats = (await ownerApi('/api/v2/stats')).json;
  assert.equal(stats.raw.total, 6);
  assert.equal(stats.radar.total, 2);
  assert.equal(stats.modules.total, stats.modules.unprocessed + stats.modules.processed + stats.modules.archived + stats.modules.dismissed);
  assert.ok(stats.modules.total >= 2);
  assert.equal(stats.quests.pending_approval, 1);
  const tokenStats = (await tokenApi(writer, '/api/v2/stats')).json;
  assert.equal(tokenStats.raw.total, 6);
  assert.equal(tokenStats.radar, undefined);
});
