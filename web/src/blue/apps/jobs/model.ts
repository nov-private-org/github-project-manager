export const states = ['有意向','已投递','面试中','已录用','已结束']
export type Job = {
 id:string; title:string; company:string; city:string; pay:string; skills:string; jd:string
 agent:string; history:string; status:string; date:string; source:string; note:string; sample:boolean; parent:string
}
export type Profile = {skills:string; hours:number; effort:number}
export const empty:Job={id:'',title:'',company:'',city:'',pay:'',skills:'',jd:'',agent:'',history:'',status:states[0],date:'',source:'',note:'',sample:false,parent:''}
export function day(offset=0){
 const d=new Date()
 d.setDate(d.getDate()+offset)
 return [d.getFullYear(),String(d.getMonth()+1).padStart(2,'0'),String(d.getDate()).padStart(2,'0')].join('-')
}
export const baseline={skills:'Java, Spring Boot, MySQL, Redis, Git',hours:8,effort:12}
export function samples():Job[]{
 return [
 ['Java 后端工程师','云帆科技','杭州','25–40K','Java, Spring Boot, MySQL, Redis, Kafka, Docker','打造电商订单中心，参与高并发交易链路优化与消息队列治理。','有意向','公司官网',''],
 ['高级 Java 开发','星河支付','上海','30–50K','Java, Spring Boot, Redis, Kafka, Kubernetes, Elasticsearch','负责支付清结算系统，保障高可用和数据一致性。','面试中','内推',day()],
 ['Backend Engineer','Northwind','Singapore','S$9–12K/月','Java, Spring Boot, MySQL, AWS, Docker','Maintain cloud services and deploy Java applications.','已投递','LinkedIn',day(2)],
 ['Java 后端开发','云*科技（猎头）','杭州市','26–40K','Java, Spring Boot, Redis, MySQL, Kafka, Docker','电商订单中心研发，优化交易链路与消息队列。','有意向','猎头推荐',''],
 ['Java 中间件工程师','山海互联','深圳','28–45K','Java, Redis, Netty, Kafka, ZooKeeper','维护内部 RPC 框架和分布式服务。','已投递','招聘网站',day(-1)],
 ['Java Developer','Pine Labs Demo','Berlin','€75–95K/年','Java, Spring Boot, Git, PostgreSQL','Build APIs for European merchants.','有意向','LinkedIn',''],
 ['Java 应用工程师','青禾软件','北京','22–32K','Java, Spring Boot, MySQL, Git','开发企业内部业务系统。','已结束','公司官网','']
 ].map(([title,company,city,pay,skills,jd,status,source,date],i)=>({...empty,title,company,city,pay,skills,jd,status,source,date,id:'example'+i,sample:true}))
}
const normalize=(s:string)=>s.normalize('NFKC').toLowerCase().replace(/[\s，,。·_()（）./-]/g,'')
const key=(s:string)=>normalize(s).replace(/^k8s$/,'kubernetes').replace(/^springboot\d+$/,'springboot').replace(/^postgres$/,'postgresql')
export function list(s:string){
 const seen=new Set<string>()
 return s.split(/[,，、;；|/\n]+/).map(x=>x.trim()).filter(x=>{
  const k=key(x)
  if(!k||seen.has(k))return false
  seen.add(k)
  return true
 })
}
export function gap(j:Job,p:Profile){
 const have=list(p.skills).map(key), all=list(j.skills), missing=all.filter(x=>!have.includes(key(x)))
 return {all,missing,known:all.filter(x=>!missing.includes(x)),weeks:all.length?Math.ceil(missing.length*p.effort/p.hours):null}
}
function overlap(a:string[],b:string[]){
 const A=new Set(a),B=new Set(b)
 return [...A].filter(k=>B.has(k)).length/Math.max(1,new Set([...A,...B]).size)
}
const companyKey=(s:string)=>normalize(s).replace(/猎头|推荐|代招|有限责任公司|股份有限公司|有限公司|公司|科技|集团|inc$|ltd$|[＊*某?]+/g,'').replace(/^(保密|匿名|大厂|未知|unknown|confidential)$/,'')
const cityKey=(s:string)=>normalize(s).replace(/市$/,'').replace(/^shanghai$/,'上海').replace(/^beijing$/,'北京').replace(/^hangzhou$/,'杭州').replace(/^shenzhen$/,'深圳').replace(/^remote$/,'远程')
const role=(s:string)=>normalize(s).replace(/高级|资深|senior|junior|软件|software|开发|工程师|developer|engineer|招聘/g,'').replace(/backend|服务端/g,'后端')
function salary(s:string){
 const v=s.toLowerCase().replace(/,/g,'')
 const nums=[...v.matchAll(/(\d+(?:\.\d+)?)\s*([k万千]?)/g)].slice(0,2)
 const scale=(unit:string)=>unit==='万'?10000:unit?1000:1
 const values=nums.map(m=>Number(m[1])*scale(m[2]||nums[1]?.[2]||nums[0][2]))
 const currency=v.match(/s\$|sgd|usd|\$|€|eur|£|gbp|jpy|hkd/)?.[0]||'cny'
 return {unit:currency+(/年|year|annual|yr/.test(v)?'y':'m'),low:values[0],high:values[1]??values[0]}
}
function signature(j:Job){
 return {c:companyKey(j.company),city:cityKey(j.city),r:role(j.title)||normalize(j.title),pay:salary(j.pay),skills:list(j.skills).map(key),jd:normalize(j.jd)}
}
type Signature=ReturnType<typeof signature>
function compare(a:Signature,b:Signature){
 if(a.city&&b.city&&a.city!==b.city)return
 const city=!!a.city&&a.city===b.city
 const contained=a.c.includes(b.c)||b.c.includes(a.c)
 const c=!a.c||!b.c?0:a.c===b.c?1:Math.max(overlap([...a.c],[...b.c]),contained?0.65:0)
 const r=a.r===b.r?1:overlap([...a.r],[...b.r])
 const skills=overlap(a.skills,b.skills)
 const pay=a.pay.unit===b.pay.unit&&Math.max(a.pay.low,b.pay.low)<=Math.min(a.pay.high,b.pay.high)
 const identical=a.jd.length>=12&&a.jd===b.jd
 const score=Math.max(identical?85:0,Math.round(c*25+Number(city)*20+r*25+Number(pay)*10+skills*20))
 if(r<0.45||score<65||(!c&&!city&&!identical))return
 return {score,reasons:[...(identical?['描述一致']:[]),c===1?'公司一致':c>0?'公司近似':'公司待核',city?'同城':'城市待核',r===1?'职位相符':'职位近似',pay?'薪资重叠':'薪资待核','技能重合 '+Math.round(skills*100)+'%']}
}
export const pairKey=(a:Job,b:Job)=>[a.id,b.id].sort().join('|')
export function duplicates(rows:Job[],ignored:string[]){
 const pool=rows.filter(x=>!x.parent).map(j=>({j,s:signature(j)})), skip=new Set(ignored)
 const result=[]
 for(let i=0;i<pool.length;i++)for(let k=i+1;k<pool.length;k++){
  const a=pool[i],b=pool[k]
  const match=compare(a.s,b.s)
  if(match&&!skip.has(pairKey(a.j,b.j)))result.push({...match,a:a.j,b:b.j})
 }
 return result.sort((x,y)=>y.score-x.score)
}
