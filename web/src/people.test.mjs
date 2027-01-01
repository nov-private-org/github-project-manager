import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fields, profiles, peopleProject, peopleTask, openSearch } from './people.ts';

test('每条人物档案有出处和局限，四个方向都有材料', () => {
  assert.equal(new Set(profiles.map(p => p.id)).size, profiles.length);
  for (const field of fields.slice(1)) assert.ok(profiles.some(p => p.fields.includes(field)));
  for (const p of profiles) {
    assert.ok(p.start && p.steps && p.help && p.lesson && p.limits && p.sources.length);
    for (const [,url] of p.sources) assert.equal(new URL(url).protocol, 'https:');
  }
});
test('调研指令按领域生成，保留筛选要求和去重名单', () => {
  const d = peopleTask('程序员', profiles);
  assert.equal(d.project, peopleProject);
  assert.match(d.instruction, /在程序员中/);
  assert.match(d.instruction, /985\/211/);
  assert.match(d.instruction, /不从学历或出身推断智力/);
  assert.match(d.instruction, /待核实/);
  for (const p of profiles) assert.ok(d.instruction.includes(p.name));
  for (const f of fields.slice(1)) assert.ok(peopleTask('全部', profiles).instruction.includes(f));
});
test('同方向已有待领取、搁置或待审报告时回看原任务，完成后可继续', () => {
  const d = peopleTask('AI', profiles);
  for (const status of ['available','claimed','paused','submitted','pending_approval']) {
    const t = {...d,status};
    assert.equal(openSearch([t],d.title),t);
    assert.equal(openSearch([{...t,project:'其他'}],d.title),undefined);
    assert.equal(openSearch([t],peopleTask('自媒体',profiles).title),undefined);
  }
  for (const status of ['completed','cancelled','rejected']) assert.equal(openSearch([{...d,status}],d.title),undefined);
});
