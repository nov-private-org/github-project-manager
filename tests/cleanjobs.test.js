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

const {modify,board,community,create}=require('../core-api/clean-jobs');
test('employer and applicant can complete the private flow, expire, reopen, and withdraw',()=>{
 const data={companies:[],jobs:[],applications:[]}
 const run=(b,at=now)=>modify(data,b,at)
 run({op:'company',name:'示例企业'})
 const publish={op:'publish',companyId:data.companies[0].id,title:'Java 后端工程师',city:'上海',description:'Spring',large:true,referral:true}
 run(publish)
 assert.throws(()=>run(publish))
 const j=data.jobs[0],id=j.id,apply={op:'apply',id,name:'匿名测试',resume:'Java'}
 assert.equal(recommend([j],'上海大厂内推 后端','').rows.length,1)
 assert.ok(visible(j,'internal',date,now))
 assert.throws(()=>run(apply,now+14*86400000))
 run({op:'close',id});assert.throws(()=>run(apply))
 run({op:'confirm',id});run(apply);assert.throws(()=>run(apply))
 const app=data.applications[0]
 run({op:'review',id:app.id,status:'邀约面试',reply:'明日见'})
 assert.equal(app.status,'邀约面试');assert.equal(app.reply,'明日见')
 run({op:'withdraw',id:app.id});assert.equal(data.applications.length,0)
 run({op:'company',name:'测试猎头',agency:true});run({...publish,companyId:data.companies[0].id})
 assert.ok(data.jobs[0].agency&&!data.jobs[0].referral)
 assert.equal(recommend(data.jobs,'不要猎头','').rows.length,1)
})
test('feed limits topic age, excludes requests for referrals and non-employer links',()=>{
 const xml=(title,date)=>'<entry><title>'+title+'</title><link href="https://www.v2ex.com/t/123"/><published>'+date+'</published></entry>'
 const items=community(xml('SHEIN 内推 上海 Java',date)+xml('求内推',date)+xml('内推','2025-12-20'),now)
 assert.equal(items.length,1);assert.ok(items[0].large&&items[0].referral&&visible(items[0],'community',date,now))
 const record={title:'Backend Engineer',location:{name:'Shanghai, China'},id:5,absolute_url:'https://jobs.example.org/1'}
 assert.deepEqual(board('stripe',{jobs:[record]}),[])
 const jobs=board('stripe',{jobs:[{...record,absolute_url:'https://stripe.com/jobs/1'}]})
 assert.equal(jobs[0].city,'上海');assert.equal(recommend(jobs,'上海后端','').rows.length,1)
 assert.equal(recommend(jobs,'渣打','').rows.length,0)
})
test('private records persist, feed refresh deduplicates, failures preserve previous results',async t=>{
 const fs=require('node:fs'),path=require('node:path'),os=require('node:os')
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'cj-'))
 t.after(()=>fs.rmSync(dir,{recursive:true,force:true}))
 let count=0
 const record={title:'Backend Engineer',location:{name:'Shanghai'},id:5,absolute_url:'https://stripe.com/jobs/1'}
 const store=create(dir,async url=>{count++;return {ok:url.includes('/stripe/'),json:async()=>({jobs:[record,record]})}})
 await store.refresh()
 assert.equal(count,0)
 const grant={subject:'stripe',scope:'collect',reviewed:true,holder:'测试',evidence:'测试凭据',from:'2025-01-01',until:'2099-01-01'}
 const proof=path.join(dir,'clean-jobs-grants.json')
 fs.writeFileSync(proof,JSON.stringify([grant]))
 await Promise.all([store.refresh(),store.refresh()]);assert.equal(count,1)
 await store.handle({op:'company',name:'测试公司'})
 const file=path.join(dir,'clean-jobs-feeds.json'),cache=JSON.parse(fs.readFileSync(file));cache.at=0;fs.writeFileSync(file,JSON.stringify(cache))
 const next=create(dir,async()=>{throw Error()});await next.refresh()
 assert.equal(next.read().companies.length,1);assert.equal(next.read().external.filter(j=>j.feed==="stripe").length,1)
 assert.ok(next.read().info.find(s=>s.name==='Stripe').failed)
 assert.ok(next.read().external.every(j=>!j.commercial))
 const display={...grant,subject:'stripe:stripe-5',scope:'commercial-display'}
 for(const change of [{until:'2025-01-02'},{from:'2098-01-01'},{reviewed:false},{holder:''},{evidence:' '},{subject:'stripe'},{scope:'collect'}]){
   fs.writeFileSync(proof,JSON.stringify([{...display,...change}]))
   assert.ok(next.read().external.every(j=>!j.commercial))
 }
 fs.writeFileSync(proof,JSON.stringify([display]))
 assert.deepEqual(next.read().external.filter(j=>j.commercial).map(j=>j.id),['stripe-5'])
 assert.ok(next.read().info.filter(s=>!s.terms).every(s=>!s.collect))
})
