export const header = '作者,作品ID,标题,发布时间,播放量,点赞数,分享数,来源链接'
const names = [
  '作者 创作者 博主 昵称 账号 author creator channel username',
  '作品id 视频id 稿件id id videoid postid workid bvid',
  '标题 视频标题 作品名称 作品标题 名称 title name',
  '发布时间 发布日期 日期 时间 date publishedat publishdate publishtime timestamp',
  '播放 播放量 播放数 观看次数 播放次数 views plays viewcount',
  '赞 点赞 点赞数 点赞量 获赞数 likes likecount',
  '分享 分享量 分享数 转发 转发数 shares sharecount',
  '来源 来源链接 链接 作品链接 视频链接 url link source sourceurl'
]
export type Metric = 'views'|'likes'
export type Work = {author:string; id:string; title:string; day:string; views:number|null; likes:number|null; shares:number|null; url:string}
const normalize = (s:string) => s.toLowerCase().replace(/[ _-]/g,'')
function table(input:string) {
  const src=input.replace(/^\uFEFF/, '').replace(/^([ \t]*\r?\n)+/, '').replace(/\r\n?/g,'\n')
  const first=src.split('\n',1)[0]
  const sep=first.includes('\t')?'\t':first.includes(',')?',':';'
  const rows:string[][]=[]
  let row:string[]=[], value='', quote=false
  for(let i=0;i<=src.length;i++){
    const ch=src[i]??'\n'
    if(ch==='"' && quote && src[i+1]==='"'){value+='"'; i++}
    else if(ch==='"' && (quote || !value.trim())) quote=!quote
    else if(!quote && (ch===sep || ch==='\n')){
      row.push(value.trim()); value=''
      if(ch==='\n'){if(row.some(Boolean)) rows.push(row); row=[]}
    } else value+=ch
  }
  if(quote) throw Error('双引号没有闭合，请检查表格')
  return rows
}
function dateOf(s:string){
  const match=s.match(/^(\d{4})[-/.年](\d{1,2})[-/.月](\d{1,2})日?(?:[ T].*)?$/)
  if(!match) return ''
  const day=[match[1],match[2].padStart(2,'0'),match[3].padStart(2,'0')].join('-')
  const d=new Date(day+'T00:00:00Z')
  return !isNaN(+d) && d.toISOString().startsWith(day)?day:''
}
function count(s:string){
  const match=s.match(/^((?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?)\s*([万亿wkm]?)$/i)
  if(!match)return null
  const unit:Record<string,number>={万:1e4,w:1e4,k:1e3,m:1e6,亿:1e8}
  const n=Number(match[1].replaceAll(',',''))*(unit[match[2].toLowerCase()]??1)
  return Math.abs(n-Math.round(n))<1e-6 && Number.isSafeInteger(Math.round(n))?Math.round(n):null
}
export function safeLink(s:string){
  try{
    const u=new URL(s)
    if(['http:','https:'].includes(u.protocol)&&!u.username&&!u.password)return u.href
  }catch{/* Unusable source links are discarded. */}
  return ''
}
export function parse(input:string){
  const [head,...body]=table(input)
  const cols=names.map(list=>head?.findIndex(h=>list.split(' ').includes(normalize(h)))??-1)
  if(cols[0]<0||cols[1]<0||cols[3]<0||(cols[4]<0&&cols[5]<0))
    throw Error('请提供表头，包含作者、作品ID、发布时间和播放或点赞至少一列')
  const works:Work[]=[], errors:string[]=[]
  body.forEach((row,i)=>{
    const [author,id,title,date,v,l,s,url]=cols.map(c=>row[c]??'')
    const day=dateOf(date)
    if(!author||!id||!day||row.length>head.length){
      errors.push('第 '+(i+2)+' 条记录'+(row.length>head.length?'列数过多':!author||!id?'缺作者或作品ID':'日期无效'))
      return
    }
    works.push({author,id,title:title||id,day,views:count(v),likes:count(l),shares:count(s),url:safeLink(url)})
    if(url&&!safeLink(url))errors.push('第 '+(i+2)+' 条记录已移除无效链接')
  })
  return {works,errors}
}
export function unique(rows:Work[]){
  const map=new Map<string,Work>()
  for(const w of rows)map.set(JSON.stringify([w.author,w.id]),w)
  return Array.from(map.values())
}
function rank(rows:Work[], key:Metric){
  const list=rows.filter(w=>w[key]!==null).sort((a,b)=>b[key]!-a[key]!||b.day.localeCompare(a.day)||a.id.localeCompare(b.id,'zh-CN'))
  const n=list.length, i=Math.floor(n/2)
  const median=n===0?null:n%2?list[i][key]!:(list[i-1][key]!+list[i][key]!)/2
  return {top:list.slice(0,5),median,n}
}
export function analyze(rows:Work[],start='',end='',author=''){
  const groups=new Map<string,Work[]>()
  for(const w of rows){
    if((author&&author!==w.author)||w.day<start||(end&&w.day>end))continue
    if(!groups.has(w.author))groups.set(w.author,[])
    groups.get(w.author)!.push(w)
  }
  return Array.from(groups,([name,items])=>{
    const views=rank(items,'views'),likes=rank(items,'likes')
    const both=views.top.filter(w=>likes.top.includes(w))
    return {name,items:items.sort((a,b)=>b.day.localeCompare(a.day)),views,likes,both}
  })
}
export type Group=ReturnType<typeof analyze>[number]
export const ratio=(n:number|null,m:number|null)=>n===null||!m?'':(n/m).toFixed(2)
function cell(value:string|number|null){
  let s=String(value??'')
  if(/^[\s\u0000-\u001f]*[=+@\-＝＋＠－]/.test(s))s="'"+s
  return '"'+s.replaceAll('"','""')+'"'
}
export function csv(groups:Group[],scope:'all'|'both'|'top',note?:string){
  const data=groups.flatMap(g=>g.items.filter(w=>scope==='all'||(scope==='both'?g.both.includes(w):g.views.top.includes(w)||g.likes.top.includes(w))).map(w=>[
    w.author,w.id,w.title,w.day,w.views,w.likes,w.shares,w.url,
    g.views.top.indexOf(w)+1||'',g.likes.top.indexOf(w)+1||'',g.both.includes(w)?'是':'否',
    g.views.median,ratio(w.views,g.views.median),g.likes.median,ratio(w.likes,g.likes.median),
    ...(note?[note]:[])
  ].map(cell).join(',')))
  return [header+',播放前五名次,点赞前五名次,双榜重合,播放中位数,播放倍数,点赞中位数,点赞倍数'+(note?',全局对照笔记（推广归因台账）':''),...data].join('\r\n')
}
