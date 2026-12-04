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
