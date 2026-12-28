'use strict';
// One comparable segment per run. Numbers are per unit, with mandatory charges included.
const {normalizedUrl}=require('./case-radar');
const target=100;
const required=x=>typeof x==='string'&&x.trim()&&x.length<=500&&!/[\r\n]/.test(x);
const number=x=>Number.isFinite(x)&&x>=0&&x<=Number.MAX_SAFE_INTEGER;
function check(ok,message){
  if(!ok)throw Object.assign(Error(message),{status:400});
}
function date(s){
  return typeof s==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(s)&&Number.isFinite(Date.parse(s))&&
    new Date(s).toISOString().slice(0,10)===s;
}
function stats(rows,key='amount'){
  const a=rows.filter(r=>number(r[key])).sort((x,y)=>x[key]-y[key]);
  if(!a.length)return {n:0};
  const at=p=>a[Math.ceil(a.length*p)-1][key];
  const low=a[0];
  return {n:a.length,min:low[key],p10:at(.1),median:(at(.5)+a[Math.floor(a.length/2)][key])/2,
    p90:at(.9),low_evidence:{url:low.url,locator:low.locator,date:low.date,conditions:low.conditions}};
}
function summarize(body,now=Date.now()){
  const {scope,rows}=body||{};
  check(scope&&['segment','region','unit'].every(k=>required(scope[k]))&&typeof scope.currency==='string'&&/^[A-Z]{3}$/.test(scope.currency),
    '请明确同一场景与规格、地区、计价单位及三位币种代码');
  const today=new Date(now+28800000).toISOString().slice(0,10);
  check(date(scope.from)&&date(scope.to)&&scope.from<=scope.to&&scope.to<=today,'观察期需有效且不晚于今天');
  check(Array.isArray(rows)&&rows.length<=2000,'rows 必须是最多 2000 条的样本数组');
  const groups=new Map(),excluded=[];
  const kinds=['quote','deal','promo','cost','pain','control'];
  for(const [i,r] of rows.entries()){
    const skip=reason=>excluded.push({row:i+1,reason});
    if(!r||!kinds.includes(r.kind)||!['key','locator','conditions'].every(k=>required(r[k]))){skip('缺类型、去重键、定位或适用条件');continue;}
    if(!date(r.date)||r.date<scope.from||r.date>scope.to){skip('超出观察期或日期无效');continue;}
    if(['segment','region','unit','currency'].some(k=>r[k]!==scope[k])){skip('规格、区域、单位或币种不同');continue;}
    let url;
    try{url=normalizedUrl(r.url);}catch{skip('缺可追溯公开链接');continue;}
    const demand=['pain','control'].includes(r.kind);
    if((!demand||r.amount!=null)&&!number(r.amount)||r.minutes!=null&&!number(r.minutes)){skip('金额或耗时无效');continue;}
    if(demand&&(!required(r.trigger)||!required(r.alternative))){skip('缺触发场景或替代做法');continue;}
    if(!demand&&!required(r.seller)){skip('缺供给方代号');continue;}
    if(r.kind==='deal'&&!['order','receipt','contract_paid'].includes(r.proof)){skip('非成交凭证');continue;}
    if(r.kind==='cost'&&!['invoice','audited','itemized'].includes(r.proof)){skip('缺成本凭据');continue;}
    const key=r.key.trim().toLowerCase();
    // One regular quote per provider and scope. Keep distinct paid orders separately.
    const group=(demand?'demand':r.kind)+'/'+(r.kind==='quote'?r.seller.trim().toLowerCase():key);
    if(!groups.has(group))groups.set(group,[]);
    groups.get(group).push({...r,key,url,index:i+1});
  }
  const valid=[],seen=new Set();
  for(const rows of groups.values()){
    const signatures=new Set(rows.map(r=>JSON.stringify([r.kind,r.amount,r.minutes,r.seller])));
    for(const [i,r] of rows.entries()){
      const ref=JSON.stringify([['pain','control'].includes(r.kind)?'demand':r.kind,r.url,r.locator.trim()]);
      const reason=signatures.size>1?'同一对象数据冲突':i||seen.has(ref)?'重复样本':null;
      if(reason){excluded.push({row:r.index,reason});continue;}
      seen.add(ref);valid.push(r);
    }
  }
  const of=kind=>valid.filter(r=>r.kind===kind);
  const supply=valid.filter(r=>['quote','deal'].includes(r.kind));
  const pain=of('pain'),control=of('control');
  const coverage=n=>({n,target,remaining:Math.max(0,target-n)});
  const competitor=coverage(new Set(supply.map(r=>r.seller.trim().toLowerCase())).size);
  const demand=coverage(pain.length+control.length);
  const lowDeals=of('deal').sort((a,b)=>a.amount-b.amount);
  const first=lowDeals[0];
  const alternative=lowDeals.find(r=>r.seller.trim().toLowerCase()!==first.seller.trim().toLowerCase());
  const reference=alternative?[first,alternative].map(({amount,url,locator,conditions,date})=>({amount,url,locator,conditions,date})):[];
  const result={scope,reference,raw:rows.length,accepted:valid.length,excluded,competitor,demand,
    quote:stats(of('quote')),deal:stats(of('deal')),promo:stats(of('promo')),cost:stats(of('cost')),
    pain:{n:pain.length,cash:stats(pain),minutes:stats(pain,'minutes')},controls:control.length,
    sources:new Set(valid.map(r=>new URL(r.url).hostname)).size};
  const show=(name,v)=>v.n?name+' '+v.n+' 条，最低 '+v.min+'，P10 '+v.p10+'，中位 '+v.median+'，P90 '+v.p90:name+' 无金额记录';
  result.report=[
    [scope.segment,scope.region,scope.from+' 至 '+scope.to].join(' · '),
    '竞品独立供给方 '+competitor.n+'/100，痛点与对照 '+demand.n+'/100（痛点 '+pain.length+'，反例 '+control.length+'）。来源域名 '+result.sources+' 个，剔除 '+excluded.length+' 条。',
    scope.currency+' / '+scope.unit+'。'+[show('报价',result.quote),show('成交',result.deal),show('促销',result.promo),show('有据成本',result.cost)].join('。'),
    show('绕行现金支出',result.pain.cash)+'。'+(result.pain.minutes.n?'耗时中位 '+result.pain.minutes.median+' 分钟（'+result.pain.minutes.n+' 条）。':'未记录耗时。'),
    reference.length?'两家独立成交对照（非承诺底价）'+reference.map(r=>r.amount+'（'+r.conditions+'） '+r.url+' '+r.locator).join(' / '):'缺两家独立成交对照，暂不推算可谈价格。',
    '低价只描述样本，不能推定商家底线。成本凭据只覆盖所列项目。绕行支出不代表愿付价格。',
    competitor.remaining||demand.remaining?'优先换渠道补采，供给还差 '+competitor.remaining+'，需求还差 '+demand.remaining+'。':'数量已达目标，仍需检查渠道偏差和低价能否复现。',
  ].join('\n');
  return result;
}
module.exports={summarize};
if(require.main===module){
  try{
    const input=JSON.parse(require('node:fs').readFileSync(process.argv[2]||0,'utf8'));
    console.log(JSON.stringify(summarize(input),null,2));
  }catch(e){console.error(e.message);process.exitCode=1;}
}
