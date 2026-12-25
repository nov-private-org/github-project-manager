'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const so = require('../core-api/stream-organize');
const { authorize } = require('../core-api/access');

const row = (i, mins) => ({
  id: 'r' + i,
  title: '消息' + i,
  summary: '消息' + i,
  detail: '消息' + i,
  source_created_at: new Date(Date.UTC(2026, 11, 25, 0, mins)).toISOString(),
  kind: 'text',
});

test('splitTimeStreams 按时间间隔切分连续想法，并控制单批体量', () => {
  const rows = [row(1, 0), row(2, 1), row(3, 2), row(4, 60), row(5, 61), row(6, 200)];
  const streams = so.splitTimeStreams(rows, { gapMin: 20 });
  assert.equal(streams.length, 3);
  assert.deepEqual(streams.map(s => s.items.map(r => r.id)), [['r1', 'r2', 'r3'], ['r4', 'r5'], ['r6']]);
  assert.equal(streams[0].id, 'S1');
  assert.equal(streams[2].id, 'S3');
  const many = Array.from({ length: 12 }, (_, i) => row(i, i * 2));
  const capped = so.splitTimeStreams(many, { gapMin: 20, maxItems: 5 });
  assert.ok(capped.every(s => s.items.length <= 5));
  assert.equal(capped.flatMap(s => s.items).length, 12);
});

test('planStreamGroups 校验编号，重复首次为准，遗漏并入同流，noise 标为非项目', () => {
  const rows = [row(1, 0), row(2, 1), row(3, 2), row(4, 60)];
  const streams = so.splitTimeStreams(rows, { gapMin: 20 });
  const json = { groups: [
    { indexes: [0, 1, 1, 99], title: '健身APP想法', summary: '讨论健身', direction: '做产品', category: 'AI 工具', is_project: true, noise: false },
    // 故意漏掉 index 2 和 3
  ] };
  const groups = so.planStreamGroups(json, rows, streams);
  assert.equal(groups.length, 1);
  assert.deepEqual(groups[0].indexes.sort((a, b) => a - b), [0, 1, 2, 3]);
  assert.equal(groups[0].title, '健身APP想法');
  const noise = so.planStreamGroups({ groups: [
    { indexes: [0], title: '闲聊', summary: '哈哈', direction: '做产品', category: 'AI 工具', is_project: true, noise: true },
    { indexes: [1, 2, 3], title: '正事', summary: '做产品', direction: '做产品', category: '效率工具', is_project: true },
  ] }, rows, streams);
  assert.equal(noise[0].noise, true);
  assert.equal(noise[0].is_project, false);
  assert.equal(noise[0].category, '情绪与噪音');
  assert.equal(noise[0].direction, '待定');
});

test('buildStreamPrompt 与 buildTaskPrompt 给出全局编号与四要素约束', () => {
  const rows = [row(1, 0), row(2, 1)];
  const streams = so.splitTimeStreams(rows, { gapMin: 20 });
  const p = so.buildStreamPrompt(streams, 0);
  assert.match(p, /会话 S1/);
  assert.match(p, /\[0\]/);
  assert.match(p, /\[1\]/);
  assert.match(p, /noise:true/);
  const tp = so.buildTaskPrompt([{ title: '健身APP', summary: '记录训练', direction: '做产品', category: '效率工具', member_count: 3, members: [{ detail: '想记录每天训练' }] }]);
  assert.match(tp, /四要素齐全/);
  assert.match(tp, /创业雷达/);
});

test('stream-organize 路由已登记且权限符合预期', () => {
  const owner = { type: 'owner', scopes: [] };
  const agent = { type: 'token', scopes: ['quest:write'] };
  assert.equal(authorize(owner, 'POST', '/api/v2/modules/stream-organize').ok, true);
  assert.equal(authorize(agent, 'POST', '/api/v2/modules/stream-organize').ok, true);
  assert.equal(authorize({ type: 'token', scopes: ['inspiration:read'] }, 'POST', '/api/v2/modules/stream-organize').ok, false);
  assert.equal(authorize({ type: 'token', scopes: ['quest:read'] }, 'GET', '/api/v2/modules/stream-organize').ok, true);
});
