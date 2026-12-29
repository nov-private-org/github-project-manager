const test = require('node:test');
const assert = require('node:assert/strict');
const data = require('../core-api/quest-economics.json');

test('snapshot has 44 complete, finite projections', () => {
  assert.equal(Object.keys(data).length, 44);
  for (const e of Object.values(data)) {
    assert.ok(e.hours > 0 && Number.isFinite(e.net) && e.reserve >= 0 && e.reason && e.verdict);
  }
});

test('hourly ranking distinguishes losses, opt-outs and missing data', async () => {
  const { rankQuests } = await import('../web/src/questRanking.ts');
  const rows = [{id:'unknown'}, {id:'excluded', economics:{net:100,hours:1,verdict:'偏好排除'}},
    {id:'loss', economics:{net:-3,hours:3}}, {id:'slow',economics:{net:60,hours:30}},
    {id:'fast',economics:{net:30,hours:2}}];
  assert.deepEqual(rankQuests(rows,'rank').map(r=>r.id), ['fast','slow','loss','excluded','unknown']);
  assert.equal(rankQuests(rows,'hours')[0].id,'excluded');
  assert.equal(rankQuests(rows,'net')[1].id,'slow');
  assert.equal(rows[0].id,'unknown');
});

test('all quests follows server pagination without repeating task ids', async () => {
  const { allQuests } = await import('../web/src/questRanking.ts');
  const rows = await allQuests(async url => ({total:201,quests:url.endsWith('offset=0')
    ? Array.from({length:200}, (_,id)=>({id})) : [{id:200}]}));
  assert.equal(rows.length,201);
});

test('every data column sorts in both directions, with stable ranks and missing values last', async () => {
  const { orders, rankQuests } = await import('../web/src/questRanking.ts');
  const a = {title:'A2', status:'available', economics:{net:0,hours:10,verdict:'A'},priority_eval:{score:2}};
  const b = {title:'A10', status:'claimed', economics:{net:6,hours:12,verdict:'B'},priority_eval:{score:9}};
  for (const key of orders) {
    const asc = key === 'rank' ? [b,a] : [a,b];
    assert.deepEqual(rankQuests([b,a],key,'ascend'), asc);
    assert.deepEqual(rankQuests([a,b],key,'descend'), [...asc].reverse());
    if (!['title','status'].includes(key)) {
      for (const dir of ['ascend','descend']) assert.equal(rankQuests([{},a,b],key,dir).at(-1).title,undefined);
    }
  }
});

test('99 reviewed tasks have a single disposition and all merged references resolve', () => {
  const { economics, screening, project } = require('../core-api/quest-projection');
  assert.equal(Object.keys(economics).length,74);
  assert.equal(Object.keys(screening).length,69);
  for (const [id,s] of Object.entries(screening)) {
    assert.equal(economics[id],undefined);
    if (s.parent) assert.ok(economics[s.parent]);
  }
  for (const e of Object.values(economics).filter(x => x.product)) {
    assert.ok(e.low <= e.net && e.net <= e.high && e.hours > 0 && e.source.startsWith('https://'));
  }
  assert.deepEqual(project([100,500,20,80,0,10,1,11,2]), {net:-420, hours:124, reserve:720});
  assert.deepEqual(project([100,0,0,100,50,0,1,11,2]), {net:500,hours:5,reserve:0});
});

test('every scenario has traceable market evidence, filterable independently of its forecast', async () => {
  const { economics } = require('../core-api/quest-projection');
  const { market, matchesMarket } = await import('../web/src/questRanking.ts');
  const kinds = new Set(['成交','众筹','相邻','报价','替代']);
  assert.deepEqual(Object.keys(require('../core-api/quest-evidence.json')).sort(), Object.keys(economics).sort());
  for (const row of Object.values(economics)) {
    const q = { economics: row }, e = row.evidence;
    assert.ok(e.date && kinds.has(e.kind) && e.headline && e.fact && e.growth && e.entry);
    assert.ok(e.sources.length && e.sources.every(s => new URL(s).protocol === 'https:'));
    assert.equal(market(q), e.kind + ' · ' + e.headline);
    assert.ok(matchesMarket(q, 'products') && matchesMarket(q, e.kind));
    assert.equal(matchesMarket(q, '成交'), e.kind === '成交');
  }
  assert.ok(matchesMarket({}, '') && !matchesMarket({}, 'products'));
});

test('today caps decisions, keeps completed slots empty, rotates pending items and preserves review priority', async () => {
  const { dailyQueue } = await import('../web/src/questRanking.ts');
  const rows = Array.from({ length: 189 }, (_, i) => ({
    id: String(i), status: 'pending_approval', economics: { hours: 1, net: i },
  }));
  rows[188].economics.verdict = '偏好排除';
  rows[187].status = 'completed';
  rows[0].status = 'submitted';
  const first = dailyQueue(rows, '2026-12-29');
  assert.deepEqual(first.ids, ['0', '186', '185']);
  rows[186].status = 'available';
  assert.equal(dailyQueue(rows, '2026-12-29', first), first);
  assert.deepEqual(dailyQueue(rows, '2026-12-30', first).ids, ['0', '184', '183']);
  assert.deepEqual(dailyQueue([], '2026-12-30').ids, []);
});
