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
