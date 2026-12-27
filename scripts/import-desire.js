'use strict';
// stdin: a reviewed competitor-flow report. --prepare emits only the fields shown in the workspace.
const fs = require('node:fs');
const { isIP } = require('node:net');
const { isDeepStrictEqual } = require('node:util');

function field(value, max = 1000) {
  if (typeof value !== 'string' || !value.trim() || value.length > max || /[\u0000-\u001f]/.test(value)) {
    throw new Error('欲望雷达字段为空、过长或含控制字符');
  }
  return value.trim();
}

function day(value) {
  if (!/^\d{4}-\d\d-\d\d$/.test(value) || !Number.isFinite(Date.parse(value)) ||
      new Date(value).toISOString().slice(0, 10) !== value) throw new Error('日期无效');
  return value;
}

function source(pair) {
  if (!Array.isArray(pair) || pair.length !== 2) throw new Error('来源格式无效');
  const url = new URL(field(pair[0], 2048));
  if (url.protocol !== 'https:' || url.username || url.password || url.port ||
      !url.hostname.includes('.') || isIP(url.hostname) || /(?:^|\.)(?:local|localhost|internal)\.?$/.test(url.hostname) ||
      [...url.searchParams.keys()].some(k => /token|secret|password|signature|api.?key/i.test(k))) {
    throw new Error('来源必须使用公开 HTTPS 链接');
  }
  return [url.href, field(pair[1])];
}

function prepare(report) {
  const date = day(report.date);
  if (!Array.isArray(report.desire) || !report.desire.length || !Array.isArray(report.sources)) {
    throw new Error('缺少已复核的观察记录或来源');
  }
  const ids = new Set(), used = new Map(), sources = [];
  const desire = report.desire.map(row => {
    const id = field(row.id, 120).toLowerCase();
    if (!/^[a-z0-9][a-z0-9_-]*$/.test(id) || ids.has(id)) throw new Error('观察编号无效或重复');
    ids.add(id);
    if (day(row.date) > date) throw new Error('发言晚于观察日');
    if (!['嫌贵仍续', '已有再买', '用少也收', '自己不买却送人', '为体验付费', '补充对照'].includes(row.behavior) ||
        !['付费自述', '反例', '旁证'].includes(row.kind) ||
        !['本人提及免费', '本人试过低价', '本人已有工具', '外部对照', '替代未明'].includes(row.compare)) {
      throw new Error('未知观察分类');
    }
    if (!Array.isArray(row.refs) || !row.refs.length) throw new Error('观察缺少原文');
    const refs = [...new Set(row.refs)].map(n => {
      if (!Number.isInteger(n) || n < 1 || n > report.sources.length) throw new Error('来源序号越界');
      if (!used.has(n)) used.set(n, sources.push(source(report.sources[n - 1])));
      return used.get(n);
    });
    return { id, date: row.date, product: field(row.product, 100), behavior: row.behavior, kind: row.kind,
      compare: row.compare, observation: field(row.observation), alternative: field(row.alternative),
      limit: field(row.limit), refs };
  });
  return { date, desire, sources };
}

async function importReport(pool, raw) {
  const report = prepare(raw);
  const client = await pool.connect();
  let inserted = 0;
  try {
    await client.query('BEGIN');
    for (const [position, { refs, ...row }] of report.desire.entries()) {
      const record = { ...row, sources: refs.map(n => report.sources[n - 1]) };
      const result = await client.query(
        'INSERT INTO desire_evidence (id, report_day, position, record) VALUES ($1, $2, $3, $4) ON CONFLICT (id) DO NOTHING',
        [row.id, report.date, position, record]);
      if (result.rowCount) inserted++;
      else {
        const prev = await client.query('SELECT record FROM desire_evidence WHERE id=$1', [row.id]);
        if (!isDeepStrictEqual(prev.rows[0]?.record, record)) throw new Error('该编号已有不同内容，请核对原始发言：' + row.id);
      }
    }
    await client.query('COMMIT');
    return { inserted, unchanged: report.desire.length - inserted };
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally { client.release(); }
}

async function main() {
  const cmd = process.argv[2];
  if (!['--prepare', '--apply'].includes(cmd)) throw new Error('指定 --prepare 预览或 --apply 导入，从标准输入读取 JSON');
  const report = JSON.parse(fs.readFileSync(0, 'utf8'));
  if (cmd === '--prepare') return console.log(JSON.stringify(prepare(report)));
  const pool = require('../core-api/db').createPool();
  try { console.log(JSON.stringify(await importReport(pool, report))); }
  finally { await pool.end(); }
}

if (require.main === module) main().catch(e => { console.error(e.message); process.exitCode = 1; });
module.exports = { prepare, importReport };
