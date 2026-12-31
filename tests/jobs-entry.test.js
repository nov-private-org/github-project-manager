'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const {isJobPage,isJobHub,jobHref} = require('../web/src/jobs/entry.ts');
const {blankEvidenceFilters,matchesEvidence,monthlyCnyFloor,minimumYears,workMode,stated} = require('../web/src/jobs/screen.ts');
const {parseManualLeads,manualListing,mergeManual,withManualLeads,identity} = require('../web/src/jobs/manualLeads.ts');
const {rankReason,currentListing,filterJobs} = require('../web/src/jobs/hubModel.ts');
const at = Date.parse('2026-12-31T16:30:00+08:00');
const row = {title:'合成前端岗位',company:'合成厂商',url:'https://example.org/careers?id=1',city:'广州',pay:'CNY 20,000–30,000 / 月',experience:'3-5年',work:'Remote',skills:['React','TypeScript'],roles:['前端'],updatedAt:'2026-12-29'};
const imported = (patch={})=>parseManualLeads(JSON.stringify([{...row,...patch}]),at)[0];

test('canonical, trailing slash, former query route and licensed/classic entries resolve distinctly',()=>{
  const url=x=>new URL(x,'https://example.org');
  for(const path of ['/jobs','/jobs/','/?view=jobs','/jobs?tab=resume','/?view=jobs&detail=legacy']){
    assert.equal(isJobPage(url(path)),true);assert.equal(isJobHub(url(path)),true);
  }
  for(const path of ['/jobs?mode=classic','/jobs?scope=licensed','/?view=jobs&scope=licensed']){
    assert.equal(isJobPage(url(path)),true);assert.equal(isJobHub(url(path)),false);
  }
  for(const path of ['/jobs-archive','/shop','/?view=rental','/?view=shop','/radar'])assert.equal(isJobPage(url(path)),false);
  assert.equal(jobHref(),'/jobs');
  assert.equal(jobHref('resume',{view:'jobs',cv:'test'}),'/jobs?cv=test&tab=resume');
  assert.equal(jobHref('search',{detail:'test/1',tab:'resume'}),'/jobs?detail=test%2F1');
});

test('explicit CNY monthly floors preserve units and reject ambiguous currencies, maxima and cycles',()=>{
  assert.equal(monthlyCnyFloor('CNY 20,000–30,000 / 月'),20000);
  assert.equal(monthlyCnyFloor('人民币 2–3万/月'),20000);
  assert.equal(monthlyCnyFloor('RMB 25k 起 / 月'),25000);
  for(const v of ['USD 20000 / 月','CNY 300000 / 年','20–30K','¥20000/月','CNY 最高 30000 / 月','CNY 30-20万/月','面议','未披露','',undefined])
    assert.equal(monthlyCnyFloor(v),null);
});
test('experience lower-bound inference is limited to explicit single range and no-experience wording',()=>{
  for(const [input,n] of [['3-5年',3],['5年以上',5],['2.5 years',2.5],['不限',0]])assert.equal(minimumYears(input),n);
  for(const v of ['高级','应届生','5年管理经验+3年React','未知','',undefined])assert.equal(minimumYears(v),null);
});
test('filter intersects stated salary, experience, work, source and source date; unknown stays unknown',()=>{
  const j=manualListing(imported());
  const f={...blankEvidenceFilters,salary:'known',salaryFloor:18000,experience:'known',years:3,work:'remote',source:j.sourceName,updated:'7'};
  assert.equal(matchesEvidence(j,f,at),true);
  for(const patch of [{salaryFloor:21000},{years:2},{work:'onsite'},{source:'other'},{salary:'unknown'},{updated:'unknown'}])
    assert.equal(matchesEvidence(j,{...f,...patch},at),false);
  const missing=manualListing(imported({pay:'',experience:'',work:'',updatedAt:''}));
  assert.equal(matchesEvidence(missing,{...blankEvidenceFilters,salary:'unknown',experience:'unknown',work:'unknown',updated:'unknown'},at),true);
  assert.equal(matchesEvidence(missing,{...blankEvidenceFilters,salaryFloor:10000},at),false);
  assert.equal(matchesEvidence(missing,{...blankEvidenceFilters,years:5},at),false);
  assert.equal(stated('面议'),false);
  assert.equal(workMode('远程/坐班'), 'unknown');
  assert.equal(workMode('不支持远程'), 'unknown');
  assert.equal(workMode('Hybrid'), 'hybrid');
});
test('JSON import strict schema, safe public link, date, size and item limits',()=>{
  assert.equal(parseManualLeads(JSON.stringify({jobs:[row]}),at).length,1);
  for(const patch of [
    {title:''},{company:''},{url:'javascript:alert(1)'},{url:'file:///etc/passwd'},{url:'http://example.org/jobs'},
    {url:'https://u:p@example.org/jobs'},{url:'https://127.0.0.1/jobs'},{url:'https://localhost/jobs'},
    {url:'https://example.org:444/jobs'},{url:'https://example.org/jobs?access_token=private'},
    {url:'https://example.org/#sessionid=secret'},{resume:'do not import'},{title:'\u0000bad'},
    {publishedAt:'2026-02-30'},{updatedAt:'2027-01-01'},{publishedAt:'2026-12-30',updatedAt:'2026-12-29'},
    {deadline:'2026-12-01'}, {skills:['x'.repeat(51)]},{roles:Array(31).fill('前端')},
  ])assert.throws(()=>imported(patch),undefined,JSON.stringify(patch));
  assert.throws(()=>parseManualLeads(JSON.stringify(Array(301).fill(row)),at));
  assert.throws(()=>parseManualLeads(' '.repeat(256*1024+1),at));
  assert.doesNotThrow(()=>imported({url:'https://hr.163.com/job-detail.html?id=123'}));
});
test('source identity dedupe strips only ad params, retains distinct requisition and location, never merges heuristically',()=>{
  const a=imported(), b=imported({url:row.url+'&utm_source=test'}), c=imported({url:'https://example.org/careers?id=2'}), d=imported({city:'上海'});
  const m=mergeManual([a],[b,c,d]);
  assert.equal(m.added,2);assert.equal(m.duplicates,1);assert.equal(m.items.length,3);
  assert.equal(identity(a.row),identity(b.row));
  assert.equal(manualListing(a).id,manualListing(b).id);
  assert.notEqual(manualListing(c).id,manualListing(a).id);
  assert.notEqual(manualListing(d).id,manualListing(a).id);
});
test('import overlay never edits trusted snapshot or promotes imported entries; dates remain unchecked',()=>{
  const a=manualListing(imported());
  const official={...a,id:'official-a',source:'official',sourceName:'合成官网',review:'',checkedAt:at,priorityUntil:at+3600000};
  const b=imported({url:'https://example.org/careers?id=2'});
  const board={jobs:[official],companies:['合成官网'],at,due:false,retryAt:0,failed:[]};
  const display=withManualLeads(board,[imported(),b]);
  assert.equal(board.jobs.length,1);assert.equal(display.jobs.length,2);
  assert.equal(display.jobs[0],official);assert.equal(display.jobs[1].source,'manual-import');
  assert.equal(display.jobs[1].checkedAt,0);assert.equal(display.jobs[1].postId,undefined);
  assert.equal(rankReason(display.jobs[1],at),'手工导入 · 待核验');
  assert.equal(currentListing(display.jobs[1],at),true);
  assert.equal(currentListing(manualListing(imported({updatedAt:'2026-12-20',deadline:'2026-12-21'})),at),false);
  assert.equal(filterJobs(display.jobs,'广州','前端','','React').length,2);
});

