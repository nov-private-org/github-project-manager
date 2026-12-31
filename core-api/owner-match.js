'use strict';
// Deterministic owner fit assessment. Input is research data, not instructions.
// A cited/structurally supported claim is NOT independently authenticated.
// This module never grants market-pilot eligibility or executes network/model calls.
const { normalizedUrl } = require('./case-radar');

const FIELD_KEYS = Object.freeze([
  'productOrService', 'payingCustomer', 'purchaseReason', 'marketPrice',
  'supplierQuote', 'fulfillmentCost', 'unitEconomics', 'acquisitionChannel',
  'competitorsAndAlternatives', 'firstOrderPlan', 'startupCapital', 'maxLoss',
  'fitReasons', 'misfitReasons',
]);
const FACT_KEYS = Object.freeze(['startupBudget','firstOrder','dependencies','validation',
  'visualPractice','repeatPayment','operations','actualPayment']);
const WEIGHTS = Object.freeze({startupBudget:20,firstOrder:20,dependencies:15,
  validation:15,visualPractice:10,repeatPayment:10,operations:10});
const HARD_LIMIT_CNY = 50000;
const COST_KEYS = Object.freeze(['inventory','equipment','software','marketing','platform',
  'shipping','refundReserve','other']);
const UNIT_COST_KEYS = Object.freeze(['shippingCny','platformFeesCny','afterSalesCny','refundReserveCny','acquisitionCny','otherCny']);
const SOURCE_KINDS = ['official','third_party','self_report','inference'];
const PAYMENT_TYPES = ['payment_processor','platform_orders','receipt','audited_ledger'];
const DAY = 86400000;
const own = (obj,key) => Object.prototype.hasOwnProperty.call(obj,key);
const record = v => v!==null && typeof v==='object' && !Array.isArray(v);
const finite = v => typeof v==='number' && Number.isFinite(v);
const nonnegative = v => finite(v) && v>=0;
const money = v => nonnegative(v) && Number.isSafeInteger(Math.round(v*100)) && Math.abs(v*100-Math.round(v*100))<1e-6;
const integer = v => Number.isSafeInteger(v) && v>=0;
const str = (v,max=1000) => typeof v==='string' && v.trim().length>0 && v.length<=max;
const bool = v => v===true || v===false;
const strings = v => Array.isArray(v) && v.length>0 && v.length<=50 && v.every(x=>str(x));
const idOK = v => str(v,120) && /^[A-Za-z0-9][A-Za-z0-9_-]*$/.test(v);
const date = v => typeof v==='string' && /^\d{4}-\d{2}-\d{2}$/.test(v) && Number.isFinite(Date.parse(v)) && new Date(v).toISOString().slice(0,10)===v;
const timestamp = v => v instanceof Date ? v.getTime() : typeof v==='number' ? v : Date.parse(v);
const bandOf = v => v>=85?'85+':v>=70?'70–84':v>=60?'60–69':'<60';
const result = (status,reason) => ({status,reason});
const PASS = reason => result('pass',reason), FAIL = reason => result('fail',reason), UNKNOWN = reason => result('unknown',reason);
const nullItem = () => ({value:null,source_ids:[],locator:null});
// Bound nested untrusted input and never preserve exotic keys or prototypes.
function cloneValue(v,depth=0) {
  if(depth>5) throw new Error('数据嵌套超限');
  if(v===null||typeof v==='boolean'||finite(v)) return v;
  if(typeof v==='string' && v.length<=2000) return v.trim();
  if(Array.isArray(v) && v.length<=50) return v.map(x=>cloneValue(x,depth+1));
  if(record(v) && Object.keys(v).length<=50) {
    const out={};
    for(const key of Object.keys(v)) {
      if(['__proto__','constructor','prototype'].includes(key)||!str(key,120)) throw new Error('数据字段无效');
      out[key]=cloneValue(v[key],depth+1);
    }
    return out;
  }
  throw new Error('数据类型或长度无效');
}
function profileValue(envelope,id) {
  const rows=envelope?.profile?.statements;
  if(!Array.isArray(rows)) return null;
  const matches=rows.filter(row=>row?.id===id);
  if(matches.length!==1) return null;
  const x=matches[0];
  if(!['explicit','observation'].includes(x.kind)||!str(x.source,2000)||!finite(x.confidence)||x.confidence<0||x.confidence>1||x.confidence===0||!own(x,'value')) return null;
  return x.value??null;
}
function skillMatch(required,skills) {
  if(!Array.isArray(required)||required.length>50||!required.every(x=>str(x))) return null;
  // Empty is explicitly no prerequisites, not an unknown list.
  if(!required.length) return true;
  if(!strings(skills)) return null;
  const available=new Set(skills.map(x=>x.trim().toLowerCase()));
  return required.every(x=>available.has(x.trim().toLowerCase()));
}
function cleanSources(raw,today,invalid) {
  const sources=new Map();
  if(raw==null) return sources;
  if(!Array.isArray(raw)||raw.length>100) {invalid.push('sources');return sources;}
  const dup=new Set();
  for(const s of raw) {
    if(!record(s)||!idOK(s.id)||!SOURCE_KINDS.includes(s.kind)||!['readable','indexed','blocked','unavailable'].includes(s.access)||
      !date(s.observedAt)||s.observedAt>today||!str(s.locator)||!['public','authorized'].includes(s.permission)) {
      invalid.push('source:'+ (idOK(s?.id)?s.id:'invalid'));continue;
    }
    let url;
    try {url=normalizedUrl(s.url);} catch {invalid.push('source:'+s.id);continue;}
    if(sources.has(s.id)||dup.has(s.id)) {sources.delete(s.id);dup.add(s.id);invalid.push('source_duplicate:'+s.id);continue;}
    let proof=null;
    try {if(s.proof!=null)proof=cloneValue(s.proof);}catch{invalid.push('source_proof:'+s.id);}
    sources.set(s.id,{id:s.id,kind:s.kind,url,access:s.access,observedAt:s.observedAt,
      locator:s.locator.trim(),permission:s.permission,excerpt:str(s.excerpt,1500)?s.excerpt.trim():null,proof});
  }
  return sources;
}
function cleanItem(raw,sources,key,invalid,allowInference=false) {
  if(raw==null||(record(raw)&&raw.value==null))return nullItem();
  if(!record(raw)||!own(raw,'value')||!strings(raw.source_ids)||new Set(raw.source_ids).size!==raw.source_ids.length||!str(raw.locator)) {
    invalid.push(key);return nullItem();
  }
  const cited=raw.source_ids.map(id=>sources.get(id));
  if(cited.some(s=>!s||s.access!=='readable')) {invalid.push(key+':source');return nullItem();}
  if(!allowInference&&!cited.some(s=>s.kind!=='inference')) return nullItem();
  let value;
  try {value=cloneValue(raw.value);}catch {invalid.push(key);return nullItem();}
  if(value===null||value===''||(Array.isArray(value)&&!value.length)||(record(value)&&!Object.keys(value).length)) return nullItem();
  return {value,source_ids:[...raw.source_ids],locator:raw.locator.trim()};
}
function hasMoneyField(item) {
  return money(item?.value)?item.value:record(item?.value)&&money(item.value.totalCny)?item.value.totalCny:null;
}
function priceField(item,sources,today,supplier=false) {
  const v=item.value;
  if(!record(v)||!money(v.amount)||!/^[A-Z]{3}$/.test(v.currency||'')||!money(v.amountCny)||
    !str(v.unit)||!date(v.observedAt)||v.observedAt>today||
    item.source_ids.some(id=>sources.get(id).observedAt<v.observedAt))return false;
  if(v.currency==='CNY'?v.amount!==v.amountCny:(!finite(v.fxRate)||v.fxRate<=0||Math.abs(v.amount*v.fxRate-v.amountCny)>0.005))return false;
  return supplier ? str(v.supplier)&&['quote','paid_invoice'].includes(v.quoteType) : ['listed','paid'].includes(v.priceType);
}
function unitCostField(item) {
  const v=item.value;
  return record(v)&&UNIT_COST_KEYS.every(k=>own(v,k)&&money(v[k]))&&Object.keys(v).every(k=>UNIT_COST_KEYS.includes(k));
}
function moneyMatches(fields) {
  const market=fields.marketPrice.value,supplier=fields.supplierQuote.value,fulfill=fields.fulfillmentCost.value,unit=fields.unitEconomics.value;
  return record(market)&&record(supplier)&&record(fulfill)&&record(unit)&&market.unit===supplier.unit&&
    money(unit.priceCny)&&money(unit.unitCostCny)&&finite(unit.grossProfitCny)&&finite(unit.expectedMonthlyNetCny)&&
    unit.priceCny===market.amountCny&&Math.round(unit.unitCostCny*100)===Math.round(supplier.amountCny*100)+
      UNIT_COST_KEYS.reduce((sum,k)=>sum+Math.round(fulfill[k]*100),0)&&Math.abs(unit.priceCny-unit.unitCostCny-unit.grossProfitCny)<=0.005;
}
function budgetCheck(f,fields,p) {
  const ceiling=profileValue(p,'maxStartupCny');
  const reserve=profileValue(p,'separateLivingReserve');
  if(!record(f))return UNKNOWN('启动预算证据缺失');
  if(money(f.totalCny)&&(f.totalCny>HARD_LIMIT_CNY||(money(ceiling)&&f.totalCny>ceiling)))return FAIL('启动预算超上限');
  if(f.livingFundsExcluded===false||reserve===false)return FAIL('生活保留资金未隔离');
  if(!money(ceiling)||reserve!==true||!money(f.totalCny)||!record(f.costs)||f.livingFundsExcluded!==true||
    COST_KEYS.some(k=>!own(f.costs,k)||!money(f.costs[k]))||Object.keys(f.costs).some(k=>!COST_KEYS.includes(k)))return UNKNOWN('预算/生活资金/全成本有未知');
  if(COST_KEYS.reduce((sum,k)=>sum+Math.round(f.costs[k]*100),0)!==Math.round(f.totalCny*100))return UNKNOWN('预算与分项成本不一致');
  const shown=hasMoneyField(fields.startupCapital);
  if(shown===null||shown!==f.totalCny)return UNKNOWN('14项启动金额未与成本合计核对');
  const loss=hasMoneyField(fields.maxLoss);
  if(loss===null)return UNKNOWN('最大失败损失未知');
  if(loss>HARD_LIMIT_CNY||loss>ceiling)return FAIL('最大失败损失超资金上限');
  return PASS('启动支出合计与画像上限及生活资金隔离条件一致');
}
function firstOrderCheck(f,p) {
  if(!record(f))return UNKNOWN('第一单交付证据缺失');
  if((integer(f.requiredPeople)&&f.requiredPeople>1)||f.requiresEmployees===true||f.requiresFinancing===true)return FAIL('首单不能由本人独立完成或依赖招聘/融资');
  if(f.requiresSelfManufactureHardware===true||f.requiresNewComputer===true)return FAIL('首单要求自研/自行制造硬件或购置新电脑');
  if(f.requiredPeople!==1||f.requiresEmployees!==false||f.requiresFinancing!==false||!strings(f.steps)||
    f.requiresSelfManufactureHardware!==false||f.requiresNewComputer!==false||
    !str(f.channel)||!str(f.deliverable)||!str(f.acceptance))return UNKNOWN('实际渠道、步骤、交付/验收、单人及现有设备要求不完整');
  const matched=skillMatch(f.requiredSkills,profileValue(p,'skills'));
  if(matched!==true)return UNKNOWN('首单必要技能与画像未能精确核对');
  return PASS('有单人首单步骤和交付验收，必要技能已明确匹配');
}
function dependencyCheck(f) {
  if(!record(f))return UNKNOWN('人脉/背书/融资/招聘依赖未知');
  const flags=['specialNetwork','endorsement','financing','employees'];
  if(flags.some(k=>f[k]===true))return FAIL('依赖特殊人脉、背书、融资或招聘');
  if(flags.some(k=>f[k]!==false))return UNKNOWN('仍有依赖条件未核对');
  return PASS('不要求特殊人脉、背书、融资或招聘');
}
function validationCheck(f,fields,p) {
  if(!record(f)||!integer(f.days)||f.days<1)return UNKNOWN('付费验证时限未知');
  const target=profileValue(p,'targetValidationDays');
  const days=integer(target)&&target>0?Math.min(30,target):30;
  if(f.days>days)return FAIL('验证期限超过目标（仅评分扣分，不单独硬拒）');
  if(!str(f.action)||!str(f.passCondition)||!str(f.failCondition)||f.passCondition.trim()===f.failCondition.trim()||
    f.paidOutcome!=='captured_payment'||!money(f.maxSpendCny))return UNKNOWN('缺真实付费验收、验证动作、淘汰条件或投入上限');
  const loss=hasMoneyField(fields.maxLoss);
  if(loss===null||f.maxSpendCny>loss)return UNKNOWN('验证开支与失败最大损失未核对');
  return PASS('有目标期内实付验证及明确失败停止条件');
}
function visualCheck(f,p) {
  if(!record(f))return UNKNOWN('可视化演示及自主实操证据未知');
  if(f.visualDemo===false||f.independentPractice===false)return FAIL('不能通过可视化和自主实操学习');
  const prefs=profileValue(p,'preferredWorkflows');
  if(f.visualDemo!==true||f.independentPractice!==true||!strings(prefs)||
    !prefs.includes('visual_learning')||!prefs.includes('hands_on'))return UNKNOWN('视觉学习和实践与画像的对应未确认');
  if(skillMatch(f.requiredSkills,profileValue(p,'skills'))!==true)return UNKNOWN('实操必要技能未确认');
  return PASS('有可视演示、自主实践步骤及已明确画像匹配');
}
function numberInExcerpt(excerpt,n) {
  return str(excerpt,1500)&&(excerpt.match(/\d[\d,]*(?:\.\d+)?/g)||[]).some(x=>Number(x.replace(/,/g,''))===n);
}
// A value and a URL alone cannot distinguish a captured payment from GMV,
// revenue, unpaid reservations, a screenshot of MRR, ratings or a listing.
const NON_PAYMENT=/(?:\b(?:gmv|mrr|arr|pledged|unpaid|forecast|estimated|downloads?|ratings?)\b|交易总额|意向|未支付|预计|下载量|评价数|营收快照)/i;
const PAID_LABEL=/(?:captured.payment|payment.receipt|paid.amount|actually.paid|net.paid.amount|已支付|实际支付|实付|已入账|到账|已收款)/i;
const REFUND_LABEL=/(?:refund|退费|退款)/i;
const REPEAT_PAID_LABEL=/(?:net.paid.orders|settled.orders|净支付订单|净实付订单|退款扣除后.*订单)/i;
const REPEAT_LABEL=/(?:repeat.customer|repeat.buyer|复购|回购)/i;
function paymentEvidence(item,sources,sku,now,repeat=false) {
  const f=item?.value;
  if(!record(f)||!str(sku,160)||f.sku!==sku||!/^[A-Z]{3}$/.test(f.currency||'')||
    !PAYMENT_TYPES.includes(f.proofType)||!strings(f.paymentSourceIds)||new Set(f.paymentSourceIds).size!==f.paymentSourceIds.length||
    f.paymentSourceIds.some(id=>!item.source_ids.includes(id)))return UNKNOWN('付款身份、币种、实际凭证或来源关联缺失');
  const supportedSource=s=>s&&['official','third_party'].includes(s.kind)&&s.access==='readable'&&record(s.proof)&&
    s.proof.type===(repeat?'repeat_payment':'captured_payment')&&s.proof.proofType===f.proofType&&s.proof.sku===sku&&s.proof.currency===f.currency&&
    str(s.excerpt,1500)&&!NON_PAYMENT.test(s.excerpt)&&s.excerpt.includes(sku)&&s.excerpt.includes(f.currency);
  const refs=f.paymentSourceIds.map(id=>sources.get(id));
  if(!refs.every(supportedSource))return UNKNOWN('自述、推断、索引或非付款来源不得证明实际支付');
  if(repeat){
    if(!date(f.periodStart)||!date(f.periodEnd)||f.periodEnd<f.periodStart||Date.parse(f.periodEnd)>now||
      now-Date.parse(f.periodEnd)>90*DAY||!integer(f.paidOrderCount)||!integer(f.repeatCustomerCount)||f.refundExcluded!==true||
      f.repeatCustomerCount>Math.floor(f.paidOrderCount/2))return UNKNOWN('同SKU近期实付复购口径/退费排除未核对');
    if(!refs.every(s=>s.observedAt>=f.periodEnd&&s.proof.periodStart===f.periodStart&&s.proof.periodEnd===f.periodEnd&&
      s.proof.paidOrderCount===f.paidOrderCount&&s.proof.repeatCustomerCount===f.repeatCustomerCount&&s.proof.refundExcluded===true&&
      REPEAT_PAID_LABEL.test(s.excerpt)&&REPEAT_LABEL.test(s.excerpt)&&REFUND_LABEL.test(s.excerpt)&&
      s.excerpt.includes(f.periodStart)&&s.excerpt.includes(f.periodEnd)&&numberInExcerpt(s.excerpt,f.paidOrderCount)&&numberInExcerpt(s.excerpt,f.repeatCustomerCount)))return UNKNOWN('复购凭证与原文定位不一致');
    if(f.paidOrderCount<2||f.repeatCustomerCount===0)return FAIL('有完整当前凭证但未出现重复付费');
    return PASS('同SKU复购实付及退费排除有结构化原证，非市场稳定双窗');
  }
  if(!date(f.paidAt)||!date(f.refundCheckedAt)||f.paidAt>f.refundCheckedAt||Date.parse(f.refundCheckedAt)>now||
    !money(f.amount)||f.amount<=0||!bool(f.refunded))return UNKNOWN('实际付款日期、净款金额或退款复核日期不明');
  if(!refs.every(s=>s.observedAt>=f.refundCheckedAt&&s.proof.amount===f.amount&&s.proof.paidAt===f.paidAt&&
    s.proof.refunded===f.refunded&&s.proof.refundCheckedAt===f.refundCheckedAt&&PAID_LABEL.test(s.excerpt)&&REFUND_LABEL.test(s.excerpt)&&s.excerpt.includes(f.paidAt)&&
    s.excerpt.includes(f.refundCheckedAt)&&numberInExcerpt(s.excerpt,f.amount)))return UNKNOWN('付款凭证与金额日期或退款记录不一致');
  if(f.refunded)return FAIL('该笔交易已经退款，不能作为净付费');
  return PASS('有同SKU实付和退款复核的结构化凭证（真实性仍待人工核验）');
}
function operationsCheck(f,fields,p) {
  if(!record(f))return UNKNOWN('合规性、售后和持续成本未知');
  if(f.legality==='prohibited'||['high','grey'].includes(f.legalRisk)||f.afterSalesDefined===false||f.refundTermsDefined===false)return FAIL('合法性、高风险/灰色经营或售后义务不满足');
  const hours=profileValue(p,'availableHoursPerWeek'),target=profileValue(p,'monthlyNetTarget');
  if(f.legality!=='allowed'||f.legalRisk!=='low'||f.afterSalesDefined!==true||f.refundTermsDefined!==true||!money(f.ongoingCostsCny)||
    !nonnegative(f.hoursPerWeek)||!finite(f.expectedMonthlyNetCny)||!nonnegative(hours)||
    !Array.isArray(target)||target.length!==2||!money(target[0])||!money(target[1])||target[1]<target[0]||!integer(f.monthlyUnits)||
    !str(f.costCalculation)||!str(f.legalBasis)||!str(f.afterSalesPlan)||!str(f.refundPolicy))return UNKNOWN('合规依据、售后安排、工时容量、完整经营成本/净利目标未知');
  const unit=fields.unitEconomics.value;
  if(!record(unit)||!money(unit.priceCny)||!money(unit.unitCostCny)||!finite(unit.grossProfitCny)||!finite(unit.expectedMonthlyNetCny)||
    Math.abs(unit.priceCny-unit.unitCostCny-unit.grossProfitCny)>0.005||
    Math.abs(unit.grossProfitCny*f.monthlyUnits-f.ongoingCostsCny-f.expectedMonthlyNetCny)>0.005||
    Math.abs(unit.expectedMonthlyNetCny-f.expectedMonthlyNetCny)>0.005)return UNKNOWN('预计净利必须由单价、单笔全成本、月销量假设和月固定成本计算');
  if(f.hoursPerWeek>hours||f.expectedMonthlyNetCny<target[0])return FAIL('有依据的工时或预计净利不满足画像目标');
  return PASS('合规、售后及经营工时和预计净利有结构化依据；预计值非实际利润');
}

