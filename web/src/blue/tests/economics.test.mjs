import {test} from 'node:test';
import assert from 'node:assert/strict';
import rows from '../src/rank19.json' with {type:'json'};
import {project,defaults} from '../src/economics.ts';

test('19 independent product cases and matching scenario inputs',()=>{
 const expected={8:15834,4:5998,1:6851.28,15:2716.15,11:2710.28,7:1749,102:782.4,22:912.50,36:491.20,31:-83.75,17:-668.80,26:-1080,39:-2198.40,41:-3462.20,119:-3849,29:-5520,5:35500,27:4200,35:-3300};
 assert.equal(new Set(rows.map(r=>r.id)).size,19);
 for(const r of rows){
  assert.ok(r.sources.length>=2 && r.sources.every(s=>new URL(s).protocol==='https:'));
  assert.ok(Math.abs(project(r).net-expected[r.id])<.51,r.title+' '+project(r).net);
  for(const scenario of [0,1,2]){
   const sim=project(r,{...defaults,scenario});
   assert.equal(sim.months.length,12);
   assert.ok(Math.abs(sim.months.at(-1).balance-sim.net)<1e-6);
   assert.ok(sim.goals.every(g=>g.feasible===null||g.feasible===(g.effort<=120)));
  }
 }
});
test('interview price, time and acquisition constraints',()=>{
 const r=rows.find(r=>r.id===8);
 const initial=project(r);
 assert.equal(initial.floor,671);assert.equal(initial.capacity,26);
 assert.equal(initial.hours,744);assert.equal(initial.ceiling,5530.5);assert.equal(initial.goals[1].quantity,46);
 assert.equal(project({...r,price:670}).halves[0].after,0);
 assert.ok(project({...r,price:671}).halves.every(h=>h.after>0));
 const cost=project(r,{...defaults,extraMinutes:30,extraCash:20});
 assert.equal(cost.hours,788);assert.equal(cost.net,15834-20*88);
});
test('no repeat acquisition costs for retained paid accounts and no volume proxy for ads',()=>{
 const r=rows.find(r=>r.id===1);
 assert.equal(project(r).added,180);
 assert.equal(project(r).goals[1].quantity,453);
 assert.equal(project(r).goals[1].newBuyers,55);
 assert.ok(Math.abs(project(r).net-project(r,{...defaults,extraCash:20}).net-3600)<1e-6);
 assert.equal(project(rows.find(r=>r.id===29)).ceiling,null);
 assert.equal(project(rows.find(r=>r.id===35)).goals[1].quantity,null);
});
