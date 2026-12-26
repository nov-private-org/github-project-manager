const {test}=require('node:test');
const assert=require('node:assert/strict');
const {create}=require('../quota-overview');
const snapshot={quota:{synced:true},trends:{synced:true}};
test('warmup and simultaneous opens share one read and reuse five-minute snapshot',async()=>{
  let calls=0,now=10;
  const cache=create(async()=>({...snapshot,used:++calls}),()=>now);
  const job=cache.start();
  try{
    const pair=await Promise.all([cache.get(),cache.get()]);
    assert.equal(pair[0],pair[1]);
    now+=299999;
    assert.equal((await cache.get()).used,1);
    assert.equal(calls,1);
    assert.equal((await cache.get(true)).used,2);
  }finally{clearInterval(job);}
});
test('slow refresh does not block readers and failure retains a marked snapshot',async()=>{
  let now=1,fail;
  const cache=create(()=>now===1?snapshot:new Promise((_,reject)=>{fail=reject;}),()=>now);
  await cache.get();
  now+=300000;
  assert.equal((await cache.get()).stale,true);
  const retry=cache.get(true);
  fail(Error('offline'));
  assert.deepEqual(await retry,{...snapshot,checkedAt:1,stale:true});
});
test('no invented snapshot at cold start',async()=>{
  await assert.rejects(create(async()=>({})).get(),/不完整/);
});
test('battery uses exact remaining fraction at both user boundaries',()=>{
  const context={window:{}};
  require('node:vm').runInNewContext(require('node:fs').readFileSync(require.resolve('../quota-kit/widget.js'),'utf8'),context);
  const {batteryColor}=context.window.QuotaKit;
  assert.deepEqual([0,.2999,.30,.7999,.80,1].map(batteryColor),
    ['#ff3b30','#ff3b30','#ffcc00','#ffcc00','#34c759','#34c759']);
});
test('missing credits do not hide other channels or invent a new verification time',async()=>{
  let n=1;
  const cache=create(async force=>force?{trends:{synced:true},used:3}:snapshot,()=>n);
  await cache.get();
  n=2;
  const result=await cache.get(true);
  assert.equal(result.stale,true);
  assert.equal(result.checkedAt,1);
  assert.equal(result.used,3);
  assert.equal(result.quota,snapshot.quota);
});