test('manual import rejects localhost and internal DNS aliases after URL canonicalization',()=>{
  for (const url of [
    'https://localhost.','https://foo.localhost.','https://foo.internal.','https://foo.LOCALHOST..',
    'https://foo.internal.../job','https://LOCALHOST%2e','https://foo%2Einternal%2E/jobs',
    'https://foo。localhost。/job','https://foo.home.arpa./job','https://127.0.0.1./job',
    'https://127.1/job','https://0x7f000001/job','https://[::1]/job','https://foo..example.org/jobs',
    'https://example.org../jobs','https://example.org:443/jobs','https:example.org/jobs',
  ]) assert.throws(()=>imported({url}),/公开 HTTPS 域名|有效的 HTTPS/,url);
  for (const url of [
    'https://example.org./careers?id=42','https://hr.163.com/job-detail.html?id=123',
    'https://careers.example.org/#/jobs/123','https://careers.example.org/jobs?code=position42#description',
  ]) assert.equal(imported({url}).row.url,url);
});

test('manual import rejects credentials and contact keys in query and fragment including encoded aliases',()=>{
  for (const param of [
    'token=fixture','email=synthetic','signature=fixture','sig=fixture','SiG=fixture',
    'SIGNATURE=fixture','refresh_token=fixture','X-Amz-Signature=fixture','API_KEY=fixture',
    '%74oken=fixture','%2565mail=fixture','sig%6eature=fixture','%2573ig=fixture',
    'to%256ben=fixture','session_id=fixture','x-amz-credential=fixture','phone_number=fixture',
    'items%5Btoken%5D=fixture','%3fsig%3Dfixture','id=12%26token%3Dfixture',
    'public=ok;email=fixture','bad=%zz&sig=fixture','email%EF%BC%9Dfixture','to%00ken=fixture','%2574oken=fixture',
  ]) {
    for(const delimiter of ['?','#','#/jobs/42?'])
      assert.throws(()=>imported({url:'https://example.org/careers'+delimiter+param}),/不能包含凭证|编码层数过多/,param+' '+delimiter);
  }
  for (const suffix of ['?id=42#description','?requisition_id=23&ref=careers#job-42',
    '#/jobs/42?mode=full&id=23','?jobId=23&code=dev-21','?job_name=front%20end#details',
    '?title=100%25%20Frontend','?candidate=general#job-description','?tag=react%2Fts']) {
    const url='https://example.org/careers'+suffix;
    assert.equal(imported({url}).row.url,url);
  }
});
