export const labels = ['观点', '论据', '例子', '收束']
export const dictionary = '嗯、呃、那个、就是、然后、其实'
export type Take = { parts: string[], seconds: string, audio?: string, blob?: Blob, draft?: string, sample?: boolean }
export const empty = (): Take => ({ parts: ['', '', '', ''], seconds: '' })
export const example = () => [
  {sample:true, seconds:'42', parts:[
    '嗯，我觉得就是，那个，早会可以试着短一点。',
    '就是大家早上其实都很忙，然后开完会才开始做事，时间就有点碎。',
    '比如昨天，嗯，我们花了半小时轮流说进度，然后只有最后五分钟在解决问题。',
    '所以，那个，要不我们试试看？']},
  {sample:true, seconds:'29', parts:[
    '我建议把每天的早会缩短到十分钟。',
    '书面进度可以提前看，大家一起的时间应该留给需要协作的问题。',
    '昨天半小时的早会里，只有最后五分钟在讨论上线阻塞。',
    '下周试行五天，周五对比会议时长和未解决的问题数。']}
]
export function metrics(t: Take, dict: string) {
  const keys = [...new Set(dict.split(/[\s,，、;；]+/u).filter(Boolean))].sort((a,b)=>b.length-a.length)
  const counts = new Map<string, number>()
  const sizes = t.parts.map(p => Array.from(p.replace(/[^\p{L}\p{N}]/gu,'')).length)
  for(const part of t.parts){
    for(let i=0;i<part.length;){
      const key = keys.find(k=>part.startsWith(k,i))
      if(key) counts.set(key,(counts.get(key)??0)+1)
      i+=key?.length ?? 1
    }
  }
  const length = sizes.reduce((a,b)=>a+b,0)
  const seconds = Number(t.seconds)
  return {sizes, length:length||null, seconds:seconds||null,
    hits:length && keys.length ? [...counts.values()].reduce((a,b)=>a+b,0) : null,
    counts:[...counts].map(([k,n])=>k+' × '+n).join('　'),
    speed:length && seconds ? Math.round(length*60/seconds) : null}
}
export function split(parts:string[], i:number, pos:number, direction:number){
  const next = [...parts]
  if(direction===1){
    next[i+1]=parts[i].slice(pos)+parts[i+1]
    next[i]=parts[i].slice(0,pos)
  }else{
    next[i-1]+=parts[i].slice(0,pos)
    next[i]=parts[i].slice(pos)
  }
  return next
}
export const delta=(a:number|null,b:number|null)=>a===null||b===null?'—':(b>a?'+':'')+(b-a)
