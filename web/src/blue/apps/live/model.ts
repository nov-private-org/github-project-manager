export type Point = { t:number, free:number, paid:number, comments:number, shares:number, likes:number, note:string }
export type Show = { title:string, start:string, duration:number, uv:number, points:Point[] }
export const header = '场次,开播时间,时长分钟,去重观众,第几分钟,自然在线,付费在线,有效评论,分享,点赞,标记'
export const total = (p:Point)=>p.free+p.paid
export const actions = (p:Point)=>p.comments+p.shares
export const span = (s:Show,i:number)=>(s.points[i+1]?.t??s.duration)-s.points[i].t
export const day = (s:Show)=>s.start.slice(0,10)
export const days = (a:string,b:string)=>1+(Date.parse(b)-Date.parse(a))/86400000
export function stats(list:Show[]){
  let duration=0, uv=0, free=0, paid=0, peak=0, comments=0, shares=0, likes=0
  for(const s of list){
    duration+=s.duration
    uv+=s.uv
    s.points.forEach((p,i)=>{
      free+=p.free*span(s,i)
      paid+=p.paid*span(s,i)
      peak=Math.max(peak,total(p))
      comments+=p.comments
      shares+=p.shares
      likes+=p.likes
    })
  }
  return {duration,uv,free,paid,peak,comments,shares,likes,avg:(free+paid)/duration,events:comments+shares}
}
export function issues(s:Show){
  const messages:string[]=[]
  if(stats([s]).peak>s.uv)messages.push('采样峰值超过整场去重观众，请检查人数口径或渠道重叠')
  if(s.points.length===1) messages.push('仅一个采样点，均值和峰值代表性不足')
  let jumps=0,gaps=0
  s.points.forEach((p,i)=>{
    if(span(s,i)>10)gaps++
    if(i && Math.abs(total(p)-total(s.points[i-1]))>=Math.max(50,total(s.points[i-1])*.6))jumps++
  })
  if(gaps)messages.push(gaps+' 段采样间隔超过 10 分钟，请检查缺测')
  if(jumps)messages.push(jumps+' 处在线突变（变化至少 50 人且达到前值的 60%），请核对投流或掉线')
  return messages
}
function cells(line:string){
  const fields:string[]=[]
  let value='', quoted=false,closed=false
  for(let i=0;i<line.length;i++){
    const c=line[i]
    if(c==='"'){
      if(quoted && line[i+1]==='"'){value+='"'; i++}
      else if(quoted){quoted=false;closed=true}
      else if(value.trim()||closed)throw Error('字段内双引号请写两次')
      else quoted=true
    }else if(c===','&&!quoted){fields.push(value.trim());value='';closed=false}
    else if(closed && c.trim())throw Error('引号后有多余内容')
    else value+=c
  }
  if(quoted) throw Error('引号未闭合')
  return [...fields,value.trim()]
}
export function parse(raw:string){
  if(raw.length>2000000)throw Error('每次最多 200 万字符')
  const lines=raw.trim().split(/\r?\n/)
  if(cells(lines.shift()!).join(',')!==header)throw Error('首行不匹配，请保留模板表头')
  const map=new Map<string,Show>()
  lines.forEach((line,i)=>{
    if(!line.trim())return
    function fail(reason:string):never{throw Error('第 '+(i+2)+' 行 · '+reason)}
    const row=cells(line)
    if(row.length!==11)fail('需要 11 列，空标记请保留末尾逗号')
    const [title,start]=row
    if(!title||title.length>60||row[10].length>80)fail('请检查场次名（1–60 字）和标记（最多 80 字）')
    const iso=start.replace(' ','T')+':00Z'
    if(!/^20\d\d-\d\d-\d\d \d\d:\d\d$/.test(start)||!Number.isFinite(Date.parse(iso))||new Date(iso).toISOString()!==iso.replace('Z','.000Z'))fail('时间需为有效的 YYYY-MM-DD HH:mm（2000–2099）')
    const [duration,uv,t,free,paid,comments,shares,likes]=row.slice(2,10).map((v,k)=>{
      if(!/^\d{1,9}$/.test(v))fail(header.split(',')[k+2]+' 需填非负整数，最多 9 位')
      return Number(v)
    })
    if(!duration||duration>1440||t>=duration)fail('时长需为 1–1440，采样分钟须小于时长')
    const s:Show=map.get(start)??{title,start,duration,uv,points:[]}
    if(title!==s.title||duration!==s.duration||uv!==s.uv)fail('同一开播时间的名称、时长和去重观众须一致')
    s.points.push({t,free,paid,comments,shares,likes,note:row[10]})
    map.set(start,s)
    if(map.size>300||i>=20000)fail('单次上限 300 场、20000 行')
  })
  if(!map.size)throw Error('请提供至少一场数据')
  const list=[...map.values()].sort((a,b)=>b.start.localeCompare(a.start))
  for(const s of list){
    s.points.sort((a,b)=>a.t-b.t)
    if(s.points[0].t!==0)throw Error(s.title+' 缺少第 0 分钟采样')
    if(s.points.some((p,i)=>p.t===s.points[i-1]?.t))throw Error(s.title+' 采样分钟重复')
  }
  return list
}
function quote(v:string){
  return '"'+v.replace(/^[\s]*[=+@\-\t\r]/,"'$&").replaceAll('"','""')+'"'
}
export function csv(list:Show[],protect=true){
  const field=protect?quote:(s:string)=>'"'+s.replaceAll('"','""')+'"'
  return [header,...list.flatMap(s=>s.points.map(p=>[field(s.title),s.start,s.duration,s.uv,p.t,p.free,p.paid,p.comments,p.shares,p.likes,field(p.note)].join(',')))].join('\n')
}
export function sample():Show[]{
  const curve=[128,189,245,328,350,307,392,468,433,457,529,616,562,585,677,706,660,710,804,959,1086,996,853,899,821,782,722,766,685,633,604,542,570,481,388,261]
  const notes:Record<number,string>={6:'新品试穿',15:'加热投放',20:'限时券开抢',30:'尺码答疑'}
  return ['冬季上新专场','通勤穿搭分享','周末返场','新品预览','秋冬叠穿技巧','会员答疑'].map((title,j)=>({
    title,start:'2026-12-'+[26,24,22,19,17,14][j]+' 19:30',duration:108,uv:4826-j*607,
    points:curve.map((v,i)=>{
      const n=j?Math.round(v*(1-j*.133)*(.85+.18*Math.sin(i+j))):v
      const paid=Math.round(n*(i>=15&&i<24?.36:.13))
      return {t:i*3,free:n-paid,paid,comments:Math.floor(n/38),shares:Math.floor(n/121),likes:n*2,note:j?'':notes[i]||''}
    })
  }))
}

export function previousPeriod(list:Show[],first:string,last:string){
  const end=Date.parse(first)-86400000
  const start=end-(days(first,last)-1)*86400000
  if(!Number.isFinite(start)||start>end)return null
  const iso=(n:number)=>new Date(n).toISOString().slice(0,10)
  const a=iso(start),b=iso(end)
  return {first:a,last:b,list:list.filter(s=>day(s)>=a&&day(s)<=b)}
}

export function reached(list:Show[],target:number){
  let minutes=0, longest=0, count=0
  for(const s of list){
    let run=0, hit=false
    s.points.forEach((p,i)=>{
      if(total(p)<target){run=0;return}
      hit=true
      const dt=span(s,i)
      minutes+=dt
      run+=dt
      longest=Math.max(longest,run)
    })
    if(hit)count++
  }
  return {minutes,longest,count}
}
