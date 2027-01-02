const test = require('node:test');
const assert = require('node:assert/strict');
const {targets}=require('../core-api/job-targets');
const base={company:'样本',title:'JavaScript 前端',note:'Web 架构',city:'深圳',backend:'未明示',direction:'前端',pay:'25-40K'};
const screen=rows=>targets({jobs:rows.map((x,i)=>({ ...base,url:'https://www.zhipin.com/job_detail/'+i,...x }))}).jobs;
test('tiers use lower monthly bound only',()=>{
  assert.deepEqual(screen(['19-30K','20-25K','24-40K·16薪','25-25K','50-30K','面议',''].map(pay=>({pay}))).map(j=>j.tier),['兼容','兼容','主投','待核薪']);
});
test('remote rows use the reviewed RMB monthly lower bound',()=>{
  const rows=screen([
    {city:'远程',company:'FlexQ',title:'Contract Full-Stack Engineer',pay:'$45–60/时 ≈ 51–68K/月',rmbK:51,url:'https://himalayas.app/companies/flexq/jobs/x'},
    {city:'远程',company:'Canonical',title:'Web Frontend Engineer',pay:'$48–70K/年 ≈ 28–41K/月',rmbK:28,url:'https://himalayas.app/companies/canonical/jobs/y'},
    {city:'远程',company:'低薪',title:'前端',pay:'$10/时 ≈ 11K/月',rmbK:11,url:'https://himalayas.app/companies/x/jobs/z'},
    {city:'远程',company:'无薪',title:'Senior Web Engineer',pay:'',url:'https://himalayas.app/companies/canonical/jobs/w'},
    {city:'远程',company:'非白名单',title:'前端',pay:'$30/时',rmbK:30,url:'https://example.com/jobs/1'},
    {city:'远程',company:'缺折算',title:'前端',pay:'$30/时',url:'https://himalayas.app/companies/x/jobs/q'},
    {city:'远程',company:'多填折算',title:'前端',pay:'',rmbK:30,url:'https://himalayas.app/companies/x/jobs/r'},
  ]);
  assert.deepEqual(rows.map(j=>[j.company,j.tier]),[['FlexQ','主投'],['Canonical','主投'],['无薪','待核薪']]);
  assert.equal(rows[0].rmbK,51);
  assert(!('rmbK' in rows[2]));
});
test('official career sites are accepted for the four cities',()=>{
  const rows=screen([
    {city:'上海',company:'携程',title:'前端开发工程师',url:'https://job.ctrip.com/#/experienced/jobList?fromId=MJ031490'},
    {city:'深圳',company:'美团',title:'前端开发工程师',url:'https://zhaopin.meituan.com/web/position/detail?highlightType=social&jobUnionId=1'},
    {city:'杭州',company:'蚂蚁集团',title:'前端开发工程师',url:'https://talent.antgroup.com/off-campus-position?positionId=1&lang=zh'},
    {city:'杭州',company:'具影智能',title:'前端研发工程师',url:'https://www.joiningsim.com/pages/careers/frontend-engineer.html'},
  ]);
  assert.equal(rows.length,4);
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
