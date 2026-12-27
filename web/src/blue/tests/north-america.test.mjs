import test from 'node:test';
import assert from 'node:assert/strict';
import board from '../docs/board.json' with {type:'json'};
import {offers,terms,forecast,byValue,compareRegions,hoursPerDay} from '../src/northAmerica.ts';
import {facts,previewRole} from '../src/resumeSample.ts';

const resume=offers.find(r=>r.slug==='resume');
const near=(a,b)=>assert.ok(Math.abs(a-b)<1e-6,`${a} does not match ${b}`);

test('the regional snapshot covers the actual 20 tools and exposes sources and gaps',()=>{
  assert.equal(offers.length,20);
  assert.deepEqual(offers.map(o=>o.slug),board.map(o=>o.slug));
  for(const r of offers){
    assert.ok(r.sources.length>=2);
    assert.equal(new Set(r.sources.map(s=>s.url)).size,r.sources.length);
    for(const {name,url} of r.sources){
      assert.ok(name);
      assert.equal(new URL(url).protocol,'https:');
      assert.ok(!url.includes('undefined')&&url.split('#').length<=2);
    }
    for(const key of ['us','ca'])assert.ok(Number.isInteger(r[key])&&r[key]>=0&&r[key]<=3);
    for(const key of ['buyer','channel','limit','growth','counter','usText','caText'])assert.ok(r[key].trim().length>10);
  }
});

test('no product qualifies on suite spend, user reviews or institutional buyers alone',()=>{
  const order=offers.map(r=>({...r,...forecast(r)})).sort(byValue);
  assert.deepEqual(order.slice(0,3).map(r=>r.slug),['resume','prompt','minutes']);
  assert.ok(order.every(r=>!r.passes));
  assert.equal(order.filter(r=>r.tier===3).length,2);
  assert.equal(order.filter(r=>r.tier>=2).length,8);
  assert.equal(order.filter(r=>r.tier>0).length,12);
  const one=offers.find(o=>o.slug==='compare');
  assert.equal(forecast(one,'both').tier,1);
  assert.equal(forecast(one,'us').tier,2);
  assert.equal(forecast(one,'ca').tier,0);
  const high=forecast({...resume,us:1,ca:0,price:150});
  assert.ok(byValue(forecast(resume),high)<0);
  assert.ok(byValue(forecast(resume),forecast({...resume,prep:resume.prep+8}))<0);
  assert.ok(byValue(forecast(resume),forecast({...resume,decision:10}))<0);
  assert.ok(byValue(forecast(resume),forecast({...resume,fixed:50}))<0);
});

test('same volume for expenses, ramp time once, no free renewals or hidden reserves',()=>{
  const f=forecast(resume);
  near(f.price,(19+26/1.4)/2);
  assert.equal(f.first,11);
  assert.equal(f.capacity,57);
  assert.equal(f.units90,154);
  assert.equal(f.breakEven,52);
  near(f.cashTen,10*(f.price*.05+.5));
  near(f.costTen-f.cashTen,10*f.price*.03);
  near(f.income,57*f.price);
  near(f.hourly,(154*(f.price*.92-.5))/360);
  near(f.balance*7,696.36);
  const fees=forecast({...resume,fixed:5,api:1});
  near(fees.cashTen-f.cashTen,15);
  near(fees.cashFull-f.cashFull,62);
  const noLaunch=forecast({...resume,prep:400});
  assert.equal(noLaunch.units90,0);
  assert.equal(noLaunch.hourly,0);
});

test('US, CA and mainland China share the workload, with explicit local prices and charges',()=>{
  const {us,ca,cn}=compareRegions(resume);
  near(us.net,118.86);near(ca.net,116.1);near(cn.net,95.04);
  near(us.minutes,28.584);near(ca.minutes,25.272);
  assert.deepEqual([cn.first,us.first,ca.first],[7,11,11]);
  assert.ok(offers.every(r=>compareRegions(r).cn.price===r.domestic.price));
  assert.equal(forecast(resume,'both',2).capacity,30);
  for(const r of offers){
    for(const m of ['us','ca','both']){
      const f=forecast(r,m),slow=forecast(r,m,2);
      assert.equal(slow.tier,f.tier);
      assert.equal(slow.cashTen,f.cashTen);
      assert.ok(slow.first>=f.first&&slow.capacity<=f.capacity&&slow.hourly<=f.hourly);
      assert.ok(f.income>=0&&f.capacity>0&&Number.isFinite(f.breakEven));
      const perOrder=(f.acquire+r.support)/60;
      assert.ok(f.capacity*perOrder+terms.operations<=terms.monthlyHours+1e-8);
      assert.ok((f.capacity+1)*perOrder+terms.operations>terms.monthlyHours);
      assert.ok(f.units90*perOrder+r.prep<=hoursPerDay*(90-r.decision)+1e-8);
    }
  }
});

test('switching jobs reorders the same facts and flags unsubstantiated skills',()=>{
  for(const [index,gap] of ['Python','CRM'].entries()){
    const {lines,missing}=previewRole(index);
    assert.equal(lines[0],facts[index+1]);
    assert.deepEqual([...lines].sort(),[...facts].sort());
    assert.deepEqual(missing,[gap]);
  }
});
