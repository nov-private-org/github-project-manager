export type Plan = {
  id: number
  name: string
  kind: '就业' | '创业'
  fixed: number
  variable: number
  delay: number
  increase: number
  bonus: number
  probability: number
  payout: number
  cost: number
  initial: number
  hours: number
  review: number
  target: number
}
export type Conditions = {
  cash: number
  living: number
  floor: number
  cut: number
  inflation: number
}
export type Book = Conditions & { plans: Plan[], sample: boolean }
export const empty: Book = {cash:0,living:0,floor:0,cut:50,inflation:10,plans:[],sample:false}
export const blank: Plan = {id:1,name:'',kind:'就业',fixed:0,variable:0,delay:0,increase:0,bonus:0,probability:100,payout:12,cost:0,initial:0,hours:40,review:6,target:0}
export const example: Book = {...empty,cash:180000,living:9500,floor:60000,sample:true,plans:[
  {...blank,name:'大厂产品岗',fixed:24000,bonus:60000,probability:70,hours:52,cost:1500},
  {...blank,id:2,name:'远程团队',fixed:20500,bonus:30000,probability:90,hours:40,cost:300},
  {...blank,id:3,name:'独立工作室',kind:'创业',variable:6000,delay:2,increase:2200,cost:4500,initial:30000,hours:58,review:8,target:15000}
]}
export const bounds: Record<Exclude<keyof Plan,'id'|'name'|'kind'>|keyof Conditions, [number,number]> = {
  fixed:[0,1e8],variable:[0,1e8],delay:[0,12],increase:[0,1e8],bonus:[0,1e8],probability:[0,100],payout:[1,12],
  cost:[0,1e8],initial:[0,1e9],hours:[1,168],review:[1,12],target:[0,1e8],
  cash:[0,1e9],living:[0,1e8],floor:[0,1e9],cut:[0,100],inflation:[0,100]
}
export function parseBook(raw:string): Book {
  const b=JSON.parse(raw)
  const valid=(value: Record<string,unknown>, template:object)=>Object.keys(template).every(k=>{
    if(!Object.hasOwn(bounds,k))return true
    const [min,max]=bounds[k as keyof typeof bounds], n=value[k]
    return typeof n==='number' && Number.isInteger(n) && n>=min && n<=max
  })
  if(!b || !valid(b,empty) || typeof b.sample!=='boolean' || !Array.isArray(b.plans) || b.plans.length>6 ||
    b.plans.some((p:Plan)=>!p || !valid(p,blank) || !Number.isSafeInteger(p.id) || p.id<1 || p.id>1e10 ||
    !['就业','创业'].includes(p.kind) || typeof p.name!=='string' || !p.name.trim() || p.name.length>24) ||
    new Set(b.plans.map((p:Plan)=>p.id)).size!==b.plans.length)throw Error('账本格式异常')
  return b
}
export function forecast(b:Conditions,p:Plan,stress:boolean){
  const cost=Math.round(p.cost*(stress?100+b.inflation:100)/100)
  const living=Math.round(b.living*(stress?100+b.inflation:100)/100)
  const start=b.cash-p.initial
  let balance=start
  const rows=Array.from({length:12},(_,i)=>{
    const month=i+1
    const variable=i<p.delay?0:Math.round((p.variable+p.increase*(i-p.delay))*(stress?100-b.cut:100)/100)
    const bonus=!stress && month===p.payout?Math.round(p.bonus*p.probability/100):0
    const income=p.fixed+variable
    const net=income+bonus-cost-living
    balance+=net
    return {month,variable,bonus,income,net,balance}
  })
  const balances=[start,...rows.map(r=>r.balance)]
  const net=balance-b.cash
  const triggers=[]
  const low=balances.findIndex(v=>v<=b.floor)
  if(low>=0)triggers.push({month:low,reason:'余额触及安全线'})
  if(rows[p.review-1].income<p.target)triggers.push({month:p.review,reason:'收入未达标'})
  triggers.sort((a,b)=>a.month-b.month)
  const minimumWithoutBonus=Math.min(start,...rows.map(r=>r.balance-(r.month>=p.payout?rows[p.payout-1].bonus:0)))
  return {p,minimumWithoutBonus,cost,living,rows,balances,net,minimum:Math.min(...balances),balance,triggers,
    deficit:balances.findIndex(v=>v<0),hours:p.hours*52,
    bonus:rows.reduce((n,r)=>n+r.bonus,0),
    hourly:Math.round((net+living*12)/(p.hours*52)),
    breakEven:Math.max(0,cost+living-p.fixed),
    sustainable:rows.find(r=>r.income>=cost+living)?.month,
    annualGap:Math.max(0,Math.ceil(-net/12))}
}
export type Result=ReturnType<typeof forecast>
export const duration=(deficit:number)=>deficit<0?'至少 12 个月':deficit===0?'期初有缺口':(deficit-1)+' 个完整月'
export const when=(m:number)=>m===0?'期初':m<0?'全年无缺口':`第 ${m} 月`
export function csv(b:Book){
  const data:(string|number)[][]=[
    ['可用储蓄','月生活费','安全线','压力浮动降幅%','压力月支出涨幅%'],
    [b.cash,b.living,b.floor,b.cut,b.inflation],[],
    ['方案','类别','固定月收入','浮动起点','空窗月数','月增额','奖金','兑现率%','兑现月','月成本','启动费','周小时','复核月','收入门槛'],
    ...b.plans.map(p=>[p.name,p.kind,p.fixed,p.variable,p.delay,p.increase,p.bonus,p.probability,p.payout,p.cost,p.initial,p.hours,p.review,p.target]),[],
    ['情景','方案','首年净结余','距最高结余','时薪','最低余额','退出条件触发','月保本所需浮动','首年保本月均需补','现金续航','未获奖金时最低余额'],
  ]
  const ledger:(string|number)[][]=[[],['情景','方案','月','固定','浮动','奖金期望','生活费','方案成本','启动费','净变化','余额']]
  for(const stress of [false,true]){
    const label=stress?'压力':'常规'
    const results=b.plans.map(p=>forecast(b,p,stress))
    const best=Math.max(...results.map(r=>r.net))
    for(const r of results){
      const {p}=r
      data.push([label,p.name,r.net,best-r.net,r.hourly,r.minimum,r.triggers.map(t=>when(t.month)+t.reason).join('、')||'无',r.breakEven,r.annualGap,duration(r.deficit),r.minimumWithoutBonus])
      ledger.push([label,p.name,0,0,0,0,0,0,p.initial,-p.initial,r.balances[0]])
      for(const m of r.rows)ledger.push([label,p.name,m.month,p.fixed,m.variable,m.bonus,r.living,r.cost,0,m.net,m.balance])
    }
  }
  return '\uFEFF'+data.concat(ledger).map(row=>row.map(v=>typeof v==='number'?v:'"'+(/^[\s]*[=+@\-＝＋＠－]/u.test(v)?"'":"")+v.replaceAll('"','""')+'"').join(',')).join('\r\n')
}
