import test from 'node:test'
import assert from 'node:assert/strict'
import {gap,duplicates,pairKey,baseline,samples,empty} from '../model.ts'
import {parse,exportCSV} from '../io.ts'
test('猎头掩码、同义职位、跨城市、人工排除和合并',()=>{
 const jobs=samples()
 const [m]=duplicates(jobs,[])
 assert.equal(m.score,91)
 assert.equal(duplicates(jobs,[pairKey(m.b,m.a)]).length,0)
 assert.equal(duplicates([m.a,{...m.b,parent:m.a.id}],[]).length,0)
 assert.equal(duplicates([m.a,{...m.a,id:'b',city:'北京'}],[]).length,0)
 assert.equal(duplicates([m.a,{...m.b,city:'Hangzhou',pay:'2.8-3.5万'}],[])[0].score,91)
})
test('技能别名、去重与向上取整，没填技能时不推断',()=>{
 assert.equal(gap(empty,baseline).weeks,null)
 assert.deepEqual(gap({...empty,skills:'Java, JAVA、SpringBoot, Kafka, K8s,Kubernetes, Go'},baseline).missing,['Kafka','K8s','Go'])
 assert.equal(gap({...empty,skills:'JavaScript'},baseline).weeks,2)
})
test('粘贴中英文岗位及多段描述',()=>{
 const rows=parse('岗位：后端\n公司：星海\n城市：上海\nJD：Java 和 SpringBoot\n\nRedis\n---\nEngineer\nLocation: Berlin\nJavaScript','JD')
 assert.equal(rows.length,2)
 assert.equal(rows[0].skills,'Java, Spring Boot, Redis')
 assert.equal(rows[1].skills,'JavaScript')
 assert.equal(rows[1].city,'Berlin')
 assert.equal(parse('岗位：Java\n状态：面试中\n\nJava 开发','JD')[0].status,'面试中')
})
test('CSV 中文表头、换行、引号、公式防护及错误报告',()=>{
 const [j]=parse('title,company,description\nJava,Acme,"hello, ""world""\nline2"','CSV')
 assert.equal(j.jd,'hello, "world"\nline2')
 const [row]=parse(exportCSV([{...j,company:'=10+10'}]),'CSV')
 assert.equal(row.company,"'=10+10")
 assert.equal(row.jd,j.jd)
 for(const raw of ['','company\nA','title\n"oops','title,date\nJava,2025-02-29','岗位\nx,y','title,status\nJava,ok'])assert.throws(()=>parse(raw,'CSV'))
})
test('匿名长描述相同的重复 JD，城市冲突仍优先排除',()=>{
 const pair=parse(['Java 开发\n负责某业务订单系统的设计和交付，支持大促扩容。','Java 工程师\n负责某业务订单系统的设计和交付，支持大促扩容。'].join('\n---\n'),'JD')
 assert.equal(duplicates(pair,[]).length,1)
 pair[0].city='Berlin'
 pair[1].city='London'
 assert.equal(duplicates(pair,[]).length,0)
})
import {summarize,sorted,anonymous} from '../sources.ts'
test('同岗多方与同人重复，面试不转移，导出不带身份',()=>{
 const a={...empty,id:'a',agent:'甲',source:'官网',title:'私有职位'}
 const b={...a,id:'b',agent:'乙',parent:'a',status:'已结束',history:'面试中'}
 const input=[a,b,{...b,id:'c'},...samples()]
 const rows=summarize(input,true)
 assert.equal(rows.length,2)
 assert.equal(rows[0].unique,1)
 assert.equal(rows[0].rate,null)
 assert.equal(rows[1].repeated,2)
 assert.equal(rows[1].applied,1)
 assert.equal(rows[1].interviews,1)
 assert.equal(summarize(input,false).length,1)
 assert.equal(sorted(rows,'rate',false)[0].rate,1)
 assert.doesNotMatch(anonymous(rows),/甲|乙|官网|私有职位/)
})
test('来源代号兼容与历史进展校验',()=>{
 const jobs=parse('岗位,来源,HR,历史进展\nJava,内推,代号,已投递','CSV')
 assert.equal(summarize(jobs,true)[0].label,'猎头 · 代号')
 assert.equal(summarize([{...empty}],true)[0].label,'未注明')
 assert.throws(()=>parse('岗位,历史进展\nJava,猜测','CSV'))
})
