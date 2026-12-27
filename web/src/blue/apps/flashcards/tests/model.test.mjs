import {test} from 'node:test'
import assert from 'node:assert/strict'
import {create,extract,day,backup,grade,submit,stats,read,tsv,samples} from '../model.ts'
test('按原行回查、跳过无分隔和重复、区分显式分隔',()=>{
 const pairs=extract('标题\n\n行为：反应\n行为：反应\n00:05 惯性是保持运动状态的性质\nhttps://example.org')
 assert.deepEqual(pairs.map(i=>[i.line,i.card.q,i.quiz.a]),[[3,'行为','行为'],[5,'惯性','惯性']])
})
test('四级间隔，重复评分会延长，忘记后重置',()=>{
 const i=extract('a:b')[0]
 const date=new Date()
 assert.deepEqual([0,1,2,3].map(n=>grade(i,n,date).due-date.getTime()),[600000,day,3*day,7*day])
 const next=grade(grade(i,2),2)
 assert.equal(next.interval,6*day)
 assert.equal(grade(next,0).interval,600000)
})
test('错题仅来自提交，答对移出，累计错次仍保留',()=>{
 const i=extract('ABC:b')[0]
 assert.throws(()=>submit(i,'  '))
 assert.equal(i.wrong,'')
 const bad=submit(i,'我写的')
 assert.equal(bad.wrong,'我写的')
 const good=submit(bad,' ａbc ')
 assert.deepEqual([good.wrong,good.misses,good.attempts],['',1,2])
})
test('不同模式独立，按讲义而非题数计跨日使用',()=>{
 const d=create('A','x:y\na:b')
 const a=new Date(2026,2,1,12)
 d.items=d.items.map(i=>grade(i,1,a))
 assert.equal(stats([d],'card').returned,0)
 assert.equal(stats([d],'quiz').started,0)
 d.items[1]=grade(d.items[1],2,new Date(2026,2,2,12))
 assert.equal(stats([d],'card').returned,1)
})
test('备份回读和拒绝损坏的结构，TSV 含出处及转义',()=>{
 const ds=samples()
 assert.deepEqual(read(backup(ds)),ds)
 ds[0].items[0].wrong='伪造'
 assert.throws(()=>read(backup(ds)))
 assert.throws(()=>read('{}'))
 const out=tsv(create('原文','引号："一"'))
 assert.match(out,/"引号"\t"""一"" （原文 · 第 1 行）"/)
})
