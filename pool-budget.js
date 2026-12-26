'use strict';
const {sources}=require('./provider-probe');
const msModel='deepseek-ai/DeepSeek-V4.1-Flash-1017';
const wbModel='workbuddy-ai/deepseek-v4.1-flash';
const names={modelscope:'魔搭',workbuddy:'WorkBuddy'};
const check=(ok,msg)=>{if(!ok)throw Object.assign(Error(msg),{status:400});};
function channels(ctx){
  const w=ctx.writer(),m=ctx.providers().find(p=>p.id==='modelscope');
  const ms=m?.free===true&&m.enabled&&m.apiKey&&m.freeModels?.includes(msModel)&&
    m.models?.includes(msModel)&&m.baseUrl?.replace(/\/$/,'')===sources[0].base;
  const wb=w?.free===true&&w.freeModels?.includes(wbModel);
  return [
    {id:'dot',name:'贾维斯 Dot',note:'GitHub 待领取 · 需主控接入',enabled:true},
    {id:'modelscope',name:names.modelscope,note:ms?'每日登录奖励 · 逐笔对账':'免费开关或白名单未启用',enabled:!!ms},
    {id:'workbuddy',name:names.workbuddy,note:wb?'网关 · DeepSeek 免费倍率':'未授权免费模型',enabled:!!wb},
    {id:'qianfan',name:'百度千帆',note:'赠额及超额停用未核实',enabled:false}
  ];
}
function grant(balance,rows,now){
  const expiry=x=>Date.parse(String(x.expire_at).replace(' ','T')+'+08:00');
  const grants=rows.filter(x=>x.type==='EARN'&&x.category_key==='daily'&&expiry(x)>now+300000)
    .sort((a,b)=>expiry(a)-expiry(b));
  const g=grants[0];
  check(Number.isFinite(balance)&&balance>=0&&g&&g.total_amount>0&&/^\d{4}-\d\d-\d\d$/.test(g.gmt_created),'没有可核验的有效登录奖励');
  // The API groups records by date. Include even earlier spend on the grant day.
  const spent=rows.filter(x=>x.type==='SPEND_CONFIRM'&&x.gmt_created>=g.gmt_created)
    .reduce((sum,x)=>sum+Number(x.total_amount),0);
  check(Number.isFinite(spent)&&spent>=0,'魔粒流水缺失');
  return {window:g.expire_at,limit:g.total_amount,left:Math.max(0,Math.min(balance,g.total_amount-spent)),
    balance,spent,unit:'魔粒',estimate:true,at:now,expires:expiry(g)};
}
async function measure(ctx,route,owner){
  const now=Date.now();
  check(channels(ctx).find(c=>c.id===route)?.enabled,'未开启免费渠道');
  if(route==='modelscope'){
    const p=ctx.providers().find(x=>x.id===route);
    const get=async url=>{
      const r=await fetch(url,{redirect:'error',headers:{Authorization:'Bearer '+p.apiKey},signal:AbortSignal.timeout(9000)});
      const d=await r.json();
      check(r.ok&&d.success,'魔粒查询失败');
      return d.data;
    };
    const [b,t]=await Promise.all([get(sources[0].url),get('https://www.modelscope.cn/openapi/v1/magicubes/transactions?page=1&page_size=50')]);
    check(!b.is_disabled&&Array.isArray(t.records),'魔粒不可用');
    return grant(b.available_balance,t.records,now);
  }
  return workbuddyBalance(await ctx.quota(owner),now);
}
function workbuddyBalance(q,now=Date.now()){
  check(q?.ledger?.synced&&!q.ledger.partial&&q.tokens?.limit>0&&Number.isFinite(q.tokens.remaining)&&
    q.credits?.limit>0&&Number.isFinite(q.credits.remaining)&&q.asOf<=now&&q.asOf>now-300000,'WorkBuddy 共享账本未同步或过期');
  const expires=Date.parse(new Date(now+28800000).toISOString().slice(0,10)+'T00:00:00+08:00')+86400000;
  return {window:String(expires),limit:q.tokens.limit,left:q.tokens.remaining,unit:'tokens',at:now,
    balance:q.credits.remaining,credits:q.credits.limit,estimate:true,estimatedWindow:q.tokens.estimated===true,missing:q.ledger.missing,expires};
}
function gate(m,permit,now=Date.now()){
  if(!m||m.expires<=now||!(m.limit>0)||!Number.isFinite(m.left)||m.left<=0)return '不可用';
  const ratio=Math.min(m.left/m.limit,m.credits?m.balance/m.credits:1);
  const buffer=m.unit==='魔粒'?10:6000;
  if(m.left<buffer||ratio<=0)return '余量不足';
  if(permit===m.window)return '已放行';
  return ratio<=0.5||m.left-buffer<m.limit/2?'保留一半':'可用';
}
function accounted(route,a,b){
  if(route==='workbuddy')return a.balance===b.balance&&a.credits===b.credits;
  const delta=b.spent-a.spent;
  return a.window===b.window&&delta>0&&delta<=10&&a.balance-b.balance===delta;
}
module.exports={workbuddyBalance,measure,gate,channels,accounted,grant,msModel,wbModel,names};
