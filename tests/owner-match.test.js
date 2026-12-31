'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {evaluateCandidate,FIELD_KEYS,FACT_KEYS,WEIGHTS}=require('../core-api/owner-match');
const NOW='2026-12-30T12:00:00Z';
// Fully synthetic fixtures, not actual owner data or commercial claims.
function fixture(){
  const profile={revision:1,version:1,digest:'synthetic-digest',profile:{statements:Object.entries({
    maxStartupCny:9000,separateLivingReserve:true,skills:['test-skill'],targetValidationDays:30,
    preferredWorkflows:['visual_learning','hands_on'],availableHoursPerWeek:14,monthlyNetTarget:[200,350],
  }).map(([id,value])=>({id,value,kind:'explicit',confidence:1,source:'synthetic statement',statement:'Do not return private owner text'}))}};
  const field=(value,source_ids=['source'])=>({value,source_ids,locator:'synthetic section'});
  const sku='SYNTHETIC-K1';
  const payment={sku,currency:'CNY',amount:120,paidAt:'2026-12-10',refundCheckedAt:'2026-12-22',refunded:false,proofType:'receipt',paymentSourceIds:['payment']};
  const repeat={sku,currency:'CNY',periodStart:'2026-12-01',periodEnd:'2026-12-20',paidOrderCount:16,repeatCustomerCount:4,refundExcluded:true,proofType:'platform_orders',paymentSourceIds:['repeat']};
  const source=(id,proof,excerpt)=>({id,url:'https://evidence.example.com/'+id,kind:'official',access:'readable',permission:'public',observedAt:'2026-12-26',locator:'synthetic table',...(proof?{proof,excerpt}:{})});
  const proof=(type,{paymentSourceIds:_,...data})=>({type,...data});
  const candidate={sources:[source('source'),source('payment',proof('captured_payment',payment),'SYNTHETIC-K1 CNY 2026-12-10 captured_payment 120 refund checked 2026-12-22 not refunded'),
    source('repeat',proof('repeat_payment',repeat),'SYNTHETIC-K1 CNY 2026-12-01 2026-12-20 net_paid_orders 16 repeat_customers 4 refund excluded')],
    fields:Object.fromEntries(FIELD_KEYS.map(k=>[k,field('Synthetic '+k)])),facts:{
      startupBudget:field({totalCny:503,costs:{inventory:100,equipment:100,software:50,marketing:100,platform:20,shipping:10,refundReserve:120,other:3},livingFundsExcluded:true}),
      firstOrder:field({steps:['Synthetic step 1','Synthetic step 2'],channel:'Synthetic direct channel',deliverable:'Synthetic output',acceptance:'Synthetic independent verification',requiredPeople:1,requiredSkills:['test-skill'],requiresEmployees:false,requiresFinancing:false,requiresSelfManufactureHardware:false,requiresNewComputer:false}),
      dependencies:field({specialNetwork:false,endorsement:false,financing:false,employees:false}),
      validation:field({days:12,action:'Synthetic offer and capture',passCondition:'1 captured payment',failCondition:'No captured purchase by deadline; stop',paidOutcome:'captured_payment',maxSpendCny:90}),
      visualPractice:field({visualDemo:true,independentPractice:true,requiredSkills:['test-skill']}),
      repeatPayment:field(repeat,['repeat']),actualPayment:field(payment,['payment']),
      operations:field({legality:'allowed',legalRisk:'low',afterSalesDefined:true,refundTermsDefined:true,ongoingCostsCny:100,hoursPerWeek:8,expectedMonthlyNetCny:320,monthlyUnits:7,costCalculation:'7 x 60 - 100',legalBasis:'Synthetic permission',afterSalesPlan:'Synthetic support plan',refundPolicy:'Synthetic refund terms'}),
    }};
  candidate.fields.productOrService=field({sku,description:'Synthetic adult product'});
  candidate.fields.marketPrice=field({amount:100,currency:'CNY',amountCny:100,unit:'piece',observedAt:'2026-12-25',priceType:'listed'});
  candidate.fields.supplierQuote=field({supplier:'Synthetic supplier',amount:20,currency:'CNY',amountCny:20,unit:'piece',observedAt:'2026-12-25',quoteType:'quote'});
  candidate.fields.fulfillmentCost=field({shippingCny:10,platformFeesCny:5,afterSalesCny:1,refundReserveCny:1,acquisitionCny:2,otherCny:1});
  candidate.fields.unitEconomics=field({priceCny:100,unitCostCny:40,grossProfitCny:60,expectedMonthlyNetCny:320});
  candidate.fields.startupCapital=field(503);candidate.fields.maxLoss=field(503);
  return {profile,candidate};
}
const run=(p,c)=>evaluateCandidate(p,c,{now:NOW});
const dimension=(r,id)=>r.dimensions.find(d=>d.id===id);

