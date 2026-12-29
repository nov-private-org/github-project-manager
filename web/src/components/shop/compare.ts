import {robustStats} from './robust.ts';
import {bySKU,catalog,reviewed,type Item} from './catalog.ts';
import {normalizeDemand,type RequestSpec} from './demand.ts';
import type {Offer} from './ledger.mjs';
export const today=()=>new Date(Date.now()+8*3600000).toISOString().slice(0,10);
export const yuan=(fen:number)=>'¥'+(fen/100).toFixed(2).replace(/\.00$/,'').replace(/(\.\d)0$/,'$1');
export const total=(o:Offer)=>o.price-o.discount+(o.shipping??0);
export const displayName=(o:Offer)=>bySKU.get(o.sku)?.name??o.name;
export function cents(raw:string,blank:number|null=null){
  const text=raw.trim().normalize('NFKC').replace(/^[¥￥]/,'').replace(/元$/,'');
  if(!text)return blank;
  if(!/^\d{1,7}(?:\.\d{1,2})?$/.test(text))throw Error('金额请用数字，最多两位小数。');
  return Math.round(Number(text)*100);
}
function sameProduct(a:Offer,b:Offer) {
  return a.sku?b.sku===a.sku:!b.sku&&a.name===b.name&&a.category===b.category;
}
export const storeKey=(value:string)=>value.normalize('NFKC').replace(/\s+/g,'').toLowerCase();
function sameListing(a:Offer,b:Offer){
  return sameProduct(a,b)&&storeKey(a.seller)===storeKey(b.seller)&&a.condition===b.condition;
}
export function unavailable(o:Offer,all:Offer[],date=today()){
  if(o.sku&&!bySKU.has(o.sku))return '未识别的型号';
  if(all.some(x=>sameListing(x,o)&&x.observed>o.observed&&x.observed<=date))return '已被新报价替代';
  if(o.observed>date)return '尚未开始';
  if(o.until&&o.until<date)return '已过期';
  if(o.stock==='out')return '已缺货';
  if(o.stock!=='in')return '库存待核实';
  if(o.shipping===null)return '运费待核实';
  if(o.condition)return '使用条件待确认';
  if(!o.until&&o.observed!==date)return '报价需更新';
  return '';
}
export function historyFor(o:Offer,all:Offer[]){
  const cutoff=Date.parse(o.observed)-89*864e5;
  const rows=all.filter(x=>sameListing(x,o)&&Date.parse(x.observed)>=cutoff&&x.observed<o.observed&&x.shipping!==null&&x.stock==='in');
  const days=new Map<string,number>();
  for(const x of rows)days.set(x.observed,Math.min(days.get(x.observed)??Infinity,total(x)));
  const values=[...days.values()].sort((a,b)=>a-b);
  if(o.shipping===null||!values.length)return;
  const stats=robustStats(values),base=stats.median;
  return {outlier:stats.outlier(total(o)),count:days.size,from:[...days.keys()].sort()[0],median:base,ratio:total(o)/base,delta:total(o)-base};
}
function fit(p:Item,r:RequestSpec){
  if(r.brand&&r.brand!==p.brand)return '品牌不符';
  if(r.avoid.includes(p.brand))return '排除了该品牌';
  if(r.sku&&r.sku!==p.sku)return '非指定型号';
  if(r.category==='硬盘盒'){
    if(r.drive==='sata25'&&p.drive!=='sata25')return 'M.2 盒装不下 2.5 英寸硬盘';
    if(r.drive!=='sata25'&&p.drive==='sata25')return '2.5 英寸和 M.2 不能混装';
    if(r.drive==='both'&&p.drive!=='both')return '不能同时兼容两种 M.2 协议';
    if(r.drive==='nvme'&&p.drive==='sata')return '不支持 NVMe';
    if(r.drive==='sata'&&p.drive==='nvme')return '不支持 M.2 SATA';
    if(r.single&&p.drive==='both')return '已指定单协议';
    if(r.length&&p.lengths&&!p.lengths.includes(r.length))return '硬盘长度不匹配';
    if(!r.length&&p.lengths?.length===1&&p.lengths[0]===2230)return '仅能装 2230 短盘';
    if(r.size&&p.maxTB&&p.maxTB<r.size)return '容量超出支持上限';
    if(r.magnetic&&!p.magnetic)return '未注明磁吸';
    if(r.toolFree&&!p.toolFree)return '未确认免工具安装';
    if(r.cable&&p.cable===false)return '直插款，不含线';
    if(r.metal&&!p.metal)return '未确认铝合金外壳';
    if(r.speed&&p.speed&&p.speed<r.speed)return '接口速率不达标';
    if(r.speed&&r.exactSpeed&&r.speed!==p.speed)return '非指定带宽';
    if(r.skipUSB4&&(p.speed||0)>=40)return '不需要 USB4';
  }
  if(r.category==='充电器'){
    if(!p.watts||p.watts<(r.watts??0))return '额定功率不足';
    if(r.ports&&(p.ports||1)<r.ports)return '未确认足够的输出口';
    if(r.gan&&!p.gan)return '未确认氮化镓';
    if(r.cable&&!p.cable)return '未确认含线';
  }
  return '';
}
export function uncertain(p:Item,r:RequestSpec){
  const issues:string[]=[];
  if(r.cable&&!p.cable)issues.push('是否含 Type-C 线');
  if(r.length&&!p.lengths)issues.push('能否装 '+r.length);
  if(r.size&&!p.maxTB)issues.push('容量上限');
  if(r.speed&&!p.speed)issues.push('接口带宽');
  if(!r.length&&p.lengths?.length===1)issues.push('仅支持 '+p.lengths[0]);
  return issues;
}
function preference(p:Item,r:RequestSpec){
  if(p.watts)return p.watts;
  return (r.drive==='sata'?0:p.drive==='both'?4:0)+
    ((p.speed||0)>(r.speed||10)?8:0)+(p.magnetic&&!r.magnetic?5:0)+(p.cable?0:1);
}
export type Row={item:Item;offer?:Offer;hold:string;checks:string[];cost?:number;indicative?:number};
function customProduct(o:Offer):Item {
  return {sku:'custom-'+o.id,name:o.name,brand:'',category:o.category,source:'',detail:'商家提供的型号及规格，购买前请核对。'};
}
export function compare(r:RequestSpec,all:Offer[],date=today()){
  const rows:Row[]=[],rejected=new Map<string,string[]>();
  const skip=(name:string,why:string)=>rejected.set(why,[...rejected.get(why)||[],name]);
  const off=(p:Item,o:Offer)=>{
    const checks=uncertain(p,r),hold=unavailable(o,all,date)|| (checks.length?'规格待确认':'');
    const paid=total(o);
    if(r.price!==undefined&&paid>r.price){skip(p.name+' · '+o.seller,'超出预算');return;}
    rows.push({item:p,offer:o,hold,checks,cost:hold?undefined:paid});
  };
  if(!r.uncertain&&!r.unmatched.length){
    for(const p of catalog.filter(p=>p.category===r.category)){
      const reason=fit(p,r);
      if(reason){skip(p.name,reason);continue;}
      const offers=all.filter(o=>o.sku===p.sku);
      for(const o of offers)off(p,o);
      if(!offers.length||!rows.some(x=>x.item===p&&x.cost!==undefined)){
        if(p.reference!==undefined&&r.price!==undefined&&p.reference>r.price){
          skip(p.name,'公开标价超出预算');continue;
        }
        const checks=uncertain(p,r);
        rows.push({item:p,checks,hold:p.reference?'商城标价 · 运费和库存待确认':'缺当前报价',indicative:p.reference});
      }
    }
    if(r.category&&!['硬盘盒','充电器'].includes(r.category)){
      const t=normalizeDemand(r.raw);
      const candidates=all.filter(o=>!o.sku&&o.category===r.category);
      const named=candidates.filter(o=>t.includes(normalizeDemand(o.name)));
      const terms=t.match(/\d+(?:\.\d+)?(?:gb|tb|kg|ml|mah|mm|cm|公斤|寸|克|瓦|斤|片|升|w|g|l)(?![a-z])/g)||[];
      for(const o of named.length?named:candidates){
        if(terms.some(term=>!normalizeDemand(o.name).includes(term))){skip(o.name,'规格不符');continue;}
        off(customProduct(o),o);
      }
    }
  }
  const rank=(q:Row)=>q.cost!==undefined?0:q.checks.length?4:q.indicative!==undefined?1:q.offer?3:2;
  rows.sort((a,b)=>rank(a)-rank(b)||(a.cost??a.indicative??0)-(b.cost??b.indicative??0)||preference(a.item,r)-preference(b.item,r));
  const ready=rows.filter(x=>x.cost!==undefined),best=ready[0];
  const priced=rows.find(x=>x.indicative!==undefined&&!x.checks.length);
  const candidate=rows.find(x=>!x.checks.length&&!x.offer);
  const prior=best?.offer&&historyFor(best.offer,all);
  const exact=best?.offer;
  const days=new Map<string,number>();
  if(exact)for(const q of all){
    if(!sameProduct(q,exact)||q.condition||q.stock!=='in'||q.shipping===null||
       q.observed>=exact.observed||Date.parse(exact.observed)-Date.parse(q.observed)>89*864e5)continue;
    days.set(q.observed,Math.min(days.get(q.observed)??Infinity,total(q)));
  }
  const suspicious=!!exact&&(!!prior?.outlier||robustStats([...days.values()]).outlier(total(exact)));
  const hold=suspicious||!!prior&&prior.count>=3&&prior.ratio>=1.2;
  const old=Math.abs(Date.parse(date)-Date.parse(reviewed))>30*864e5;
  const different=ready.filter(x=>storeKey(x.offer!.seller)!==storeKey(best!.offer!.seller));
  const alt=different.find(x=>best?.offer&&x.offer&&sameProduct(x.offer,best.offer))||different[0];
  const generic=!!r.category&&!['硬盘盒','充电器'].includes(r.category);
  const varied=generic&&new Set(ready.map(x=>x.item.name)).size>1;
  let summary='';
  if(r.unmatched.length)summary='先别下单，现有资料不足以核实'+r.unmatched.join('、')+'。';
  else if(!r.category)summary='还没有匹配的商品。把商家的同款报价加进来，就能比较到手价和历史价格。';
  else if(!rows.length)summary='先别买，当前资料里没有满足全部条件的选项。';
  else if(best&&varied)summary='不同型号的报价已分开列出。请指定同一款或相同规格，再判断哪家更值。';
  else if(suspicious)summary='先核实报价。'+exact!.seller+' 的 '+yuan(best!.cost!)+' 明显偏离近期同款价格，请检查错标、缺货和优惠条件。';
  else if(hold)summary='建议先等。最低可用报价仍比这家店同款的历史中位价高 '+Math.round((prior!.ratio-1)*100)+'%。';
  else if(best)summary=(ready.length===1?'目前只有一条可用报价，':'符合要求的报价中，')+best.offer!.seller+' 的 '+best.item.name+' 到手 '+yuan(best.cost!)+'。';
  else if(priced&&!old)summary='先看 '+priced.item.name+'，公开标价 '+yuan(priced.indicative!)+'。下单前要核对库存和运费。';
  else if(!candidate)summary='暂缓下单，先确认未核实的规格、库存或费用。';
  else if(r.drive==='nvme'&&r.speed===10&&!r.sku&&candidate.item.drive==='nvme')summary='优先看 10Gbps 的 M.2 NVMe 款。只做备份，不必为双协议或 USB4 多花钱。';
  else if(r.drive==='both')summary='选 M.2 NVMe + SATA 双协议款，两种盘可以轮换用。';
  else if(r.drive==='sata25')summary='选 2.5 英寸 SATA 硬盘盒，先核对厚度，别买 M.2 盒。';
  else if(r.drive==='sata')summary='要明确支持 M.2 SATA 的型号。单协议 NVMe 盒不能用。';
  else if(old&&priced)summary='公开标价距今超过 30 天，请更新报价后再决定。';
  else summary='可以先看 '+candidate.item.name+'，有完整报价后再比较到手价。';
  return {rows,rejected,ready,best,priced,summary,prior,hold,suspicious,alt:varied||hold?undefined:alt,generic,varied,old};
}
