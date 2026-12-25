'use strict';
// Synthetic stage artifacts only; no live source, credential, model or production DB.
const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const {prepareCandidate, collectStageArtifacts} = require('../core-api/radar-pipeline');

function fixture() {
  const ago = n => new Date(Date.now() - n * 86400000).toISOString().slice(0, 10);
  const c = {
    id: 'synthetic-pipeline', title: '合成流水线候选，不是真实商品', topic: '服务', use: 'pilot',
    reason: '合成证据；普通/失败样本与成本获客说明见阶段产物', next_check: '48小时内验证三单订金',
    sources: [
      {id: 'origin', label: '合成线索', url: 'https://www.douyin.com/video/123', role: 'origin', access: 'readable', observed_at: ago(0)},
      {id: 'shop', label: '合成产品页', url: 'https://item.taobao.com/item.htm?id=12345', role: 'corroboration', access: 'readable', observed_at: ago(0)},
      {id: 'bench', label: '合成基准', url: 'https://market.example.com/bench', role: 'context', access: 'readable', observed_at: ago(0)},
      {id: 'risk', label: '合成趋势/成本资料', url: 'https://market.example.com/risk', role: 'context', access: 'readable', observed_at: ago(0)},
    ], claims: [],
  };
  const scope = {seller: '合成商户', listing_key: '12345', variant: '标准款'};
  c.market = {
    listing_status: 'on_sale', listing_source_id: 'shop', listing_note: '合成在售',
    listing_proof: {...scope, excerpt: '合成商户 12345 标准款 在售', locator: '商品12345'},
    min_units_per_window: 90, benchmark_source_id: 'bench', benchmark_note: '合成类目基准',
    benchmark_excerpt: '类目每周基准 90 件', benchmark_locator: '合成榜单',
    sales_windows: [], ai_risk: 'low', ai_rationale: '合成实体履约', ai_source_ids: ['risk'],
    ai_excerpt: '合成实体履约', ai_locator: '合成报告',
  };
  for (const [start, end, value] of [[ago(16), ago(10), 110], [ago(9), ago(3), 100]]) {
    const period = start + '/' + end;
    c.market.sales_windows.push({claim_index: c.claims.length, start, end});
    c.claims.push({subject: '同款', metric: 'sales_units', value, currency: null, comparator: 'eq', period, source_level: 'platform', verified: 'verified', source_id: 'shop', note: '合成期间', evidence: {...scope, excerpt: '合成商户 12345 标准款 ' + period + ' 销量 ' + value, locator: '销量 ' + period}});
  }
  const e = (claim, source_ids) => ({claim, source_ids, locator: '合成出处位置'});
  const b = {
    audience: e('模拟付费受众', ['shop']), saturation: e('模拟品类饱和度', ['bench']), pain: e('模拟痛点', ['origin']),
    competition: e('模拟竞品和普通/失败对照', ['bench']), trend: e('模拟趋势与AI替代风险', ['risk']),
    cost: {team_size: 2, budget_cny: 50, plan: '合成低成本计划：1–2人获客、交付与能力边界', evidence: e('合成成本依据', ['risk'])},
    validation: {hours: 48, action: '合成同类访谈', pass: '三单订金', fail: '零付费则停止'},
  };
  return {case: c, blue_ocean: b, idempotency_key: 'synthetic-pipeline:1'};
}

