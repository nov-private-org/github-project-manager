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

const {recommend}=require('../web/src/jobs/rules.ts');
const pool=jobs.map(j=>({...j,source:'official'}));
test('one sentence combines city, role, skills, work mode and exclusions',()=>{
  const {rows,criteria}=recommend(pool,'我想在广州做 Java 后端，能居家，不要猎头','');
  assert.ok(criteria.includes('排除猎头'));
  assert.equal(rows.length,4);
  assert.ok(rows.every(({job})=>job.city==='广州'&&job.work.includes('Hybrid')&&job.skills.includes('Java')));
  for(const q of ['深圳 Java','我想在广州做厨师','只要远程','排除广州和天津的产品经理']){
    assert.equal(recommend(pool,q,'').rows.length,0,q);
  }
});
test('mixed evidence and unsupported terms do not imply a verified match',()=>{
  const r=recommend(pool,'广州或天津都可以，想做 Java，月薪两万以上，双休','');
  assert.deepEqual(r.missing,['薪资','加班与休假']);
  assert.deepEqual(new Set(r.rows.map(({job})=>job.city)),new Set(['广州','天津']));
  assert.ok(r.rows.every(({job})=>job.skills.includes('Java')||job.title.includes('Java')));
  assert.equal(recommend(pool,'广州 Java 不要猎头','').rows.length,14);
});
test('resume-first output excludes zero overlap and sorts by overlap, no unrelated default results',()=>{
  const r=recommend(pool,'','后端开发 Java Python SQL');
  assert.ok(r.rows.length>0&&r.rows.length<pool.length);
  assert.ok(r.rows.every((x,i)=>x.hits.length&&(!i||x.hits.length<=r.rows[i-1].hits.length)));
  assert.equal(recommend(pool,'','西点师').rows.length,0);
  assert.equal(recommend(pool,'','不会Java').rows.length,0);
});
