'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { planGroups, buildTranscript, MAX_ITEMS } = require('../core-api/ai-organize');

const rows = [
  { id: 'a', title: '想做个健身工具', detail: '想做个健身工具', source_created_at: '2026-12-24T10:00:00Z' },
  { id: 'b', title: '练腿日动作安排', detail: '练腿日动作安排', source_created_at: '2026-12-24T10:05:00Z' },
  { id: 'c', title: '哈哈', detail: '哈哈', source_created_at: '2026-12-24T11:00:00Z' },
];

test('planGroups 合并单条组，严禁产生单条成员模块', () => {
  const json = { groups: [
    { title: '健身产品想法', summary: '想做健身工具并安排训练。', direction: '做产品', category: '效率工具', keywords: ['健身'], indexes: [0, 1] },
    { title: '碎念', summary: '', direction: '待定', category: '情绪与噪音', indexes: [2] },
  ] };
  const { groups } = planGroups(json, rows);
  assert.equal(groups.length, 1);
  assert.ok(groups.every(g => g.items.length >= 2));
  assert.deepEqual(groups[0].items.map(i => i.id), ['a', 'b', 'c']);
});

test('多条独立组保留，is_project 显式值与默认值正确', () => {
  const four = [...rows, { id: 'd', title: '另一个选题', detail: '做一条短视频', source_created_at: '2026-12-24T11:10:00Z' }];
  const json = { groups: [
    { title: '健身产品想法', direction: '做产品', category: '效率工具', is_project: true, indexes: [0, 1] },
    { title: '自媒体选题', direction: '做自媒体', category: '选题文案', is_project: false, indexes: [2, 3] },
  ] };
  const { groups } = planGroups(json, four);
  assert.equal(groups.length, 2);
  assert.equal(groups[0].is_project, true);
  assert.equal(groups[1].is_project, false);

  // 模型漏填 is_project 时：做产品默认 true，做自媒体默认 false
  const g2 = planGroups({ groups: [
    { title: '产品', direction: '做产品', category: 'AI 工具', indexes: [0, 1] },
    { title: '选题', direction: '做自媒体', category: '选题文案', indexes: [2, 3] },
  ] }, four).groups;
  assert.equal(g2[0].is_project, true);
  assert.equal(g2[1].is_project, false);
});

test('重复编号只归第一次，遗漏编号并入已有组而非单条兜底，不丢素材', () => {
  const json = { groups: [
    { title: '健身', direction: '做产品', category: '效率工具', indexes: [0, 0, 99] },
    { title: '闲聊', direction: '待定', category: '情绪与噪音', indexes: [1, 2] },
  ] };
  const { groups, repaired } = planGroups(json, rows);
  const assigned = groups.flatMap(g => g.items.map(i => i.id)).sort();
  assert.deepEqual(assigned, ['a', 'b', 'c']);
  assert.ok(repaired >= 2);
  assert.ok(groups.every(g => g.items.length >= 2));
});

test('全部编号都未给出时仍聚合为至少含 2 条的组，非法分类回退关键词规则', () => {
  const json = { groups: [{ title: '健身想法', summary: '', direction: '瞎编', category: 'x', indexes: [] }] };
  const { groups } = planGroups(json, rows);
  assert.ok(groups.length >= 1);
  assert.ok(groups.every(g => g.items.length >= 2));
  assert.equal(groups.flatMap(g => g.items.map(i => i.id)).sort().join(','), 'a,b,c');
});

test('模型未返回分组时抛错，不产生空整理', () => {
  assert.throws(() => planGroups(null, rows), /有效分组/);
  assert.throws(() => planGroups({ groups: [] }, rows), /有效分组/);
});

test('buildTranscript 包含图片识别、视频摘要、回复关系与邻近上下文而非裸计数', () => {
  const rich = [{
    id: 'r1', title: '洗衣机', detail: '合租室友洗完衣服不拿出来，厨房垃圾也不丢', kind: 'text', urls: [], attachments:['fixture.png'],
    source_created_at: '2026-12-24T10:00:00Z',
    context: {
      image_insight: '图1：合租群聊吵架截图，室友抱怨厨房有蟑螂',
      reply_text: '有人问为什么不在合租群里立规矩',
      videos: [{ title: '清华博士生做自媒体收入', url: 'https://v.douyin.com/abc', summary: '一句话结论：两年税后约58万' }],
    },
  }];
  const text = buildTranscript(rich);
  assert.match(text, /\[0\]/);
  assert.match(text, /图片识别：图1：合租群聊吵架截图/);
  assert.match(text, /视频摘要《清华博士生做自媒体收入》/);
  assert.match(text, /回复的原话/);
  assert.doesNotMatch(text, /图片\/附件×/);
});

test('提示词要求严禁单条模块并声明 is_project 字段，素材上限 400', () => {
  const { buildPrompt } = require('../core-api/ai-organize');
  const p = buildPrompt('x', 10);
  assert.match(p, /严禁单条模块/);
  assert.match(p, /is_project/);
  assert.equal(MAX_ITEMS, 400);
});
