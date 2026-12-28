export const sections = {bio:'个人简介',work:'工作经历',projects:'项目经历',education:'教育背景',skills:'专业技能'}
export type Section = keyof typeof sections
export const keys = Object.keys(sections) as Section[]
export const colors = ['#2359c4','#14253e','#08776e','#7246b6','#ae492e']
export const statuses = ['已投递','获邀面试','面试后未过','收到录用','简历未过','收到回音'] as const
export type RecordItem = {company:string,date:string,status:typeof statuses[number]}
export type Resume = Record<Section,string> & {
 name:string,role:string,city:string,phone:string,email:string,link:string,label:string,jd:string,terms:string,
 order:Section[],color:string,compact:boolean,classic:boolean,logs:RecordItem[],sample:boolean
}
export function blank():Resume {
 return {name:'',role:'',city:'',phone:'',email:'',link:'',label:'新简历',jd:'',terms:'',order:keys,color:colors[0],compact:false,classic:false,logs:[],sample:false,bio:'',work:'',projects:'',education:'',skills:''}
}
export function example():Resume {
 return {...blank(),sample:true,label:'产品设计师',name:'林知夏',role:'产品设计师',city:'上海',phone:'138 0000 0000',email:'zhixia@example.com',
 bio:'5 年数字产品设计经验，专注于 B 端协作工具与移动端体验。擅长从用户研究中识别关键问题，将复杂的业务流程转化为清晰的交互方案。',
 work:`远川科技  ·  高级产品设计师 | 2023.06 — 至今
负责团队协作平台从需求调研到设计交付的全流程，服务 120+ 家企业客户。
重构新手引导路径，通过 3 轮可用性测试，将首次任务完成率从 62% 提升至 84%。
搭建跨端设计系统，沉淀 68 个通用组件，减少约 30% 的重复设计工作。

青屿数字  ·  UI 设计师 | 2020.07 — 2023.05
主导移动端会员中心改版，梳理 12 个核心场景，会员权益领取率提升 18%。
与研发团队协作完善设计验收流程，建立组件状态与异常场景规范。`,
 projects:`Flow  ·  协作工作台改版 | 2024.03 — 2024.08
访谈 16 位项目负责人，定位跨项目进度难追踪、任务切换频繁两个核心问题。
使用 Figma 制作高保真原型，重新组织看板信息层级，常用操作从 5 步缩短至 2 步。`,
 education:'江南大学  ·  视觉传达设计  ·  本科 | 2016.09 — 2020.06',
 skills:'交互设计、用户研究、原型设计、设计系统、可用性测试、Figma、Sketch、Photoshop',
 jd:'负责 B 端产品的交互设计与体验优化，熟练使用 Figma。具备用户研究、原型设计和设计系统经验，掌握数据分析，熟悉 A/B 测试和 SQL。'}
}
export const lexicon='交互设计 用户研究 原型设计 设计系统 数据分析 可用性测试 用户体验 产品规划 项目管理 需求分析 竞品分析 团队管理 增长策略 用户增长 内容运营 活动策划 数据可视化 机器学习 深度学习 大模型 分布式 微服务 接口设计 自动化测试 品牌设计 英语 沟通能力 跨部门协作'.split(' ')
export function extract(jd:string) {
 const words = [...lexicon.filter(x=>jd.includes(x)),...(jd.match(/A\s*\/\s*B\s*测试|[A-Za-z][\w+#.-]*/gi)||[]).filter(x=>x.length<=60&&(x.length>1||/[CR]/.test(x)))]
 const unique=new Map<string,string>()
 for(const word of words){
  const key=word.toLowerCase()
  if(!unique.has(key))unique.set(key,word)
  if(unique.size===40)break
 }
 return [...unique.values()]
}
export function termsFor(r:Resume){
 return r.terms.trim()?Array.from(new Set(r.terms.split(/[,，、;；\n]/).map(t=>t.trim()).filter(t=>t&&t.length<=60))).slice(0,40):extract(r.jd)
}
export function has(body:string,t:string){
 return new RegExp((/^[a-z]/i.test(t)?'(?<![a-z0-9])':'')+t.replace(/\s+/g,' ').replace(/[.*+?^${}()|[\]\\]/g,'\\$&')+(/[a-z]$/i.test(t)?'(?![a-z0-9])':''),'i').test(body.replace(/\s+/g,' '))
}
export function rankEvidence<T>(lines:T[], terms:string[], text:(line:T)=>string):T[] {
 return lines.map(x=>({x,n:terms.filter(t=>has(text(x),t)).length})).sort((a,b)=>b.n-a.n).map(o=>o.x)
}
export function tailor(r:Resume,label:string,role:string,jd:string):Resume {
 const copy={...r,label,role,jd,terms:r.jd===jd?r.terms:'',logs:[]}
 const terms=termsFor(copy)
 function sort(lines:string[]){
  return rankEvidence(lines,terms,line=>line)
 }
 for(const key of ['projects','work'] as const){
  const entries=r[key].split(/\n\s*\n/).map(block=>{
   const [title,...lines]=block.split('\n')
   return [title,...sort(lines)].join('\n')
  })
  copy[key]=(key==='projects'?sort(entries):entries).join('\n\n')
 }
 copy.skills=sort(r.skills.split(/[、,，\n]/)).join('、')
 return copy
}
export function stats(r:Resume){
 const total=r.logs.length
 const interviews=r.logs.filter(l=>statuses.slice(1,4).includes(l.status)).length
 return {total,interviews,rate:total?Math.round(interviews/total*100)+'%':'—'}
}
export function parse(raw:string):Resume[]{
 const arr:unknown=JSON.parse(raw)
 if(!Array.isArray(arr)||!arr.length||!arr.every(r=>r&&Object.entries(blank()).every(([k,v])=>typeof r[k]===typeof v)
 &&colors.includes(r.color)&&Array.isArray(r.order)&&r.order.length===keys.length&&keys.every(k=>r.order.includes(k))
 &&Array.isArray(r.logs)&&r.logs.every((l:RecordItem)=>l&&typeof l.company==='string'&&typeof l.date==='string'&&statuses.includes(l.status))))throw Error()
 return arr.map(r=>Object.fromEntries(Object.keys(blank()).map(k=>[k,r[k]])) as Resume)
}
