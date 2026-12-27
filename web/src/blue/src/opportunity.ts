import products from './opportunities.json' with {type:'json'};

export type Opportunity=typeof products[number];
export type Scenario=Opportunity['model'];
export const maxHours=120;
export const yuan=(n:number)=>'¥'+n.toLocaleString('zh-CN',{maximumFractionDigits:2});
const money=(n:number)=>Math.round(n*100)/100;
export function peak(m:Scenario){
  const capacity=Math.max(0,Math.floor((maxHours-m.hours)/m.service));
  let active=0,units=0,month=0;
  for(let i=1;i<=12;i++){
    const carry=m.churn?active*(1-m.churn/100):0;
    active=Math.min(capacity,carry+(i>=m.early?m.high:0));
    if(Math.floor(active)>units){units=Math.floor(active);month=i}
  }
  const income=money(units*m.price);
  const variable=money(income*(100-m.margin)/100);
  return {units,month,capacity,income,variable,cost:money(m.fixed+variable)};
}
export const scenarios=products.map(p=>({...p,...peak(p.model)}));
export type Projection=typeof scenarios[number];
export type Actual={
  started:string;paid:string;amount:string;kind:'软件'|'人工';
  month:string;server:string;api:string;other:string;peakBill?:boolean;
};
export const blank:Actual={started:'',paid:'',amount:'',kind:'软件',month:'',server:'',api:'',other:''};
export const accountKey='bol:actuals:v1';
export type Ledger=Partial<Record<string,Actual>>;
export function today(){
  const d=new Date();
  return new Date(d.getTime()-60000*d.getTimezoneOffset()).toISOString().slice(0,10);
}
const date=(s:string)=>/^20\d\d-\d\d-\d\d$/.test(s)&&Number.isFinite(Date.parse(s))&&new Date(s).toISOString().slice(0,10)===s;
const amount=(s:string)=>/^\d{1,9}(\.\d{1,2})?$/.test(s);
export function checkActual(a:Actual,now=today()){
  if(!a||!['软件','人工'].includes(a.kind)||Object.keys(blank).some(k=>typeof a[k as keyof Actual]!=='string'))return '请核对记录格式';
  if(a.peakBill!==undefined&&typeof a.peakBill!=='boolean')return '请核对账单适用范围';
  if(a.started||a.paid||a.amount){
    if(!date(a.started)||!date(a.paid)||a.started>a.paid||a.paid>now)return '请核对开工日和到账日，日期不能晚于今天';
    if(!amount(a.amount)||Number(a.amount)<=0)return '首单需在退款后仍有实际到账，金额保留到分';
  }
  if(a.month||a.server||a.api||a.other){
    if(!date(a.month+'-01')||a.month>now.slice(0,7))return '请核对账单月份，不能晚于本月';
    if(![a.server,a.api,a.other].every(amount))return '请填齐三项账单，免费填 0，金额保留到分';
  }
  return '';
}
export function readLedger(raw:string|null):Ledger{
  if(!raw)return {};
  const ledger=JSON.parse(raw);
  if(!ledger||typeof ledger!=='object'||Array.isArray(ledger)||
    Object.entries(ledger).some(([slug,a])=>!products.some(p=>p.slug===slug)||checkActual(a as Actual)))throw Error('账单格式不符，原记录已保留');
  return ledger;
}
export function metrics(row:Projection,a?:Actual){
  const days=a?.paid?(Date.parse(a.paid)-Date.parse(a.started))/86400000:undefined;
  const bill=a?.month?money(Number(a.server)+Number(a.api)+Number(a.other)):undefined;
  const softwareDays=a?.kind==='软件'?days:undefined;
  const first=softwareDays??row.model.first*30;
  const months=Math.max(1,Math.ceil(first/30));
  // Keep an early trial bill separate from the cost of serving a peak month.
  const comparable=bill!==undefined&&a?.peakBill===true;
  const cost=comparable?bill:row.cost;
  const surplus=money(row.income-cost);
  const efficiency=Math.max(0,surplus)/months;
  return {days,softwareDays,bill,comparable,first,months,cost,surplus,efficiency};
}
type Metrics=ReturnType<typeof metrics>;
export function byEfficiency(a:Metrics,b:Metrics){
  // A longer wait must not improve the rank of an unprofitable product.
  return b.efficiency-a.efficiency ||
    (a.efficiency===0?b.surplus-a.surplus:0) || a.first-b.first || a.cost-b.cost;
}
