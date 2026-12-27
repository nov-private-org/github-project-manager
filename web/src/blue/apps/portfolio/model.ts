import { charts, trail, pipeline } from './samples'

export type Project = {
  title:string; role:string; period:string; challenge:string; work:string
  metric:string; result:string; proof:string; image:string; caption:string; note:string
  include:boolean; showImage:boolean; sample:boolean
}
export type Book = {
  name:string; position:string; bio:string; contact:string; showContact:boolean
  target:string; pitch:string; theme:number; projects:Project[]
}
export const key='bol:portfolio:draft-v1'
export const emptyProject:Project={title:'',role:'',period:'',challenge:'',work:'',metric:'',result:'',proof:'',image:'',caption:'',note:'',include:true,showImage:true,sample:false}
export const blank:Book={name:'',position:'',bio:'',contact:'',showContact:false,target:'',pitch:'',theme:0,projects:[]}
export const demo:Book={...blank,name:'林知夏',position:'产品设计师',bio:'关注户外与数据产品，用清晰的交互简化复杂决策。',projects:[
  {...emptyProject,sample:true,title:'山野行 · 徒步路线探索',role:'主设计师',period:'2026.03 — 06',metric:'+24%',result:'路线收藏率',challenge:'新手很难从路线列表判断体力要求，频繁在地图和详情间切换。',work:'访谈 12 位新手，把爬升、耗时和难度前置到路线卡片，设计地图与列表联动的筛选流程。',proof:'上线前后各 4 周的访问数据，详情页收藏率从 25% 升至 31%，为相对增幅。未排除季节因素。',image:trail,caption:'路线详情 · 海拔与耗时一览'},
  {...emptyProject,sample:true,title:'Orbit · 经营数据看板',role:'交互设计师',period:'2025.08 — 11',metric:'−40%',result:'月报整理用时',challenge:'运营同事需要在三个系统间比对营收。',work:'梳理指标定义，统一日期筛选和对比区间，设计可复用的月报视图。',proof:'5 名运营同事分别使用两个版本完成同一任务，用时中位数从 50 分钟降至 30 分钟。',image:charts,caption:'营收概览 · 月度对比'}
]}
export function validImage(s:string){
  return s===pipeline||s===trail||s===charts||/^data:image\/jpeg;base64,[A-Za-z0-9+/]+={0,2}$/.test(s)
}
function shape(obj:unknown,base:object){
  return !!obj&&typeof obj==='object'&&Object.entries(base).every(([k,v])=>typeof (obj as Record<string,unknown>)[k]===typeof v)
}
export function restore():{book:Book;error:string;saved:boolean}{
  try{
    const raw=localStorage.getItem(key)
    if(raw===null)return {book:demo,error:'',saved:false}
    const b:Book=JSON.parse(raw)
    if(!shape(b,blank)||![0,1,2].includes(b.theme)||!Array.isArray(b.projects)||!b.projects.every(p=>shape(p,emptyProject)&&(!p.image||validImage(p.image))))throw Error()
    return {book:b,error:'',saved:true}
  }catch{return {book:blank,error:'无法读取本机草稿。请检查存储权限或清除损坏的草稿。',saved:false}}
}
export const visible=(b:Book)=>b.projects.filter(p=>p.include)
export const summary=(p:Project)=>[p.title,p.role,p.period,p.challenge,p.work,[p.metric,p.result].filter(Boolean).join(' '),p.proof].filter(Boolean).join('\n')
export function risks(s:string){
  return [
    [/\S+@\S+|(?:\d[\s+-]*){7,}/,'联系方式或长号码'],
    [/保密|内部|机密|未公开|客户名单|NDA/i,'保密内容'],
    [/https?:|www\.|密码|口令|密钥|token|secret|账号|微信|身份证/i,'链接或账户信息']
  ].flatMap(([re,t])=>(re as RegExp).test(s)?[String(t)]:[])
}
export function check(b:Book){
  return risks([b.name,b.position,b.bio,b.target,b.pitch,b.showContact?b.contact:'',...visible(b).flatMap(p=>[summary(p),p.showImage&&p.image?p.caption:''])].join('\n'))
}
export function gaps(p:Project){
  return [[p.title,'项目名称'],[p.role,'角色'],[p.challenge,'问题'],[p.work,'个人贡献'],[p.metric.trim()&&p.result,'结果指标'],[p.proof,'验证依据']].filter(([s])=>!s.trim()).map(([,label])=>label)
}
export async function resize(file:File){
  if(!['image/jpeg','image/png','image/webp'].includes(file.type)||file.size>10*1024**2)throw Error('请选 10 MB 以内的 JPG、PNG 或 WebP 图片。')
  const img=await createImageBitmap(file)
  try{
    const ratio=Math.min(1,1600/Math.max(img.width,img.height))
    const canvas=document.createElement('canvas')
    canvas.width=Math.max(1,Math.round(img.width*ratio))
    canvas.height=Math.max(1,Math.round(img.height*ratio))
    const ctx=canvas.getContext('2d')
    if(!ctx)throw Error('当前浏览器无法处理图片。')
    ctx.fillStyle='#fff'
    ctx.fillRect(0,0,canvas.width,canvas.height)
    ctx.drawImage(img,0,0,canvas.width,canvas.height)
    return canvas.toDataURL('image/jpeg',.86)
  }finally{img.close()}
}
