import type {Deck,Mode} from './model'

export type Trial={
  learner:string; material:string; generated:number; reselected:number
  manual:Partial<Record<Mode,number>>
  last:number; visits:number[]; card:number[]; quiz:number[]
}
export type Measured=Deck & {trial:Trial}
export const measured=(d:Deck):d is Measured=>!d.sample && !!d.trial
const uuid=(s:string)=>typeof s==='string' && /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(s)
const count=(n:number)=>Number.isSafeInteger(n)&&n>=0
export function validTrial(t:Trial,n:number){
  return !!t && uuid(t.learner) && uuid(t.material) && count(t.generated) && t.generated>=n
    && count(t.reselected) && t.reselected<=n && count(t.last) && t.last<8e15
    && t.manual && typeof t.manual==='object' && !Array.isArray(t.manual)
    && Object.values(t.manual).every(v=>count(v)&&v>0&&v<=86400000)
    && [t.visits,t.card,t.quiz].every(a=>Array.isArray(a)&&a.every(v=>count(v)&&v<=t.last))
    && t.visits.length>0 && [...t.card,...t.quiz].every(v=>t.visits.includes(v))
}
export function activity(decks:Deck[],trial:Trial,mode?:Mode,now=Date.now()):Trial{
  const latest=decks.filter(measured).map(d=>d.trial).filter(t=>t.learner===trial.learner)
    .reduce((a,b)=>a.last>b.last?a:b,trial)
  const at=Math.max(latest.last,now)
  const fresh=at-latest.last>=1800000 || new Date(at).toDateString()!==new Date(latest.last).toDateString()
  const session=fresh?at:latest.visits.at(-1)??at
  const record=(a:number[])=>a.at(-1)===session?a:[...a,session]
  const next={...trial,last:at,visits:record(trial.visits)}
  if(mode)next[mode]=record(trial[mode])
  return next
}
export function begin(decks:Deck[],generated:number,reselected:number,now=Date.now()){
  const learner=decks.filter(measured)[0]?.trial.learner??crypto.randomUUID()
  return activity(decks,{learner,material:crypto.randomUUID(),generated,reselected,manual:{},last:0,visits:[],card:[],quiz:[]},undefined,now)
}
export function reuse(ds:Measured[],key:'visits'|Mode){
  const groups=new Map<string,Set<number>>()
  for(const {trial:t} of ds){
    if(!t[key].length)continue
    const s=groups.get(t.learner)??new Set<number>()
    for(const v of t[key])s.add(v)
    groups.set(t.learner,s)
  }
  return {started:groups.size,returned:[...groups.values()].filter(s=>s.size>=2).length}
}
export const modes:Mode[]=['card','quiz']
export const names={card:'闪卡',quiz:'测验'}
export function metrics(ds:Measured[],mode:Mode){
  const pairs=ds.flatMap(d=>d.items.map(i=>i[mode]))
  const checked=pairs.filter(p=>p.checks).length
  const edited=pairs.filter(p=>p.edits)
  const ms=pairs.reduce((n,p)=>n+p.ms,0)
  const correction=edited.reduce((n,p)=>n+(p.correction??0),0)
  return {checked,edited:edited.length,ms,correction,retained:pairs.length}
}
export function csv(ds:Deck[]){
  const real=ds.filter(measured)
  const header='匿名学习者,材料码,模式,生成数,保留数,共享改选数,已校对题数,更正题数,有效校对毫秒,订正毫秒,手工同量毫秒,本材料模式轮数,学习者模式轮数,学习者总轮数'
  return '\uFEFF'+[header,...real.flatMap(d=>modes.map(mode=>{
    const t=d.trial
    const group=real.filter(x=>x.trial.learner===t.learner)
    const rounds=(key:Mode|'visits')=>new Set(group.flatMap(x=>x.trial[key])).size
    const m=metrics([d],mode)
    return [t.learner,t.material,names[mode],t.generated,m.retained,t.reselected,m.checked,m.edited,
      m.checked?m.ms:'',m.edited?m.correction:'',t.manual[mode]??'',t[mode].length,rounds(mode),rounds('visits')].join(',')
  }))].join('\r\n')
}
export function activeClock(now:number,visible:boolean){
  let last=now,deadline=now+30000,total=0
  return (at:number,foreground:boolean,interaction=false)=>{
    if(visible)total+=Math.max(0,Math.min(at,deadline)-last)
    if(foreground && (interaction || !visible))deadline=at+30000
    last=at
    visible=foreground
    return Math.round(total)
  }
}
