#!/usr/bin/env node
/* repo-board 静态冒烟检查：不访问网络、不读取用户 token。 */
const fs = require('fs');
const { spawnSync } = require('child_process');

function fail(msg) {
  console.error('check FAILED: ' + msg);
  process.exit(1);
}
function assert(cond, msg) {
  if (!cond) fail(msg);
}

const syntax = spawnSync(process.execPath, ['--check', 'server.js'], { encoding: 'utf8' });
assert(syntax.status === 0, 'server.js syntax: ' + (syntax.stderr || syntax.stdout));

// 权限防错：/api/v2 每个路由都必须在 core-api/access.js 权限矩阵登记（默认拒绝未登记路由）
for (const file of ['server.js', 'daily-drafts.js', 'magpie-gateway.js', 'pool-budget.js', 'scripts/agent-distill.js', 'video-ledger.js', 'quick-drafts.js', 'drafts.js', 'core-api/http.js', 'core-api/access.js', 'core-api/ai-organize.js', 'core-api/stream-organize.js', 'core-api/stream-gateway.js', 'core-api/shared-gateway-state.js', 'core-api/stream-input.js', 'core-api/priority.js', 'core-api/service.js', 'core-api/organize-prompts.js', 'core-api/agent-instructions.js', 'core-api/radar-playbook.js']) {
  const syn = spawnSync(process.execPath, ['--check', file], { encoding: 'utf8' });
  assert(syn.status === 0, file + ' syntax: ' + (syn.stderr || syn.stdout));
}
const {ROUTES: accessRoutes, pathLiteralsCovered} = require('../core-api/access');
const httpSrc = fs.readFileSync('core-api/http.js', 'utf8').replace(/\\\//g, '/');
for (const literal of new Set(httpSrc.match(/\/api\/v2\/[A-Za-z0-9_\/-]+/g) || [])) {
  assert(pathLiteralsCovered(literal), 'http.js route not registered in core-api/access.js: ' + literal);
}
for (const r of accessRoutes) {
  const i = r.path.indexOf(':');
  const prefix = i < 0 ? r.path : r.path.slice(0, r.path.lastIndexOf('/', i) + 1);
  assert(httpSrc.includes(prefix), 'access.js route missing in http.js: ' + r.path);
}

const html = fs.readFileSync('index.html', 'utf8');
const match = html.match(/<script>\s*([\s\S]*?)\s*<\/script>/);
assert(match, 'index.html inline script not found');
try {
  new Function(match[1]);
} catch (error) {
  fail('index.html script parse: ' + error.message);
}

const server = fs.readFileSync('server.js', 'utf8');
for (const needle of [
  '/api/auth/status',
  '/api/repos',
  '/api/circles',
  '/api/projects/push',
]) {
  assert(server.includes(needle) || html.includes(needle), 'missing expected feature marker: ' + needle);
}
assert(server.includes('/orgs/'), 'project push should support organization owners');
assert(html.includes('pushowner'), 'project push owner input missing');

const ignored = fs.readFileSync('.gitignore', 'utf8');
for (const needle of ['server.log', '.commandcode/', '.playwright-cli/']) {
  assert(ignored.includes(needle), '.gitignore missing ' + needle);
}
console.log('repo-board static checks ok');
