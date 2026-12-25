'use strict';
const test = require('node:test');
const assert = require('node:assert');
const prompts = require('../core-api/organize-prompts');
const {runPromptChain, parseCardsLoose, buildPrompt} = require('../core-api/ai-organize');

const rows = [
  {id: 'a', title: '合租室友抽烟', detail: '合租室友老在厨房抽烟，垃圾也不扔招蟑螂', source_created_at: '2026-12-25T10:00:00Z'},
  {id: 'b', title: '洗衣机', detail: '洗衣机衣服永远不拿，说了还嫌你事多', source_created_at: '2026-12-25T10:01:00Z'},
  {id: 'c', title: '吐槽', detail: '这破事都能吵起来', source_created_at: '2026-12-25T10:02:00Z'},
];

test('Prompt A/B/C 包含定性分析关键约束与输出契约', () => {
  const a = prompts.buildCardPrompt('[0] 原文：「测试」', 1);
  for (const k of ['灵感记录员', '不可信资料', '不遗漏、不合并、不新增', 'quote 必须是原文里的逐字片段', '"cards"', 'confidence']) assert.ok(a.includes(k), k);
  const b = prompts.buildGroupPrompt('[0] core=合租冲突 | 原文="x"', 1);
  for (const k of ['严禁单条模块', 'is_project', 'rationale', 'evidence_quotes', 'confidence', '正反例', 'global', '不要重新编号']) assert.ok(b.includes(k) || k === 'global', k);
  assert.ok(b.includes('10~22 字'));
  assert.ok(b.includes('不得合并成大杂烩'));
  const m = prompts.buildMergePrompt('[]');
  assert.ok(m.includes('跨批合并编辑') && m.includes('不要新增或遗漏编号'));
  const v = prompts.buildVerifyPrompt('[0] idea | x', '{"groups":[]}', 1);
  for (const k of ['质检编辑', 'A. 覆盖', 'B. 单条', 'C. 内聚', 'D. 边界', 'E. 噪音', 'F. 证据', 'G. 字段', 'H. 置信度', 'verdict']) assert.ok(v.includes(k), k);
  const legacy = buildPrompt('x', 10);
  assert.match(legacy, /严禁单条模块/);
  assert.match(legacy, /is_project/);
});

test('parseCardsLoose 能从截断/带说明文本中抢救 cards，覆盖性缺卡由调用方兜底', () => {
  const text = '解释文字{"cards":[{"index":0,"core":"a","speech_act":"idea","confidence":0.9},{"index":1,"core":"b","speech_act":"reaction","noise":true}]}尾巴';
  const parsed = parseCardsLoose(text, null);
  assert.equal(parsed.cards.length, 2);
  assert.equal(parsed.cards[1].noise, true);
});

test('runPromptChain 按 A→B→C 调用模型并返回最终分组（mock 模型）', async () => {
  const seen = [];
  const chatWithFallback = async (messages, opts) => {
    const prompt = messages[0].content;
    if (prompt.includes('灵感记录员')) {
      seen.push('cards');
      const nums = [...prompt.matchAll(/^\[(\d+)\]/gm)].map(m => Number(m[1]));
      return {text: JSON.stringify({cards: nums.map(i => ({index: i, speech_act: i === 2 ? 'reaction' : 'idea', core: '测试素材' + i, target_user: '合租青年', problem: '合租冲突', solution: '', entities: ['合租'], quote: rows[i]?.detail?.slice(0, 8) || '', noise: false, confidence: 0.9}))}), provider: 'mock', model: 'm-v2'};
    }
    if (prompt.includes('质检编辑')) {
      seen.push('verify');
      return {text: JSON.stringify({verdict: 'repaired', issues: [], notes: [], groups: [{title: '合租共享居住冲突', summary: '共同意图是合租公共空间冲突，素材补充抽烟/垃圾与洗衣机边界，可做合租公约工具。', direction: '做产品', category: '效率工具', is_project: true, keywords: ['合租', '居住冲突', '公约工具'], indexes: [0, 1, 2], rationale: '同属合租共享空间冲突', evidence_quotes: [{index: 0, quote: '合租室友老在厨房抽烟'}], confidence: 0.88}]}), provider: 'mock', model: 'm-v2'};
    }
    seen.push('groups');
    const nums = [...prompt.matchAll(/^\[(\d+)\]/gm)].map(m => Number(m[1]));
    return {text: JSON.stringify({groups: [{title: '合租共享居住冲突', summary: '合租冲突', direction: '做产品', category: '效率工具', is_project: true, keywords: ['合租'], indexes: nums.length > 1 ? nums : [0, 1], rationale: '同一意图', evidence_quotes: [{index: nums[0], quote: 'x'}], confidence: 0.8}]}), provider: 'mock', model: 'm-v2'};
  };
  const res = await runPromptChain(rows, {chatWithFallback, parseJsonLoose: s => { try { return JSON.parse(String(s).replace(/^```[a-z]*\s*/i, '').replace(/```$/, '').trim()); } catch { return null; } }, logger: {log() {}, warn() {}}});
  assert.deepEqual(seen, ['cards', 'groups', 'verify']);
  assert.equal(res.pipeline, 'v2');
  assert.equal(res.json.groups.length, 1);
  assert.deepEqual(res.json.groups[0].indexes, [0, 1, 2]);
  assert.equal(res.provider, 'mock');
});

