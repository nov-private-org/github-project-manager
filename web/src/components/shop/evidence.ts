import {percentile,robustStats} from './robust.ts';
import {bySKU,reviewed,type Item} from './catalog.ts';
import {channel} from './channel.ts';
import type {Market} from './market-feed.mjs';
import {monthly} from './monthly.ts';
import {retail} from './retail.ts';
import {describeMonth,pcText,profile} from './timing.ts';
import {total,unavailable} from './compare.ts';
import type {Offer} from './ledger.mjs';

export type Origin='report'|'promo'|'reference'|'shop'|'official'|'wholesale';
export type Point={date:string;price:number;source:Origin;n:number};
export type Line={key:string;name:string;title:string;group:string;unit:string;points:Point[];ended?:boolean;merchantCount?:number;source?:string;note?:string;sellers?:number[];sku?:string};
export const origin:Record<Origin,string>={
  report:'京东自营 · 日报月中位',promo:'京东好价 · 周中位',reference:'国内月度参考',shop:'个人报价 · 日低价',official:'商城公开标价',wholesale:'CFM 渠道周价',
};
export function marketLine(m:Market):Line{
  return {key:'weekly-'+m.key,name:m.label,title:m.label+(m.label.startsWith('DDR')?' 单条':'')+' · 渠道价',
    group:m.label.startsWith('DDR')?'memory':'solid_state_drive',unit:'美元',source:m.url,
    points:m.weekly.map(([date,price])=>({date,price,n:1,source:'wholesale'}))};
}
export const lines:Line[]=[
  ...Object.values(channel).map(marketLine),
  ...retail.map(v=>({key:'retail-'+v.key,name:v.name,title:v.detail,group:v.group,unit:'元',ended:v.ended,
    points:v.points.map(([date,price,source,n])=>({date,price,source,n}))})),
  ...monthly.map(m=>{
    const d=describeMonth(m);
    return {key:'month-'+m.name,name:m.name,title:m.name,group:m.group,
      unit:d.unit==='元/GB'?'元/GB':'元',points:d.points.map(([month,price])=>({date:month+'-01',price,source:'reference' as const,n:1}))};
  }),
];
export const timeline=new Map(lines.map(v=>[v.key,v]));
export const defaultLine=timeline.get('retail-ddr4')!;
const day=86400000;
export function windowStart(end:string,period:number){
  const date=new Date(end+'T00:00:00Z');
  if(period===90)date.setUTCDate(date.getUTCDate()-89);
  else date.setUTCFullYear(date.getUTCFullYear()-(period===1?1:5));
  return date.toISOString().slice(0,10);
}
export function selectPoints(points:Point[],start:string,end:string){
  return points.filter(p=>p.date>=start&&p.date<=end&&p.price>0&&Number.isFinite(p.price)).sort((a,b)=>a.date.localeCompare(b.date));
}
export function assess(line:Line,date:string) {
  const points=selectPoints(line.points,windowStart(date,5),date);
  const last=points.at(-1);
  const age=last?Math.round((Date.parse(date)-Date.parse(last.date))/day):Infinity;
  const recent=last?selectPoints(points,windowStart(date,90),date)
    .filter(p=>p.source===last.source&&p.date<last.date):[];
  const stats=robustStats(recent.map(p=>p.price));
  const currentFlag=!!last&&stats.outlier(last.price);
  const usable=recent.filter(p=>!stats.outlier(p.price));
  const span=usable.length>1?Math.round((Date.parse(usable.at(-1)!.date)-Date.parse(usable[0].date))/day):0;
  const comparable=!!last&&!line.ended&&['shop','promo','wholesale'].includes(last.source);
  const coverage=usable.length>=8&&span>=28&&age<=14&&comparable;
  const band=coverage&&!currentFlag?percentile(usable.map(p=>p.price),.25):undefined;
  const target=band===undefined?undefined:Math.floor(band*100)/100;
  const flat=target!==undefined&&stats.median===stats.q1;
  const prices=line.sellers||[];
  const independent=prices.length>=2&&Math.max(...prices)<=Math.min(...prices)*1.1;
  const strong=coverage&&independent&&age===0&&last?.source==='shop'&&!currentFlag&&!!line.sku;
  const thin=last?.source==='promo'&&last.n<3;
  const grade=!last?'暂无报价':!comparable||!coverage||currentFlag||thin?'证据有限':strong?'同日多店吻合':'有历史支持';
  const reason=!last?'没有可核对的历史记录。':line.ended?'老型号可能缺货，残余库存价不能代表正常行情。':
    last.source==='official'?'只有一次标价，不能判断是不是低点。':
    last.source==='reference'?'月度参考记录缺少店铺和实际成交信息。':
    age>14?'最新记录已超过 14 天，需重新查价。':
    currentFlag?'末次价格偏离近期分布，需核实错标、库存和优惠条件。':
    !coverage?'近 90 天同口径样本不足，暂不推算理想价。':
    thin?'末周仅有 '+last.n+' 天指数记录，先核实当前促销条件和报价。':
    last.source==='promo'?'这是促销样本的周中位价，不能保证个别店铺能买到。':
    last.source==='wholesale'?'仅用于观察渠道趋势，不能直接作为零售下单价。':
    strong?'同款至少两家当前报价相差不超过 10%，仍需核对结算页。':'已有同款记录，仍缺足够的同日多店验证。';
  return {points,last,flat,grade,reason,currentFlag,thin,target,age,usable:usable.length,excluded:recent.length-usable.length,span,stats};
}
export function defaultMarket(raw:string):Line|undefined{
  const text=pcText(raw);
  const info=profile(raw);
  if(info.retailKey&&!info.general)return timeline.get('retail-'+info.retailKey);
  if(/ddr[345]/.test(text)){
    const {generation,freq,size,kit,unsupported}=info.ramSpec;
    if(unsupported||generation==='3'||!kit&&size&&/套条|套装|双通道/.test(text))return;
    const key=info.keys.find(k=>channel[k].label.includes('DDR'));
    const unit=key&&timeline.get('weekly-'+key);
    if(/单条|单根/.test(text)||(!kit&&size))return unit||undefined;
    const d4=generation==='4';
    if(freq&&(d4?freq!=='3200':freq!=='6000'))return;
    if(kit&&size!==16)return size===32&&!d4?timeline.get('retail-ddr5x32'):timeline.get('month-DDR'+generation+' '+size+'G×2');
    return timeline.get(d4?'retail-ddr4':'retail-ddr5');
  }
  if(/固态|硬盘|ssd|nvme/.test(text)&&!/机械|sata|pcie[35]/.test(text)){
    if(/(?:^|[^0-9])2tb?/.test(text))return timeline.get('retail-ssd2t');
    if(/(?:^|[^0-9])4tb?/.test(text))return timeline.get('retail-ssd4t');
  }
  if(info.unknown.length>0&&!info.names.length)return;
  if(info.keys.length&&!info.general)return timeline.get('weekly-'+info.keys[0]);
  if(info.general&&info.names[0]==='DDR4 16G×2')return defaultLine;
  if(info.names.length)return timeline.get('month-'+info.names[0]);
  if(info.keys.length)return timeline.get('weekly-'+info.keys[0]);
  if(info.general)return defaultLine;
  return;
}
export function personalLine(selected:Item,offers:Offer[],date:string):Line{
  const exact=offers.filter(o=>o.sku?o.sku===selected.sku:!bySKU.has(selected.sku)&&o.category===selected.category&&o.name===selected.name);
  const valid=exact.filter(o=>o.shipping!==null&&!o.condition&&o.stock==='in'&&o.observed<=date);
  const days=new Map<string,Map<string,number>>();
  for(const o of valid){
    const stores=days.get(o.observed)||new Map<string,number>();
    const store=o.seller.normalize('NFKC').replace(/\s+/g,'').toLowerCase();
    stores.set(store,Math.min(stores.get(store)??Infinity,total(o)/100));
    days.set(o.observed,stores);
  }
  const points:Point[]=Array.from(days,([date,value])=>({date,price:Math.min(...value.values()),n:value.size,source:'shop'}));
  const current=new Map<string,number>();
  for(const o of valid){
    if(unavailable(o,exact,date)||o.observed!==date)continue;
    const key=o.seller.normalize('NFKC').replace(/\s+/g,'').toLowerCase();
    current.set(key,Math.min(current.get(key)??Infinity,total(o)/100));
  }
  const known=bySKU.get(selected.sku);
  if(!points.length&&known?.reference)points.push({date:reviewed,price:known.reference/100,n:1,source:'official'});
  return {key:selected.sku,name:selected.name,title:selected.name,group:'offer',unit:'元',points,
    sellers:Array.from(current.values()),sku:known?.sku,merchantCount:current.size,source:known?.source};
}

