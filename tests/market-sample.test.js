'use strict';
const test=require('node:test'), assert=require('node:assert/strict');
const {summarize}=require('../core-api/market-sample');
const scope={segment:'标准版',region:'上海',unit:'月',currency:'CNY',from:'2025-01-01',to:'2025-01-31'};
const row=(i,extra={})=>({...scope,key:String(i),seller:'s'+i,kind:'quote',date:scope.from,conditions:'含税',locator:'价目表',
  amount:i,url:'https://market.example.org/'+i,...extra});
const run=rows=>summarize({scope,rows});
test('100 independent sellers vs 100 replies and one-off discounts',()=>{
  const s=run([...Array.from({length:100},(_,i)=>row(i+1)),row(101,{seller:'s1',amount:1}),row(102,{kind:'promo',amount:0})]);
  assert.deepEqual(s.competitor,{n:100,target:100,remaining:0});
  assert.deepEqual([s.quote.min,s.quote.p10,s.quote.median,s.quote.p90],[1,10,50.5,90]);
  assert.equal(s.promo.min,0);assert.deepEqual(s.cost,{n:0});assert.equal(s.reference.length,0);
  assert.equal(run(Array(100).fill(row(1))).competitor.n,1);
});
test('no mixing currencies, units, missing proof, out-of-window or private references',()=>{
  const bad=[{currency:'USD'},{unit:'年'},{segment:'专业版'},{region:'北京'},{amount:-1},{amount:'1'},
    {date:'2025-02-01'},{url:'http://example.org'},{url:'https://127.0.0.1'},{kind:'cost',proof:'quote'},{kind:'deal',proof:'comment'}];
  assert.equal(run(bad.map((x,i)=>row(i,x))).accepted,0);
  assert.throws(()=>run(null),{status:400});
});
test('demand counts controls separately and never converts missing spend into zero',()=>{
  const pain={kind:'pain',trigger:'重复输入',alternative:'手工',amount:null,minutes:12};
  const s=run([row(1,pain),row(1,pain),row(2,{...pain,amount:0}),row(3,{...pain,kind:'control'})]);
  assert.equal(s.demand.n,3);assert.equal(s.controls,1);assert.equal(s.pain.cash.n,1);assert.equal(s.pain.minutes.median,12);
  assert.equal(run([row(1,pain),row(1,{...pain,amount:5})]).accepted,0);
});
test('two distinct sellers needed for low deal references; price is not cost',()=>{
  const deal={kind:'deal',proof:'receipt',seller:'a'};
  const rows=[row(1,deal),row(2,deal)];
  assert.equal(run(rows).reference.length,0);
  const s=run([...rows,row(3,{...deal,seller:'b'}),row(4,{kind:'cost',proof:'invoice'})]);
  assert.deepEqual(s.reference.map(r=>r.amount),[1,3]);assert.equal(s.cost.min,4);
});
test('radar plans instruct both workflows to sample and do not modify intake contract',()=>{
  const p=require('../core-api/radar-inbox').plan('设备租赁');
  assert.equal(p.sampling.target.demand,100);assert.match(p.prompt,/先看 100 套/);
  assert.ok(p.queries.some(q=>q.includes('设备租赁 同规格')));
  assert.equal(p.shape.sampling,undefined);
});
