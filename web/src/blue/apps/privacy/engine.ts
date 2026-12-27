export type Row = { speaker: string; body: string }
export type Rule = { word: string; kind: '姓名' | '自定义' }
export const kinds = ['姓名','手机号','邮箱','账号','身份证','自定义'] as const
type Kind = typeof kinds[number]
type Hit = { start:number; end:number; kind:Kind; value:string }
export const sample: Row[] = [
  {speaker:'林夏',body:'午后评审改到三点，新的会议邀请发到 summer@example.com 吧。'},
  {speaker:'陈默',body:'收到。我在楼下接你，到了打 138 0000 0123。'},
  {speaker:'林夏',body:'我的微信号是 summer_demo，加好友时备注「设计组」。'},
  {speaker:'许舟',body:'陈默，访客登记表里的身份证号 11010119900101001X 需要删掉吗？'},
  {speaker:'陈默',body:'需要，只留人数就好。资料发到 review@example.org。'},
  {speaker:'许舟',body:'好，林夏负责记录，我来整理结论。'}
]

function csv(input:string) {
  const rows:string[][]=[]
  let row:string[]=[], cell='', quoted=false, closed=false
  for(let i=0;i<input.length;i++){
    const c=input[i]
    if(quoted){
      if(c!=='"') cell+=c
      else if(input[i+1]==='"'){cell+='"';i++}
      else {quoted=false;closed=true}
    } else if(c===',' || c==='\n'){
      row.push(cell.trim()); cell=''; closed=false
      if(row.length>128) throw Error('CSV 列数超过 128')
      if(c==='\n'){if(row.some(Boolean)) rows.push(row);row=[]}
    } else if(c==='"'&&!cell&&!closed) quoted=true
    else if(closed||c==='"') throw Error('CSV 引号格式异常')
    else cell+=c
  }
  if(quoted) throw Error('CSV 引号未闭合')
  return rows
}
const speakers=['sender','from','name','author','发送者','发件人','姓名','昵称','发言人']
const bodies=['text','message','content','body','消息','内容','正文','消息内容']
function field(record:object, keys:string[]){
  const key=Object.keys(record).find(k=>keys.includes(k.trim().toLowerCase()))
  return key===undefined?undefined:(record as Record<string,unknown>)[key]
}
function plain(body:string):Row {
  const stamp=body.match(/^\[(?:未定时|\d{2,}:\d\d:\d\d\.\d{3} – \d{2,}:\d\d:\d\d\.\d{3})\]\s*/)?.[0]??''
  const m=body.slice(stamp.length).match(/^([\p{L}\d_@. -]{1,40})[：:]\s*(.+)$/u)
  if(m && !/^(?:决定|行动|争议|结论|待办|密码|口令|验证码|密钥|地址|住址|链接|https?|电话|手机号码?|姓名|账号|身份证号?|微信号?|邮箱|\d+)$/i.test(m[1])) return {speaker:m[1].trim(),body:stamp+m[2]}
  return {speaker:'',body}
}
export function parse(input:string,ext:string):Row[]{
  const str=input.replace(/^\uFEFF/,'').replace(/\r\n?/g,'\n').trim()
  if(!str) throw Error('文件为空')
  let records:unknown[]
  if(ext==='json'){
    let data
    try {data=JSON.parse(str)} catch {throw Error('JSON 语法错误')}
    records=Array.isArray(data)?data:data?.messages
    if(!Array.isArray(records)) throw Error('需要 JSON 数组或 messages 数组')
  } else if(ext==='csv'){
    const [header,...rest]=csv(str+'\n')
    if(!header || new Set(header).size!==header.length) throw Error('请检查 CSV 表头')
    records=rest.map(row=>{
      if(row.length!==header.length) throw Error('CSV 列数不一致')
      return Object.fromEntries(header.map((k,i)=>[k,row[i]]))
    })
  } else if(ext==='txt') records=str.split('\n').map(x=>x.trim()).filter(Boolean)
  else throw Error('只支持 TXT、JSON、CSV')
  if(!records.length || records.length>5000) throw Error('每批需有 1 到 5000 条消息')
  return records.map((item,i)=>{
    if(typeof item==='string' && item.trim()) return plain(item.trim())
    if(item && typeof item==='object'){
      const body=field(item,bodies), speaker=field(item,speakers)
      if(typeof body==='string' && body.trim() && (speaker==null||typeof speaker==='string'||typeof speaker==='number'))
        return {body:body.trim(),speaker:String(speaker??'').trim()}
    }
    throw Error('第 '+(i+1)+' 条缺少有效正文或发言人格式错误')
  })
}
const patterns:[Kind,RegExp][]=[
  ['身份证',/\d{17}[\dxX]|(?<!\d)\d{15}(?!\d)/g],
  ['邮箱',/(?<![\w.+%-])[\w.+%-]+@[\w.-]+\.[a-z]{2,}/gi],
  ['手机号',/(?:\+?86[ -]?)?1[3-9](?:[ -]?\d){9}/g],
  ['账号',/(?:微信号?|账号|帐号|用户(?:名|ID)|QQ号?|ID|wechat)\s*[：:=是为]?\s*([\w@.+-]{2,})|(@[\w.-]+|wxid_[\w-]+)/gi],
  ['姓名',/(?:姓名|联系人|我叫|名字)\s*[：:=是为]?\s*([\u4e00-\u9fff]{2,4})/g]
]
function scan(text:string){
  const hits:Hit[]=[]
  for(const [kind,re] of patterns) for(const m of text.matchAll(re)){
    const value=m[1]||m[2]||m[0], end=m.index+m[0].length
    hits.push({start:end-value.length,end,kind,value})
  }
  return hits
}
const normalize=(s:string)=>s.replace(/[Ａ-Ｚａ-ｚ０-９＠．＋－＿]/g,c=>c.normalize('NFKC')).replace(/[\u200b-\u200f\u202a-\u202e\u2066-\u2069\ufeff]/g,'')
export function processRows(rows:Row[],rules:Rule[]){
  const names=new Map<string,Kind>()
  for(const row of rows) if(row.speaker) names.set(normalize(row.speaker),'姓名')
  for(const row of rows){
    for(const h of scan(normalize(row.body))) if(h.kind==='姓名'&&names.size<400) names.set(h.value,'姓名')
  }
  for(const r of rules) if(normalize(r.word).trim()) names.set(normalize(r.word),r.kind)
  const words=[...names.keys()].filter(Boolean).sort((a,b)=>b.length-a.length)
  const matcher=words.length?new RegExp(words.map(w=>w.replace(/[.*+?^${}()|[\]\\]/g,'\\$&')).join('|'),'gu'):null
  const counts:Record<Kind,number>={姓名:0,手机号:0,邮箱:0,账号:0,身份证:0,自定义:0}
  const ids=new Map<string,string>()
  const mask=(value:string,kind:Kind)=>{
    const key=kind+'|'+(kind==='手机号'?value.replace(/[ +\-]/g,'').replace(/^86/,''):value)
    if(!ids.has(key)) ids.set(key,'【'+kind+String(++counts[kind]).padStart(2,'0')+'】')
    return ids.get(key)!
  }
  return rows.map(({speaker,body})=>{
    const text=normalize(body), hits=scan(text)
    if(matcher) for(const m of text.matchAll(matcher)){
      hits.push({start:m.index,end:m.index+m[0].length,value:m[0],kind:names.get(m[0])!})
    }
    const merged:Hit[]=[]
    for(const h of hits.sort((a,b)=>a.start-b.start || b.end-a.end)){
      const prev=merged.at(-1)
      if(!prev || h.start>=prev.end) merged.push(h)
      else if(h.end>prev.end){prev.end=h.end;prev.value=text.slice(prev.start,h.end)}
    }
    const who=speaker?mask(normalize(speaker),names.get(normalize(speaker))??'姓名'):''
    const parts:{text:string;kind?:Kind}[]=[]
    let pos=0
    for(const h of merged){
      if(h.start>pos) parts.push({text:text.slice(pos,h.start)})
      parts.push({text:mask(h.value,h.kind),kind:h.kind});pos=h.end
    }
    parts.push({text:text.slice(pos)})
    return {who,parts,line:(who?who+'：':'')+parts.map(p=>p.text).join(''),types:[...(speaker?[names.get(normalize(speaker))??'姓名']:[]),...merged.map(h=>h.kind)]}
  })
}
export function suspicious(line:string){
  const body=normalize(line).replace(/【(?:姓名|手机号|邮箱|账号|身份证|自定义)\d+】/g,' ')
  return scan(body).length>0 || /@|(?:\d[\s().-]*){7}|https?:\/\/|(?:密码|口令|验证码|密钥|住址|地址)\s*[是为:：=]?\s*[^\s是为:：=，。；]/i.test(body.trim())
}
