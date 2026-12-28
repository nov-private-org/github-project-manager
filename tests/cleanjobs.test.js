const test=require('node:test');
const assert=require('node:assert/strict');
const {visible,matches,matchingSkills}=require('../web/src/jobs/rules.ts');
const jobs=require('../web/src/jobs/snapshot.json');
const date='2026-12-28',now=Date.parse(date+'T04:00:00Z');
test('only reviewed employer pages, unique requisitions, dated snapshot',()=>{
  assert.equal(new Set(jobs.map(j=>j.id)).size,77);
  assert.equal(jobs.filter(j=>j.city==='广州').length,30);
  assert.equal(jobs.filter(j=>j.city==='天津').length,47);
  for(const job of jobs){
    assert.equal(new URL(job.url).origin,'https://jobs.standardchartered.com');
    assert.ok(job.url.endsWith('/'+job.id+'-en_GB'));
    assert.ok(visible({...job,source:'official'},'official',date,now));
    assert.ok(!visible({...job,source:'official'},'direct',date,now));
    assert.ok(!visible({...job,source:'official'},'official','2030-01-01',now));
  }
});
test('a verified publisher is required, channels separate and inactive for exactly 14 days is hidden',()=>{
  const current={...jobs[0],source:'direct',verified:true,activeAt:new Date(now-14*86400000+1).toISOString()};
  assert.ok(visible(current,'direct',date,now));
  assert.ok(!visible(current,'direct',date,now+1));
  for(const patch of [{verified:false},{activeAt:null},{activeAt:'invalid'},{activeAt:'2030-01-01'},{source:'headhunter'}]){
    assert.ok(!visible({...current,...patch},'direct',date,now));
  }
  assert.ok(visible({...current,source:'headhunter'},'headhunter',date,now));
});
test('multi-keyword filtering and local skill matching',()=>{
  const job={...jobs[0],skills:['Java','JavaScript','AI','C++']};
  assert.ok(matches(job,'广州 java'));
  assert.ok(!matches(job,'天津 java'));
  assert.deepEqual(matchingSkills(job,'JavaScript C++ email'),['JavaScript','C++']);
});
