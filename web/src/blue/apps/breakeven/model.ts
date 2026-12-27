export const paths = ['工具订阅','工具买断','在线课程']
export const scenarios = ['保守','基准','乐观']
export const fields = {
  price:['单价','元',1e6], sales:['月新增付费','人',1e6],
  refund:['退款率','%',100], fee:['平台费率','%',100],
  cac:['每人获客费','元',1e6], churn:['月流失率','%',100],
  service:['每单履约费','元',1e6], minutes:['每单支持','分钟',1e4],
  setup:['前期投入','元',1e8], fixed:['每月固定费','元',1e8],
  build:['前期工时','小时',1e5], ops:['每月运营','小时',744],
} as const
export type Key = keyof typeof fields
export const keys = Object.keys(fields) as Key[]
export type Plan = Record<Key,number>
export const examples:Plan[] = [
  {price:49,sales:24,refund:3,fee:5,cac:65,churn:8,service:6,minutes:8,setup:6200,fixed:260,build:90,ops:12},
  {price:199,sales:17,refund:6,fee:5,cac:52,churn:0,service:12,minutes:24,setup:4500,fixed:180,build:65,ops:10},
  {price:399,sales:10,refund:12,fee:8,cac:95,churn:0,service:38,minutes:90,setup:2400,fixed:120,build:48,ops:16},
]
export function valid(k:Key,n:unknown):n is number {
  return typeof n === 'number' && n >= 0 && n <= fields[k][2] && (k==='sales'?Number.isInteger(n):Number(n.toFixed(2))===n)
}
export function isPlans(value:unknown):value is Plan[]{
  return Array.isArray(value) && value.length===3 && value.every(p=>p && keys.every(k=>valid(k,p[k])))
}
export function scenario(p:Plan,i:number):Plan{
  const d=i-1
  return {...p, sales:p.sales*(1+d*.2), cac:p.cac*(1-d*.2)}
}
function clean(x:number) {return Math.abs(x)<1e-8?0:x}
function ledger(p:Plan,subscription:boolean){
  let previous=0, cumulative=0
  return Array.from({length:12},(_,i)=>{
    const orders=p.sales+(subscription?previous*(1-p.churn/100):0)
    previous=orders*(1-p.refund/100)
    const gross=p.price*orders, refund=gross*p.refund/100, fee=gross*p.fee/100
    const acquisition=p.sales*p.cac, service=orders*p.service, fixed=p.fixed+(i===0?p.setup:0)
    const hours=p.ops+(i===0?p.build:0)+orders*p.minutes/60
    const profit=clean(gross-refund-fee-acquisition-service-fixed)
    cumulative=clean(cumulative+profit)
    return {month:i+1,orders,gross,refund,fee,acquisition,service,fixed,hours,profit,cumulative}
  })
}
export type Row = ReturnType<typeof ledger>[number]
export const columns:Record<keyof Row,string> = {month:'月份',orders:'计费单量',gross:'流水',refund:'退款',fee:'平台费',acquisition:'获客费',service:'履约费',fixed:'固定投入',hours:'工时',profit:'当月利润',cumulative:'累计利润'}
export function calculate(p:Plan,index:number){
  const rows=ledger(p,index===0)
  const sum=(k:keyof Row)=>rows.reduce((s,r)=>s+r[k],0)
  const profit=rows[11].cumulative, hours=sum('hours')
  const contribution=ledger({...p,sales:1,setup:0,fixed:0},index===0)[11].cumulative
  const costs=p.setup+p.fixed*12
  const threshold=costs===0?0:contribution<=0?null:Math.ceil(costs/contribution-1e-10)
  const payback=p.sales===0?undefined:rows.find(r=>r.cumulative>=0 && rows.slice(r.month).every(next=>next.cumulative>=0))?.month
  return {rows,sum,profit,hours,hourly:hours?profit/hours:null,threshold,payback,contribution}
}
export type Result=ReturnType<typeof calculate>
export function sensitivity(p:Plan,index:number){
  const base=calculate(p,index).profit
  return keys.filter(k=>index===0||k!=='churn').map(k=>{
    const unit=fields[k][1]==='%'
    const change=(d:number)=>calculate({...p,[k]:unit?Math.min(100,Math.max(0,p[k]+d)):p[k]*(1+.1*d)},index).profit-base
    return {k,unit,down:change(-1),up:change(1)}
  }).filter(v=>v.k!=='minutes' && v.k!=='build' && v.k!=='ops')
    .sort((a,b)=>Math.max(Math.abs(b.down),Math.abs(b.up))-Math.max(Math.abs(a.down),Math.abs(a.up)))
}
const round=(n:number)=>Number(n.toFixed(2))
export function csv(plans:Plan[]){
  const data:(string|number)[][]=[['首年模拟 · 人民币 · 不构成收益承诺'],['路径',...keys.map(k=>fields[k][0]+'('+fields[k][1]+')')]]
  plans.forEach((p,i)=>data.push([paths[i],...keys.map(k=>i!==0&&k==='churn'?'不适用':p[k])]))
  data.push([],['情景','路径','月新增','每人获客费','首年利润','总工时','实际时薪','每月保本新增','持续回本月'])
  const details:(string|number)[][]=[['情景','路径',...Object.values(columns)]]
  const changes:(string|number)[][]=[['情景','路径','单项变动','幅度','下调利润差','上调利润差']]
  scenarios.forEach((s,j)=>plans.forEach((plan,i)=>{
    const p=scenario(plan,j), r=calculate(p,i)
    data.push([s,paths[i],round(p.sales),round(p.cac),round(r.profit),round(r.hours),r.hourly===null?'无工时':round(r.hourly),r.threshold??'不可达',r.payback??'未回本'])
    r.rows.forEach(row=>details.push([s,paths[i],...Object.values(row).map(round)]))
    sensitivity(p,i).forEach(v=>changes.push([s,paths[i],fields[v.k][0],v.unit?'1个百分点':'10%',round(v.down),round(v.up)]))
  }))
  return '\uFEFF'+[...data,[],...details,[],...changes].map(row=>row.join(',')).join('\r\n')
}
