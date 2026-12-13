import test from 'node:test';
import assert from 'node:assert/strict';
import {eveningKey,lanes,stepFor,splitSnapshots,focusIndex,launchSteps} from '../web/src/components/eveningPlan.ts';

test('launch cursor persists independently of the evening and can be undone',()=>{
  assert.match(launchSteps[focusIndex(null)][0],/签约/);
  assert.equal(focusIndex('0',1),1);
  assert.match(launchSteps[focusIndex('1')][0],/沙箱/);
  assert.equal(focusIndex('1',-1),0);
  assert.equal(focusIndex('0',-1),0);
  assert.equal(focusIndex(String(launchSteps.length),1),launchSteps.length);
  for(const value of ['NaN','1.5','999','-2']) assert.equal(focusIndex(value),0);
});

test('three blocks fit before midnight, review belongs to prior evening',()=>{
  assert.deepEqual(lanes.map(l=>l.minutes),[30,60,120]);
  assert.equal(eveningKey(new Date(2027,0,1,0,29)),'2026-12-31');
  assert.equal(eveningKey(new Date(2027,0,1,0,30)),'2027-01-01');
});
test('advance independently once per completed evening, no backlog',()=>{
  const log={'2026-12-13':{done:{sport:true}}};
  const [,video,sport]=lanes;
  assert.equal(stepFor(sport,log,'2026-12-13'),sport.steps[0]);
  assert.equal(stepFor(sport,log,'2026-12-19'),sport.steps[1]);
  assert.equal(stepFor(video,log,'2026-12-19'),video.steps[0]);
});
test('only the three selected snapshots are pinned, preserve all others',()=>{
  const names=['体育产品','想法·测试',...lanes.map(l=>l.snapshot).reverse()];
  const {main,rest}=splitSnapshots(names);
  assert.deepEqual(main,lanes);
  assert.deepEqual(rest,names.slice(0,2));
});
