const {test}=require('node:test');
const assert=require('node:assert/strict');
const {measure,cpuTicks,alert,severity}=require('../cloud-resources');
test('disk matches df, memory excludes reclaimable cache and CPU ignores guest duplication',()=>{
  const ticks=cpuTicks('cpu  30 0 20 140 10 0 0 0 15 0\ncpu0 0\ncpu1 0\n');
  const data=measure({blocks:105,bsize:1024,bfree:20,bavail:15},
    'MemTotal: 1000 kB\nMemFree: 10 kB\nMemAvailable: 600 kB',ticks,
    {total:100,idle:75,cores:2,at:0},300000);
  assert.equal(data.disk.percent,85);
  assert.equal(data.disk.available,15*1024);
  assert.equal(data.memory.percent,40);
  assert.deepEqual(data.cpu,{percent:25,level:0,seconds:300,cores:2});
  assert.deepEqual([84.99,85,94.99,95].map(severity),[0,1,1,2]);
});
const metric=(percent,seconds=300)=>({percent,seconds,level:severity(percent)});
test('combine alarms, skip startup CPU, escalate once and rearm after recovery',async()=>{
  let state={};
  const sent=[];
  const opts={load:()=>({...state}),save:x=>{state=x;},deliver:async msg=>sent.push(msg)};
  const sample={disk:metric(86),memory:metric(90),cpu:metric(100,1)};
  await alert(sample,opts);
  assert.match(sent[0],/系统盘.*\n内存/);
  assert.doesNotMatch(sent[0],/CPU/);
  await alert(sample,opts);
  await alert({disk:metric(82)},opts);
  await alert(sample,opts);
  assert.equal(sent.length,1);
  await alert({disk:metric(96),cpu:metric(99)},opts);
  assert.match(sent[1],/紧急提醒.*\n系统盘.*\nCPU/);
  await alert({disk:metric(79)},opts);
  await alert(sample,opts);
  assert.equal(sent.length,3);
});
test('delivery failure leaves warning eligible for retry',async()=>{
  let state={};
  const opts={load:()=>state,save:x=>{state=x;},deliver:async()=>{throw Error('offline');}};
  await assert.rejects(alert({memory:metric(90)},opts),/offline/);
  assert.deepEqual(state,{});
});
