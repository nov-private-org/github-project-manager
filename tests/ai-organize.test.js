'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { planGroups, buildTranscript, MAX_ITEMS } = require('../core-api/ai-organize');

const rows = [
  { id: 'a', title: '想做个健身工具', detail: '想做个健身工具', source_created_at: '2026-12-24T10:00:00Z' },
  { id: 'b', title: '练腿日动作安排', detail: '练腿日动作安排', source_created_at: '2026-12-24T10:05:00Z' },
  { id: 'c', title: '哈哈', detail: '哈哈', source_created_at: '2026-12-24T11:00:00Z' },
];

test('planGroups 接受合法分组并保留全部成员', () => {
  const json = { groups: [
    { title: '健身产品想法', summary: '想做健身工具并安排训练。', direction: '做产品', category: '效率工具', keywords: ['健身'], indexes: [0, 1] },
    { title: '碎念', summary: '', direction: '待定', category: '情绪与噪音', indexes: [2] },
  ] };
  const { groups, repaired } = planGroups(json, rows);
  assert.equal(groups.length, 2);
  assert.equal(repaired, 0);
  assert.deepEqual(groups[0].items.map(i => i.id), ['a', 'b']);
  assert.equal(groups[1].category, '情绪与噪音');
});

test('重复编号只归第一次，遗漏编号兜底成组，不丢素材', () => {
  const json = { groups: [
    { title: 'x', indexes: [0, 0, 99] },
  ] };
  const { groups, repaired } = planGroups(json, rows);
  const assigned = groups.flatMap(g => g.items.map(i => i.id)).sort();
  assert.deepEqual(assigned, ['a', 'b', 'c']);
  assert.ok(repaired >= 2);
});

test('非法分类回退到关键词规则且标题为空时有占位', () => {
  const json = { groups: [{ title: '', summary: '', direction: '瞎编', category: 'x', indexes: [0] }] };
  const { groups } = planGroups(json, rows);
  assert.equal(groups[0].direction, '做产品');
  assert.ok(groups[0].title.length > 0);
});

test('模型未返回分组时抛错，不产生空整理', () => {
  assert.throws(() => planGroups(null, rows), /有效分组/);
  assert.throws(() => planGroups({ groups: [] }, rows), /有效分组/);
});

test('transcript 带编号且素材上限为 400', () => {
  const text = buildTranscript(rows);
  assert.match(text, /\[0\]/);
  assert.match(text, /练腿日/);
  assert.equal(MAX_ITEMS, 400);
});
