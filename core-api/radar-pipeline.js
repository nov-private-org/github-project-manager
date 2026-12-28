'use strict';
// Blue-ocean radar pipeline bridge: validates that General Scan, Pain Radar and
// Competitor Flow each left readable raw sources/artifacts, then compiles the
// evidence-backed candidate and submits it through the dedicated radar inbox.
// Pure local file inspection + one optional HTTP submit; no scraping, model,
// task creation, approval or credential logging.
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const {parseCase, normalizedUrl} = require('./case-radar');
const {blueOcean} = require('./radar-inbox');

const fail = (message, status = 400) => { throw Object.assign(new Error(message), {status}); };
const sha256 = buf => crypto.createHash('sha256').update(buf).digest('hex');
const URL_RE = /https:\/\/[^\s"'<>)\]]+/g;

function requireDir(dir, label) {
  if (typeof dir !== 'string' || !dir.trim()) fail(label + ' 目录必填');
  const abs = path.resolve(dir);
  let st;
  try { st = fs.statSync(abs); } catch { fail(label + ' 目录不存在: ' + abs); }
  if (!st.isDirectory()) fail(label + ' 不是目录: ' + abs);
  return abs;
}

function readFileRecord(file, label) {
  let buf;
  try { buf = fs.readFileSync(file); } catch { fail(label + ' 不可读: ' + file); }
  if (!buf.length) fail(label + ' 为空: ' + file);
  return {path: file, bytes: buf.length, sha256: sha256(buf), text: buf.toString('utf8')};
}

function collectUrlsFromValue(value, out) {
  if (typeof value === 'string') {
    if (value.startsWith('https://')) out.add(value);
    for (const m of value.match(URL_RE) || []) out.add(m.replace(/[.,;:]+$/, ''));
    return;
  }
  if (Array.isArray(value)) { for (const v of value) collectUrlsFromValue(v, out); return; }
  if (value && typeof value === 'object') {
    for (const [k, v] of Object.entries(value)) {
      if (/^source_url$|^url$|^origin_url$|^href$/i.test(k) && typeof v === 'string' && v.startsWith('https://')) out.add(v);
      else collectUrlsFromValue(v, out);
    }
  }
}

function canonicalUrlSet(urls) {
  const set = new Set();
  for (const raw of urls) {
    try { set.add(normalizedUrl(raw)); } catch { /* non-public/tracking URLs are not evidence */ }
  }
  return set;
}

function listFiles(dir, filter, maxDepth = 5, depth = 0) {
  if (depth > maxDepth) return [];
  let entries = [];
  try { entries = fs.readdirSync(dir, {withFileTypes: true}); } catch { return []; }
  const out = [];
  for (const ent of entries) {
    const full = path.join(dir, ent.name);
    if (ent.isDirectory()) out.push(...listFiles(full, filter, maxDepth, depth + 1));
    else if (ent.isFile() && filter(full)) out.push(full);
  }
  return out;
}

function validateTimeline(text, file) {
  const lines = String(text).split(/\r?\n/);
  let rows = 0, errors = [];
  for (let i = 0; i < lines.length; i++) {
    if (!lines[i].trim().startsWith('|')) continue;
    const header = lines[i].trim().replace(/^\||\|$/g, '').split('|').map(s => s.trim());
    if (!header.includes('来源')) continue;
    const sourceIdx = header.indexOf('来源');
    const confIdx = header.includes('置信度') ? header.indexOf('置信度') : -1;
    i += 1;
    if (i < lines.length && /^\s*\|[\s:|-]+\|\s*$/.test(lines[i])) i += 1;
    for (; i < lines.length && lines[i].trim().startsWith('|'); i++) {
      const cells = lines[i].trim().replace(/^\||\|$/g, '').split('|').map(s => s.trim());
      if (!cells.some(Boolean)) continue;
      const joined = cells.join(' ');
      if (joined.includes('待验证')) continue;
      rows++;
      if (!cells[sourceIdx]) errors.push(`${file}:${i + 1} 缺少来源`);
      if (confIdx >= 0 && !cells[confIdx]) errors.push(`${file}:${i + 1} 缺少置信度`);
    }
  }
  if (!rows) fail('竞品阶段 timeline.md 没有可核对的事实行（需含「来源」列）');
  if (errors.length) fail('竞品阶段来源纪律校验失败: ' + errors.slice(0, 5).join('; '));
  return rows;
}

function collectStageArtifacts({generalScanDir, painRadarProjectDir, competitorFlowCaseDir}) {
  const gs = requireDir(generalScanDir, 'general-scan');
  const pr = requireDir(painRadarProjectDir, 'pain-radar 项目');
  const cf = requireDir(competitorFlowCaseDir, 'competitor-flow 案例');
  const allUrls = new Set();
  const stages = {};
  const stageUrls = {};

  // 1. General Scan: cross-category report + type matrix + the raw scan matches it aggregates.
  const gsReport = readFileRecord(path.join(gs, 'report', 'cross-category.md'), 'general-scan 报告');
  const gsMatrixFile = path.join(gs, 'report', 'type-matrix.json');
  const gsMatrix = readFileRecord(gsMatrixFile, 'general-scan 类型矩阵');
  try { collectUrlsFromValue(JSON.parse(gsMatrix.text), allUrls); } catch { fail('general-scan type-matrix.json 不是合法 JSON'); }
  collectUrlsFromValue(gsReport.text, allUrls);
  const gsRawFiles = listFiles(path.join(gs, 'scan-projects'), f => /painpoint_matches\.json$/.test(f));
  if (!gsRawFiles.length) fail('general-scan 缺少 scan-projects/*/data/painpoint_matches.json 原始样本');
  const gsUrls = new Set();
  collectUrlsFromValue(gsReport.text, gsUrls);
  try { collectUrlsFromValue(JSON.parse(gsMatrix.text), gsUrls); } catch { fail('general-scan type-matrix.json 不是合法 JSON'); }
  const gsRaw = gsRawFiles.map(file => {
    const rec = readFileRecord(file, 'general-scan 原始样本');
    try { collectUrlsFromValue(JSON.parse(rec.text), gsUrls); } catch { fail('general-scan 原始样本不是合法 JSON: ' + file); }
    return {path: file, bytes: rec.bytes, sha256: rec.sha256};
  });
  stageUrls.general_scan = canonicalUrlSet(gsUrls);
  if (!stageUrls.general_scan.size) fail('general_scan 阶段没有留下可读的公开来源 URL');
  for (const u of gsUrls) allUrls.add(u);
  stages.general_scan = {artifacts: [
    {path: path.join(gs, 'report', 'cross-category.md'), bytes: gsReport.bytes, sha256: gsReport.sha256},
    {path: gsMatrixFile, bytes: gsMatrix.bytes, sha256: gsMatrix.sha256},
  ], raw: gsRaw};

  // 2. Pain Radar: project config + report + raw/matched samples with source URLs.
  const prConfig = readFileRecord(path.join(pr, 'project.json'), 'pain-radar project.json');
  try { JSON.parse(prConfig.text); } catch { fail('pain-radar project.json 不是合法 JSON'); }
  const prReport = readFileRecord(path.join(pr, 'report.md'), 'pain-radar 报告');
  const prUrls = new Set();
  collectUrlsFromValue(prReport.text, prUrls);
  const prRawFiles = listFiles(pr, f => /(?:data\/raw\/.*\.json|data\/painpoint_matches\.json)$/.test(f));
  if (!prRawFiles.length) fail('pain-radar 缺少 data/raw/*.json 或 data/painpoint_matches.json 原始样本');
  const prRaw = prRawFiles.map(file => {
    const rec = readFileRecord(file, 'pain-radar 原始样本');
    try { collectUrlsFromValue(JSON.parse(rec.text), prUrls); } catch { fail('pain-radar 原始样本不是合法 JSON: ' + file); }
    return {path: file, bytes: rec.bytes, sha256: rec.sha256};
  });
  stageUrls.pain_radar = canonicalUrlSet(prUrls);
  if (!stageUrls.pain_radar.size) fail('pain_radar 阶段没有留下可读的公开来源 URL');
  for (const u of prUrls) allUrls.add(u);
  stages.pain_radar = {artifacts: [
    {path: path.join(pr, 'project.json'), bytes: prConfig.bytes, sha256: prConfig.sha256},
    {path: path.join(pr, 'report.md'), bytes: prReport.bytes, sha256: prReport.sha256},
  ], raw: prRaw};

  // 3. Competitor Flow: validated timeline plus optional revenue/solution analysis.
  const cfTimelinePath = path.join(cf, 'timeline.md');
  const cfTimeline = readFileRecord(cfTimelinePath, 'competitor-flow timeline.md');
  const cfUrls = new Set();
  collectUrlsFromValue(cfTimeline.text, cfUrls);
  const cfFactRows = validateTimeline(cfTimeline.text, cfTimelinePath);
  const cfExtras = ['revenue-analysis.md', 'solution.md', 'structured-report.md', 'cross-language-market.md']
    .map(name => path.join(cf, name)).filter(f => fs.existsSync(f)).map(file => {
      const rec = readFileRecord(file, 'competitor-flow 产物');
      collectUrlsFromValue(rec.text, cfUrls);
      return {path: file, bytes: rec.bytes, sha256: rec.sha256};
    });
  stageUrls.competitor_flow = canonicalUrlSet(cfUrls);
  if (!stageUrls.competitor_flow.size) fail('competitor_flow 阶段没有留下可读的公开来源 URL');
  for (const u of cfUrls) allUrls.add(u);
  stages.competitor_flow = {artifacts: [
    {path: cfTimelinePath, bytes: cfTimeline.bytes, sha256: cfTimeline.sha256, fact_rows: cfFactRows},
    ...cfExtras,
  ], raw: []};

  for (const [name, set] of Object.entries(stageUrls)) stages[name].url_count = set.size;
  return {stages, urls: canonicalUrlSet(allUrls), stageUrls, rawUrlCount: allUrls.size};
}

function prepareCandidate({topic, generalScanDir, painRadarProjectDir, competitorFlowCaseDir, case: rawCase, blue_ocean, idempotency_key, outDir}) {
  if (typeof topic !== 'string' || !topic.trim()) fail('topic 必填');
  const collected = collectStageArtifacts({generalScanDir, painRadarProjectDir, competitorFlowCaseDir});
  if (!rawCase || typeof rawCase !== 'object') fail('缺少 case 候选 JSON');
  const candidate = parseCase(rawCase);
  if (candidate.use !== 'pilot' || !candidate.market?.eligible) fail('只有通过当前市场门槛的 pilot 候选才可进入待人工审核');
  const missing = [];
  for (const src of candidate.sources) {
    if (!collected.urls.has(src.url)) missing.push(src.url);
  }
  if (missing.length) fail('案例来源 URL 未出现在任一阶段原始产物中，禁止把案例页链接当作流程跑通: ' + missing.join(', '));
  const bo = blueOcean(blue_ocean, candidate);
  const sampleFiles=[path.join(competitorFlowCaseDir,'market-sample.json'),path.join(painRadarProjectDir,'data','market-sample.json')];
  const batches=new Map();
  for(const file of sampleFiles.filter(f=>fs.existsSync(f))){
    const rec=readFileRecord(file,'市场样本');
    const {scope,rows}=JSON.parse(rec.text);
    if(!scope||!Array.isArray(rows))fail('市场样本缺少 scope 或 rows');
    const key=JSON.stringify(['segment','region','unit','currency','from','to'].map(k=>scope[k]));
    if(!batches.has(key))batches.set(key,{scope,rows:[],files:[]});
    const batch=batches.get(key);
    batch.rows.push(...rows);
    batch.files.push({path:file,sha256:rec.sha256});
  }
  const samples=[...batches.values()].map(batch=>({
    files:batch.files,...require('./market-sample').summarize(batch)
  }));
  const manifest = {
    samples,
    topic: topic.trim(),
    created_at: new Date().toISOString(),
    stages: collected.stages,
    evidence_url_count: collected.urls.size,
    candidate_id: candidate.id,
    blue_ocean_fields: Object.keys(bo),
    notice: '结构校验与来源留档不等于真实性、销量稳定性或盈利证明；仍需人工核读原始来源。',
  };
  let files = null;
  if (outDir) {
    const dir = path.resolve(outDir);
    fs.mkdirSync(dir, {recursive: true});
    const write = (name, data) => {
      const target = path.join(dir, name);
      fs.writeFileSync(target, typeof data === 'string' ? data : JSON.stringify(data, null, 2) + '\n');
      return target;
    };
    const manifestPath = write('manifest.json', manifest);
    const candidatePath = write('candidate.json', candidate);
    const bluePath = write('blue_ocean.json', bo);
    const submissionPath = write('submission.json', {
      candidate, blue_ocean: bo,
      ...(idempotency_key ? {idempotency_key: String(idempotency_key)} : {}),
    });
    const summary = [
      '# 蓝海创业雷达流水线产物',
      '',
      `主题：${manifest.topic}`,
      `候选：${candidate.id} · ${candidate.title}`,
      `生成时间：${manifest.created_at}`,
      '',
      '## 先看 100 套 · 价格与绕行代价',
      ...(samples.length?samples.map(s=>s.report):['未附同口径市场样本，不能据此判断议价区间或成本底线。']),
      '',
      '## 阶段产物',
      ...Object.entries(collected.stages).flatMap(([name, st]) => [
        `### ${name}`,
        ...st.artifacts.map(a => `- 产物 ${a.path} (${a.bytes} bytes, sha256 ${a.sha256.slice(0, 12)}…)`),
        ...st.raw.map(a => `- 原始来源 ${a.path} (${a.bytes} bytes, sha256 ${a.sha256.slice(0, 12)}…)`),
      ]),
      '',
      '> 结构校验与来源留档不等于真实性证明；入箱后仍需 Owner 人工核读并决定项目/不考虑。',
    ].join('\n') + '\n';
    const summaryPath = write('stage-summary.md', summary);
    files = {manifest: manifestPath, candidate: candidatePath, blue_ocean: bluePath, submission: submissionPath, summary: summaryPath};
  }
  return {manifest, candidate, blue_ocean: bo, files};
}

async function submitCandidate({apiBase, token, candidate, blue_ocean, idempotency_key}) {
  const base = String(apiBase || '').replace(/\/+$/, '');
  if (!/^https?:\/\//.test(base)) fail('apiBase 必须是 http(s) 地址');
  if (typeof token !== 'string' || !/^gpm_live_[A-Za-z0-9_-]{20,80}$/.test(token)) fail('缺少有效含 radar:write 权限的 Token（请通过环境变量传入，勿写进命令或仓库）', 403);
  if (typeof idempotency_key !== 'string' || !idempotency_key.trim()) fail('idempotency_key 必填');
  const res = await fetch(base + '/api/v2/radar/inbox', {
    method: 'POST',
    headers: {Authorization: 'Bearer ' + token, 'Content-Type': 'application/json'},
    body: JSON.stringify({case: candidate, blue_ocean, idempotency_key: idempotency_key.trim()}),
  });
  const text = await res.text();
  let json = null;
  try { json = text ? JSON.parse(text) : {}; } catch { json = {error: text.slice(0, 200)}; }
  if (!res.ok) fail('雷达入箱失败 HTTP ' + res.status + ': ' + (json.error || '请求失败'), res.status);
  return json;
}

module.exports = {collectStageArtifacts, prepareCandidate, submitCandidate, validateTimeline};
