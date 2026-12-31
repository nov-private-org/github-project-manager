'use strict';
// Actual settled CNY cashflow, not estimates, GMV or intentions. Owners
// confirm their own receipts; this does not authenticate external market claims.
const fail=(message,status=400)=>{throw Object.assign(new Error(message),{status})};
const COSTS=['purchaseFen','logisticsFen','platformFen','refundFen','afterSalesFen','marketingFen','fixedAllocationFen','taxFen','otherFen'];
const fields=['orderKey','expectedRevision','caseId','settledDate','receivedFen','costs','receiptRef','ownerConfirmed','allCostsIncluded'];
const safe=(value,max)=>typeof value==='string'&&value.trim()===value&&value.length>0&&value.length<=max&&!/[\r\n\x00]/.test(value);
const id=value=>safe(value,120)&&/^[A-Za-z0-9_-]+$/.test(value);
const money=value=>Number.isSafeInteger(value)&&value>=0&&value<=1e12;
function normalize(body,{now=new Date()}={}){
  if(!body||typeof body!=='object'||Array.isArray(body)||Object.keys(body).some(k=>!fields.includes(k)))fail('仅接收已结算实际订单字段');
  if(!id(body.orderKey)||!id(body.caseId)||!Number.isSafeInteger(body.expectedRevision)||body.expectedRevision<0||body.expectedRevision>=2147483647)fail('订单、案例或修订号无效');
  const d=body.settledDate;
  if(typeof d!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(d)||!Number.isFinite(Date.parse(d))||new Date(d).toISOString().slice(0,10)!==d||d>new Date(now).toISOString().slice(0,10))fail('须填写真实且非未来的结算日期');
  if(body.ownerConfirmed!==true||body.allCostsIncluded!==true||!id(body.receiptRef)||!money(body.receivedFen)||body.receivedFen===0)fail('须由主人确认退款前实际收款、匿名稳定结算凭据、全部实际成本');
  if(!body.costs||typeof body.costs!=='object'||Array.isArray(body.costs)||Object.keys(body.costs).length!==COSTS.length||COSTS.some(k=>!money(body.costs[k])))fail('采购、物流、平台、退款、售后、获客、固定费用分摊、税费和其他实际成本须逐项填写分值；未知不能填0');
  const costs=Object.fromEntries(COSTS.map(k=>[k,body.costs[k]]));
  if(costs.refundFen>body.receivedFen)fail('退款不能超过实际已收款');
  const total=Object.values(costs).reduce((a,b)=>a+b,0);
  return {orderKey:body.orderKey,caseId:body.caseId,settledDate:d,receivedFen:body.receivedFen,costs,netFen:body.receivedFen-total,receiptRef:body.receiptRef,ownerConfirmed:true,allCostsIncluded:true};
}
async function record(pool,body,{actor}={}){
  if(!safe(actor,200))fail('须由已验证的主人记录');
  const payload=normalize(body);
  // Lock all order-key and receipt duplicates together so the same receipt
  // cannot create two separate orders during concurrent writes.
  const client=await pool.connect();
  try{
    await client.query('BEGIN');
    await client.query('SELECT pg_advisory_xact_lock(71367, 2)');
    const prior=(await client.query('SELECT revision,payload FROM owner_trade_revisions WHERE order_key=$1 ORDER BY revision DESC LIMIT 1',[payload.orderKey])).rows[0];
    if((prior?.revision||0)!==body.expectedRevision)fail('订单已被更新，请刷新后更正',409);
    if(prior&&prior.payload.caseId!==payload.caseId)fail('不能将原订单改绑至其他候选项目',409);
    const duplicate=(await client.query("SELECT order_key FROM owner_trade_revisions WHERE payload->>'receiptRef'=$1 AND order_key<>$2 LIMIT 1",[payload.receiptRef,payload.orderKey])).rows[0];
    if(duplicate)fail('同一结算凭据不可重复计入现金流',409);
    const revision=body.expectedRevision+1;
    await client.query('INSERT INTO owner_trade_revisions(order_key,revision,payload,actor) VALUES($1,$2,$3::jsonb,$4)',[payload.orderKey,revision,JSON.stringify(payload),actor]);
    await client.query('COMMIT');
    return {revision,...payload};
  }catch(e){await client.query('ROLLBACK').catch(()=>{});throw e;}finally{client.release();}
}
async function list(pool){
  const {rows}=await pool.query('SELECT DISTINCT ON(order_key) order_key,revision,payload FROM owner_trade_revisions ORDER BY order_key,revision DESC');
  return {items:rows.map(r=>({revision:r.revision,...r.payload})).sort((a,b)=>b.settledDate.localeCompare(a.settledDate)||a.orderKey.localeCompare(b.orderKey))};
}
function summarize(items){
  const byMonth=new Map();
  for(const item of items){
    const month=item.settledDate.slice(0,7);
    const stats=byMonth.get(month)||{month,orders:0,grossOrders:0,netFen:0,receivedFen:0,positiveOrders:0};
    stats.grossOrders++;if(item.receivedFen>item.costs.refundFen)stats.orders++;stats.netFen+=item.netFen;stats.receivedFen+=item.receivedFen;
    if(item.netFen>0)stats.positiveOrders++;
    byMonth.set(month,stats);
  }
  const months=[...byMonth.values()].sort((a,b)=>a.month.localeCompare(b.month));
  // Current month cannot count as a complete stable period. This is a
  // transparent indicator, not a forecast or an automatic business approval.
  return {months,totalOrders:items.filter(x=>x.receivedFen>x.costs.refundFen).length,grossOrders:items.length,totalNetFen:items.reduce((a,x)=>a+x.netFen,0),firstOrderRecorded:items.some(x=>x.receivedFen>x.costs.refundFen),targets:{stage2:{monthlyOrders:[8,12],monthlyNetFen:[200000,300000]},stage3:{monthlyNetFen:[500000,600000]}},notice:'仅主人确认的实际结算记录；退款前收款减退款及全部成本。全退不计净单，负毛利仍计损失；未扣全成本、预测收入、意向、GMV不计入。这是已登记订单净额，不等于完整月经营净现金流；未分摊的启动开支、无订单月份的支出、自有人时和凭据真实性需人工核实，不能自动判定达标。'};
}
async function summary(pool){return summarize((await list(pool)).items);}
module.exports={normalize,record,list,summary,summarize};
