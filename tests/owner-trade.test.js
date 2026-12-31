'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const t=require('../core-api/owner-trade');
const fixture=()=>({orderKey:'synthetic_order',expectedRevision:0,caseId:'synthetic_case',settledDate:'2020-01-01',receivedFen:20000,costs:{purchaseFen:7000,logisticsFen:1000,platformFen:500,refundFen:0,afterSalesFen:400,marketingFen:0,fixedAllocationFen:0,taxFen:0,otherFen:100},receiptRef:'synthetic-receipt',ownerConfirmed:true,allCostsIncluded:true});
test('actual owner-confirmed CNY cents after all costs; reject missing cost, future, GMV and unconfirmed order',()=>{
  assert.equal(t.normalize(fixture()).netFen,11000);
  for(const edit of [v=>delete v.costs.otherFen,v=>v.costs.refundFen=20001,v=>v.costs.purchaseFen=null,v=>v.receivedFen=0,v=>v.receivedFen=1.1,v=>v.ownerConfirmed=false,v=>v.allCostsIncluded=false,v=>v.settledDate='2999-01-01',v=>v.settledDate='2020-02-30',v=>v.gmv=100000]) {const v=fixture();edit(v);assert.throws(()=>t.normalize(v));}
  const v=fixture();v.costs.otherFen=30000;
  assert.ok(t.normalize(v).netFen<0);
  assert.deepEqual(t.summarize([]).months,[]);
  const refunded=fixture();refunded.costs.refundFen=refunded.receivedFen;
  assert.equal(t.summarize([t.normalize(refunded)]).totalOrders,0);assert.equal(t.summarize([t.normalize(refunded)]).firstOrderRecorded,false);
  assert.equal(t.summarize([t.normalize(v)]).totalNetFen,t.normalize(v).netFen);
});
test('actual SQL append, correction, duplicate receipt, cashflow readback and history preservation',{skip:!process.env.GPM_RADAR_TEST_PGLITE},async()=>{
  const {PGlite}=require(process.env.GPM_RADAR_TEST_PGLITE); const db=new PGlite();
  const pool={query:(...x)=>db.query(...x),connect:async()=>({query:(...x)=>db.query(...x),release(){}})};
  try{
    await db.exec(fs.readFileSync(path.join(__dirname,'../core-api/migrations.sql'),'utf8'));
    await db.exec(fs.readFileSync(path.join(__dirname,'../core-api/migrations.sql'),'utf8'));
    const input=fixture(); assert.equal((await t.record(pool,input,{actor:'synthetic-owner'})).revision,1);
    await assert.rejects(t.record(pool,input,{actor:'synthetic-owner'}),e=>e.status===409);
    await assert.rejects(t.record(pool,{...input,orderKey:'second'},{actor:'synthetic-owner'}),e=>e.status===409);
    const corrected={...input,expectedRevision:1,costs:{...input.costs,refundFen:3000}};
    assert.equal((await t.record(pool,corrected,{actor:'synthetic-owner'})).netFen,8000);
    assert.equal((await t.list(pool)).items.length,1);
    assert.equal((await t.summary(pool)).totalNetFen,8000);
    assert.equal((await db.query('SELECT count(*)::int AS n FROM owner_trade_revisions')).rows[0].n,2);
  }finally{await db.close();}
});
