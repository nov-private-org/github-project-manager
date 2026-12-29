import {markets,productLink,type Candidate,type Market} from './search-results.mjs';
import type {RequestSpec} from './demand.ts';
import type {ExactRow} from './exact-feed.mjs';

export const itemWords='绿联 CM400 10902 NVMe 10Gbps 硬盘盒 单线';
export const exampleWords='买一个 M.2 NVMe 硬盘盒，10Gbps，带 Type-C 线';
export const exactWords='绿联 CM400 10902 硬盘盒，NVMe 10Gbps，带一根 Type-C 线';
export const currency=(v:number)=>'¥'+(v/100).toFixed(2);
export const extraStores={ehsy:'西域',rsn:'瑞思诺',sn:'苏宁',zb:'北京政邦'} as const;
export type Store=Market|keyof typeof extraStores;
export const stores:Store[]=['jd','tb','dy','pdd','ali','xy','zz','dw','ehsy','sn','rsn','zb'];
export function storeName(id:Store){return Object.hasOwn(extraStores,id)?extraStores[id as keyof typeof extraStores]:markets[id as Market].name}
const conflict=/双线|两根|2根|双协议|USB\+TYPE-?C|A-C\+C-C|A转C和C转C|非原装|无原装线|仅USB线|不带数据线|仅配USB线|25187|D601|CM578|15509|95846|90408|10903|35050|35051|70532|70533|NGFF|SATA|USB4|雷电款|(?:^|[^\d])(?:5|6|20|40|80)G(?:BPS|B\/S|高速|款|版|$)|不含线|无数据线|不带线|不配线|单卖线|仅售硬盘线|[不无](?:送|带|含|配)?(?:TYPE-?)?C(?:口)?(?:数据)?线|(?:另购|自带|需自备|不含)数据线|仅(?:线|配件)|收纳包|硬盘盒配件|保护套|盒[+配]硬盘|含固态|含硬盘(?!盒)|含SSD|带固态|附带硬盘|(?:送|含|自带)\d+(?:G|T)B?|10902\+/i;
function wrongSpec(raw:string){
  const t=raw.normalize('NFKC');
  const spaced=t.replace(/\s+/g,' ').toUpperCase();
  const length=spaced.match(/(\d+(?:\.\d+)?)\s*(厘米|公分|米|CM(?!\d)|M\b(?![.·]2))/);
  const badLength=length&&Number(length[1])!==(length[2]==='米'||length[2]==='M'?0.25:25);
  const otherSpeed=/(?:^|\D)(?:5|6|20|40|80)\s*G(?:BPS|B\/S|高速|款|版|\b)/.test(spaced);
  return !!badLength||otherSpeed||conflict.test(compact(t))||/CM400(?!NVME|M\.2)[A-Z0-9]|10902\d|\d10902/i.test(t.replace(/CM400[- ]*10902/gi,'10902'));
}
const nonNew=/二手|闲置|成新|拆封|开封|翻新|自用|旧款回收|瑕疵|已使用|使用过|展品|样机|拆机|非全新/;
function compact(raw:string){return raw.normalize('NFKC').replace(/\s/g,'').toUpperCase()}
export function exactRequest(r:RequestSpec){
  if(r.raw===exampleWords||r.raw===exactWords)return true;
  return r.sku==='cm400'&&!r.uncertain&&!r.unmatched.length&&!r.magnetic&&!r.usb4&&
    !r.avoid.includes('绿联')&&(!r.speed||r.speed===10)&&!r.length&&!r.size&&
    !wrongSpec(r.raw)&&!nonNew.test(r.raw)&&!/(?:[2-9]|[1-9]\d+|两|二|三|四|五|六|七|八|九|十)\s*[件个台套只]/.test(r.raw);
}
// These are possible shop links only. Never reuse the headline amount, even on
// a seemingly perfect title. It may be the cheapest option on a different SKU.
export function exactLinks(rows:Candidate[],id:Market){
  const urls=new Set<string>();
  for(const row of rows){
    if(row.id!==id||row.used||!row.title)continue;
    const spec=(row.title+' '+(row.option||'')).normalize('NFKC').toUpperCase();
    const link=productLink(row.url,id);
    if(link&&id==='tb'&&row.selectionHint==='10902'&&row.price===null){urls.add(link.url);continue}
    if(link&&/绿联|UGREEN/.test(spec)&&/(?:^|[^A-Z0-9])(?:CM400|10902)(?![A-Z0-9])/.test(spec)&&
        !wrongSpec(spec)&&!nonNew.test(spec))urls.add(link.url);
  }
  return [...urls].slice(0,3);
}
export function freshPublic(row:ExactRow,now:number){
  return Number.isSafeInteger(row.observed)&&row.observed<=now+60000&&now-row.observed<300000&&
    (row.expires===null||row.expires>now);
}

