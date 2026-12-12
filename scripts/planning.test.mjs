import test from 'node:test';
import assert from 'node:assert/strict';
import { shift, tasksFor, daily, budget } from '../web/src/components/planning.ts';

const step = attrs => ({kind:'step', ...attrs});
const tasks = tasksFor({ snapshots: {
  财经: { meta:{ start:'2026-12-31' }, nodes:{
    a:step({time:'D0 下午-D3',minutes:30}), b:step({time:'D1',minutes:15}),
    c:step({planDate:'', time:'D0'}), d:step({time:'D1',status:'skipped',minutes:200}),
  },edges:[{from:'a',to:'b'}]},
  其他: { nodes:{
    a:step({planDate:'2027-01-01',track:'ai',minutes:70,status:'doing'}),
    f:step({time:'D2'}), g:step({time:'2027-01-01',status:'blocked'}),
    h:step({time:'D0',planDate:'2027-01-02',status:'done',minutes:10})
  },edges:[]}
}});
test('local calendar boundaries and D offsets',()=>{
  assert.equal(shift('2024-02-28',1),'2024-02-29');
  assert.equal(tasks[0].end,'2027-01-03');
  assert.equal(tasks[2].day,'');
  assert.equal(tasks[5].day,'');
});
test('same keys in different snapshots, blockers and priority',()=>{
  assert.deepEqual(daily(tasks,'2027-01-01').map(t=>t.snapshot),['其他','财经']);
  assert.equal(tasks[1].needs.length,1);
});
test('minutes counted once per start, excludes skipped and reports missing',()=>{
  assert.deepEqual(budget(tasks,'2026-12-31','2027-01-06'),{ai:70,finance:45,other:10,missing:1});
});
