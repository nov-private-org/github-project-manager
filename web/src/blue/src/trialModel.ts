export const origins=['朋友本人','熟人转介','自主获客','自然咨询'] as const;
export const states=['仅沟通','已报价','已交付','未成交','退款关闭'] as const;
export type Trial={
 id:string; account:string; region:string; date:string; source:typeof origins[number]; stage:typeof states[number];
 decision:boolean; quote:number; received:number; refund:number; spend:number; external:number;
 minutes:number; unpaid:number; timeRate:number; peerRate:number; verified:boolean;
};
const numeric=['quote','received','refund','spend','external','minutes','unpaid','timeRate','peerRate'] as const;
export const cash=(a:number)=>Math.round(a*100);
export function validateTrial(t:Trial,codes:string[]){
 if(!t || typeof t!=='object'||Array.isArray(t))return '需要一条完整的试单记录。';
 if(typeof t.id!=='string'||!/^[a-z0-9-]{8,40}$/i.test(t.id))return '记录编号不合法。';
 if(typeof t.account!=='string'||!/^B[0-9]{4,6}$/.test(t.account))return '客户代号采用 B 和 4 至 6 位数字，例如 B0021。';
 if(!codes.includes(t.region)||!origins.includes(t.source)||!states.includes(t.stage))return '请检查地区、来源和阶段。';
 if(typeof t.date!=='string'||!/^20\d\d-\d\d-\d\d$/.test(t.date)||!Number.isFinite(Date.parse(t.date))||new Date(t.date).toISOString().slice(0,10)!==t.date)return '请核对日期。';
 if(typeof t.decision!=='boolean'||typeof t.verified!=='boolean')return '确认状态缺失。';
 if(numeric.some(k=>!Number.isFinite(t[k])||t[k]<0||t[k]>10000000||Math.abs(t[k]*100-cash(t[k]))>1e-5))return '金额需在 0 到 1,000 万元之间，最多保留两位小数。';
 if(!Number.isInteger(t.minutes)||!Number.isInteger(t.unpaid)||t.minutes>144000||t.unpaid>144000)return '工时请填整数分钟，每项最多 2,400 小时。';
 if(t.refund>t.received||t.received>t.quote)return '退款不能多于收款，收款不能多于报价。追加服务请另记一单。';
 if(t.received&&!t.verified)return '请先自行核对实收和退款，未回款的订单只填报价。';
 if(t.stage==='仅沟通'&&(t.quote||t.received))return '已有报价，请修改阶段。';
 if(t.stage==='已报价'&&!t.quote)return '请填写报价。';
 if(t.stage==='未成交'&&t.received)return '已收过款，请记录实际状态或全额退款关闭。';
 if(t.stage==='退款关闭'&&(!t.refund||t.received!==t.refund))return '仅全额退款可记为退款关闭。';
 return '';
}
export function totals(t:Trial){
 const income=cash(t.received)-cash(t.refund);
 const net=income-cash(t.spend)-cash(t.external);
 const labor=Math.round((t.minutes*cash(t.timeRate)+t.unpaid*cash(t.peerRate))/60);
 const settled=t.stage==='已交付'&&income>0&&t.verified;
 return {income,net,labor,after:net-labor,settled};
}
export function overview(records:Trial[]){
 const counts=new Map<string,number>();
 let quoted=0,paid=0,independent=0,finished=0,budget=0,net=0,after=0,minutes=0,income=0,extra=0;
 const channels=origins.map(source=>({source,contacts:0,quotes:0,paid:0,after:0}));
 for(const t of records){
  const v=totals(t);
  const channel=channels.find(c=>c.source===t.source)!;
  channel.contacts++;channel.after+=v.after;net+=v.net;after+=v.after;minutes+=t.minutes;
  income+=v.income;extra+=t.unpaid;
  if(t.decision)budget++;
  if(t.quote){quoted++;channel.quotes++}
  if(v.income>0)paid++;
  if(v.settled){
   finished++;channel.paid++;
   if(t.source==='自主获客'||t.source==='自然咨询')independent++;
   const key=t.region+'-'+t.account;
   counts.set(key,(counts.get(key)||0)+1);
  }
 }
 const repeat=[...counts.values()].filter(n=>n>=2).length;
 return {total:records.length,quoted,paid,finished,independent,budget,income,net,after,minutes,extra,repeat,buyers:counts.size,
  channels,rate:quoted?finished/quoted:null};
}
export function serialize(records:Trial[]){
 return JSON.stringify({format:'blue-trials-v1',records},null,2);
}
export function restore(serialized:string,codes:string[]):Trial[]{
 if(serialized.length>6000000)throw Error('文件过大。');
 let data;
 try{data=JSON.parse(serialized)}catch{throw Error('需要 JSON 备份文件。')}
 if(data?.format!=='blue-trials-v1'||!Array.isArray(data.records)||data.records.length>5000)throw Error('请使用试单记录导出的完整备份，最多 5000 条。');
 const ids=new Set<string>();
 return data.records.map((t:Trial,i:number)=>{
  const error=validateTrial(t,codes);
  if(error)throw Error('第 '+(i+1)+' 条，'+error);
  if(ids.has(t.id))throw Error('备份中有重复记录编号。');
  ids.add(t.id);
  const keys=['id','region','account','date','source','stage','decision','verified',...numeric];
  if(Object.keys(t).some(k=>!keys.includes(k)))throw Error('备份含有不应保存的字段。');
  return t;
 });
}
export function trialCSV(records:Trial[]){
 const rows=[['记录','地区','日期','客户代号','来源','阶段','见到预算人','报价元','收款元','退款元','推广及杂费元','第三方实付元','本人分钟','未付协作分钟','本人时薪','协作时薪','手动核款','现金结余元','计入工时后元','已交付有回款'],...records.map(t=>{
  const v=totals(t);
  return [t.id,t.region,t.date,t.account,t.source,t.stage,t.decision?'是':'否',t.quote,t.received,t.refund,t.spend,t.external,t.minutes,t.unpaid,t.timeRate,t.peerRate,t.verified?'是':'否',(v.net/100).toFixed(2),(v.after/100).toFixed(2),v.settled?'是':'否'];
 })];
 return '\uFEFF'+rows.map(row=>row.map(v=>'"'+String(v).replaceAll('"','""')+'"').join(',')).join('\r\n');
}
