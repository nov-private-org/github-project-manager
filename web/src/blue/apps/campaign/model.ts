export const groups = ['自然推荐','付费投放','待确定'] as const
export type Group = typeof groups[number]
export type Row = { date:string; id:string; source:Group; valid:boolean; url:string }
export type Reference = { source:string; title:string; text:string }
export type Plan = { ledger?:string; notes?:Reference[]; reviews?:Record<string,Group>; start:string; days:number; cost:string; rule:string; rows:Row[]; demo:boolean }
export const header='日期,线索ID,来源,有效咨询,链接'
export const rule='提出明确购买或报价需求且可跟进，排除广告、闲聊与售后。'
export const shift=(date:string,n:number)=>new Date(Date.parse(date)+86400000*n).toISOString().slice(0,10)
export function dateOK(value:string){
  return /^20\d\d-\d\d-\d\d$/.test(value)&&Number.isFinite(Date.parse(value))&&shift(value,0)===value
}
export function link(raw:string){
  const u=new URL(raw)
  if(!['https:','http:'].includes(u.protocol)||u.username||u.password)throw Error('仅支持无账号密码的 HTTP(S) 链接')
  return u
}
export function build(raw:string,source:string,campaign:string,medium:string,content:string){
  const u=link(raw)
  if(!source.trim()||!campaign.trim())throw Error('请填写平台和活动')
  for(const [k,v] of Object.entries({source,campaign,medium,content})){
    u.searchParams.delete('utm_'+k)
    if(v.trim())u.searchParams.set('utm_'+k,v.trim())
  }
  return u.href
}
export function evidence(row:Row):{group:Group;reason:string}{
  const media=row.url?link(row.url).searchParams.getAll('utm_medium'):[]
  if(!media.length)return {group:row.source,reason:row.source===groups[2]?'无来源证据':'来源字段'}
  const m=media[0].trim().toLowerCase()
  const inferred=['cpc','paid','paid_social','ppc','cpm'].includes(m)?groups[1]:m==='organic'?groups[0]:groups[2]
  if(media.length!==1||inferred===groups[2])return {group:groups[2],reason:'媒介重复或未知'}
  if(row.source!==groups[2]&&row.source!==inferred)return {group:groups[2],reason:'字段与链接冲突'}
  return {group:inferred,reason:'utm_medium='+m}
}
export function table(raw:string,expected:string){
  if(raw.length>2000000)throw Error('文件过大，请控制在 2 MB 内')
  const data:string[][]=[]
  let field='', row:string[]=[],quoted=false,closed=false
  const input=raw.replace(/^\uFEFF/,'').replace(/\r\n?/g,'\n')+'\n'
  for(let i=0;i<input.length;i++){
    const c=input[i]
    if(quoted){
      if(c!=='"')field+=c
      else if(input[i+1]==='"'){field+='"';i++}
      else {quoted=false;closed=true}
    }else if(c===','||c==='\n'){
      row.push(field.trim());field='';closed=false
      if(c==='\n'){if(row.length>1||row[0])data.push(row);row=[]}
    }else if(closed||(c==='"'&&field))throw Error('引号格式错误，记录 '+(data.length+1))
    else if(c==='"')quoted=true
    else field+=c
  }
  if(quoted)throw Error('引号未闭合')
  const columns=data.shift()
  if(columns?.length!==expected.split(',').length||columns.join(',')!==expected)throw Error('表头应为 '+expected)
  if(!data.length||data.length>10000)throw Error('请提供 1 至 10000 条数据')
  return data
}
export function parse(raw:string):Row[]{
  return table(raw,header).map((cells,i)=>{
    const [date,id,s,v,url]=cells
    const source=s||groups[2]
    const error=(msg:string)=>Error('第 '+(i+2)+' 条记录（含表头）'+msg)
    if(cells.length!==5)throw error('应有 5 列')
    if(cells.some(c=>c.includes('�')))throw error('含无法解码的字符，请使用 UTF-8')
    if(!dateOK(date))throw error('日期应为 2000–2099 年的 YYYY-MM-DD')
    if(!/^[\p{L}\p{N}_][\p{L}\p{N}_.-]{0,63}$/u.test(id))throw error('请使用 1–64 位匿名 ID，首位为文字、数字或下划线')
    if(!groups.some(g=>g===source))throw error('未知来源，请使用自然推荐、付费投放或待确定')
    if(!['是','否','1','0'].includes(v))throw error('有效咨询请填写是或否')
    try{if(url)link(url)}catch{throw error('链接无效，请使用 HTTP(S)')}
    return {date,id,source:source as Group,valid:v==='是'||v==='1',url}
  })
}
export function analyze(p:Plan){
  const first=shift(p.start,-p.days),last=shift(p.start,p.days-1)
  const byId=new Map<string,Row[]>()
  let outside=0
  for(const r of p.rows){
    if(r.date<first||r.date>last){outside++;continue}
    const list=byId.get(r.id)??[]
    list.push(r);byId.set(r.id,list)
  }
  const leads=Array.from(byId.values(),rows=>{
    rows.sort((a,b)=>a.date.localeCompare(b.date))
    const r=rows.find(x=>x.valid)??rows[0]
    const same=rows.filter(x=>x.date===r.date&&x.valid===r.valid).map(evidence)
    const ev=same.some(x=>x.group!==same[0].group)?{group:groups[2],reason:'同日多来源'}:same[0]
    const reviewKey=r.date+'|'+r.id
    const reviewed=p.reviews?.[reviewKey]
    return {...r,...ev,reviewKey,group:reviewed??ev.group,reason:reviewed?'人工核定':ev.reason,rows,after:r.date>=p.start}
  }).sort((a,b)=>b.date.localeCompare(a.date))
  const daily=Array.from({length:p.days*2},(_,i)=>({date:shift(first,i),counts:[0,0,0]}))
  const stats=groups.map(group=>({group,pre:0,post:0,total:0}))
  for(const l of leads){
    const k=groups.indexOf(l.group)
    if(l.after)stats[k].total++
    if(!l.valid)continue
    stats[k][l.after?'post':'pre']++
    daily[(Date.parse(l.date)-Date.parse(first))/86400000].counts[k]++
  }
  const pre=stats.reduce((s,x)=>s+x.pre,0),post=stats.reduce((s,x)=>s+x.post,0)
  return {first,last,outside,leads,daily,stats,pre,post,delta:post-pre,duplicates:p.rows.length-outside-leads.length}
}
export function example():Plan{
  const start='2026-12-14',rows:Row[]=[]
  const series=[[5,7,4,8,6,9,6,8,6,9,7,10,8,9],[0,0,0,0,0,0,0,5,8,6,10,9,7,11],[0,1,0,1,0,0,1,1,0,1,0,1,1,0]]
  series.forEach((values,k)=>values.forEach((n,i)=>{
    for(let j=0;j<n+(n?2:0);j++)rows.push({date:shift(start,i-7),id:'DY-'+(1001+rows.length),source:groups[k],valid:j<n,url:k===2?'':build('https://example.org/shop','douyin','winter',k?'cpc':'organic','v01')})
  }))
  rows.push(...rows.slice(0,6))
  return {start,days:7,cost:'1680',rule,rows,demo:true}
}
export function csv(rows:unknown[][]){
  return '\uFEFF'+rows.map(row=>row.map(v=>{
    const s=String(v)
    return '"'+(typeof v==='string'&&/^\s*[=+@-]/.test(s)?"'":'')+s.replaceAll('"','""')+'"'
  }).join(',')).join('\r\n')
}
