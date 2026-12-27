import {test} from 'node:test'
import assert from 'node:assert/strict'
import {blank,valid,forecast,samples,sensitivity,imported,csv} from '../model.ts'

const p={...blank,start:100,cap:400,growth:100,margin:80,variable:10,fixed:80,cost:50,cash:40,share:50,loss:80,month:2,rate:0}
test('第 0 月扣支出，逐月结转，可复算净现值',()=>{
  const a=forecast(p)
  assert.equal(a.rows.length,36)
  assert.equal(a.top,'3 月')
  assert.deepEqual(a.rows[0],{m:1,income:100,gross:80,fees:90,profit:-10,balance:-20,pv:-10})
  assert.equal(a.gap,20)
  assert.equal(a.rows[1].balance,40)
  assert.equal(a.value,-50-10+60+34*200)
  assert.equal(a.rows.at(-1).balance,a.value+p.cash)
  assert.equal(a.ceiling,200)
})
test('冲击永久折减，固定费和冲击前数据不变',()=>{
  const b=forecast(p,true)
  assert.deepEqual(b.rows[0],forecast(p).rows[0])
  assert.equal(b.rows[1].income,120)
  assert.equal(b.rows.at(-1).profit,88)
  assert.equal(b.limit,88)
  assert.equal(forecast({...p,share:100,loss:100,month:1},true).value,-50-80*36)
})
test('折现按有效年利率，初始资金不影响价值',()=>{
  const q={...p,rate:20}
  assert.equal(forecast(q).rows[11].pv,200/1.2)
  assert.equal(forecast(q).value,forecast({...q,cash:5}).value)
})
test('边界、负贡献与预测窗口',()=>{
  assert.equal(forecast({...p,growth:0}).top,'无法到顶')
  assert.equal(forecast({...p,start:0}).top,'无法到顶')
  assert.equal(forecast({...p,start:p.cap}).top,'1 月')
  assert.equal(forecast({...p,growth:1}).top,'>36 月')
  assert.equal(forecast({...p,margin:5}).ceiling,-80)
  assert.equal(forecast(blank).top,'未设')
  for(const sample of samples)assert.ok(valid(sample))
  for(const bad of [{month:1.2},{month:37},{cash:NaN},{cap:1},{loss:101},{note:null}])assert.ok(!valid({...p,...bad}))
})
test('单因素敏感性限制百分比与收入上限',()=>{
  const q={...p,start:400}
  const tests=sensitivity(q)
  assert.equal(tests.find(x=>x.k==='growth').high.x,100)
  assert.equal(tests.find(x=>x.k==='cap').low.x,400)
  assert.ok(tests.find(x=>x.k==='share').high.value<forecast(q,true).value)
})
test('盈亏摘要负利润与无法识别的摘要',()=>{
  const x=imported('示例 · 首年流水 ¥12,000，税前利润 −¥1,200，工时 150 小时。')
  assert.equal(x.fixed,1100)
  assert.equal(forecast(x).rows[0].profit,-100)
  assert.equal(imported('unknown').cap,0)
})
test('CSV 引号、公式前缀和两个情景',()=>{
  const text=csv([{...p,name:' =SUM(2,2)',note:'@a"b'}])
  assert.ok(text.includes("'=SUM(2,2)"))
  assert.ok(text.includes("'@a\"\"b"))
  assert.equal(text.split('\r\n').length,78)
})