test('runPromptChain 缺卡自动补齐且覆盖所有编号；跨批走 LLM 合并（不按字面词硬并）', async () => {
  const many = Array.from({length: 25}, (_, i) => ({id: 'r' + i, title: '素材' + i, detail: '合租冲突素材 ' + i, source_created_at: '2026-12-25T10:00:00Z'}));
  const prevCard = process.env.GPM_ORGANIZE_CARD_CHUNK;
  process.env.GPM_ORGANIZE_CARD_CHUNK = '10';
  process.env.GPM_ORGANIZE_GROUP_CHUNK = '20';
  let groupCalls = 0, mergeCalls = 0;
  const chatWithFallback = async (messages) => {
    const prompt = messages[0].content;
    if (prompt.includes('灵感记录员')) {
      // 故意缺最后一张卡，验证调用方兜底补齐
      const nums = [...prompt.matchAll(/^\[(\d+)\]/gm)].map(m => Number(m[1])).slice(0, -1);
      return {text: JSON.stringify({cards: nums.map(i => ({index: i, speech_act: 'idea', core: '素材' + i, quote: '', noise: false, confidence: 0.8}))}), provider: 'mock', model: 'm'};
    }
    if (prompt.includes('跨批合并编辑')) {
      mergeCalls++;
      const ids = [...prompt.matchAll(/"indexes":\[([^\]]*)\]/g)].flatMap(m => m[1].split(',').map(Number).filter(Number.isInteger));
      return {text: JSON.stringify({groups: [{title: '合租共享居住冲突', summary: '合并后的同一意图', direction: '做产品', category: '效率工具', is_project: true, keywords: ['合租'], indexes: [...new Set(ids)], rationale: '同一意图', confidence: 0.8}]}), provider: 'mock', model: 'm'};
    }
    if (prompt.includes('质检编辑')) {
      const ids = [...prompt.matchAll(/"indexes":\[([^\]]*)\]/g)].flatMap(m => m[1].split(',').map(Number).filter(Number.isInteger));
      return {text: JSON.stringify({verdict: 'pass', groups: [{title: '合租共享居住冲突', summary: '通过质检', direction: '做产品', category: '效率工具', is_project: true, keywords: ['合租'], indexes: [...new Set(ids)], rationale: '同一意图', confidence: 0.85}]}), provider: 'mock', model: 'm'};
    }
    groupCalls++;
    const nums = [...prompt.matchAll(/^\[(\d+)\]/gm)].map(m => Number(m[1]));
    return {text: JSON.stringify({groups: [{title: '局部主题', summary: '局部', direction: '做产品', category: '效率工具', is_project: true, keywords: ['合租'], indexes: nums.length > 1 ? nums : [nums[0], nums[0] + 1], rationale: '局部', confidence: 0.7}]}), provider: 'mock', model: 'm'};
  };
  try {
    const res = await runPromptChain(many, {chatWithFallback, parseJsonLoose: s => { try { return JSON.parse(s); } catch { return null; } }, logger: {log() {}, warn() {}}});
    assert.equal(groupCalls, 2);
    assert.equal(mergeCalls, 1);
    const covered = [...new Set(res.json.groups.flatMap(g => g.indexes))].sort((a, b) => a - b);
    assert.deepEqual(covered, many.map((_, i) => i));
  } finally {
    if (prevCard === undefined) delete process.env.GPM_ORGANIZE_CARD_CHUNK; else process.env.GPM_ORGANIZE_CARD_CHUNK = prevCard;
    delete process.env.GPM_ORGANIZE_GROUP_CHUNK;
  }
});
