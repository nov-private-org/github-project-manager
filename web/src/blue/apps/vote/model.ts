export type Answer = {
  poll:string; id:string; at:string; rank:number[]; price:number; intent:number; note:string
}
export type Receipt = Answer & {signature:string}
export type RecordItem = {
  id:string; at:string; kind:'改品'|'购买'|'商单'; item:number; ref:string; amount:number; note:string
}
export type Poll = {id:string; title:string; options:string[]; demo?:boolean; closed?:boolean; answers:Receipt[]; records:RecordItem[]}
export const intents=['暂不购买','考虑购买','愿意购买']
export const uid=()=>crypto.randomUUID()
export const now=()=>new Date().toISOString()
export function summary(p:Poll){
  const count=p.answers.length
  const rows=p.options.map((name,item)=>{
    const first=p.answers.filter(a=>a.rank[0]===item)
    const scores=p.answers.reduce((s,a)=>s+p.options.length-a.rank.indexOf(item),0)
    const prices=first.map(a=>a.price).sort((a,b)=>a-b)
    const mid=Math.floor(first.length/2)
    const median=first.length?(prices[mid]+prices[Math.floor((first.length-1)/2)])/2:null
    return {name,item,scores,first:first.length,median,willing:first.filter(a=>a.intent===2).length,
      paid:p.records.filter(r=>r.item===item&&r.kind==='购买').length}
  }).sort((a,b)=>b.scores-a.scores)
  const total=(kind:RecordItem['kind'])=>p.records.filter(r=>r.kind===kind).reduce((s,r)=>s+Math.round(r.amount*100),0)/100
  return {rows,count,willing:p.answers.filter(a=>a.intent===2).length,buys:p.records.filter(r=>r.kind==='购买').length,sales:total('购买'),deals:total('商单')}
}
export function money(n:number){
  return Number.isFinite(n)&&n>=0&&n<=99999999&&Math.abs(n*100-Math.round(n*100))<0.00001
}
export async function sign(a:Answer){
  const data=JSON.stringify([a.poll,a.id,a.at,a.rank,a.price,a.intent,a.note])
  const bytes=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(data))
  return Array.from(new Uint8Array(bytes),b=>b.toString(16).padStart(2,'0')).join('')
}
export async function verify(raw:unknown,p:Poll):Promise<Receipt>{
  if(!raw||typeof raw!=='object')throw Error('格式错误')
  const {poll,id,at,rank,price,intent,note,signature}=raw as Receipt
  if(poll!==p.id)throw Error('投票不匹配')
  if(typeof id!=='string'||!/^([a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12})$/.test(id)||
    typeof at!=='string'||!Number.isFinite(Date.parse(at))||new Date(at).toISOString()!==at||
    !Array.isArray(rank)||rank.length!==p.options.length||!p.options.every((_,i)=>rank.includes(i))||
    !money(price)||![0,1,2].includes(intent)||typeof note!=='string'||note.length>500)throw Error('字段无效')
  const a={poll,id,at,rank,price,intent,note}
  if(await sign(a)!==signature)throw Error('校验失败')
  return {...a,signature}
}
export function download(name:string,body:string,type:string){
  const link=document.createElement('a')
  link.href=URL.createObjectURL(new Blob([body],{type}))
  link.download=name
  link.click()
  setTimeout(()=>URL.revokeObjectURL(link.href),30000)
}
export function csv(p:Poll){
  const rows=[
    ['投票','类型','时间','编号','关联反馈','产品','完整排序','首选预算（元）','首选意向','成交额（元）','原文','校验摘要'],
    ...p.answers.map(a=>[p.title,'反馈',a.at,a.id,'',p.options[a.rank[0]],a.rank.map(i=>p.options[i]).join(' > '),a.price,intents[a.intent],'',a.note,a.signature]),
    ...p.records.map(r=>[p.title,r.kind,r.at,r.id,r.ref,p.options[r.item],'','','',r.kind==='改品'?'':r.amount,r.note,''])
  ]
  return '\uFEFF'+rows.map(row=>row.map(v=>'"'+(/^[\s\u0000-\u001f]*[=+@-]/.test(String(v))?"'":'')+String(v).replaceAll('"','""')+'"').join(',')).join('\r\n')
}
export function sample():Poll {
 const p:Poll={id:uid(),demo:true,title:'通勤包第二版，先做哪一款？',options:['轻量托特包','防水双肩包','多隔层斜挎包','迷你手提包'],answers:[],records:[]}
 const notes=['希望肩带再宽一点，背电脑的时候不勒肩。','雨天骑车多，拉链最好也能防水。','侧边加个水杯袋就更好了。','地铁上拿交通卡不方便，希望背面加个小袋。','想要深灰色，日常通勤更耐脏。','能放进 14 英寸电脑就会买。','内衬用浅色，找东西方便。','希望有可拆卸的长肩带。']
 const time=(i:number)=>new Date(Date.now()-i*3600000).toISOString()
 const order=['0123','1032','0213','2103','1203','0132','2013','3021','0123','1023','0213','0123','1203','2031','0132','0123','1032','0231']
 p.answers=order.map((s,i)=>({id:uid(),poll:p.id,at:time(i*3+1),rank:Array.from(s,Number),note:notes[i]||'',price:[169,239,159,129,229,189,149,99,179][i%9],intent:[2,2,1,1,2,2,0,1][i%8],signature:'示例'}))
 p.records=([['购买',5,169,'首批预售'],['购买',8,169,'预售补单'],['购买',12,219,'现货成交'],['改品',5,0,'扩大电脑夹层，适配 14 英寸电脑。']] as const).map(([kind,i,amount,note],j)=>({kind,id:uid(),amount,ref:p.answers[i].id,item:p.answers[i].rank[0],at:time(j+1),note}))
 return p
}
