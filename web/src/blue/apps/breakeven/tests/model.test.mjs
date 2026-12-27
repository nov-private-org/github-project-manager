import {test} from 'node:test'
import assert from 'node:assert/strict'
import {calculate,examples,keys,scenario,sensitivity,isPlans,csv,valid} from '../model.ts'
const plan=Object.fromEntries(keys.map(k=>[k,0]))
const close=(a,b)=>assert(Math.abs(a-b)<1e-7,a+' != '+b)
test('买断和课程按每笔原价收平台费，退款不返获客履约成本',()=>{
  const p={...plan,sales:10,price:100,fee:5,refund:10,service:10,cac:15,setup:900,fixed:100,minutes:30,ops:5,build:30}
  for(const i of [1,2]){
    const r=calculate(p,i)
    assert.equal(r.rows[0].profit,-400)
    assert.equal(r.profit,5100)
    assert.equal(r.threshold,3)
    assert.equal(r.payback,2)
    assert.equal(r.hourly,34)
    assert.equal(r.hours,150)
  }
})
test('续费扣退款与流失，获客只计新增',()=>{
  const p={...plan,sales:10,refund:10,churn:20,cac:4,price:30}
  const r=calculate(p,0)
  close(r.rows[1].orders,17.2)
  close(r.rows[2].orders,22.384)
  assert.equal(r.sum('acquisition'),480)
  for(const key of ['churn','refund'])assert.equal(calculate({...p,[key]:100},0).sum('orders'),120)
})
test('保本量上下界与月账一致',()=>{
  examples.forEach((p,i)=>[0,1,2].forEach(j=>{
    const q=scenario(p,j)
    const r=calculate(q,i)
    assert(calculate({...q,sales:r.threshold},i).profit>=0)
    assert(calculate({...q,sales:r.threshold-1},i).profit<0)
    close(r.sum('profit'),r.profit)
  }))
})
test('无贡献不可覆盖固定费，无工时不计算时薪',()=>{
  const r=calculate({...plan,price:20,cac:20,fixed:1,sales:1},2)
  assert.equal(r.threshold,null)
  assert.equal(r.hourly,null)
  assert.equal(r.payback,undefined)
})
test('只改变单项并限制百分比',()=>{
  const changes=sensitivity({...plan,sales:1,price:100},1)
  const refund=changes.find(v=>v.k==='refund')
  assert.equal(refund.down,0)
  assert.equal(refund.up,-12)
  close(changes.find(v=>v.k==='price').up,120)
})
test('拒绝越界和损坏快照，CSV 有九组逐月账',()=>{
  assert(!valid('sales',1.5))
  assert(!valid('fee',101))
  assert(!valid('price',Infinity))
  assert(!isPlans([plan,plan,{}]))
  assert.equal(csv(examples).split('\r\n').filter(row=>row.split(',').length===13 && !row.startsWith('路径') && !row.startsWith('工具') && !row.startsWith('在线')).length,109)
})
test('零销量不显示回本，拒绝过小的非零工时',()=>{
  assert.equal(calculate(plan,0).payback,undefined)
  assert(!valid('minutes',1e-302))
  assert(valid('price',9.99))
})
