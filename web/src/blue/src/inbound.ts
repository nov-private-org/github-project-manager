import {hoursPerDay,marketEvidence,offers,terms,type Country,type Offer} from './northAmerica.ts';

export const countries=['cn','us','ca'] as const;
export type Region=Country|'compare';
export const defaults={visits:1000,trial:5,paid:10,click:1};
export type Traffic=typeof defaults;
export const limits={visits:1000000,trial:100,paid:100,click:100};
export const effort={launch:6,upkeep:2,clips:4,hoursPerClip:1} as const;
const {launch,upkeep,clips,hoursPerClip}=effort;
const {usdCny,usdCad,monthlyHours,hourCny,fee,orderFee,refund,cnFee}=terms;
const floor=(x:number)=>Math.floor(x+1e-9);
const ceil=(x:number)=>Math.ceil(x-1e-9);
export const monthlyWork=upkeep+clips*hoursPerClip;
export const isCountry=(value:string|null):value is Country=>countries.some(c=>c===value);

export function trafficFrom(query:URLSearchParams):Traffic{
  const result={...defaults};
  for(const key of Object.keys(defaults) as (keyof Traffic)[]){
    const raw=query.get(key)?.trim();
    if(!raw||!/^\d+(\.\d{1,2})?$/.test(raw))continue;
    const v=Number(raw);
    if(v<=limits[key]&&(key!=='visits'||Number.isInteger(v)))result[key]=v;
  }
  return result;
}

export function blocker(r:Offer,country:Country){
  if(r.demo.mode==='joint')return r.slug==='quiz'?'需要两人作答':'需要投票和实付数据';
  if(country!=='cn'&&r.slug==='minutes')return '英文待办小样漏识别';
  if(country==='cn'&&r.slug==='prompt')return '购买案例依赖语音跟读';
  return '';
}

// Each market is an independent, single-product trial. Never add the three audiences together.
export function simulate(r:Offer,country:Country,t:Traffic=defaults){
  const domestic=country==='cn';
  const local=domestic?r.domestic.price:country==='ca'?floor(r.price*usdCad):r.price;
  const price=domestic?local:country==='ca'?local*usdCny/usdCad:local*usdCny;
  const prep=(domestic?r.domestic.prep:r.prep)+launch;
  const fixed=r.fixed*usdCny;
  const cashPer=(domestic?price*cnFee:price*fee+orderFee*usdCny)+r.api*usdCny;
  const unit=price*(1-refund)-cashPer;
  const support=r.support/60;
  const margin=unit-hourCny*support;
  const conversion=t.trial*t.paid/10000;
  // The first clip delays publication but is already in the monthly budget.
  const daysToLaunch=ceil((prep+hoursPerClip)/hoursPerDay);
  const liveDays=Math.max(0,90-daysToLaunch-r.decision);
  const maxOrders= floor((monthlyHours-monthlyWork)/support);
  const max90=Math.max(0,Math.min(floor(liveDays*maxOrders/30),
    floor((3*(monthlyHours-monthlyWork)-prep)/support)));
  const orders=Math.min(maxOrders,floor(t.visits*conversion));
  const orders90=Math.min(max90,floor(t.visits*conversion*liveDays/30));
  const baseHours=prep+3*monthlyWork;
  const hours90=baseHours+orders90*support;
  const net90=orders90*unit-3*fixed;
  const hourly=net90/hours90;
  const result90=net90-hours90*hourCny;
  const needed=margin>0?ceil((3*fixed+baseHours*hourCny)/margin):Infinity;
  const threshold=conversion>0&&liveDays>0&&needed<=max90?ceil(needed*30/(liveDays*conversion)):Infinity;
  const views=t.click>0?ceil(threshold*100/t.click):Infinity;
  // Median first payment over independent fresh visitors. Arrival is conditional, never guaranteed.
  const median=conversion>=1?1:conversion>0?Math.max(1,Math.ceil(Math.log(.5)/Math.log1p(-conversion))):Infinity;
  const first=t.visits>0?daysToLaunch+r.decision+Math.ceil(median*30/t.visits):Infinity;
  const cash=fixed+orders*cashPer;
  const income=orders*price;
  const monthlyNet=orders*margin-fixed-monthlyWork*hourCny;
  const block=blocker(r,country);
  return {country,slug:r.slug,...marketEvidence(r,country),block,level:r[country],price,local,prep,
    fixed,cashPer,unit,support,margin,daysToLaunch,liveDays,orders,maxOrders,hours90,orders90,max90,
    hourly,result90,net90,needed,threshold,views,median,first,cash,income,monthlyNet};
}

export type Projection=ReturnType<typeof simulate>;
export function priority(a:Projection,b:Projection){
  return Number(!!a.block)-Number(!!b.block)||b.tier-a.tier||b.hourly-a.hourly||
    a.threshold-b.threshold||a.first-b.first||a.prep-b.prep||a.slug.localeCompare(b.slug);
}

export function ranks(t:Traffic=defaults){
  const ranked=(country:Country)=>new Map(offers.map(r=>simulate(r,country,t)).sort(priority)
    .map((f,i)=>[f.slug,{...f,rank:i+1}]));
  const cn=ranked('cn'),us=ranked('us'),ca=ranked('ca');
  return offers.map(offer=>{
    const row={cn:cn.get(offer.slug)!,us:us.get(offer.slug)!,ca:ca.get(offer.slug)!};
    const best=[row.cn,row.us,row.ca].sort(priority)[0];
    return {offer,...row,best};
  });
}
export type MarketRow=ReturnType<typeof ranks>[number];
export function firstLabel(days:number){
  return !Number.isFinite(days)?'无首单':days>365?'>1 年':days+' 天';
}
export function priceLabel(f:Projection){
  return ({cn:'¥',us:'US$',ca:'CA$'}[f.country])+f.local;
}
export function promo(r:Offer,country:Country){
  const {hook,body,hookEn,bodyEn}=r.demo;
  return country==='cn'
    ?[hook,body,'打开试用页，换成自己的脱敏材料试一次。']
    :[hookEn,bodyEn,'Try it from the channel profile. Use a sample first.'];
}
export const number=(n:number)=>Number.isFinite(n)?n.toLocaleString('zh-CN'):'—';
export const money=(n:number,digits=0)=>(n<0?'−':'')+'¥'+Math.abs(n).toLocaleString('zh-CN',
  {minimumFractionDigits:digits,maximumFractionDigits:digits});
