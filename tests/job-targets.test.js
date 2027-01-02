const test = require('node:test');
const assert = require('node:assert/strict');
const {targets}=require('../core-api/job-targets');
const base={company:'样本',title:'JavaScript 前端',note:'Web 架构',city:'深圳',backend:'未明示',direction:'前端',pay:'25-40K'};
const screen=rows=>targets({jobs:rows.map((x,i)=>({ ...base,url:'https://www.zhipin.com/job_detail/'+i,...x }))}).jobs;
test('tiers use lower monthly bound only',()=>{
  assert.deepEqual(screen(['19-30K','20-25K','24-40K·16薪','25-25K','50-30K','面议',''].map(pay=>({pay}))).map(j=>j.tier),['兼容','兼容','主投','待核薪']);
});
test('reject unrelated, staffing, strong backend and unsafe sources',()=>{
  assert.equal(screen([{city:'北京'},{company:'外包服务商'},{title:'客户现场前端'},{note:'外派驻场'},{note:'全国技术支持'},{title:'资深Java开发'},{backend:'强'},{url:'https://zhipin.com.example.org'},{evidence:'javascript:alert(1)'}]).length,0);
});
test('mobile and web duplicate count once, private fields omitted',()=>{
  const rows=screen([{resume:'private'},{url:'https://m.zhipin.com/job_detail/0'}]);
  assert.equal(rows.length,1);
  assert(!('resume' in rows[0]));
});
test('a listing page can support several distinct vacancies but not duplicates',()=>{
  const url='https://m.zhipin.com/zhaopin/example/';
  assert.equal(screen([{url},{url},{url,title:'前端架构师'}]).length,2);
});
test('targets reads the separate snapshot without requests or resume data',async()=>{
  const fs=require('node:fs'),path=require('node:path');
  const dir=fs.mkdtempSync(path.join(require('node:os').tmpdir(),'target-test-'));
  try {
    const api=require('../core-api/clean-jobs').create(dir,()=>{throw Error('unexpected network')},dir);
    const read=()=>api.handle({op:'targets'});
    assert.deepEqual((await read()).jobs,[]);
    fs.writeFileSync(path.join(dir,'job-targets.json'),JSON.stringify({jobs:[{...base,url:'https://hr.163.com/job-detail.html?id=1'}]}));
    assert.equal((await read()).jobs[0].tier,'主投');
  } finally {fs.rmSync(dir,{recursive:true,force:true})}
});
