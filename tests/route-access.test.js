'use strict';
// 权限矩阵防错测试：/api/v2 路由必须在 core-api/access.js 登记，未登记默认拒绝。
// 验证每个 scope 子集（2^6=64）对所有路由的放行/拒绝与声明一致：
//  - 单个混合 Token 勾选全部 scopes 时可访问全部业务路由（防止旧版"radar 全局排斥"回归）
//  - 纯雷达 Token 不得进入任何普通路由；纯普通 Token 不得进入雷达路由
//  - owner 管理路由永不接受 Token；未知路径 404、已知路径错误方法 405
const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {ROUTES, authorize, findPolicy, pathLiteralsCovered} = require('../core-api/access');

const SCOPES = ['inspiration:read', 'quest:read', 'quest:write', 'quest:execute', 'radar:read', 'radar:write'];
const samplePath = route => route.path.replace(/:[A-Za-z_]+/g, 'sample-id');

test('权限矩阵表完整覆盖 http.js 中的 /api/v2 路由，无遗漏', () => {
  assert.ok(ROUTES.length >= 25);
  const http = fs.readFileSync(path.join(__dirname, '..', 'core-api', 'http.js'), 'utf8').replace(/\\\//g, '/');
  const literals = new Set((http.match(/\/api\/v2\/[A-Za-z0-9_\/-]+/g) || []).map(s => s.replace(/\/$/, '') === s ? s : s));
  for (const literal of literals) assert.ok(pathLiteralsCovered(literal), 'http.js 路由未在 access.js 登记: ' + literal);
  // 反向：access 表中每个路由路径前缀都必须出现在 http.js 中，避免表里留有已删除的路由
  for (const r of ROUTES) {
    const i = r.path.indexOf(':');
    const prefix = i < 0 ? r.path : r.path.slice(0, r.path.lastIndexOf('/', i) + 1);
    const suffix = i < 0 || r.path.indexOf('/', i) < 0 ? '' : r.path.slice(r.path.indexOf('/', i) + 1);
    assert.ok(http.includes(prefix), 'access.js 路由前缀在 http.js 中不存在: ' + r.path);
    if (suffix) assert.ok(http.includes('/' + suffix), 'access.js 路由后缀在 http.js 中不存在: ' + r.path);
  }
});

test('每个 scope 子集 × 每条路由：判定与权限矩阵完全一致', () => {
  let combos = 0, checks = 0;
  for (let mask = 0; mask < (1 << SCOPES.length); mask++) {
    combos++;
    const scopes = SCOPES.filter((_, i) => mask & (1 << i));
    const principal = {type: 'token', scopes};
    for (const route of ROUTES) {
      for (const method of route.methods) {
        const got = authorize(principal, method, samplePath(route));
        const expected = !route.ownerOnly && (route.allOf ? route.allOf.every(s => scopes.includes(s)) : route.anyOf.some(s => scopes.includes(s)));
        assert.equal(got.ok, expected, `scopes=${scopes.join(',')} ${method} ${route.path} => ${JSON.stringify(got)}`);
        checks++;
      }
    }
  }
  assert.equal(combos, 64);
  assert.ok(checks >= 64 * 30);
  // 单个混合 Token：全部业务路由通过（旧版全局排斥 radar 会在这里失败）
  const mixed = {type: 'token', scopes: SCOPES};
  for (const route of ROUTES.filter(r => !r.ownerOnly)) {
    for (const method of route.methods) assert.equal(authorize(mixed, method, samplePath(route)).ok, true, route.path);
  }
  // 纯雷达 Token：普通任务/收件箱路由全部拒绝；允许已有的租房计算和雷达象限评估。
  const radarOnly = {type: 'token', scopes: ['radar:read', 'radar:write']};
  for (const route of ROUTES) {
    const expected = route.id.startsWith('radar.') || route.id === 'agent.instructions' || route.id === 'rental.screen' ||
      ['market-quadrant.queue', 'market-quadrant.estimate'].includes(route.id);
    for (const method of route.methods) assert.equal(authorize(radarOnly, method, samplePath(route)).ok, expected, route.path);
  }
  // 无雷达 scope 的普通 Token：雷达路由全部拒绝
  const ordinary = {type: 'token', scopes: ['inspiration:read', 'quest:read', 'quest:write', 'quest:execute']};
  for (const route of ROUTES.filter(r => r.id.startsWith('radar.'))) {
    for (const method of route.methods) assert.equal(authorize(ordinary, method, samplePath(route)).ok, false, route.path);
  }
  // 只读/只写分离
  assert.equal(authorize({type: 'token', scopes: ['radar:read']}, 'POST', '/api/v2/radar/inbox').ok, false);
  assert.equal(authorize({type: 'token', scopes: ['radar:write']}, 'GET', '/api/v2/radar/plan').ok, false);
  assert.equal(authorize({type: 'token', scopes: ['radar:write']}, 'GET', '/api/v2/radar/inbox/x').ok, false);
  // owner 管理路由永不接受 Token
  for (const route of ROUTES.filter(r => r.ownerOnly)) {
    for (const method of route.methods) assert.equal(authorize(mixed, method, samplePath(route)).ok, false, route.id);
  }
  // 未知路径与未知方法默认拒绝
  assert.equal(authorize(mixed, 'GET', '/api/v2/not-registered').status, 404);
  assert.equal(authorize({type: 'owner'}, 'GET', '/api/v2/not-registered').status, 404);
  assert.equal(authorize(mixed, 'DELETE', '/api/v2/modules').status, 405);
  assert.equal(findPolicy('GET', '/api/v2/taxonomy').route.id, 'taxonomy');
});

test('Taxonomy/写回执等历史旁路在矩阵下保持拒绝', () => {
  // 历史回归 1：移除全局雷达排斥后 taxonomy 曾对纯雷达 Token 放行
  assert.equal(authorize({type: 'token', scopes: ['radar:read']}, 'GET', '/api/v2/taxonomy').status, 403);
  // 历史回归 2：只写 Token 不能 GET 完整证据
  assert.equal(authorize({type: 'token', scopes: ['radar:write']}, 'GET', '/api/v2/radar/inbox/case-1').status, 403);
  // 历史回归 3：混合 Token 不能调用 owner 管理接口或普通写权限之外的路由
  const mixed = {type: 'token', scopes: SCOPES};
  assert.equal(authorize(mixed, 'POST', '/api/v2/modules/status').status, 403);
  assert.equal(authorize(mixed, 'POST', '/api/v2/quests/approve').status, 403);
  assert.equal(authorize(mixed, 'POST', '/api/v2/radar/inbox').ok, true);
  assert.equal(authorize(mixed, 'GET', '/api/v2/stats').ok, true);
});
