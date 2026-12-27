export const fields = {
  start: ['首月收入','元',1e9], cap: ['月收入上限','元',1e9],
  growth: ['月增长率','%',100], margin: ['毛利率','%',100],
  variable: ['变动销售费率','%',100], fixed: ['每月固定费用','元',1e9],
  cost: ['启动支出','元',1e9], cash: ['初始资金','元',1e9],
  rate: ['年折现率','%',100], share: ['最大渠道占比','%',100],
  loss: ['该渠道流失率','%',100], month: ['冲击起始月','月',36],
} as const
export type Key = keyof typeof fields
export const keys = Object.keys(fields) as Key[]
export type Project = Record<Key,number> & {name:string; note:string; sample:boolean}
export const blank:Project={name:'',note:'',sample:false,start:0,cap:0,growth:0,margin:0,variable:0,fixed:0,cost:0,cash:0,rate:15,share:0,loss:100,month:12}
export const samples:Project[]=[
  {...blank,name:'订阅工具',start:18000,cap:88000,growth:11,margin:82,variable:12,fixed:21000,cost:60000,cash:120000,share:65,loss:80},
  {...blank,name:'设计工作室',start:30000,cap:65000,growth:8,margin:68,variable:8,fixed:13500,cost:15000,cash:50000,share:30,loss:70},
  {...blank,name:'线上课程',start:12000,cap:72000,growth:7,margin:90,variable:25,fixed:11000,cost:32000,cash:75000,share:85,loss:95}
].map(p=>({...p,sample:true,note:'虚构演示。收入上限按团队满负荷交付估算，渠道份额和增长率均待验证。'}))

export function valid(p:Project){
  return p && typeof p.name==='string' && p.name.length<=48 && typeof p.note==='string' && p.note.length<=1600 &&
    typeof p.sample==='boolean' && keys.every(k=>Number.isFinite(p[k]) && p[k]>=0 && p[k]<=fields[k][2]) &&
    p.month>=1 && Number.isInteger(p.month) && p.start<=p.cap
}
export const fmt=(n:number)=>n.toLocaleString('zh-CN',{maximumFractionDigits:2})
export const compact=(n:number)=>Math.abs(n)>=10000?fmt(n/10000)+'万':fmt(n)
export function forecast(p:Project,stress=false){
  let revenue=p.start, balance=p.cash-p.cost, value=-p.cost
  const hit=stress?p.share*p.loss/1e4:0
  const rows=Array.from({length:36},(_,i)=>{
    const m=i+1
    if(i) revenue=Math.min(p.cap,revenue*(1+p.growth/100))
    const income=revenue*(m>=p.month?1-hit:1)
    const gross=income*p.margin/100
    const fees=income*p.variable/100+p.fixed
    const profit=gross-fees
    const pv=profit/Math.pow(1+p.rate/100,m/12)
    balance+=profit
    value+=pv
    return {m,income,gross,fees,profit,balance,pv}
  })
  const peak=p.cap*(1-hit)
  const unit=(p.margin-p.variable)/100
  const reached=rows.find(r=>r.income>=peak-1e-7 && (!stress||r.m>=p.month))
  const top=p.cap===0?'未设':!p.start||(!p.growth&&p.start<p.cap)?'无法到顶':
    reached?reached.m+' 月':'>36 月'
  const gap=Math.max(0,p.cost-p.cash,...rows.map(r=>-r.balance))
  return {rows,top,value,gap,peak,limit:peak*unit-p.fixed,ceiling:Math.max(0,peak*unit)-p.fixed,hit}
}
export type Result=ReturnType<typeof forecast>
export function sensitivity(p:Project){
  return (['growth','cap','margin','fixed','share','loss','rate'] as Key[]).map(k=>{
    const test=(d:number)=>{
      const x=Math.max(k==='cap'?p.start:0, Math.min(fields[k][2],p[k]*(1+d)))
      return {x,value:forecast({...p,[k]:x},true).value}
    }
    return {k,low:test(-.2),high:test(.2)}
  })
}

export function imported(text:string):Project{
  const read=(label:string)=>{
    const raw=text.split(label)[1]?.trim().match(/^([−-]?)¥([\d,.]+)/)
    return raw?Number(raw[2].replaceAll(',',''))*(raw[1]?-1:1):NaN
  }
  const sales=read('首年流水'),profit=read('税前利润')
  const monthly=Math.round(sales/12*100)/100
  const fixed=Math.round((sales-profit)/12*100)/100
  const ok=monthly>0&&monthly<=1e9&&fixed>=0&&fixed<=1e9
  return {...blank,name:'盈亏模拟',...(ok?{start:monthly,cap:monthly,margin:100,fixed}:{}),
    note:((ok?'首年流水均摊为首月和上限，全部成本暂列固定费用，毛利率暂填 100%。请拆分退款、成本并校准增长与渠道后再比较。':'无法可靠拆分，请手填。')+'\n'+text).slice(0,1600)}
}
export const nameOf=(p:Project)=>p.name.trim()||'未命名项目'
export function csv(projects:Project[]){
  const lines:string[]=[]
  const add=(...cells:(string|number)[])=>lines.push(cells.map(v=>{
    if(typeof v==='number')return v.toFixed(2)
    const safe=/^[\s\u0000-\u001f]*[=+@\-＝＋＠－]/.test(v)?"'"+v:v
    return '"'+safe.replaceAll('"','""')+'"'
  }).join(','))
  add('项目','样例','到顶时间','月收入上限','满产月利润','月利润上限','36月净现值','断崖净现值','断崖资金缺口',...keys.map(k=>fields[k][0]+'('+fields[k][1]+')'),'依据')
  projects.forEach(p=>{
    const a=forecast(p),b=forecast(p,true)
    add(nameOf(p),p.sample?'是':'否',a.top,p.cap,a.limit,a.ceiling,a.value,b.value,b.gap,...keys.map(k=>p[k]),p.note)
  })
  add('金额为元，启动支出在第0月扣除。税前经营利润作为月净流量，按年有效利率折现，不计终值。')
  add('项目','情景','月','收入','毛利','费用','税前经营利润','净现金流','期末余额','折现净流量')
  projects.forEach(p=>[false,true].forEach(stress=>{
    const title=stress?'断崖':'基准'
    add(nameOf(p),title,0,0,0,0,0,-p.cost,p.cash-p.cost,-p.cost)
    forecast(p,stress).rows.forEach(r=>add(nameOf(p),title,r.m,r.income,r.gross,r.fees,r.profit,r.profit,r.balance,r.pv))
  }))
  return '\ufeff'+lines.join('\r\n')
}
