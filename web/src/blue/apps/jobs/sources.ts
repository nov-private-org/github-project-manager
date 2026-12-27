import type {Job} from './model.ts'

export function progress(j: Job){
 if(j.status==='面试中'||j.history==='面试中')return '面试中'
 if(j.status==='已投递'||j.history==='已投递')return '已投递'
 return ''
}

export function summarize(jobs:Job[],byAgent:boolean){
 const groups=new Map<string,Job[]>()
 const real=jobs.some(j=>!j.sample)
 for(const j of jobs){
  if(real&&j.sample)continue
  const agent=byAgent?j.agent.trim():''
  const label=agent?'猎头 · '+agent:j.source.trim()?'来源 · '+j.source.trim():'未注明'
  const group=groups.get(label)??[]
  group.push(j)
  groups.set(label,group)
 }
 return Array.from(groups,([label,items],i)=>{
  const submitted=new Set<string>(), interviews=new Set<string>()
  for(const j of items){
   const id=j.parent||j.id
   if(progress(j))submitted.add(id)
   if(progress(j)==='面试中')interviews.add(id)
  }
  const unique=items.filter(j=>!j.parent).length
  return {label,items,code:'S'+String(i+1).padStart(3,'0'),leads:items.length,unique,
   repeated:items.length-unique,applied:submitted.size,interviews:interviews.size,
   rate:submitted.size?interviews.size/submitted.size:null}
 })
}
export type Summary=ReturnType<typeof summarize>[number]
export const metrics={leads:'原始线索',unique:'独有岗位',repeated:'重复',applied:'实际投递',interviews:'进入面试',rate:'面试率'}
export type Metric=keyof typeof metrics
export function sorted(rows:Summary[],key:Metric,descending:boolean){
 return [...rows].sort((a,b)=>{
  const x=a[key], y=b[key]
  if(x===null||y===null)return Number(x===null)-Number(y===null)
  return (x-y)*(descending?-1:1)
 })
}
export function percentage(r:Summary){
 return r.rate===null?'—':Number((r.rate*100).toFixed(1))+'%'
}
export function anonymous(rows:Summary[]){
 return '\uFEFF'+[['编号',...Object.values(metrics),'投递不足5'].join(','),
  ...rows.map(r=>[r.code,r.leads,r.unique,r.repeated,r.applied,r.interviews,percentage(r),r.applied<5?'是':'否'].join(','))
 ].join('\r\n')
}