function makeStages(root, f) {
  const gs = path.join(root, 'general-scan');
  const pr = path.join(root, 'pain-radar');
  const cf = path.join(root, 'competitor-flow');
  fs.mkdirSync(path.join(gs, 'report'), {recursive: true});
  fs.mkdirSync(path.join(gs, 'scan-projects', 'demo', 'data'), {recursive: true});
  fs.writeFileSync(path.join(gs, 'report', 'cross-category.md'), '# 泛扫描\n\n机会分与付费信号合成报告\n');
  fs.writeFileSync(path.join(gs, 'report', 'type-matrix.json'), JSON.stringify({demo: {feature_defect: 3}}));
  fs.writeFileSync(path.join(gs, 'scan-projects', 'demo', 'data', 'painpoint_matches.json'), JSON.stringify([
    {source_url: f.case.sources[0].url, text: '合成原帖吐槽'},
    {source_url: f.case.sources[1].url, text: '合成在售商品线索'},
  ]));
  fs.mkdirSync(path.join(pr, 'data', 'raw'), {recursive: true});
  fs.writeFileSync(path.join(pr, 'project.json'), JSON.stringify({name: 'demo', title: '合成赛道'}));
  fs.writeFileSync(path.join(pr, 'report.md'), '# 痛点报告\n\n付费需求待人工核读 ' + f.case.sources[2].url + '\n');
  fs.writeFileSync(path.join(pr, 'data', 'painpoint_matches.json'), JSON.stringify([
    {source_url: f.case.sources[0].url, text: '合成痛点证据'},
    {source_url: f.case.sources[2].url, text: '合成类目基准线索'},
  ]));
  fs.mkdirSync(cf, {recursive: true});
  fs.writeFileSync(path.join(cf, 'timeline.md'), '# 竞品时间线\n\n| 时间 | 事件 | 来源 | 置信度 |\n| --- | --- | --- | --- |\n| 2026-12-01 | 竞品定价与获客成本 | ' + f.case.sources[1].url + ' | 确认 |\n| 2026-12-02 | 失败样本与AI替代风险 | ' + f.case.sources[3].url + ' | 确认 |\n');
  fs.writeFileSync(path.join(cf, 'revenue-analysis.md'), '# 收入与成本\n\n获客与交付成本说明\n');
  return {gs, pr, cf};
}

test('流水线桥接：三阶段产物齐全、来源可追溯、写入可读产物', t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'gpm-radar-pipeline-'));
  t.after(() => fs.rmSync(root, {recursive: true, force: true}));
  const f = fixture();
  const dirs = makeStages(root, f);
  const out = path.join(root, 'out');
  const r = prepareCandidate({topic: '合成赛道', generalScanDir: dirs.gs, painRadarProjectDir: dirs.pr, competitorFlowCaseDir: dirs.cf, ...f, outDir: out});
  assert.equal(r.candidate.id, f.case.id);
  assert.equal(r.candidate.market.eligible, true);
  assert.deepEqual(Object.keys(r.manifest.stages).sort(), ['competitor_flow', 'general_scan', 'pain_radar']);
  assert.ok(r.manifest.evidence_url_count >= 4);
  for (const file of Object.values(r.files)) assert.ok(fs.existsSync(file), file);
  assert.match(fs.readFileSync(r.files.summary, 'utf8'), /general_scan/);
  assert.match(fs.readFileSync(r.files.summary, 'utf8'), /competitor_flow/);
  const submission = JSON.parse(fs.readFileSync(r.files.submission, 'utf8'));
  assert.equal(submission.idempotency_key, f.idempotency_key);
});

test('流水线桥接：缺阶段产物、伪造来源、来源纪律不合格均拒绝', t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'gpm-radar-pipeline-bad-'));
  t.after(() => fs.rmSync(root, {recursive: true, force: true}));
  const f = fixture();
  const dirs = makeStages(root, f);
  // Missing competitor artifact
  const emptyCf = path.join(root, 'empty-cf');
  fs.mkdirSync(emptyCf);
  assert.throws(() => prepareCandidate({topic: 'x', generalScanDir: dirs.gs, painRadarProjectDir: dirs.pr, competitorFlowCaseDir: emptyCf, ...f}), /timeline/);
  // Source URL not present in any stage artifact
  const fake = fixture();
  fake.case.sources[0].url = 'https://www.douyin.com/video/999';
  assert.throws(() => prepareCandidate({topic: 'x', generalScanDir: dirs.gs, painRadarProjectDir: dirs.pr, competitorFlowCaseDir: dirs.cf, ...fake}), /未出现在任一阶段原始产物/);
  // Timeline missing 来源 value must fail validation
  const badCf = path.join(root, 'bad-cf');
  fs.mkdirSync(badCf);
  fs.writeFileSync(path.join(badCf, 'timeline.md'), '# 时间线\n\n| 时间 | 事件 | 来源 | 置信度 |\n| --- | --- | --- | --- |\n| 2026-12-01 | 无来源事实 | | 确认 |\n');
  assert.throws(() => collectStageArtifacts({generalScanDir: dirs.gs, painRadarProjectDir: dirs.pr, competitorFlowCaseDir: badCf}), /缺少来源/);
});

