import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import {previewRole} from '../src/resumeSample.ts';
import {offers,terms} from '../src/northAmerica.ts';
import {countries,defaults,firstLabel,priceLabel,priority,promo,ranks,simulate,trafficFrom} from '../src/inbound.ts';

const resume=offers.find(r=>r.slug==='resume');
const close=(actual,expected)=>assert.ok(Math.abs(actual-expected)<1e-6,actual+' vs '+expected);

test('all 60 forecasts retain the correct country evidence, local currency and self-serve demo',()=>{
  const all=ranks();
  assert.equal(all.length,20);
  for(const c of countries){
    const sorted=all.map(x=>x[c]).sort(priority);
    assert.equal(sorted[0].slug,'resume');
    assert.equal(sorted.filter(x=>x.passes).length,0);
    assert.ok(sorted.every((x,i)=>x.rank===i+1));
    assert.ok(sorted.every(x=>x.result90<0));
    for(const row of all){
      const {offer:r}=row,f=row[c],local=r.domestic;
      assert.ok(local.prep>0&&local.price>0&&local.sources.length>=2);
      for(const field of ['buyer','note','growth','counter'])assert.ok(local[field].length>10);
      assert.ok([0,1,2,3].includes(f.level));
      assert.equal(f.level,r[c]);
      for(const {name,url} of local.sources)assert.ok(name&&new URL(url).protocol==='https:'&&!url.includes('undefined'));
      const ad=promo(r,c);
      assert.equal(ad.length,3);
      assert.ok(ad.every(s=>s.length>=6));
      assert.ok(priority(row.best,f)<=0);
      assert.equal(f.prep,(c==='cn'?local.prep:r.prep)+6);
      close(f.income,f.orders*f.price);
      close(f.cash,f.fixed+f.orders*f.cashPer);
      close(f.result90,f.net90-50*f.hours90);
      close(f.hourly,f.net90/f.hours90);
      assert.equal(f.orders,5);
    }
  }
  assert.ok(all.find(r=>r.offer.slug==='minutes').us.block);
  assert.equal(all.find(r=>r.offer.slug==='minutes').cn.block,'');
  assert.ok(all.find(r=>r.offer.slug==='prompt').cn.block);
  assert.ok(all.filter(r=>['quiz','vote'].includes(r.offer.slug)).every(r=>r.best.block));
});

test('first release, decision, refunds, overhead and 12 clips each count once, no renewals',()=>{
  const [cn,us,ca]=countries.map(c=>simulate(resume,c));
  assert.deepEqual([cn,us,ca].map(priceLabel),['¥99','US$19','CA$26']);
  assert.deepEqual([cn,us,ca].map(f=>f.orders90),[13,13,13]);
  assert.deepEqual([cn,us,ca].map(f=>f.first),[14,17,17]);
  assert.deepEqual([cn,us,ca].map(f=>f.threshold),[1630,1770,1770]);
  assert.deepEqual([cn,us,ca].map(f=>f.needed),[22,23,23]);
  close(us.unit,118.86);close(ca.unit,116.1);close(cn.unit,95.04);
  close(us.hours90,24+6+18+13*12/60);
  close(us.cash,50.75);close(ca.cash,50);close(cn.cash,4.95);
  close(cn.result90,-694.48);close(us.result90,-984.82);close(ca.result90,-1020.70);
  close(us.monthlyNet,244.30);
  assert.equal(us.median,139);
  assert.equal(us.views,177000);
  const zero=simulate(resume,'us',{...defaults,visits:0});
  assert.equal(zero.orders90,0);
  assert.equal(zero.first,Infinity);
  assert.equal(zero.result90,-2400);
  assert.equal(firstLabel(zero.first),'无首单');
  for(const key of ['trial','paid']){
    const off=simulate(resume,'us',{...defaults,[key]:0});
    assert.equal(off.first,Infinity);
    assert.equal(off.threshold,Infinity);
    assert.equal(off.income,0);
  }
  const low=simulate(resume,'cn',{...defaults,trial:2,paid:5});
  assert.equal(low.orders90,2);
  const more=simulate(resume,'ca',{...defaults,visits:4000});
  assert.ok(more.result90>0&&more.first<ca.first);
});

test('each threshold crosses full 90-day cost and does not assume an infinite audience or time',()=>{
  for(const r of offers)for(const c of countries){
    const {threshold}=simulate(r,c);
    assert.ok(Number.isFinite(threshold));
    const at=simulate(r,c,{...defaults,visits:threshold});
    const before=simulate(r,c,{...defaults,visits:threshold-1});
    assert.ok(at.result90>=-1e-6&&before.result90<0);
    const high=simulate(r,c,{...defaults,visits:1000000,trial:100,paid:100});
    assert.ok(high.orders===high.maxOrders&&high.orders90===high.max90);
    assert.ok(high.hours90<=3*terms.monthlyHours);
    const adjusted=simulate({...r,leads:999},c);
    assert.deepEqual(adjusted,simulate(r,c));
  }
  assert.equal(simulate({...resume,api:100},'cn').threshold,Infinity);
  assert.equal(simulate({...resume,prep:400},'us').orders90,0);
  assert.equal(simulate({...resume,prep:400},'us').threshold,Infinity);
});

test('hash parameters preserve zeroes and cap malformed or excessive traffic assumptions',()=>{
  const from=s=>trafficFrom(new URLSearchParams(s));
  assert.deepEqual(from('visits=0&trial=1.5&paid=0&click=0.1'),{visits:0,trial:1.5,paid:0,click:.1});
  assert.deepEqual(from('visits=2.5&trial=NaN&paid=101&click=-5'),defaults);
  assert.deepEqual(from('visits=9999999&trial=&paid=5.000&click=Infinity'),defaults);
});
test('offline landing page uses the same facts as the tool and cannot inject submitted markup',()=>{
  const source=readFileSync(new URL('../launch/resume.html',import.meta.url),'utf8');
  assert.match(source,/default-src 'none'/);
  assert.doesNotMatch(source,/innerHTML|localStorage|fetch\(|https?:\/\/|\/api\//);
  const fragment=source.slice(source.indexOf('const en='),source.indexOf('function render('));
  const {en,zh,reorder}=runInNewContext(fragment+'\n;({en,zh,reorder})',{document:{documentElement:{dataset:{market:'us'}}}});
  for(const i of [0,1]){
    const {ordered,missing}=reorder(en.rows,en.sets[i]);
    assert.deepEqual(Array.from(ordered,x=>x.text),previewRole(i).lines);
    assert.deepEqual(Array.from(missing),previewRole(i).missing);
    assert.equal(reorder(zh.rows,zh.sets[i]).ordered[0].id,i+1);
  }
  const special=reorder(['NoSQL','SQL and C++','A/B'],['C++','SQL','A/B','a[b']);
  assert.deepEqual(Array.from(special.ordered,x=>x.id),[1,2,0]);
  assert.deepEqual(Array.from(special.missing),['a[b']);
  for(const locale of ['en','zh']){
    const video=readFileSync(new URL('../launch/first-line-'+locale+'.mp4',import.meta.url));
    assert.equal(video.subarray(4,8).toString(),'ftyp');
    assert.ok(video.indexOf('moov')<video.indexOf('mdat'));
  }
});
