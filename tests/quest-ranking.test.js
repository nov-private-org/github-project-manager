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
  assert.deepEqual(rankQuests(rows,'value').map(r=>r.id), ['fast','slow','loss','excluded','unknown']);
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
