'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { prepare } = require('../scripts/import-desire');

function report() {
  return {
    date: '2026-12-27', private_notes: 'ignored', sources: [['https://example.org/review', '测试来源'], ['https://example.org/unrelated', '其他材料']],
    desire: [{ id: 'test-1', date: '2026-12-26', product: 'A', kind: '付费自述', behavior: '为体验付费',
      compare: '本人提及免费', observation: '已付费', alternative: '免费版', limit: '未核查账单', refs: [1], author: 'ignored' }],
  };
}

test('desire import is a projection and a second pass preserves the references', () => {
  const data = report();
  data.desire[0].refs = [2, 2];
  const p = prepare(data);
  assert.deepEqual(p.sources, [data.sources[1]]);
  assert.deepEqual(p.desire[0].refs, [1]);
  assert.equal(JSON.stringify(p).includes('ignored'), false);
  assert.deepEqual(prepare(p), p);
});

test('desire import rejects duplicate or broken evidence', () => {
  for (const url of ['javascript:alert(1)', 'http://example.org', 'https://127.0.0.1/a', 'https://user@example.org/', 'https://x.example/?token=test']) {
    const data = report();
    data.sources[0][0] = url;
    assert.throws(() => prepare(data));
  }
  for (const invalid of [{ id: 'bad/id' }, { date: '2026-12-28' }, { date: '2026-02-30' }, { refs: [0] },
    { refs: [3] }, { refs: [true] }, { refs: [] }, { kind: '成交' }, { behavior: '其他' }, { limit: '' }]) {
    const data = report();
    Object.assign(data.desire[0], invalid);
    assert.throws(() => prepare(data));
  }
  const data = report();
  data.desire.push({ ...data.desire[0], id: 'TEST-1' });
  assert.throws(() => prepare(data), /重复/);
});

test('filters survive copied URLs and distinguish buyer comparisons, counterexamples and tasks', async () => {
  const { desireHref, desireState, matchesScope, matchDesire, opposite, questHref } = await import('../web/src/desire.ts');
  const { matchesMarket } = await import('../web/src/questRanking.ts');
  const e = { ...report().desire[0], tasks: [] };
  const counter = { ...e, id: 'c', kind: '反例', tasks: [{ title: '演示任务' }] };
  const rest = [{ ...e, id: 'b', product: 'B', kind: '反例' }, { ...e, id: 'd', compare: '外部对照' }];
  const rows = [e, counter, ...rest];
  assert.deepEqual(rows.filter(r => matchesScope(r, '本人对照')), [e]);
  assert.deepEqual(rows.filter(r => matchesScope(r, '已关联')), [counter]);
  assert.deepEqual(opposite(rows, e), [counter]);
  assert.deepEqual(opposite(rows, counter), [e, rest[1]]);
  assert.equal(matchesMarket({ desire_count: 1 }, 'desire'), true);
  assert.equal(matchesMarket({ project: '欲望雷达' }, 'desire'), false);
  const params = { behavior: '为体验付费', q: '演示', scope: '反例', item: 'c', task: 't+1' };
  const url = new URL(desireHref(params), 'https://example.org');
  assert.equal(url.hash, '#radar');
  assert.deepEqual(desireState(url.search), params);
  assert.deepEqual(matchDesire(rows, params), [counter]);
  assert.equal(questHref('t+1'), '/radar?quest=t%2B1#quests');
  assert.equal(desireState('?scope=unknown').scope, '全部');
});