function evaluateCandidate(profileEnvelope,candidate,{now=Date.now()}={}) {
  const at=timestamp(now);
  if(!Number.isFinite(at))throw new TypeError('now 必须是有效日期');
  const today=new Date(at).toISOString().slice(0,10);
  const invalid=[];candidate=record(candidate)?candidate:{};
  const sources=cleanSources(candidate.sources,today,invalid);
  const fields={},facts={};
  for(const key of FIELD_KEYS) fields[key]=cleanItem(candidate.fields?.[key],sources,'fields.'+key,invalid,['fitReasons','misfitReasons'].includes(key));
  for(const key of FACT_KEYS) facts[key]=cleanItem(candidate.facts?.[key],sources,'facts.'+key,invalid);
  for(const [k,valid] of [['marketPrice',priceField(fields.marketPrice,sources,today)],['supplierQuote',priceField(fields.supplierQuote,sources,today,true)],['fulfillmentCost',unitCostField(fields.fulfillmentCost)]]) {
    if(fields[k].value!==null&&!valid){invalid.push('fields.'+k+':amount_scope');fields[k]=nullItem();}
  }
  if(fields.unitEconomics.value!==null&&!moneyMatches(fields)){
    invalid.push('fields.unitEconomics:unreconciled');fields.unitEconomics=nullItem();
  }
  const fv=fields.productOrService.value,sku=record(fv)&&str(fv.sku,160)?fv.sku:null;
  const checksById={
    startupBudget:budgetCheck(facts.startupBudget.value,fields,profileEnvelope),
    firstOrder:firstOrderCheck(facts.firstOrder.value,profileEnvelope),
    dependencies:dependencyCheck(facts.dependencies.value),
    validation:validationCheck(facts.validation.value,fields,profileEnvelope),
    visualPractice:visualCheck(facts.visualPractice.value,profileEnvelope),
    repeatPayment:paymentEvidence(facts.repeatPayment,sources,sku,Date.parse(today),true),
    operations:operationsCheck(facts.operations.value,fields,profileEnvelope),
  };
  const comparisonFields={startupBudget:['startupCapital','maxLoss','supplierQuote','fulfillmentCost'],firstOrder:['firstOrderPlan'],validation:['maxLoss'],operations:['unitEconomics','fulfillmentCost']};
  const profileKeys={startupBudget:['maxStartupCny','separateLivingReserve'],firstOrder:['skills'],dependencies:[],validation:['targetValidationDays'],visualPractice:['preferredWorkflows','skills'],repeatPayment:[],operations:['availableHoursPerWeek','monthlyNetTarget']};
  const checks=Object.entries(checksById).map(([id,r])=>({id,...r,
    source_ids:[...new Set([...facts[id].source_ids,...(comparisonFields[id]||[]).flatMap(k=>fields[k].source_ids)])],
    profile_ids:profileKeys[id]}));
  const dimensions=checks.map(c=>({id:c.id,weight:WEIGHTS[c.id],score:c.status==='unknown'?null:c.status==='pass'?WEIGHTS[c.id]:0,reason:c.reason,source_ids:c.source_ids,profile_ids:c.profile_ids}));
  const unknown=dimensions.filter(d=>d.score===null).map(d=>d.id);
  const scoreKnown=dimensions.reduce((sum,d)=>sum+(d.score??0),0);
  const maxPossible=scoreKnown+dimensions.filter(d=>d.score===null).reduce((sum,d)=>sum+d.weight,0);
  const hard=[checksById.startupBudget,checksById.firstOrder,checksById.dependencies];
  // High-risk / gray activity is always rejected, even when other operational
  // details are unknown. Unknown legal risk cannot make the hard gate pass.
  const op=facts.operations.value;
  const illegal=op?.legality==='prohibited'||['high','grey'].includes(op?.legalRisk);
  const legalKnown=op?.legality==='allowed'&&op?.legalRisk==='low'&&str(op?.legalBasis);
  const hardStatus=illegal||hard.some(x=>x.status==='fail')?'rejected':legalKnown&&hard.every(x=>x.status==='pass')?'eligible':'unknown';
  const status=hardStatus==='rejected'||maxPossible<60?'rejected':hardStatus==='unknown'||unknown.length?'unknown':'eligible';
  const payment=paymentEvidence(facts.actualPayment,sources,sku,Date.parse(today));
  const actualPayment={status:payment.status==='pass'?'supported':payment.status==='fail'?'ineligible':'unknown',reason:payment.reason,source_ids:facts.actualPayment.source_ids};
  const missing=FIELD_KEYS.filter(k=>fields[k].value===null).map(k=>'fields.'+k);
  missing.push(...unknown.map(k=>'facts.'+k));
  const validProfile=Number.isSafeInteger(profileEnvelope?.revision)&&profileEnvelope.revision>=1;
  // Source metadata only (never private profile content, raw payment IDs, and never an asserted verified flag).
  const evidence=[...sources.values()].map(({proof,excerpt,...metadata})=>metadata);
  return {scoreKnown,maxPossible,score:unknown.length?null:scoreKnown,unknown,
    band:bandOf(scoreKnown)===bandOf(maxPossible)?bandOf(scoreKnown):'unknown',status,hardStatus,
    checks,dimensions,fields,facts,actualPayment,evidence,
    validation:{complete:missing.length===0&&invalid.length===0&&validProfile,missing,invalid},
    profileRevision:validProfile?profileEnvelope.revision:null,
    profileDigest:str(profileEnvelope?.digest,128)?profileEnvelope.digest:null,
    pilotEligible:false,
    notice:'仅按引用证据做结构化主人适配评估，不认证真实性；实际付款和市场入箱门槛须独立人工审核。'};
}
module.exports={evaluateCandidate,FIELD_KEYS,FACT_KEYS,WEIGHTS,HARD_LIMIT_CNY};
