import {analyze,dateOK,groups,table,type Plan} from './model.ts'

export const fields='场次,订单号,线索ID,收款日,实收,累计退款,已核实'
export const demoLedger=fields+`
首场,A01,DY-1001,2026-12-08,680,80,是
首场,A02,DY-1002,2026-12-08,300,300,是
返场,B01,DY-1060,2026-12-20,630,0,是
返场,B02,DY-1131,2026-12-20,1680,180,是
返场,B03,DY-1132,2026-12-20,990,90,是
返场,B04,DY-1210,2026-12-20,500,0,是
返场,B05,,2026-12-20,100,0,是
返场,B06,DY-1133,2026-12-20,800,0,否`

function cents(value:string){
  if(!/^\d{1,9}(\.\d{1,2})?$/.test(value))return -1
  return Math.round(Number(value)*100)
}
export function orders(raw:string){
  const seen=new Set<string>()
  return table(raw,fields).map((cells,i)=>{
    const [session,order,id,date,gross,returned,verified]=cells
    const error=(why:string)=>Error('第 '+(i+2)+' 行 · '+why)
    const token=/^[\p{L}\p{N}_][\p{L}\p{N}_.-]{0,63}$/u
    if(cells.length!==7||!token.test(session)||!token.test(order)||(id&&!token.test(id)))throw error('请使用七列，场次与订单号必填，编号限文字、数字、下划线、点和短横线')
    if(seen.has(order))throw error('订单号重复，请按订单合并累计退款')
    seen.add(order)
    if(!dateOK(date))throw error('收款日无效')
    const paid=cents(gross),refund=cents(returned)
    if(paid<=0||refund<0||refund>paid)throw error('实收须大于零，累计退款须在零与实收之间，最多两位小数')
    if(!['是','否'].includes(verified))throw error('已核实请填是或否')
    return {session,order,id,date,paid,refund,confirmed:verified==='是'}
  })
}
export const yuan=(n:number)=>(n/100).toFixed(2)
export function reconcile(plan:Plan,analysis:ReturnType<typeof analyze>,raw:string){
  const byId=new Map(analysis.leads.filter(x=>x.valid).map(x=>[x.id,x]))
  const totals=()=>({count:0,paid:0,refund:0,net:0})
  const channels=['投后','投前'].flatMap(period=>groups.map(g=>({label:period+' · '+g,...totals()})))
  const unmatched={label:'未匹配',...totals()}
  const sessions=new Map<string,ReturnType<typeof totals>>()
  const total=totals()
  let pending=0
  const lines=orders(raw).map(o=>{
    const lead=byId.get(o.id)
    if(!o.confirmed){pending++;return {...o,label:'待核实'}}
    const bucket=!lead||lead.date>o.date?unmatched:channels[(lead.after?0:3)+groups.indexOf(lead.group)]
    const session=sessions.get(o.session)??totals()
    sessions.set(o.session,session)
    for(const target of [total,session,bucket]){
      target.count++;target.paid+=o.paid;target.refund+=o.refund;target.net+=o.paid-o.refund
    }
    return {...o,label:bucket===unmatched?(lead?'收款早于咨询':'无有效匹配'):bucket.label}
  })
  const cost=cents(plan.cost)
  const ratio=cost>0&&channels[1].count?(channels[1].net/cost).toFixed(2)+'×':'—'
  return {lines,pending,total,ratio,buckets:[...channels,unmatched],sessions:Array.from(sessions,([label,t])=>({label,...t}))}
}
export type Cash=ReturnType<typeof reconcile>
export function cashRows(c:Cash){
  return [
    [],['回款核对（元）','投后付费净回款比',c.ratio,'按首次有效咨询归组，非增量或利润'],
    ['待核实订单（不计金额）',c.pending],
    ['咨询来源','核实订单','实收','累计退款','净回款'],
    ...[...c.buckets,{label:'全部已核实',...c.total}].map(b=>[b.label,b.count,yuan(b.paid),yuan(b.refund),yuan(b.net)]),
    ['场次（独立汇总）','核实订单','实收','累计退款','净回款'],
    ...c.sessions.map(b=>[b.label,b.count,yuan(b.paid),yuan(b.refund),yuan(b.net)])
  ]
}
