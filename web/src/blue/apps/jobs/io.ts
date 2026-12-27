import {empty,states,list,type Job} from './model.ts'
export const columns={title:'岗位',company:'公司',city:'城市',pay:'薪资',skills:'技能',jd:'JD',source:'来源',status:'状态',date:'下次跟进',note:'备注',agent:'猎头代号',history:'历史进展'}
type Field=keyof typeof columns
const fields=Object.keys(columns) as Field[]
const aliases:Record<Field,string[]>={
 title:['职位','职位名称','岗位名称','job title','position','role'],company:['公司名称','企业','employer'],city:['地点','工作地点','location'],pay:['薪酬','薪水','salary'],skills:['技术栈','技术要求','技能要求','tech stack'],jd:['描述','岗位描述','职位描述','description','job description'],source:['渠道','链接','url'],status:['阶段','stage'],date:['跟进日期','跟进','follow up'],note:['notes'],agent:['猎头','hr','recruiter'],history:['progress']
}
function field(s:string){
 const k=s.trim().toLowerCase()
 return fields.find(f=>[f,columns[f].toLowerCase(),...aliases[f]].includes(k))
}
function csv(text:string){
 const rows:string[][]=[]
 let row:string[]=[],value='',quote=false
 for(let i=0;i<text.length;i++){
  const ch=text[i]
  if(ch==='"'){
   if(quote&&text[i+1]==='"'){value+='"';i++}
   else quote=!quote
  }else if(!quote&&(ch===','||ch==='\n')){
   row.push(value.trim())
   value=''
   if(ch==='\n'){if(row.some(Boolean))rows.push(row);row=[]}
  }else value+=ch
 }
 if(quote)throw Error('CSV 引号未闭合')
 row.push(value.trim())
 if(row.some(Boolean))rows.push(row)
 return rows
}
const dictionary=['Java','Spring Boot','Spring Cloud','MySQL','Redis','Kafka','RabbitMQ','Docker','Kubernetes','K8s','PostgreSQL','MongoDB','Elasticsearch','Netty','Git','Jenkins','AWS','Azure','GCP','Python','Go','Linux','Vue','React','SQL','JavaScript','TypeScript','微服务','分布式','高并发','英语','MyBatis','Dubbo','JUnit','Flink','Spark','JVM','Hadoop','Nginx','Maven','Rust','Oracle','Scala','ZooKeeper']
function parseBlock(block:string){
 const j={...empty,status:''}
 const lines=block.trim().split('\n')
 const body:string[]=[]
 for(const line of lines){
  const parts=line.match(/^\s*([^:：]{1,24})[:：]\s*(.*)$/)
  const f=parts&&field(parts[1])
  if(parts&&f&&!j[f])j[f]=parts[2].trim()
  else body.push(line)
 }
 if(!j.title)j.title=body.shift()?.trim()||''
 j.jd=[j.jd,...body].join('\n').trim()
 const full=j.title+' '+j.jd
 if(!j.skills)j.skills=list(dictionary.filter(x=>new RegExp(/[a-z]/i.test(x)?'\\b'+x.replace(' ','\\s*')+'\\b':x,'i').test(full)).join(',')).join(', ')
 if(!j.city)j.city=full.match(/北京|上海|杭州|深圳|广州|成都|苏州|南京|武汉|远程|Remote|Singapore|London|Berlin|New York/i)?.[0]||''
 if(!j.pay)j.pay=full.match(/(?:[€$£]|USD\s*)?\d+(?:\.\d+)?[kK万千]?\s*[-~至–]\s*\d+(?:\.\d+)?[kK万千](?:[·/]\d+薪|\/(?:年|月))?/i)?.[0]||''
 return j
}
export function parse(raw:string,mode:'JD'|'CSV'){
 const text=raw.replace(/^\uFEFF/,'').replace(/\r\n?/g,'\n').trim()
 if(!text)throw Error('请先输入岗位内容')
 if(text.length>500000)throw Error('单次最多 50 万字符')
 let jobs:Job[]
 if(mode==='CSV'){
  const [first,...rows]=csv(text)
  const header=first?.map(field)||[]
  if(!header.includes('title'))throw Error('CSV 首行需要「岗位」或 title 列')
  if(!rows.length)throw Error('表头下没有岗位')
  jobs=rows.map((row,i)=>{
   if(row.length!==header.length)throw Error('第 '+(i+1)+' 条列数与表头不一致，含逗号的字段请用双引号包裹')
   const j={...empty,status:''}
   header.forEach((f,k)=>{if(f)j[f]=row[k]})
   return j
  })
 }else{
  const split=/^\s*(?:-{3,}|={3,})\s*$/m
  jobs=text.split(split.test(text)?split:/\n[ \t]*\n+/).filter(s=>s.trim()).map(parseBlock)
 }
 if(!jobs.length||jobs.length>300)throw Error('请一次导入 1 至 300 条岗位')
 return jobs.map((j,i)=>{
  if(!j.title.trim())throw Error('第 '+(i+1)+' 条缺少岗位名称')
  if(j.date&&(!/^\d{4}-\d{2}-\d{2}$/.test(j.date)||isNaN(Date.parse(j.date))||new Date(j.date).toISOString().slice(0,10)!==j.date))throw Error('第 '+(i+1)+' 条日期应为有效的 YYYY-MM-DD')
  if(j.history&&!['已投递','面试中'].includes(j.history))throw Error('第 '+(i+1)+' 条历史进展仅支持已投递、面试中或留空')
  if(j.status&&!states.includes(j.status))throw Error('第 '+(i+1)+' 条状态应为 '+states.join('、'))
  return {...j,status:j.status||states[0],id:crypto.randomUUID()}
 })
}
export function exportCSV(rows:Job[]){
 const escape=(s:string)=>'"'+(/^[\s\u0000-\u001f]*[=+@-]/.test(s)?"'":"")+s.replaceAll('"','""')+'"'
 return '\uFEFF'+[Object.values(columns).join(','),...rows.map(j=>fields.map(f=>escape(j[f])).join(','))].join('\r\n')
}
