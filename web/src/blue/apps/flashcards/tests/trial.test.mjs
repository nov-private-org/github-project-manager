import assert from 'node:assert/strict'
import {test} from 'node:test'
import {create,read,backup,samples} from '../model.ts'
import {begin,activity,activeClock,metrics,reuse,measured,csv} from '../trial.ts'
const time=new Date(2026,11,27,11).getTime()
const make=()=>({...create('=SUM(1,2)','私密：讲义'),trial:begin([],3,1,time)})
test('连续真实操作合并，跨材料共用同一学习者，模式分开',()=>{
 const d=make()
 d.trial=activity([d],d.trial,'card',time+5000)
 const b={...make(),trial:begin([d],1,0,time+7000)}
 assert.deepEqual(reuse([d,b],'visits'),{started:1,returned:0})
 b.trial=activity([d,b],b.trial,'quiz',time+1807000)
 assert.deepEqual(reuse([d,b],'visits'),{started:1,returned:1})
 assert.equal(reuse([d,b],'card').returned,0)
 b.trial=activity([d,b],b.trial,'card',time+1808000)
 assert.equal(reuse([d,b],'card').returned,1)
 assert.deepEqual(reuse([d,b,make()],'visits'),{started:2,returned:1})
})
test('前台计时扣除失焦及空闲，重新活动后恢复',()=>{
 const t=activeClock(0,true)
 assert.equal(t(5000,false),5000)
 assert.equal(t(25000,true),5000)
 assert.equal(t(70000,true,true),35000)
 assert.equal(t(71000,true),36000)
})
test('不含文字、旧版、示例；缺手工数据留空，修改按题去重',()=>{
 const d=make()
 assert.equal([...samples(),create('历史','a:b')].filter(measured).length,0)
 Object.assign(d.items[0].card,{checks:3,edits:2,ms:4500,correction:3000})
 assert.deepEqual(metrics([d],'card'),{checked:1,edited:1,ms:4500,correction:3000,retained:1})
 const rows=csv([...samples(),d]).split('\r\n')
 assert.equal(rows.length,3)
 assert.equal(rows[1].split(',')[10],'')
 assert.doesNotMatch(rows.join(''),/私密|讲义|SUM/)
 d.trial.manual.card=6000
 assert.deepEqual(read(backup([d])),[d])
 d.trial.manual.card=-3
 assert.throws(()=>read(backup([d])))
 d.trial.learner='=malicious'
 d.trial.manual.card=20
 assert.throws(()=>read(backup([d])))
})
