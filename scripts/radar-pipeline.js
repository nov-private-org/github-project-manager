#!/usr/bin/env node
'use strict';
/* 蓝海创业雷达流水线桥接 CLI（零依赖）
   prepare：读取 general-scan / pain-radar / competitor-flow 的阶段产物与原始来源，
            校验候选来源确实出现在阶段产物中，输出 manifest / candidate / blue_ocean / stage-summary。
   submit：用含 radar:write 权限的 Token（只从环境变量读取）POST /api/v2/radar/inbox；不打印 Token，不建任务。 */
const fs = require('node:fs');
const path = require('node:path');
const {prepareCandidate, submitCandidate} = require('../core-api/radar-pipeline');

function args(argv) {
  const out = {_: []};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a.startsWith('--')) {
      const k = a.slice(2);
      const next = argv[i + 1];
      if (next === undefined || next.startsWith('--')) out[k] = true;
      else { out[k] = next; i++; }
    } else out._.push(a);
  }
  return out;
}

function need(a, k) {
  if (!a[k] || a[k] === true) throw new Error('缺少参数 --' + k);
  return a[k];
}

function readJson(file, label) {
  let text;
  try { text = fs.readFileSync(file, 'utf8'); } catch { throw new Error(label + ' 不可读: ' + file); }
  try { return JSON.parse(text); } catch { throw new Error(label + ' 不是合法 JSON: ' + file); }
}

async function main() {
  const [cmd] = process.argv.slice(2);
  const a = args(process.argv.slice(3));
  if (cmd === 'prepare') {
    const input = readJson(need(a, 'input'), '候选输入');
    const out = need(a, 'out');
    const result = prepareCandidate({
      topic: need(a, 'topic'),
      generalScanDir: need(a, 'general-scan'),
      painRadarProjectDir: need(a, 'pain-radar'),
      competitorFlowCaseDir: need(a, 'competitor-flow'),
      case: input.case,
      blue_ocean: input.blue_ocean,
      observation: input.observation,
      idempotency_key: input.idempotency_key,
      outDir: out,
    });
    console.log(JSON.stringify({
      ok: true,
      candidate_id: result.candidate.id,
      use: result.candidate.use,
      eligible: result.candidate.market?.eligible,
      evidence_url_count: result.manifest.evidence_url_count,
      files: result.files,
      notice: result.manifest.notice,
    }, null, 2));
    return;
  }
  if (cmd === 'submit') {
    const dir = need(a, 'dir');
    const sub = readJson(path.join(dir, 'submission.json'), 'submission.json');
    const tokenEnv = a['token-env'] || 'GPM_RADAR_TOKEN';
    const token = process.env[tokenEnv];
    const result = await submitCandidate({
      apiBase: need(a, 'api'),
      token,
      candidate: sub.candidate,
      blue_ocean: sub.blue_ocean,
      observation: sub.observation,
      idempotency_key: sub.idempotency_key,
    });
    console.log(JSON.stringify({
      ok: true,
      submission_status: result.submission_status,
      case_id: result.case_id,
      module_id: result.module_id,
      status: result.status,
      is_project: result.is_project,
      current_gate: result.current_gate,
    }, null, 2));
    return;
  }
  console.error('用法：node scripts/radar-pipeline.js prepare --topic <主题> --general-scan <dir> --pain-radar <dir> --competitor-flow <dir> --input <candidate.json> --out <dir>\n' +
    '      node scripts/radar-pipeline.js submit --dir <dir> --api <base> [--token-env GPM_RADAR_TOKEN]');
  process.exitCode = 1;
}

main().catch(e => {
  console.error('radar-pipeline 失败: ' + (e && e.message || e));
  process.exitCode = Number.isInteger(e && e.status) ? e.status : 1;
});
