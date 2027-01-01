const {test} = require('node:test');
const assert = require('node:assert/strict');
const {createService} = require('../core-api/service');

test('drawer reads task and related records together without leaking claim fields', async () => {
  const calls = [];
  const service = createService({query: async (sql, params) => {
    calls.push(params);
    return {rows: [{
      id:'t', title:'example', claim_token_hash:'private', prereqs:[], dependents:[],
      arcs:[], events:[{id:'e'}], inspirations:[], module:{id:'m'},
      members:[{id:'i', module_id:'m', triage_status:'grouped', attachments:['a b']}],
    }]};
  }});
  const result = await service.getQuestDetail('t');
  assert.deepEqual(calls,[['t']]);
  assert.equal(result.quest.id,'t');
  assert.ok(!('claim_token_hash' in result.quest));
  assert.deepEqual(result.events,[{id:'e'}]);
  assert.deepEqual(result.module_members[0].attachment_urls,['/inbox-attachment/a%20b']);
});

test('drawer rejects an absent task', async () => {
  const service = createService({query: async () => ({rows:[]})});
  await assert.rejects(service.getQuestDetail('missing'), /任务不存在/);
});

test('按项目精确列出人物调研任务，保留分页与状态条件', async () => {
  const service = createService({query: async (sql, params) => {
    assert.match(sql, /q\.project = \$1 AND q\.status = ANY/);
    assert.deepEqual(params, ['创业雷达 · 寻找牛人', ['available'], 20, 0]);
    return {rows: []};
  }});
  const result = await service.listQuests({project:'创业雷达 · 寻找牛人',status:'available',limit:20});
  assert.equal(result.total,0);
});
