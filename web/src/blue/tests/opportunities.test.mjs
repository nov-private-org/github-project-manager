import {test} from 'node:test';
import assert from 'node:assert/strict';
import board from '../docs/board.json' with {type:'json'};
import upstream from '../../../../core-api/quest-products.json' with {type:'json'};
import {blank,byEfficiency,checkActual,maxHours,metrics,peak,readLedger,scenarios,accountKey} from '../src/opportunity.ts';
import {archive,parseArchive} from '../src/transferModel.ts';

test('ranked products map one-to-one to the original tasks and cite country, counterevidence and comparable sources',()=>{
  assert.equal(scenarios.length,20);
  assert.deepEqual(scenarios.map(p=>p.slug),board.map(p=>p.slug));
  for(const [i,p] of scenarios.entries()){
    assert.ok(p.market&&p.strength&&p.risk&&p.signal&&p.offer);
    assert.ok(new Set(p.sources.map(s=>s.url)).size>=2);
    for(const s of p.sources)assert.equal(new URL(s.url).protocol,'https:');
    const old=upstream[new URL(board[i].link,'https://example.org').searchParams.get('quest')];
    const m=p.model;
    if(old)assert.deepEqual([m.price,m.startup,m.fixed,m.margin,m.churn,m.hours,m.service,m.first,m.monthly],old.inputs);
    assert.ok(m.early<=m.first&&m.first<=m.late&&m.low<=m.monthly&&m.monthly<=m.high);
    assert.ok(p.units*m.service+m.hours<=maxHours);
  }
});
test('single-month gross, cash at that volume, renewal, first month and capacity are distinct',()=>{
  assert.deepEqual([...scenarios].sort((a,b)=>b.income-a.income).slice(0,3).map(p=>[p.slug,p.income,p.model.first,p.cost]),[
    ['transcript',9828,4,4531.2],['greeting',7960,11,1742],['flashcards',7627,4,2688.1],
  ]);
  const m=scenarios[0].model;
  assert.equal(peak({...m,early:12}).units,m.high);
  assert.equal(peak({...m,early:1,churn:0}).units,m.high);
  assert.equal(peak({...m,early:11,churn:50,high:10}).units,15);
  assert.equal(peak({...m,hours:118,service:0.75}).units,2);
  assert.equal(peak({...m,hours:121}).income,0);
  assert.equal(peak({...m,startup:9999}).cost,peak(m).cost);
});
test('no invoice differs from a free month, a paid order requires net money and a valid nonfuture chronology',()=>{
  const row=scenarios[0],now='2026-06-07';
  const first={...blank,started:'2026-01-27',paid:'2026-02-05',amount:'0.01',kind:'人工'};
  const invoice={...blank,month:'2026-05',api:'0',other:'0',server:'0'};
  assert.equal(checkActual(first,now),'');
  assert.equal(checkActual(invoice,now),'');
  assert.equal(metrics(row,first).days,9);
  assert.equal(metrics(row,{...first,paid:first.started}).days,0);
  assert.equal(metrics(row,invoice).bill,0);
  assert.equal(metrics(row,invoice).cost,row.cost);
  assert.equal(metrics(row,{...invoice,peakBill:true}).cost,0);
  assert.equal(metrics(row,{...invoice,api:'0.10',server:'0.20',peakBill:true}).cost,0.3);
  assert.equal(metrics(row,invoice).days,undefined);
  assert.equal(metrics(row,first).bill,undefined);
  for(const bad of [{paid:''},{started:'2026-02-30'},{started:'2026-02-06'},{paid:'2026-06-08'},{amount:'0'},{amount:'-1'},{amount:'1e3'},{kind:'报价'}])
   assert.ok(checkActual({...first,...bad},now));
  for(const bad of [{month:'2026-13'},{month:'2026-07'},{api:''},{api:'-1'},{server:'0.001'}])assert.ok(checkActual({...invoice,...bad},now));
});
test('ledger round-trips through the opt-in local transfer and rejects malformed or unrelated keys',()=>{
  const raw=JSON.stringify({jobs:{...blank,month:'2025-05',api:'0',other:'2',server:'4'}});
  assert.equal(readLedger(raw).jobs.server,'4');
  assert.deepEqual(parseArchive(archive([{key:accountKey,value:raw}])),[{key:accountKey,value:raw}]);
  for(const bad of ['null','[]','{"foreign":{}}','{"resume":false}','{"jobs":{"paid":"y"}}'])
    assert.throws(()=>parseArchive(archive([{key:accountKey,value:bad}])));
});

test('default value ranking uses the peak surplus and first payment time, independently of the income column',()=>{
  const order=scenarios.map(r=>({...r,...metrics(r)})).sort(byEfficiency);
  assert.deepEqual(order.slice(0,7).map(r=>r.slug),['transcript','flashcards','resume','jobs','prompt','campaign','greeting']);
  assert.deepEqual(order.slice(0,3).map(r=>r.efficiency.toFixed(1)),['1324.2','1234.7','881.8']);
  for(const row of order){
    assert.equal(row.months,row.model.first);
    assert.equal(row.efficiency,Number((row.income-row.cost).toFixed(2))/row.model.first);
  }
  const base=scenarios[0],x=metrics(base);
  assert.ok(byEfficiency(x,metrics({...base,income:base.income-1}))<0);
  assert.ok(byEfficiency(x,metrics({...base,cost:base.cost+1}))<0);
  assert.ok(byEfficiency(x,metrics({...base,model:{...base.model,first:base.model.first+1}}))<0);
});
test('manual service is separate, software first payment has a 1 month floor and only comparable bills replace peak costs',()=>{
  const row=scenarios[0],regular=metrics(row);
  const actual={...blank,started:'2025-01-01',paid:'2025-01-01',amount:'99',month:'2025-02',server:'0',api:'0',other:'0'};
  const manual=metrics(row,{...actual,kind:'人工'});
  assert.equal(manual.softwareDays,undefined);
  assert.equal(manual.efficiency,regular.efficiency);
  assert.equal(metrics(row,actual).efficiency,regular.surplus);
  assert.equal(metrics(row,{...actual,paid:'2025-01-31'}).months,1);
  assert.equal(metrics(row,{...actual,paid:'2025-02-01'}).months,2);
  assert.equal(metrics(row,{...actual,peakBill:true}).efficiency,row.income);
  assert.ok(checkActual({...actual,peakBill:'false'}));
  const loss=metrics(row,{...actual,peakBill:true,other:'999999'});
  assert.equal(loss.efficiency,0);
  assert.ok(byEfficiency(regular,loss)<0);
  assert.ok(byEfficiency(loss,metrics(row,{...actual,paid:'2025-03-03',peakBill:true,other:'999999'}))<0);
});
