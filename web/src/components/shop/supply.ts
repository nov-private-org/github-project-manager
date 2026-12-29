import {cents,storeKey,today,yuan} from './compare.ts';
import type {SupplyRow,SupplySet} from './public-supply.mjs';
import type {RequestSpec} from './demand.ts';
import {routes} from './marketplaces.ts';

export const stamp=(ms:number)=>new Date(ms+8*3600000).toISOString().slice(0,16).replace('T',' ');
export const tp='1049223692543',m6='1006267139023',jeyi='999778032291';
export function relevant(r:RequestSpec){
  return r.category==='硬盘盒'&&r.drive==='nvme'&&r.speed===10&&!r.brand&&!r.sku&&!r.uncertain&&
    !r.magnetic&&!r.metal&&!r.toolFree&&!r.unmatched.length&&!r.length&&!r.size&&!r.avoid.length;
}
export function supplyUrl({id,source}:Pick<SupplyRow,'id'|'source'>){
  if(source==='ali'&&/^\d{8,16}$/.test(id))return 'https://m.1688.com/offer/'+id+'.html';
  if(source==='ehsy'&&['HKX459','GWA063'].includes(id))return 'https://www.ehsy.com/product-'+id;
  return '';
}
const unknown={stock:'unknown' as const,shipping:null};
// Dated product observations, independent of network status. Never infer current
// inventory or substitute these numbers into missing fields on a fresh card.
const earlier:SupplyRow[]=[
  {...unknown,id:tp,source:'ali',kind:'from',title:'TP10 透明',seller:'深圳市神秘星实业有限公司',unit:'个',
    amount:1315,upper:4400,option:'tp10',observed:Date.parse('2026-12-29T08:26:29Z')},
  {...unknown,id:m6,source:'ali',kind:'from',title:'M6',seller:'深圳市昇诚电子科技有限公司',unit:'套',
    amount:1890,upper:4250,option:'m6',observed:Date.parse('2026-12-29T08:26:29Z')},
  {...unknown,id:jeyi,source:'ali',kind:'from',title:'佳翼极船 583',seller:'深圳市麻叶科技有限公司',unit:'PCS',
    amount:4600,upper:4870,option:'jeyi',observed:Date.parse('2026-12-29T08:37:11Z')},
  {...unknown,id:'HKX459',source:'ehsy',kind:'unit',title:'麦沃 K1689P',seller:'西域商城',unit:'台',
    amount:9900,days:5,noReturn:true,observed:Date.parse('2026-12-29T08:24:09Z')},
  {...unknown,id:'GWA063',source:'ehsy',kind:'unit',title:'绿联 CM400 10902',seller:'西域商城',unit:'个',
    amount:10900,days:5,noReturn:true,observed:Date.parse('2026-12-29T08:23:15Z')}
];
// Field notes are dated separately from the listing price. They are only
// used for explaining uncertainty, never for declaring a product compatible.
const notes:Record<string,[string,number]>={
  '673217925260':['速度栏只有「5」，先排除，等商家明确 10Gbps。',2580],
  '820920952966':['雷克沙 E300 标题写 10Gbps，清单只列硬盘盒和包装，未确认含线。',5500],
  '798459524754':['ITGZ ITH10-U001 标明 NVMe 10Gbps 配双线，需再核对线头。',5500],
  '796723286630':['ITGZ ITH10-U012 是双协议款，需再核对双线接口。',6500],
  '892976484022':['麦沃 K1742P 只有一个 NVMe 10Gbps 选项，清单列数据线，线头未写明。',8590]
};
export type Lead=SupplyRow&{past:boolean;name:string;optionAt?:number};
export function leads(data:SupplySet|undefined,scope:string,single=false,now=Date.now()){
  const rows:Lead[]=[];
  const seen=new Set(data?.conflicts||[]);
  function add(row:SupplyRow,historical=false){
    if(seen.has(row.id)||!supplyUrl(row)||!Number.isSafeInteger(row.observed)||row.observed<=0||row.observed>now+60000||
      !['display','from','unit'].includes(row.kind)||typeof row.title!=='string'||typeof row.seller!=='string'||
      row.amount!==null&&(!Number.isSafeInteger(row.amount)||row.amount<=0||row.amount>9999999))return;
    if(scope!=='all'&&row.source!==scope)return;
    const old=earlier.find(x=>x.id===row.id);
    if(single&&!(old?.option||/单协议/.test(row.title)&&!/双协议/.test(row.title)))return;
    const name=old?.option?old.title:row.title;
    const past=historical||now-row.observed>=600000;
    const upper=row.kind==='from'&&row.amount&&row.upper&&Number.isSafeInteger(row.upper)&&row.upper>row.amount&&row.upper<=9999999?row.upper:undefined;
    rows.push({...row,past,name,upper,optionAt:row.option?row.observed:old?.option?old.observed:undefined});
    seen.add(row.id);
  }
  for(const row of data?.rows||[])add(row);
  for(const row of earlier)add(row,true);
  return rows;
}
export type PriceBand={id:string;name:string;url:string;low:number;high:number;past:boolean;at:number};
export function priceBands(rows:Lead[]):PriceBand[]{
  const bands:PriceBand[]=[];
  for(const row of rows){
    if(!row.optionAt)continue;
    // A listing alone cannot refresh a dated interval. Show the original
    // observation separately only when the new headline amount still agrees.
    const previous=row.kind==='display'?earlier.find(v=>v.id===row.id&&v.amount===row.amount):undefined;
    const sample=previous||row;
    if(!sample.amount||!sample.upper||sample.kind!=='from'||sample.upper<=sample.amount)continue;
    bands.push({id:row.id,name:row.name,url:supplyUrl(row),low:sample.amount,high:sample.upper,
      past:row.past||!!previous,at:sample.observed});
  }
  return bands.sort((a,b)=>a.low-b.low);
}
export function referencePrice(raw:string){
  try{
    const value=cents(raw);
    return value&&value<=9999999?value:undefined;
  }catch{return undefined}
}
export function priceRoom({low,high}:PriceBand,reference:number){
  if(low>reference)return '起价已高 '+yuan(low-reference);
  if(high===reference)return '按最高标价，需免运费才不超';
  if(high<reference)return '按最高标价，还可付 '+yuan(reference-high)+' 运费';
  return '参考价在区间内，需核对所选档位';
}
export function findings(single:boolean){
  return Object.entries(notes).filter(([id])=>!single||['798459524754','892976484022'].includes(id)).map(([id,[text,price]])=>({
    id,text,price,url:supplyUrl({id,source:'ali'})
  })).sort((a,b)=>a.price-b.price);
}
export function optionText(row:Lead){
  if(row.id===jeyi)return '两档都写明 NVMe 10G，单线配 C-C，双线配 A-C 和 C-C。';
  if(row.id===tp)return '选「NVME协议 · TP10透明 + TypeC线 · 10G」，避开 TN10 5G。';
  if(row.id===m6)return '选「NVME（C-C线）」。速度只写了 10，先确认是 10Gbps。';
  if(row.source==='ehsy')return '包装清单含 Type-C 数据线。';
  return '核对 10Gbps、配线和尺寸。';
}
export function question(row:Lead){
  const option=row.id===jeyi?'佳翼极船 583 单线 C-C 款':row.id===tp?'TP10 透明 NVMe 单协议 + Type-C 线':row.id===m6?'M6 NVMe（C-C 线）':row.name;
  return '你好，请问「'+option+'」买 1 件是全新完整硬盘盒、支持 M.2 NVMe 10Gbps 并含相应速度的 Type-C 数据线吗？支持哪些硬盘尺寸？单件选这档多少钱，另收多少运费，有现货吗？';
}
export const locations=[...routes.map(r=>r.name),'西域','其他'];
export type Receipt={key:string;source:string;name:string;cost:number;date:string;link?:string};
export function receipt(source:string,name:string,amount:string,checked:boolean,lead?:Lead):Receipt{
  const label=name.normalize('NFKC').replace(/[\p{Cc}\p{Cf}]/gu,'').trim();
  if(!locations.includes(source)||!label||label.length>64||/https?:|二手|拆机|翻新|仅壳|定金|订金|预售|补差价|运费待定/i.test(label))
    throw Error('填写全新套餐简称，二手或定金不能参加比较。');
  const cost=cents(amount);
  if(!cost||cost>9999999)throw Error('请输入 0.01 到 99999.99 元之间的一件实付。');
  if(!checked)throw Error('请先确认规格、库存和含运费的券后实付。');
  const link=lead?supplyUrl(lead):undefined;
  if(lead&&(!link||source!==(lead.source==='ali'?'1688':'西域')))throw Error('来源与所选商品不符。');
  return {key:link||source+'|'+storeKey(label),source,name:label,cost,date:today(),link};
}
export function orderReceipts(rows:Receipt[],day=today()){
  const current=new Map<string,Receipt>();
  for(const row of rows)if(row.date===day&&Number.isSafeInteger(row.cost)&&row.cost>0)current.set(row.key,row);
  const sorted=Array.from(current.values()).sort((a,b)=>a.cost-b.cost);
  return {sorted,best:sorted.length>1?sorted[0]:undefined,gap:sorted.length>1?sorted[1].cost-sorted[0].cost:null,
    sources:new Set(sorted.map(x=>x.source)).size};
}