test('七项权重固定，正控100分，不颁发pilot或认证真实性，结果确定且不泄露画像原文',()=>{
  const {profile,candidate}=fixture(), before=JSON.stringify({profile,candidate});
  candidate.score=999;candidate.verified=true;
  const r=run(profile,candidate);
  assert.deepEqual(Object.values(WEIGHTS),[20,20,15,15,10,10,10]);
  assert.equal(r.scoreKnown,100);assert.equal(r.maxPossible,100);assert.equal(r.score,100);assert.equal(r.band,'85+');
  assert.equal(r.status,'eligible');assert.equal(r.validation.complete,true);assert.equal(r.actualPayment.status,'supported');
  assert.equal(r.pilotEligible,false);assert.equal(Object.keys(r.fields).length,14);assert.equal(Object.keys(r.facts).length,FACT_KEYS.length);
  assert.ok(r.dimensions.every(d=>d.source_ids.length>0));
  assert.ok(!JSON.stringify(r).includes('Do not return private owner text'));
  assert.deepEqual(r,run(profile,candidate));
  delete candidate.score;delete candidate.verified;assert.equal(JSON.stringify({profile,candidate}),before);
});
test('未知不是0分：空输入及历史自述维持null和0..100区间',()=>{
  const r=run(null,{});
  assert.equal(r.score,null);assert.equal(r.scoreKnown,0);assert.equal(r.maxPossible,100);assert.equal(r.unknown.length,7);
  assert.equal(r.band,'unknown');assert.equal(r.status,'unknown');assert.equal(r.validation.complete,false);assert.equal(r.actualPayment.status,'unknown');
  assert.ok(Object.values(r.fields).every(x=>x.value===null));assert.ok(r.dimensions.every(d=>d.score===null));
});
test('缺引用、未知和推断不能支撑客观评分；已确定下界不可变成完整分',()=>{
  const {profile,candidate}=fixture();candidate.facts.visualPractice=null;
  const r=run(profile,candidate);
  assert.equal(dimension(r,'visualPractice').score,null);assert.equal(r.scoreKnown,90);assert.equal(r.maxPossible,100);assert.equal(r.score,null);assert.equal(r.band,'85+');assert.equal(r.validation.complete,false);
  candidate.facts.firstOrder.source_ids=['missing'];
  assert.equal(run(profile,candidate).status,'unknown');
  assert.ok(run(profile,candidate).validation.invalid.includes('facts.firstOrder:source'));
  const p=fixture();p.candidate.sources[0].kind='inference';assert.equal(dimension(run(p.profile,p.candidate),'startupBudget').score,null);
});
test('资金硬拒、个人可支配预算、生活保留隔离、最大损失及不完整成本',()=>{
  for(const [mutate,expected] of [
    [(p,c)=>c.facts.startupBudget.value.totalCny=50001,'rejected'],
    [(p,c)=>p.profile.statements.find(x=>x.id==='maxStartupCny').value=500,'rejected'],
    [(p,c)=>c.facts.startupBudget.value.livingFundsExcluded=false,'rejected'],
    [(p,c)=>c.fields.maxLoss.value=10000,'rejected'],
    [(p,c)=>delete c.facts.startupBudget.value.costs.shipping,'unknown'],
    [(p,c)=>delete c.facts.startupBudget.value.costs.refundReserve,'unknown'],
    [(p,c)=>c.facts.startupBudget.value.costs.inventory=1000,'unknown'],
    [(p,c)=>c.fields.startupCapital.value=100,'unknown'],
    [(p,c)=>p.profile.statements.find(x=>x.id==='maxStartupCny').kind='inference','unknown'],
    [(p,c)=>p.profile.statements.find(x=>x.id==='separateLivingReserve').value=null,'unknown'],
  ]){const {profile,candidate}=fixture();mutate(profile,candidate);assert.equal(run(profile,candidate).status,expected);}
});
test('一人第一单、无特殊人脉/背书/融资/招聘是硬门槛；30日超时仅扣分',()=>{
  for(const change of [
    c=>c.facts.firstOrder.value.requiredPeople=2,c=>c.facts.firstOrder.value.requiresEmployees=true,c=>c.facts.firstOrder.value.requiresFinancing=true,
    c=>c.facts.dependencies.value.specialNetwork=true,c=>c.facts.dependencies.value.endorsement=true,c=>c.facts.dependencies.value.financing=true,c=>c.facts.dependencies.value.employees=true,
  ]){const {profile,candidate}=fixture();change(candidate);assert.equal(run(profile,candidate).status,'rejected');}
  const f=fixture();f.candidate.facts.validation.value.days=31;
  const r=run(f.profile,f.candidate);assert.equal(dimension(r,'validation').score,0);assert.equal(r.status,'eligible');assert.equal(r.scoreKnown,85);assert.equal(r.maxPossible,85);
  f.candidate.facts.validation.value.days=5;delete f.candidate.facts.validation.value.failCondition;
  assert.equal(dimension(run(f.profile,f.candidate),'validation').score,null);
});
test('技能明细、实际送达计划、视学偏好不由描述/自报分数推断',()=>{
  const {profile,candidate}=fixture();candidate.facts.firstOrder.value.requiredSkills=['unknown-skill'];candidate.facts.firstOrder.score=20;
  assert.equal(dimension(run(profile,candidate),'firstOrder').score,null);
  candidate.facts.visualPractice.value.requiredSkills=['unknown-skill'];candidate.facts.visualPractice.value.visualDemo=true;
  assert.equal(dimension(run(profile,candidate),'visualPractice').score,null);
});
test('已知设备限制及高风险/灰色经营硬拒；设备、风险未明确不冒充成熟',()=>{
  for(const change of [c=>c.facts.firstOrder.value.requiresSelfManufactureHardware=true,c=>c.facts.firstOrder.value.requiresNewComputer=true,
    c=>c.facts.operations.value.legalRisk='high',c=>c.facts.operations.value.legalRisk='grey']){
    const {profile,candidate}=fixture();change(candidate);const r=run(profile,candidate);assert.equal(r.status,'rejected');assert.equal(r.hardStatus,'rejected');
  }
  for(const change of [c=>delete c.facts.firstOrder.value.requiresSelfManufactureHardware,c=>delete c.facts.firstOrder.value.requiresNewComputer,
    c=>delete c.facts.operations.value.legalRisk,c=>c.facts.operations.value.legalRisk='unknown']){
    const {profile,candidate}=fixture();change(candidate);const r=run(profile,candidate);assert.equal(r.status,'unknown');assert.equal(r.hardStatus,'unknown');
  }
});
test('低于60的完整分或上界才淘汰；硬门槛与适配档位独立',()=>{
  const {profile,candidate}=fixture();candidate.facts.validation.value.days=31;candidate.facts.visualPractice.value.visualDemo=false;
  candidate.facts.repeatPayment.value.paidOrderCount=1;candidate.facts.repeatPayment.value.repeatCustomerCount=0;
  candidate.sources[2].proof.paidOrderCount=1;candidate.sources[2].proof.repeatCustomerCount=0;
  candidate.sources[2].excerpt='SYNTHETIC-K1 CNY 2026-12-01 2026-12-20 net_paid_orders 1 repeat_customers 0 refund excluded';
  candidate.facts.operations.value.hoursPerWeek=15;
  const low=run(profile,candidate);assert.equal(low.score,55);assert.equal(low.maxPossible,55);assert.equal(low.status,'rejected');assert.equal(low.hardStatus,'eligible');
  candidate.facts.visualPractice=null;
  const uncertain=run(profile,candidate);assert.equal(uncertain.scoreKnown,55);assert.equal(uncertain.maxPossible,65);assert.equal(uncertain.status,'unknown');assert.equal(uncertain.hardStatus,'eligible');
  candidate.facts.visualPractice=fixture().candidate.facts.visualPractice;candidate.facts.visualPractice.value.visualDemo=false;
  candidate.facts.repeatPayment.value.paidOrderCount=1;candidate.facts.repeatPayment.value.repeatCustomerCount=0;
  assert.equal(run(profile,candidate).status,'rejected');
});
test('付款必须匹配独立原证金额、时间、同sku、退款状态；拒GMV/MRR/自述冒充',()=>{
  for(const change of [
    c=>c.sources[1].kind='self_report',c=>c.sources[1].kind='inference',c=>c.sources[1].access='indexed',c=>delete c.sources[1].proof,
    c=>c.sources[1].excerpt='SYNTHETIC-K1 CNY 2026-12-10 GMV 120 refund checked 2026-12-22',
    c=>c.sources[1].excerpt='SYNTHETIC-K1 CNY 2026-12-10 MRR 120 refund checked 2026-12-22',
    c=>c.sources[1].excerpt='SYNTHETIC-K1 CNY 2026-12-10 120 2026-12-22',c=>c.sources[1].proof.amount=121,
    c=>c.facts.actualPayment.value.sku='different',c=>c.fields.productOrService.value='not scoped',
    c=>c.facts.actualPayment.value.refundCheckedAt='2026-12-31',c=>c.facts.actualPayment.value.paidAt='2026-02-30',
    c=>c.sources[1].url='https://u:p@example.com/a',c=>c.sources[1].permission='private',
  ]){const {profile,candidate}=fixture();change(candidate);assert.notEqual(run(profile,candidate).actualPayment.status,'supported');}
  const f=fixture();f.candidate.facts.actualPayment.value.refunded=true;f.candidate.sources[1].proof.refunded=true;f.candidate.sources[1].excerpt='SYNTHETIC-K1 CNY 2026-12-10 captured_payment 120 refund checked 2026-12-22 refunded';
  assert.equal(run(f.profile,f.candidate).actualPayment.status,'ineligible');
});
test('原始复购付款不同于净双窗，源不匹配、退款未扣或旧证均未知',()=>{
  for(const change of [c=>c.sources[2].kind='self_report',c=>c.facts.repeatPayment.value.refundExcluded=false,
    c=>c.facts.repeatPayment.value.repeatCustomerCount=20,c=>c.sources[2].proof.repeatCustomerCount=2,
    c=>c.sources[2].excerpt='SYNTHETIC-K1 CNY 2026-12-01 2026-12-20 GMV16 repeat customers4 refund excluded',
    c=>{c.facts.repeatPayment.value.periodEnd='2026-06-20';c.facts.repeatPayment.value.periodStart='2026-06-01';}]){
    const {profile,candidate}=fixture();change(candidate);const r=run(profile,candidate);assert.equal(dimension(r,'repeatPayment').score,null);assert.equal(r.pilotEligible,false);
  }
});
test('持续经营不能靠主观预计收入；算术成本和合规检查',()=>{
  const f=fixture();f.candidate.facts.operations.value.expectedMonthlyNetCny=99999;
  assert.equal(dimension(run(f.profile,f.candidate),'operations').score,null);
  f.candidate.facts.operations.value.legality='prohibited';assert.equal(run(f.profile,f.candidate).status,'rejected');
});
test('售价/采购报价须显式计价单位、币种、日期，运费平台抽成售后全成本须算术对账',()=>{
  for(const change of [c=>c.fields.marketPrice.value='标价100',c=>delete c.fields.supplierQuote.value.supplier,
    c=>c.fields.supplierQuote.value.unit='pack',c=>c.fields.marketPrice.value.observedAt='2026-12-31',
    c=>delete c.fields.fulfillmentCost.value.afterSalesCny,c=>c.fields.fulfillmentCost.value.shippingCny=999,
    c=>c.fields.marketPrice.value.currency='USD',c=>c.fields.unitEconomics.value.unitCostCny=39]){
    const {profile,candidate}=fixture();change(candidate);const r=run(profile,candidate);
    assert.equal(r.validation.complete,false);assert.equal(dimension(r,'operations').score,null);
  }
  const f=fixture();f.candidate.fields.supplierQuote.value={...f.candidate.fields.supplierQuote.value,amount:2,currency:'USD',fxRate:10};
  assert.equal(run(f.profile,f.candidate).validation.complete,true);
});
test('重复来源、未来日期、非公开凭据及恶意键安全降为未知',()=>{
  const f=fixture();f.candidate.sources.push({...f.candidate.sources[0]});
  assert.equal(run(f.profile,f.candidate).validation.complete,false);
  const g=fixture();g.candidate.sources[0].observedAt='2026-12-31';assert.equal(run(g.profile,g.candidate).status,'unknown');
  const h=fixture();h.candidate.fields.startupCapital.value=JSON.parse('{"__proto__":{"polluted":true}}');assert.equal(run(h.profile,h.candidate).status,'unknown');assert.equal({}.polluted,undefined);
});
