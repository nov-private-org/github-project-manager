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

test('cached pre-migration estimates fail closed when legacy metadata is present or unknown',async()=>{
  const {privateOverview}=require('../model-router');
  const {channelItems}=await import('../quota-kit/dashboard.mjs');
  const original={quota:{synced:true,credits:{remaining:5,limit:10}},trends:{synced:true,
    hy:{hours:24,used:2,samples:3,remaining:8,reference:10,safe:4},
    native:{hours:24,used:7,attempts:7,remaining:null},mira:{hours:24,used:2,samples:3,remaining:8,reference:10},
    cli:{hours:24,used:5,samples:3,remaining:15,reference:20,safe:5,expected:100,heavyMinutes:10}},
    limit:20,used:5};
  const cache=create(async()=>original,()=>1);
  const snapshot=await cache.get();
  assert.equal(channelItems(privateOverview(snapshot,null),'gpm')[0].remaining,15);
  for(const reason of ['发现旧共享路由记录','无法核实旧路由额度']){
    const display=privateOverview(await cache.get(),reason);
    assert.equal(display.privateStoreBlocked,reason);
    const gpm=channelItems(display,'gpm')[0];
    assert.equal(gpm.remaining,null);assert.match(gpm.detail,/线路暂停/);
    const cli=channelItems(display,'doubao').find(r=>r.name.endsWith('· GPM'));
    assert.equal(cli.remaining,null);assert.equal(cli.limit,null);
    const uiRacing=channelItems({...snapshot,privateStoreBlocked:reason},'doubao').find(r=>r.name.endsWith('· GPM'));
    assert.equal(uiRacing.remaining,null);assert(!uiRacing.detail.includes('分钟到保留线'));
    assert.match(cli.detail,/暂停估算/);assert(!cli.detail.includes('分钟到保留线'));
    assert.equal(channelItems(display,'doubao').find(r=>r.name.endsWith('· Mira')).remaining,8);
    assert.equal(channelItems(display,'workbuddy').find(r=>r.name.endsWith('HY4.1 Flash')).remaining,8);
  }
  assert.equal(original.trends.cli.remaining,15);
});
