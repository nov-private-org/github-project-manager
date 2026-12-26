const test=require('node:test');
const assert=require('node:assert/strict');
const {forecast,resetAt,miraEvent,report,cliEvents}=require('../usage-forecast');
const h=3600000,now=Date.now(),at=now-10*h;
const ok=(id,t,total)=>({id,at:t,total});
const limited=(id,t,reset)=>({id,at:t,reset,limited:true,failed:true});
const cycle=[ok('a',at,20),ok('b',at+1,30),limited('c',at+200,at+5*h)];
test('reset timestamp, rolling reference and deduplication',()=>{
  const r=forecast([...cycle,...cycle,ok('e',now-100,10)],true,now);
  assert.deepEqual([r.hours,r.reference,r.used,r.remaining,r.safe,r.samples],[5,50,10,40,15,1]);
  assert.equal(r.recovered,now-100);
  assert.equal(resetAt('将在 2026-12-25 02:49:08 UTC+8 重置',Date.parse('2026-12-24T14:20:00Z')),Date.parse('2026-12-24T18:49:08Z'));
  assert.equal(resetAt('Retry-After: 30',now),now+30000);
});
test('collapse repeated refusals, prefer upstream and withhold headroom while blocked',()=>{
  const r=forecast([...cycle,limited('d',at+400)],true,at+h);
  assert.equal(r.episodes,1);
  assert.equal(r.expected,at+5*h);
  assert.equal(r.remaining,null);
  const later=forecast([...cycle,ok('e',now-100,10),limited('f',now-10)],true,now);
  assert.equal(later.expected,now-10+5*h-200);
  assert.equal(later.explicit,false);
});
test('unmetered events, stale sync and unrelated models cannot provide headroom',()=>{
  assert.equal(forecast([...cycle,ok('x',now)],true,now).remaining,null);
  const r=report({history:cycle.map(e=>({...e,model:'hy4.1-flash'}))},{desktop:{},at:now-300001},[],now);
  assert.equal(r.hy.remaining,null);
  assert.equal(r.mira.remaining,null);
  assert.equal(miraEvent({model:'other'}),undefined);
});
test('Mira tasks omit private content, failures excluded, peak is not a limit',()=>{
  const row={model:'person-deepseek-v4-1-flash-261017',taskId:'private',updatedAt:now,phase:'done',text:'private'};
  const e=miraEvent(row);
  assert.ok(!JSON.stringify(e).includes('private'));
  const r=forecast([e,e,ok('old',now-26*h),ok('old2',now-25*h),miraEvent({...row,taskId:'x',error:'timeout'})],false,now);
  assert.deepEqual([r.samples,r.peak,r.used,r.remaining,r.episodes],[0,2,1,1,0]);
  assert.equal(miraEvent({...row,error:'HTTP 429'}).limited,true);
  assert.equal(cliEvents({vt:{log:[{kind:'paid',status:429}]}}).length,0);
});
