import data from './northAmerica.json' with {type:'json'};

export type Country='cn'|'us'|'ca';
export type Market='both'|Country;
export type Offer=typeof data.rows[number];
export const {rows:offers,asOf}=data;
export const markets={both:'美加',cn:'中国大陆',us:'美国',ca:'加拿大'} as const;
export const proof=['未查实','仅旁证','相关付费','同用途'] as const;
export const terms={
  usdCny:7,usdCad:1.4,monthlyHours:120,operations:12,hourCny:50,
  leadMinutes:10,fee:0.05,orderFee:0.5,refund:0.03,cnFee:0.01,
} as const;
const {usdCny,usdCad,monthlyHours,operations,hourCny,leadMinutes,fee,orderFee,refund,cnFee}=terms;
export const hoursPerDay=(monthlyHours-operations)/30;
const fast:Record<Country,readonly string[]>=data.confirmedGrowth;
const floor=(value:number)=>Math.floor(value+1e-9);

export function marketEvidence(r:Offer,market:Market){
  const countries=market==='both'?['us','ca'] as const:[market];
  const passes=countries.every(c=>r[c]===3 && fast[c].includes(r.slug));
  const both=countries.every(c=>r[c]>=2);
  const some=countries.some(c=>r[c]>=2);
  const tier=passes?4:countries.every(c=>r[c]===3)?3:both?2:some?1:0;
  return {tier,passes};
}

// Only the first 30-day licence is counted. Rebill and unpaid traffic are not sales.
export function forecast(r:Offer,market:Exclude<Market,'cn'>='both',difficulty:1|2=1){
  const cad=floor(r.price*usdCad);
  const price=market==='us'?r.price:market==='ca'?cad/usdCad:(r.price+cad/usdCad)/2;
  const leads=r.leads*difficulty;
  const acquire=leads*leadMinutes;
  const perSale=(acquire+r.support)/60;
  const cashPer=price*fee+orderFee+r.api;
  const costPer=cashPer+price*refund;
  const unit=price-costPer;
  const costAt=(n:number)=>r.fixed+n*costPer;
  const first=Math.ceil((r.prep+perSale)/hoursPerDay)+r.decision;
  const capacity=floor((monthlyHours-operations)/perSale);
  const income=capacity*price;
  const cost=costAt(capacity);
  // Subtract preparation and the first decision lag only once over the 90 days.
  const units90=Math.max(0,floor(((90-r.decision)*hoursPerDay-r.prep)/perSale));
  const hourly=(units90*unit-3*r.fixed)/(3*monthlyHours);
  const balance=income-cost-monthlyHours*hourCny/usdCny;
  const breakEven=unit>0?Math.ceil((r.fixed+monthlyHours*hourCny/usdCny)/unit):Infinity;
  return {...marketEvidence(r,market),cad,price,leads,acquire,first,capacity,income,cost,
    unit,units90,hourly,balance,breakEven,costTen:costAt(10),cashTen:r.fixed+10*cashPer,
    cashFull:r.fixed+capacity*cashPer};
}

export function compareRegions(r:Offer){
  const cn=r.domestic;
  const localNet=cn.price*(1-cnFee-refund)-r.api*usdCny;
  const estimate=(market:'us'|'ca')=>{
    const f=forecast(r,market);
    const net=f.unit*usdCny;
    return {price:market==='us'?r.price:f.cad,net,minutes:(net-localNet)*60/hourCny,
      first:f.first,balance:f.balance*usdCny};
  };
  const us=estimate('us'),ca=estimate('ca');
  const base=forecast(r,'us');
  const first=Math.ceil((cn.prep+(base.acquire+r.support)/60)/hoursPerDay)+r.decision;
  return {us,ca,cn:{price:cn.price,net:localNet,first,
    balance:base.capacity*localNet-r.fixed*usdCny-monthlyHours*hourCny}};
}

export type Estimate=ReturnType<typeof forecast>;
export type SortKey='value'|'tier'|'income'|'first'|'cashTen'|'acquire'|'name';
export function byValue(a:Estimate,b:Estimate){
  return b.tier-a.tier||b.hourly-a.hourly||a.first-b.first;
}
