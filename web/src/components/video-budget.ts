type Balance={remaining:number;limit:number}
type Quota={credits?:Balance;tokens?:Balance}
type Usage={model:string;unit?:string;total?:number;delta?:number;credits?:number;before?:number;after?:number;
  tokenLimit?:number;creditLimit?:number;tokensLeft?:number;ok?:boolean}
const deepseek='workbuddy-ai/deepseek-v4.1-flash'
const valid=(v?:number|null):v is number=>v!=null&&Number.isFinite(v)&&v>=0

export function usageLabel(row:Usage){
  const cost=row.delta??row.credits
  if(valid(cost)&&cost>0){
    const unit=row.unit||'积分'
    const amount=cost.toLocaleString('zh-CN',{maximumFractionDigits:8})
    return unit==='元'?'¥'+amount:amount+' '+unit
  }
  if(valid(row.total))return row.total.toLocaleString('zh-CN')+' tokens'
  return cost===0&&row.ok===true?'未扣费':'用量未知'
}

export function percent(amount?:number,limit?:number){
  if(!valid(amount)||!valid(limit)||!limit)return
  const pct=amount/limit*100
  if(pct>0&&pct<0.00001)return '<0.00001%'
  if(pct>99.99999&&pct<100)return '>99.99999%'
  return Number(pct.toFixed(pct<1||pct>99?5:2))+'%'
}

export function remaining(left?:number|null,cost?:number){
  if(!valid(left)||!valid(cost)||!cost)return
  const n=left/cost
  return Math.floor(n+Number.EPSILON*n)
}

// A token window, a credit allowance and a wallet balance have different denominators.
export function budgets(rows:Usage[],quota?:Quota,wallet?:number|null){
  if(!rows.length||rows.some(r=>r.model!==rows[0].model))return []
  const first=rows[0],last=rows[rows.length-1]
  const result:{label:string;share?:string;times?:number;current:boolean}[]=[]
  function measure(label:string,costs:(number|undefined)[],limits:(number|undefined)[],current?:number|null,after?:number,estimate=true){
    if(!costs.every(valid))return
    const cost=costs.reduce((a,b)=>a+b,0)
    const limit=limits[0]
    if(!limits.every(l=>l===limit))return
    const share=percent(cost,limit)
    const times=estimate&&rows.every(r=>r.ok!==false)?remaining(current??after,cost):undefined
    if(share||times!=null)result.push({label,share,times,current:valid(current)})
  }
  if(first.model===deepseek){
    measure(rows.every(r=>r.tokenLimit)?'估算上限':'当前估算上限',rows.map(r=>r.total),
      rows.map(r=>r.tokenLimit??quota?.tokens?.limit),quota?.tokens?.remaining,last.tokensLeft,false)
  }
  const costs=rows.map(r=>r.delta??r.credits)
  if(first.model.startsWith('workbuddy-ai/')){
    if(!result.length||costs.some(n=>valid(n)&&n>0))
      measure(rows.every(r=>r.creditLimit)?'积分额度':'当前积分额度',costs,
        rows.map(r=>r.creditLimit??quota?.credits?.limit),quota?.credits?.remaining,last.after)
  }else{
    measure('调用前余额',costs,[first.before],wallet,last.after)
  }
  return result
}

type Account=Quota&{ledger?:{synced:boolean;partial:boolean;missing:number}}
const providers:Record<string,string>={modelscope:'魔搭',zhipu:'智谱',qianfan:'百度千帆',siliconflow:'硅基流动'}
const format=(n:number)=>n.toLocaleString('zh-CN',{maximumFractionDigits:8})

function balanceShare(value:Balance){
  const share=percent(value.remaining,value.limit)
  if(!share)return
  const pct=value.remaining/value.limit*100
  return pct>99&&pct<100?(pct>=99.995?'>99.99%':Number(pct.toFixed(2))+'%'):share
}

export function usageMeter(row:Usage,account?:Account){
  const source=row.model.split('/')[0]
  const cost=row.delta??row.credits
  const amount=usageLabel(row)
  const pending=row.ok==null&&!valid(cost)&&!valid(row.total)
  const unknown=pending?'等待计量':'占比未知'
  if(row.model===deepseek&&!(valid(cost)&&cost>0)){
    const {tokens,ledger}=account||{}
    const limit=row.tokenLimit??tokens?.limit
    const share=percent(row.total,limit)
    const balance=ledger?.synced&&!ledger.partial&&tokens&&balanceShare(tokens)
    const gaps=ledger?.missing||0
    const detail=[
      share&&limit?'本次 '+amount+' ÷ '+format(limit)+' tokens（'+(row.tokenLimit?'调用时':'当前')+'估算上限）。':'缺少用量或可用的估算上限。',
      balance&&tokens?'近 24 小时两端已记录 '+format(tokens.limit-tokens.remaining)+' tokens，估余 '+format(tokens.remaining)+' tokens。':'共享账本未同步或数据不完整。',
      gaps?'有 '+gaps+' 笔缺少用量，实际余量可能更低。':'',
      '上限由 Magpie 估算，官方免费余量未知。'+(cost===0?'本次网关记录为 0 积分。':'')
    ].join('')
    return {pool:'WorkBuddy 免费模型 · 24h',amount,share:share?'本次约 '+share:unknown,
      left:balance?'估余 '+balance+(gaps?'（缺 '+gaps+' 笔）':''):'余量未知',detail}
  }
  if(source==='workbuddy-ai'){
    const credits=account?.credits
    const limit=row.creditLimit??credits?.limit
    const paid=valid(cost)&&cost>0
    const share=paid?percent(cost,limit):undefined
    const balance=credits&&balanceShare(credits)
    if(!paid)return {pool:'WorkBuddy 免费模型',amount,share:unknown,left:'余量未知',
      detail:'没有该模型的免费额度上限。'+(cost===0?'网关记录为 0 积分。':'')}
    return {pool:'WorkBuddy 积分',amount,share:share?'本次 '+share:unknown,
      left:balance?'当前余 '+balance:valid(row.after)?'当时余 '+format(row.after)+' 积分':'余量未知',
      detail:(share&&limit?'本次 '+amount+' ÷ '+format(limit)+' 积分（'+(row.creditLimit?'调用时':'当前')+'额度）。':'未获取到积分上限。')+
        (credits?'最近读取 '+format(credits.remaining)+' / '+format(credits.limit)+' 积分。':'')}
  }
  const unit=row.unit||''
  const share=percent(cost,row.before)
  return {pool:(providers[source]||source)+'余额',amount,share:share?'占原余额 '+share:unknown,
    left:valid(row.after)?'当时余 '+format(row.after)+(unit?' '+unit:''):'余量未知',
    detail:share&&valid(row.before)&&valid(cost)
      ?'本次观测扣减 '+format(cost)+unit+' ÷ 调用前余额 '+format(row.before)+unit+'。并发和延迟入账可能影响读数。'
      :'缺少有效的调用前余额或扣减数据，无法从 tokens 推算免费额度占比。'}
}