test('流水线桥接：隔离 PGlite HTTP 提交产生一候选一模块零任务', {skip: !process.env.GPM_RADAR_TEST_PGLITE}, async t => {
  const {PGlite} = require(process.env.GPM_RADAR_TEST_PGLITE);
  const {createCoreApi} = require('../core-api/http');
  const db = new PGlite();
  const query = async (s, p) => {
    if (!p && s.includes('CREATE TABLE IF NOT EXISTS api_tokens')) { await db.exec(s); return {rows: [], rowCount: 0}; }
    const r = await db.query(s, p); return {...r, rowCount: r.affectedRows ?? r.rows.length};
  };
  const pool = {query, connect: async () => ({query, release() {}})};
  const core = createCoreApi({pool, enableTimers: false, inboxDbPath: '/tmp/nonexistent-synthetic-pipeline.sqlite', logger: {warn: console.error}});
  await core.ensureReady();
  const server = http.createServer((req, res) => core.handle(req, res, new URL(req.url, 'http://localhost'), {ownerSession: req.headers['x-test-owner'] === '1'}));
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  t.after(async () => { await new Promise(r => server.close(r)); await db.close(); });
  const base = 'http://127.0.0.1:' + server.address().port;
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'gpm-radar-pipeline-pg-'));
  t.after(() => fs.rmSync(root, {recursive: true, force: true}));
  const f = fixture();
  const dirs = makeStages(root, f);
  const out = path.join(root, 'out');
  const prepared = prepareCandidate({topic: '合成赛道', generalScanDir: dirs.gs, painRadarProjectDir: dirs.pr, competitorFlowCaseDir: dirs.cf, ...f, outDir: out});
  const tokenRes = await fetch(base + '/api/v2/tokens', {method: 'POST', headers: {'x-test-owner': '1', 'x-repo-board': '1', 'content-type': 'application/json'}, body: JSON.stringify({name: 'synthetic-radar', scopes: ['radar:read', 'radar:write']})});
  const token = (await tokenRes.json()).token;
  const sub = JSON.parse(fs.readFileSync(prepared.files.submission, 'utf8'));
  const res = await fetch(base + '/api/v2/radar/inbox', {method: 'POST', headers: {authorization: 'Bearer ' + token, 'content-type': 'application/json'}, body: JSON.stringify({case: sub.candidate, blue_ocean: sub.blue_ocean, idempotency_key: sub.idempotency_key})});
  const json = await res.json();
  assert.equal(res.status, 200, JSON.stringify(json));
  assert.equal(json.submission_status, 'inserted');
  assert.equal(json.status, 'unprocessed');
  assert.equal(json.is_project, false);
  assert.equal(Number((await query('SELECT count(*) FROM quests')).rows[0].count), 0);
  const detail = await (await fetch(base + '/api/v2/modules/' + json.module_id, {headers: {'x-test-owner': '1', 'x-repo-board': '1'}})).json();
  assert.equal(detail.module.radar_case_id, f.case.id);
  assert.equal(detail.radar_gate.eligible, true);
  assert.equal(detail.quests.length, 0);
});

test('流水线桥接：待验证 explain 保留明确缺口；无缺口、L3和pass仍拒绝',t=>{
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'gpm-radar-observation-pipeline-'));
  t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
  const f=fixture(), dirs=makeStages(root,f);
  f.case.use='explain';f.case.market.ai_risk='unknown';
  const args={topic:'合成待验证',generalScanDir:dirs.gs,painRadarProjectDir:dirs.pr,competitorFlowCaseDir:dirs.cf,...f,outDir:path.join(root,'out')};
  assert.throws(()=>prepareCandidate(args),/observation/);
  assert.throws(()=>prepareCandidate({...args,observation:{evidence_level:'L3',gaps:['缺口']}}),/L0/);
  assert.throws(()=>prepareCandidate({...args,case:{...f.case,use:'pass'},observation:{evidence_level:'L1',gaps:['缺口']}}),/pass/);
  const observation={evidence_level:'L2',gaps:['AI风险未核']};
  const r=prepareCandidate({...args,observation});
  assert.equal(r.candidate.use,'explain');assert.equal(r.candidate.market.eligible,false);
  assert.deepEqual(JSON.parse(fs.readFileSync(r.files.submission,'utf8')).observation,observation);
});
