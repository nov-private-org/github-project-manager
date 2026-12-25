'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const priority = require('../core-api/priority');
const { authorize } = require('../core-api/access');

test('scoreOf 按天花板对数分档 / 耗时 / 竞争适合度加权，缺证据为 0', () => {
  assert.equal(priority.scoreOf({}), 0);
  assert.equal(priority.scoreOf({ ceiling_monthly: 5000000, effort_days: 1, suitability: 5 }), 100);
  assert.equal(priority.scoreOf({ ceiling_monthly: 500000, effort_days: 1, suitability: 5 }), 90);
  assert.equal(priority.scoreOf({ ceiling_monthly: 50000, effort_days: 1, suitability: 5 }), 80);
  assert.equal(priority.scoreOf({ ceiling_monthly: 500, effort_days: 90, suitability: 1 }), 20);
  const a = priority.scoreOf({ ceiling_monthly: 50000, effort_days: 3, suitability: 5 });
  const b = priority.scoreOf({ ceiling_monthly: 5000, effort_days: 30, suitability: 1 });
  assert.ok(a > b, '高天花板+快+蓝海应排在低天花板+慢+红海之前');
});

test('buildPrompt 要求三条件且无证据标待验证', () => {
  const p = priority.buildPrompt({ title: '健身 APP', project: 'pure-sport', instruction: '做原型', acceptance: '真机可跑' }, [{ title: 'App Store', snippet: '订阅 ¥28/月', url: 'https://example.com' }]);
  assert.match(p, /ceiling_monthly/);
  assert.match(p, /effort_days/);
  assert.match(p, /suitability/);
  assert.match(p, /订阅 ¥28\/月/);
  assert.match(p, /待验证/);
});

test('新建主线与优先级调研路由仅 owner 可调用', () => {
  const owner = { type: 'owner', scopes: [] };
  const agent = { type: 'token', scopes: ['quest:write', 'quest:execute', 'inspiration:read'] };
  for (const p of ['/api/v2/quests/create', '/api/v2/quests/priority']) {
    assert.equal(authorize(owner, 'POST', p).ok, true);
    assert.equal(authorize(agent, 'POST', p).ok, false);
    assert.equal(authorize(agent, 'GET', p).ok, false);
  }
});
