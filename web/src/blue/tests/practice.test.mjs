import { test } from 'node:test';
import assert from 'node:assert/strict';
import { examples, sampleRatings, ready, compare, report, blankReview, decodeReview, encodeReview } from '../src/practiceModel.ts';
test('虚构样本的人工引文和中英文逐句对应',()=>{
 for(const m of examples){
  const pair=sampleRatings(m);
  assert.equal(m.text.length,m.english.length);
  assert.ok(compare(m,pair).some(r=>r.different&&r.probe));
  assert.ok(report(m,pair,[],true).includes('内置反馈示例'));
  for(const r of [0,1])assert.deepEqual(decodeReview(encodeReview(m,r,pair[r]),m,r),pair[r]);
 }
});
test('缺证据和引文越界不能通过，区分角色、案例及演示',()=>{
 const m=examples[0],rows=sampleRatings(m)[0];
 assert.equal(ready({level:0,line:-1},5),true);
 assert.equal(ready({level:2,line:-1},5),false);
 assert.throws(()=>compare(m,[blankReview(),rows]));
 for(const data of ['{}',encodeReview(m,0,rows,true),encodeReview(m,1,rows),encodeReview(examples[1],0,rows),encodeReview(m,0,[...rows.slice(0,3),{level:2,line:5}])])assert.throws(()=>decodeReview(data,m,0));
});
test('等级相同但证据不同要复核，没听到则保留问题',()=>{
 const m=examples[2];
 const [first]=sampleRatings(m);
 const second=structuredClone(first);
 second[0].line=1;
 second[1]=first[1]={level:0,line:-1};
 const r=compare(m,[first,second]);
 assert.equal(r[0].different,true);
 assert.equal(r[1].different,false);
 assert.equal(r[1].probe,true);
});
