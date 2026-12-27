export type Pool = { name:string; unit:string; total:number; balance:number; reserve:number; calls:number; cost:number; verified:boolean; observed?:number }
export type Entry = { id:string; pool:string; round:number; cost:number; seconds:number; gain?:number }
export type Plan = { title:string; batch:number; seconds:number; limit:number; minGain:number; patience:number; pools:Pool[]; logs:Entry[] }

function check(ok:unknown, msg:string): asserts ok {
  if (!ok) throw new Error(msg)
}
function label(v:string, field:string){
  check(typeof v==='string' && !!v && v===v.trim() && v.length<=80 && !/[\x00-\x1f]/.test(v),field+' 需为 1–80 字符，首尾不能留空')
}
function count(v:number, field:string, min=1, max=100000){
  check(Number.isSafeInteger(v) && v>=min && v<=max,field+' 需为 '+min+'–'+max+' 的整数')
}
function amount(v:number, field:string, min=0){
  const n=Math.round(v*10000)
  check(typeof v==='number' && Number.isSafeInteger(n) && n/10000===v && v>=min && v<=1e10,field+' 需在 '+min+' 至 100 亿之间，最多四位小数')
  return n
}
function keys(v:unknown, names:string){
  check(v && typeof v==='object' && !Array.isArray(v) && Object.keys(v).every(k=>names.split(' ').includes(k)), '请检查 JSON 对象和字段名，勿包含无关信息')
}
export function normalize(data:unknown):Plan {
  keys(data,'title batch seconds limit minGain patience pools logs')
  const p=data as Plan
  label(p.title,'任务名')
  count(p.batch,'每轮批量',1,10000)
  count(p.seconds,'单次秒数')
  count(p.limit,'迭代上限')
  count(p.minGain,'最低提升',0,100)
  count(p.patience,'连续轮数')
  check(Array.isArray(p.pools) && p.pools.length<=50,'额度池需为数组，最多 50 个')
  const names=new Set<string>()
  let calls=0
  for(const a of p.pools){
    keys(a,'name unit total balance reserve calls cost verified observed')
    label(a.name,'额度池名称')
    check(!names.has(a.name),'额度池重名，共享额度请合并')
    names.add(a.name)
    label(a.unit,'计费单位')
    amount(a.total,'本期额度',0.0001)
    amount(a.balance,'起始余额')
    if(a.observed!==undefined)amount(a.observed,'实查余额')
    check(a.balance<=a.total,'起始余额不能高于本期额度')
    count(a.reserve,'保留比例',0,100)
    count(a.calls,'每项请求数',1,1000)
    calls+=a.calls
    amount(a.cost,'单次扣量')
    check(typeof a.verified==='boolean','缺少对账状态')
  }
  check(calls*p.batch<=100000,'每轮总请求不能超过 10 万')
  check(Array.isArray(p.logs) && p.logs.length<=50000,'日志需为数组，最多 5 万条')
  const seen=new Map<string,Entry>()
  for(const e of p.logs){
    keys(e,'id pool round cost seconds gain')
    label(e.id,'请求 ID')
    check(names.has(e.pool),'日志的额度池不存在，请核对名称')
    count(e.round,'轮次')
    amount(e.cost,'实际扣量')
    count(e.seconds,'实际秒数',0)
    if(e.gain!==undefined) count(e.gain,'本轮提升',-100,100)
    const prev=seen.get(e.id)
    check(!prev || (['pool','round','cost','seconds','gain'] as const).every(k=>prev[k]===e[k]),'同一请求 ID 的记录冲突，请核对 '+e.id)
    seen.set(e.id,e)
  }
  return {...p,logs:[...seen.values()]}
}

export function evaluate(data:unknown){
  const p=normalize(data)
  const reasons:string[]=[]
  const scores=new Map<number,number>()
  const rounds=new Map<number,{round:number;requests:number;seconds:number;costs:Map<string,number>}>()
  let completed=0,elapsed=0
  for(const e of p.logs){
    completed=Math.max(e.round,completed)
    const summary=rounds.get(e.round)??{round:e.round,requests:0,seconds:0,costs:new Map<string,number>()}
    summary.requests++
    summary.seconds+=e.seconds
    summary.costs.set(e.pool,(summary.costs.get(e.pool)??0)+amount(e.cost,'扣量'))
    rounds.set(e.round,summary)
    elapsed+=e.seconds
    if(e.gain!==undefined){
      check(!scores.has(e.round)||scores.get(e.round)===e.gain,'同一轮的提升分数不一致')
      scores.set(e.round,e.gain)
    }
  }
  if(rounds.size!==completed) reasons.push('轮次不连续，请补齐日志')
  if(scores.size!==rounds.size) reasons.push('有轮次缺少提升分数，请补录')
  let low=0
  for(let i=completed;i>0 && (scores.get(i)??Infinity)<p.minGain;i--) low++
  const stalled=low>=p.patience && scores.size===completed
  if(low>=p.patience) reasons.push('连续 '+low+' 轮提升低于 '+p.minGain+' 分')
  const remaining=Math.max(0,p.limit-completed)
  if(!remaining) reasons.push('已达到迭代上限')
  if(!p.pools.length) reasons.push('请先添加额度池')
  let allowed=remaining,requests=0
  const pools=p.pools.map(a=>{
    const logs=p.logs.filter(e=>e.pool===a.name)
    const spent=logs.reduce((sum,e)=>sum+amount(e.cost,'扣量'),0)
    const balance=amount(a.balance,'余额')-spent
    const total=amount(a.total,'总额')
    // Split before multiplying to avoid exceeding the safe integer range.
    const floor=Math.floor(total/100)*a.reserve+Math.ceil(total%100*a.reserve/100)
    const margin=balance-floor
    const n=p.batch*a.calls
    requests+=n
    const per=amount(a.cost,'单次')*n
    check([spent,balance,margin,per].every(Number.isSafeInteger),'计费精度不足，请改用更大单位')
    const capacity=per?Math.max(0,Math.floor(margin/per)):0
    allowed=Math.min(allowed,capacity)
    if(a.observed!==undefined && amount(a.observed,'实查余额')!==balance)reasons.push(a.name+' 实查余额与日志不符，请重新对账')
    if(!a.verified) reasons.push(a.name+' 尚未确认免费及对账')
    if(!per) reasons.push(a.name+' 单次扣量为零，无法推算')
    else if(!capacity) reasons.push(a.name+' 可用余量不足一轮')
    return {...a,spent:spent/10000,current:balance/10000,floor:floor/10000,margin:margin/10000,per:per/10000,capacity}
  })
  const seconds=requests*p.seconds
  const units=new Map(p.pools.map(a=>[a.name,a.unit]))
  const history=[...rounds.values()].sort((a,b)=>b.round-a.round).map(row=>({
    ...row,gain:scores.get(row.round)??null,
    costs:[...row.costs].map(([name,v])=>({name,cost:v/10000,unit:units.get(name)}))
  }))
  const quotaStop=pools.some(a=>a.verified && a.per>0 && !a.capacity && (a.observed===undefined||a.observed===a.current))
  return {history,decision:reasons.length?'STOP':'ALLOW',reasons,allowed:reasons.length?0:allowed,completed,remaining,low,requests,seconds,elapsed,
    projectedSavedSeconds:stalled||quotaStop?remaining*seconds:0,duplicates:(data as Plan).logs.length-p.logs.length,pools}
}
