import test from 'node:test'
import assert from 'node:assert/strict'
import {example,blank,empty,csv,forecast,parseBook,duration} from '../model.ts'

test('示例与逐月账一致，期初只扣一次',()=>{
  const [job,remote,studio]=example.plans.map(p=>forecast(example,p,false))
  assert.equal(job.net,198000)
  assert.equal(remote.net,155400)
  assert.equal(job.rows[11].bonus,42000)
  assert.equal(job.rows[0].bonus,0)
  assert.deepEqual(studio.balances.slice(0,4),[150000,136000,122000,114000])
  assert.equal(studio.net,-39000)
  assert.equal(studio.hours,3016)
  assert.equal(studio.minimum,103200)
  assert.equal(studio.annualGap,3250)
  assert.equal(studio.breakEven,14000)
  assert.equal(studio.sustainable,7)
  assert.equal(studio.triggers.length,0)
})
test('压力取消奖金、削减浮动、增加两项支出，收入与余额分别触发',()=>{
  const r=forecast(example,example.plans[2],true)
  assert.equal(r.rows[2].income,3000)
  assert.equal(r.living+r.cost,15400)
  assert.equal(r.net,-135300)
  assert.deepEqual(r.triggers.map(t=>t.month),[8,9])
  assert.equal(forecast(example,example.plans[0],true).bonus,0)
})
test('负余额、相等边界、12个月空窗、压力舍入',()=>{
  const p={...blank,delay:12,variable:800,initial:1,cost:50}
  const r=forecast({...empty,inflation:13},p,true)
  assert.equal(r.cost,57)
  assert.equal(r.deficit,0)
  assert.equal(r.triggers[0].month,0)
  assert.equal(r.rows[11].income,0)
  const z=forecast({...empty,cash:10,living:5},blank,false)
  assert.equal(z.triggers[0].month,2)
  assert.equal(duration(z.deficit),'2 个完整月')
  assert.equal(duration(-1),'至少 12 个月')
})
test('快照校验和导出转义',()=>{
  assert.deepEqual(parseBook(JSON.stringify(example)),example)
  for(const bad of ['{','null','[]',JSON.stringify({...example,cash:-1}),JSON.stringify({...example,plans:[{...blank,name:'a',hours:0}]})])assert.throws(()=>parseBook(bad))
  const data=csv({...empty,plans:[{...blank,name:'=1,"2"'}]})
  assert.ok(data.includes('"\'=1,""2"""'))
  assert.equal(data.split('\r\n').filter(line=>line.startsWith('"压力"')).length,14)
})
test('真实未兑现路径与概率加权余额分开',()=>{
  const r=forecast({...empty,cash:100}, {...blank,bonus:200,probability:50,payout:2,cost:10},false)
  assert.equal(r.minimum,80)
  assert.equal(r.minimumWithoutBonus,-20)
})