// Walk forward in calendar order. No future observation participates in signal calculation.
// Windows use non-overlapping 28-day follow-ups. Each needs at least three observations,
// including one in the fourth week. A reused series is not an independent market sample.
export function walkForward(line:Line,asOf:string){
  const rows=selectPoints(line.points,windowStart(asOf,5),asOf);
  const trials:{date:string;at:number;band:number;low:boolean;later:number;cheaper:boolean}[]=[];
  if(line.ended)return trials;
  let lastEnd=0;
  for(let i=8;i<rows.length;i++){
    const curr=rows[i],start=Date.parse(curr.date),end=start+28*day;
    if(start<=lastEnd||end>Date.parse(asOf)||!['promo','shop','wholesale'].includes(curr.source))continue;
    const a=assess({...line,points:rows.slice(0,i+1),sellers:[]},curr.date);
    if(a.target===undefined||a.thin)continue;
    const next=rows.slice(i+1).filter(p=>p.source===curr.source&&p.date>curr.date&&Date.parse(p.date)<=end);
    if(next.length<3||Date.parse(next.at(-1)!.date)-start<22*day)continue;
    const later=Math.min(...next.map(p=>p.price));
    trials.push({date:curr.date,at:curr.price,band:a.target,low:curr.price<=a.target,later,cheaper:later*100<=curr.price*95});
    lastEnd=end;
  }
  return trials;
}
export function changes(points:Point[]){
  const last=points.at(-1);
  if(!last)return;
  const same=points.filter(p=>p.source===last.source);
  if(same.length<2)return;
  const min=same.reduce((a,b)=>a.price<=b.price?a:b);
  const max=same.reduce((a,b)=>a.price>=b.price?a:b);
  const ratio=last.price/same[0].price;
  return {from:same[0],to:last,min,max,ratio,count:same.length};
}
