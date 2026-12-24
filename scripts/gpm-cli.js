#!/usr/bin/env node
'use strict';
/* 零依赖 GPM Agent CLI：读取环境变量 GPM_URL（默认 https://gpm.quads.ltd）与 GPM_TOKEN（Bearer Token）。
   子命令（模块优先）：
     stats
     modules-list [--status unprocessed|processed|archived|dismissed|all] [--limit 20] [--cursor xxx]
     module-get <module_id>
     module-group --file payload.json  （owner 会话或 quest:write Token：merge/split/move/rename/create）
     recluster [--include-processed true] [--include-manual true]  （owner 会话专属，需设 GPM_COOKIE）
     inbox-list [--limit 50] [--cursor xxx] [--status unprocessed] [--ungrouped 1]
     inbox-get <inspiration_id>
     triage --file payload.json        （或直接传入 JSON 字符串，或 --data '<json>'）
     quests-list [--type main|side] [--status available] [--claimable true] [--limit 50] [--offset 0]
     claim <quest_id> [--lease 3600]
     progress <quest_id> --token <claim_token> --note "进展说明"
     submit <quest_id> --token <claim_token> --summary "结果摘要" [--pr https://github.com/o/r/pull/1] [--url https://...]
   说明：Agent 用 GPM_TOKEN；owner 管理类命令（recluster 等）可改用 GPM_COOKIE='__Host-board=...' 走网页会话（自动带 x-repo-board: 1）。
*/

const BASE = (process.env.GPM_URL || 'https://gpm.quads.ltd').replace(/\/+$/, '');
const TOKEN = process.env.GPM_TOKEN || '';
const COOKIE = process.env.GPM_COOKIE || '';

function parseFlags(args) {
  const flags = {};
  const pos = [];
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (a.startsWith('--')) {
      const key = a.slice(2);
      if (i + 1 < args.length && !args[i + 1].startsWith('--')) flags[key] = args[++i];
      else flags[key] = true;
    } else pos.push(a);
  }
  return { flags, pos };
}

async function call(method, pathname, body) {
  if (!TOKEN && !COOKIE) { console.error('缺少环境变量 GPM_TOKEN（或 owner 会话 GPM_COOKIE）'); process.exit(2); }
  const headers = COOKIE
    ? { Cookie: COOKIE, 'x-repo-board': '1', Accept: 'application/json' }
    : { Authorization: `Bearer ${TOKEN}`, Accept: 'application/json' };
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  const res = await fetch(BASE + pathname, { method, headers, body: body !== undefined ? JSON.stringify(body) : undefined });
  const text = await res.text();
  let data;
  try { data = JSON.parse(text); } catch { data = { raw: text }; }
  if (!res.ok) {
    console.error(`HTTP ${res.status}: ${data.error || text}`);
    process.exit(1);
  }
  return data;
}

async function main() {
  const [cmd, ...rest] = process.argv.slice(2);
  const { flags, pos } = parseFlags(rest);
  const out = data => process.stdout.write(JSON.stringify(data, null, 2) + '\n');

  switch (cmd) {
    case 'stats': {
      return out(await call('GET', '/api/v2/stats'));
    }
    case 'modules-list': {
      const q = new URLSearchParams();
      if (flags.status) q.set('status', String(flags.status));
      q.set('limit', String(flags.limit || 20));
      if (flags.cursor) q.set('cursor', String(flags.cursor));
      return out(await call('GET', `/api/v2/modules?${q}`));
    }
    case 'module-get': {
      if (!pos[0]) throw new Error('用法: module-get <module_id>');
      return out(await call('GET', `/api/v2/modules/${encodeURIComponent(pos[0])}`));
    }
    case 'module-group': {
      const fs = require('node:fs');
      let payload;
      if (flags.file) payload = JSON.parse(fs.readFileSync(String(flags.file), 'utf8'));
      else if (flags.data) payload = JSON.parse(String(flags.data));
      else if (pos[0]) payload = JSON.parse(pos[0]);
      else payload = JSON.parse(await new Promise((resolve, reject) => {
        let s = ''; process.stdin.on('data', d => s += d); process.stdin.on('end', () => resolve(s)); process.stdin.on('error', reject);
      }));
      return out(await call('POST', '/api/v2/modules/group', payload));
    }
    case 'recluster': {
      const body = {};
      if (flags['include-processed']) body.include_processed = String(flags['include-processed']) === 'true';
      if (flags['include-manual']) body.include_manual = String(flags['include-manual']) === 'true';
      return out(await call('POST', '/api/v2/modules/recluster', body));
    }
    case 'inbox-list': {
      const q = new URLSearchParams();
      q.set('limit', String(flags.limit || 50));
      if (flags.cursor) q.set('cursor', String(flags.cursor));
      if (flags.status) q.set('triage_status', String(flags.status));
      if (flags.ungrouped) q.set('ungrouped', String(flags.ungrouped));
      return out(await call('GET', `/api/v2/inspirations/unprocessed?${q}`));
    }
    case 'inbox-get': {
      if (!pos[0]) throw new Error('用法: inbox-get <inspiration_id>');
      return out(await call('GET', `/api/v2/inspirations/${encodeURIComponent(pos[0])}`));
    }
    case 'triage': {
      const fs = require('node:fs');
      let payload;
      if (flags.file) payload = JSON.parse(fs.readFileSync(String(flags.file), 'utf8'));
      else if (flags.data) payload = JSON.parse(String(flags.data));
      else if (pos[0]) payload = JSON.parse(pos[0]);
      else payload = JSON.parse(await new Promise((resolve, reject) => {
        let s = ''; process.stdin.on('data', d => s += d); process.stdin.on('end', () => resolve(s)); process.stdin.on('error', reject);
      }));
      return out(await call('POST', '/api/v2/triage', payload));
    }
    case 'quests-list': {
      const q = new URLSearchParams();
      if (flags.type) q.set('quest_type', String(flags.type));
      if (flags.status) q.set('status', String(flags.status));
      if (flags.claimable) q.set('claimable_only', String(flags.claimable));
      q.set('limit', String(flags.limit || 50));
      q.set('offset', String(flags.offset || 0));
      return out(await call('GET', `/api/v2/quests?${q}`));
    }
    case 'claim': {
      if (!pos[0]) throw new Error('用法: claim <quest_id> [--lease 3600]');
      return out(await call('POST', '/api/v2/quests/claim', { quest_id: pos[0], lease_seconds: flags.lease ? Number(flags.lease) : undefined }));
    }
    case 'progress': {
      if (!pos[0] || !flags.token || !flags.note) throw new Error('用法: progress <quest_id> --token <claim_token> --note "..."');
      return out(await call('POST', '/api/v2/quests/progress', { quest_id: pos[0], claim_token: String(flags.token), note: String(flags.note) }));
    }
    case 'submit': {
      if (!pos[0] || !flags.token || !flags.summary) throw new Error('用法: submit <quest_id> --token <claim_token> --summary "..." [--pr ...]');
      const arr = v => v === undefined ? undefined : (Array.isArray(v) ? v.map(String) : [String(v)]);
      return out(await call('POST', '/api/v2/quests/submit', {
        quest_id: pos[0], claim_token: String(flags.token), result_summary: String(flags.summary),
        result_urls: arr(flags.url), pr_urls: arr(flags.pr),
      }));
    }
    default:
      console.log('GPM CLI 子命令: stats | modules-list | module-get | module-group | recluster | inbox-list | inbox-get | triage | quests-list | claim | progress | submit');
      if (!cmd) process.exit(0);
      process.exit(2);
  }
}

main().catch(e => { console.error(e.message || String(e)); process.exit(1); });
