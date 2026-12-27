export const groups = ['决定','争议','行动','其他'] as const
export type Kind = typeof groups[number]
export type Item = {id:number,line:number,raw:string,kind:Kind,text:string,owner:string,due:string,done:boolean}
export type Doc = {title:string,source:string,items:Item[],sample:boolean}
export const example = `林夏：通过新版首页方案，首批向 20% 的用户开放。
周然：确认本轮推广预算为 8 万元，暂不追加。
陈屿：是否保留旧版入口？运营希望再观察 2 周。
林夏：行动：由周然负责，12月18日前提交灰度名单。
周然：待办：陈屿负责补齐埋点，截止 12月20日。
陈屿：决定以转化率 5.5% 作为全量发布门槛。
林夏：待办：由林夏负责，周五同步评审结论。`
const date = /(?:\d{4}年)?\d{1,2}月\d{1,2}[日号]?|\d{4}[-/.]\d{1,2}[-/.]\d{1,2}|\d{1,2}[-/]\d{1,2}|(?:本|下)?周[一二三四五六日天]|今天|明天|后天/
const clock = /\d{1,2}[:：]\d{2}(?:[:：]\d{2})?/
const amount = /(?:(?:人民币|美元|USD|CNY|[¥￥$€])[ \t]*)?[-+−]?\d+(?:,\d{3})*(?:\.\d+)?(?:[ \t]*(?:个百分点|%|％|万亿元|万元|亿元|美元|人民币|天|小时|分钟|元|万|亿|千|周|个月|人次|人|次|个|件|倍|折|年|月|日|号|度|GB|MB|kg|km))?/
const chinese = /(?:百分之[零〇一二两三四五六七八九十百千万亿点]{1,20}|[零〇一二两三四五六七八九十百千万亿点]{1,20}(?:元|年|月|日|天|周|小时|分钟|件|次|万|亿))/
const tokens = new RegExp([date,clock,amount,chinese].map(r=>r.source).join('|'),'gi')
export function values(s:string) {return (s.match(tokens)??[]).map(x=>x.trim())}
export function pieces(s:string){return s.split(new RegExp('('+tokens.source+')','gi'))}
export function organize(source:string):Item[]{
 const items:Item[]=[]
 source.split('\n').forEach((line,i)=>{
  for(const part of line.split(/(?<=[。；;！])/)){
   const raw=part.trim()
   if(!raw) continue
   let text=raw.replace(/^(?:-\s+|[*#>]+\s*)/,'')
   const speaker=text.match(/^([\p{L}]{1,8})[：:]\s*/u)
   let name=''
   if(speaker && /^(?:[\u4e00-\u9fff]{2,3}|[a-zA-Z]{2,8})$/.test(speaker[1]) && !/预算|成本|目标|金额|价格|日期|时间|数量|备注|背景|议题|范围|进度|数据|结论|方案|发布|决定|行动|争议|通过|待办|结论|负责人|截止|决议|分歧|任务|风险|问题|TODO/i.test(speaker[1])) {name=speaker[1];text=text.slice(speaker[0].length)}
   const kind:Kind=/^(?:行动项?|待办|任务|TODO)[：:]|^\[ \]/i.test(text)?'行动':
    /争议|是否|分歧|待定|未定|待确认|未通过|不通过|不确定|未确认|尚未|未决定|反对|不同意|疑问|[?？]/.test(text)?'争议':
    /^(?:决定|决议|结论)[：:]/.test(text)?'决定':
    /负责|截止|待办|跟进/i.test(text)?'行动':
    /决定|决议|结论|同意|通过|敲定|确认|确定|达成一致/.test(text)?'决定':
    /行动|待办|负责|截止|提交|跟进|任务|TODO/i.test(text)?'行动':'其他'
   text=text.replace(/^(?:行动项?|待办|任务|TODO|决定|争议|结论|决议|分歧)[：:]\s*/i,'').trim()||raw
   let owner='',due=''
   if(kind==='行动'){
    const who=text.match(/负责人\s*[：:]?\s*([\p{L}\w·-]{1,16})(?=[，,、\s。]|$)/u)
     ??text.match(/(?:^由?|由|[，,\s]@?)([\p{L}\w·-]{1,8})\s*负责(?!人)/u)
     ??text.match(/@([\p{L}\w·-]{1,16})/u)
    if(who){owner=who[1]==='我'&&name?name:who[1];text=text.replace(who[0],' ')}
    const when=text.match(new RegExp('(?:截止(?:日期|时间|至)?[：:]?\\s*|于)?('+date.source+'(?:\\s*(?:上午|下午)?(?:'+clock.source+'))?)前?'))
    if(when){due=when[1];text=text.replace(when[0],' ')}
    text=text.trim().replace(/[，\s]+/g,s=>s.includes('，')?'，':s).replace(/^[，,]|[，,](?=。?$)/g,'').replace(/ +。/g,'。')
   }
   items.push({id:items.length,line:i+1,raw,kind,text,owner,due,done:false})
  }
 })
 return items
}
export function createDoc(source=example,title='新版首页上线评审会',sample=true):Doc{
 return {source,title,sample,items:organize(source)}
}
export function compare(item:Item){
 const left=values(item.raw),right=values([item.text,item.owner,item.due].join('\n'))
 const remaining=new Map<string,number>()
 right.forEach(x=>remaining.set(x,(remaining.get(x)??0)+1))
 const rows=left.map(before=>{
  const n=remaining.get(before)??0
  if(n)remaining.set(before,n-1)
  return {before,after:n?before:''}
 })
 const extra=right.filter(x=>{
  const n=remaining.get(x)??0
  if(n)remaining.set(x,n-1)
  return n>0
 })
 let j=0
 for(const r of rows)if(!r.after)r.after=extra[j++]??''
 return rows.concat(extra.slice(j).map(after=>({before:'',after})))
}
export function move(doc:Doc,item:Item,direction:-1|1):Doc{
 const items=[...doc.items]
 const start=items.findIndex(t=>t.id===item.id)
 if(start<0)return doc
 let end=start+direction
 while(items[end]&&items[end].kind!==item.kind)end+=direction
 if(!items[end])return doc
 ;[items[start],items[end]]=[items[end],items[start]]
 return {...doc,items}
}
const escapeMD=(s:string)=>s.replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/[\\`*_{}[\]()#+!|~]/g,'\\$&').replace(/[\r\n]+/g,' ')
export function markdown(doc:Doc,quotes:boolean){
 const out=['# '+escapeMD(doc.title)]
 for(const k of groups){
  const items=doc.items.filter(t=>t.kind===k)
  if(!items.length)continue
  out.push('','## '+k,'')
  for(const t of items){
   const action=k==='行动'
   const fields=[t.owner||action?'负责人：'+escapeMD(t.owner||'待定'):'',t.due||action?'截止：'+escapeMD(t.due||'待定'):''].filter(Boolean)
   out.push('- '+(action?(t.done?'[x] ':'[ ] '):'')+[escapeMD(t.text)||'（已省略）',...fields,'原文 L'+t.line].join(' · '))
   if(quotes)out.push('  > '+escapeMD(t.raw),'')
  }
 }
 return out.join('\n')
}
export function sensitive(s:string){
 return /(?:\d[\s-]*){7}|[\w.+-]{1,128}@[\w.-]+|https?:\/\/|密码|密钥|私钥|机密|保密|身份证|住址|token|secret|password|api.?key|bearer|sk-\w+/i.test(s)
}

// Only exact, unique source sentences can safely inherit manual edits.
export function revise(previous:Doc,source:string,title:string):Doc{
 const next=createDoc(source,title,false)
 const originals=new Map<string,Item|null>()
 const counts=new Map<string,number>()
 for(const t of previous.items)originals.set(t.raw,originals.has(t.raw)?null:t)
 for(const t of next.items)counts.set(t.raw,(counts.get(t.raw)??0)+1)
 next.items=next.items.map(t=>{
  const prior=originals.get(t.raw)
  return prior&&counts.get(t.raw)===1?{...prior,id:t.id,line:t.line}:t
 })
 return next
}

export function transferText(doc:Doc,target:string){
 const oneLine=(s:string)=>s.replace(/[\r\n\t]+/g,' ').trim()
 const cues={决定:'会议决定',争议:'还需讨论',行动:'接下来的行动',其他:'补充信息'}
 const questions={决定:'会议做了什么决定',争议:'还有什么问题待确认',行动:'要执行什么行动',其他:'有哪些补充信息'}
 return groups.flatMap(k=>doc.items.filter(t=>t.kind===k&&t.text.trim()).map(t=>{
  const body=oneLine(t.text),due=oneLine(t.due),ref='原文 L'+t.line
  const answer=body+(due?'（截止 '+due+'）':'')
  if(target==='privacy')return k+'：'+body
  if(target==='prompt')return (k==='行动'&&t.done?'已完成的行动':cues[k])+'：'+answer+'〔'+ref+'〕'
  const value=values(body)[0]
  const topic=body.replace(/[:：]/g,'，').replace(/[。？！]$/,'')
  const stem=due?topic+' 的截止时间是？':value?body.replace(value,'____').replace(/[:：]/g,'，'):questions[k]+'？'
  const prefix='〔'+ref+' · '+(t.id+1)+'〕'
  return prefix+(stem.length+prefix.length<=80?stem:questions[k]+'？')+'：'+answer
 })).join(target==='prompt'?'\n\n':'\n')
}