export type PayCheck={issue:string;total?:number;shipping?:number};
export type PayRow={store:Store;area:string;total:number;shipping?:number;observed:number};
export const ttl=20*60000;
export function areaLabel(raw:string){
  const s=compact(raw);
  return /^[\p{Script=Han}]{4,18}(?:区|县|市|旗|州|盟|镇)$/u.test(s)&&
    !/小区|街道|路口|楼|单元|街区|宿舍|地址|公司|园区内/.test(s)?s:'';
}
const patterns={
  pay:'(?:订单实付(?:款|金额)?|实付(?:款|金额)?|实际支付(?:金额)?|应付(?:款|金额|总额)?|合计(?:应付|支付|付款)|需付(?:款|金额)?|待支付(?:金额)?|还需支付|支付总额)',
  freight:'(?:快递运费|快递费|配送费|物流费|运费)(?!险)',
  goods:'(?:商品总额|商品合计|商品金额|商品小计|商品总价)',
  saved:'(?:已优惠|共优惠|优惠合计|优惠总额|优惠金额|合计优惠|店铺优惠|平台优惠|优惠券|立减|优惠)',
  extra:'(?:服务费|打包费|鉴别费|包装费|手续费|附加费|税费|运费险)'
};
function amounts(s:string,label:string,allowMinus=false){
  const re=new RegExp(label+'\\s*[:为]?\\s*'+(allowMinus?'[-−]?\\s*':'\\+?\\s*')+
    '(?:人民币|CNY|¥)?\\s*([0-9]{1,5}(?:\\.\\d{1,2})?)(?![0-9.,，万折%])\\s*元?(?!起|至|左右|\\s*[-~—–])','gi');
  return [...s.matchAll(re)].map(m=>Math.round(Number(m[1])*100));
}
function bad(issue:string):PayCheck{return {issue}}
// Mobile text selection / Live Text stays on the device. This is a consistency
// check, not proof of who produced the text. Require an explicit buyer review.
export function checkPay(raw:string,store:Store):PayCheck{
  const s=raw.normalize('NFKC').replace(/,(?!\d)/g,' ').replace(/\(含运费\)/g,' ').trim(),t=compact(s);
  if(!s)return bad('请粘贴一笔订单的应付和运费两行。');
  if(s.length>1600||/收货人|收货地址|配送至|寄送至|收货地区|订单号|订单编号|支付密码|验证码|电话|身份证|1[3-9]\d{9}|https?:|cookie|token/i.test(t))return bad('请去掉地址、订单号、电话、链接和账号信息。');
  if(stores.some(k=>k!==store&&t.includes(storeName(k)))||store!=='tb'&&/天猫/.test(t))return bad('平台与选择不符，分开核对每家。');
  if(wrongSpec(s)||nonNew.test(t.replace(/全新未拆封|全新未开封|未拆封|未开封|未使用过/g,''))||
    /山泽|佳翼|麦沃|奥睿科|ORICO|JEYI|闪迪|海康威视|黑色|粉色|银色|蓝色|白色|透明款|CM(?!400)\d{3}|(?:货号|型号|款号)[:#]?(?!(?:CM400|10902))\d+|(?:[1-9]\d{0,3})(?:GB|TB)(?!PS|\/S)/.test(t))
    return bad('与 10902 全新单线版不符，检查套餐、成色和配件。');
  if(/缺货|无货|库存不足|售罄|已售|下架|不可配送|不能配送|不支持配送|暂不发货|到货通知|配送范围外|限地区|预售|订金|定金|尾款|预付|分期|月供|首付|补差价|自提|换购|以旧换新|拼单中|待成团|成团后|预估|估算|未生效|包邮除外|运费险[:为]?(?:已)?包邮|发货后返|未选择地址|预计应付|参考应付|买[两二三四五六七八九十2-9](?:赠|送)|到付|新客|新人|会员专享|专享价|未领|待领取|首单专享|满足条件|返后|下单返|差价|估计|已省后|预计到手|预计实付|预计支付|返现|返利|领券后|凑单|需另付|另收|另计|运费待|运费到付|不含运费|不包邮|免邮除外|退款|已取消|失效|已过期|银行卡优惠|红包待领|跨店满减|礼品卡|储值卡|余额抵扣|[$€£]|美[元金]|台币|港币|日元|HKD|USD|NTD/.test(t))
    return bad('这笔有未满足的条件、额外费用或不是可配送的现货。');
  if(/(?:^|[^\d.])(?:[2-9]|[1-9]\d+|[两二三四五六七八九十])\s*(?:件|个|台|只|份|套|单|家店)|(?:数量\s*[:]?|[×*X]|起订量\s*[:]?|起批量\s*[:]?|起购\s*[:]?|限购至少)\s*(?:[2-9]|[1-9]\d+)|共0件/.test(s.toUpperCase()))
    return bad('只收同款、单独购买一只的结算金额。');
  if(/\d+(?:\.\d+)?元?(?:起|至|到(?=¥?\d)|~|—|–|-(?=¥?\d))|起售价|最低价|低至|[?*]元|约[¥\d]/.test(t))
    return bad('请用已选套餐的确认订单页，不能使用起价或估价。');
  const pay=amounts(s,patterns.pay),freight=amounts(s,patterns.freight);
  const free=/免运费|免邮(?:费)?|包邮|运费[:为]?(?:免费|免)/.test(t);
  if(pay.length!==1||!pay[0]||[...s.matchAll(new RegExp(patterns.pay,'g'))].length!==1)
    return bad('需要唯一的“实付款”或“应付金额”，商品标价和券后价不能代替。');
  if(freight.length>1||!freight.length&&!free||free&&freight[0]>0||/满\d+(?:\.\d+)?元?(?:包邮|免邮|免运费)|运费[+另]?待定|不免邮|不包运费|邮费另付|仅限自提|不免运费|运费未/.test(t))
    return bad('需要明确的运费金额或已包邮，不能把运费险当成运费。');
  const shipping=freight[0]??0,goods=amounts(s,patterns.goods),saved=amounts(s,patterns.saved,true),extra=amounts(s,patterns.extra);
  if(goods.length>1||shipping>pay[0]||goods.length&&
    goods[0]+shipping+extra.reduce((a,b)=>a+b,0)-saved.reduce((a,b)=>a+b,0)!==pay[0])
    return bad('商品、运费、其他费用与优惠未对平，请核对订单明细。');
  return {issue:'',total:pay[0],shipping};
}
// Latest observation per platform, valid only in one session and one destination.
export function comparePay(rows:PayRow[],area:string,now:number){
  const distinct=new Map<Store,PayRow>();
  if(area&&area===areaLabel(area))for(const row of rows){
    if(row.area!==area||!stores.includes(row.store)||!Number.isSafeInteger(row.observed)||
      row.observed>now||now-row.observed>=ttl||!Number.isSafeInteger(row.total)||row.total<=0||row.total>9999999||
      row.shipping===undefined||!Number.isSafeInteger(row.shipping)||row.shipping<0||row.shipping>row.total)continue;
    const prior=distinct.get(row.store);
    if(!prior||prior.observed<=row.observed)distinct.set(row.store,row);
  }
  const active=[...distinct.values()].sort((a,b)=>a.total-b.total);
  const lowest=active.length>1?active.filter(row=>row.total===active[0].total):[];
  return {active,lowest};
}
