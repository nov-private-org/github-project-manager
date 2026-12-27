import test from 'node:test'
import assert from 'node:assert/strict'
import {summary,sign,verify,uid,now,csv,money} from '../model.ts'
const base={id:uid(),title:'测试',options:['A','B','C'],answers:[],records:[]}
const answer=(rank,price)=>({poll:base.id,id:uid(),at:now(),rank,price,intent:2,note:' +SUM(1,2)'})
test('全排序计分、首选预算中位数、意向与成交分开',()=>{
 const p={...base,answers:[answer([0,2,1],12),answer([0,1,2],16),answer([1,0,2],35)],
 records:[{kind:'购买',item:2,amount:0.1},{kind:'购买',item:1,amount:0.2},{kind:'商单',item:1,amount:12}]}
 const result=summary(p)
 assert.deepEqual(result.rows.map(r=>r.scores),[8,6,4])
 assert.deepEqual(result.rows.map(r=>r.median),[14,35,null])
 assert.deepEqual(result.rows.map(r=>r.paid),[0,1,1])
 assert.equal(result.willing,3)
 assert.equal(result.sales,0.3)
 assert.equal(result.deals,12)
 assert.equal(summary(base).count,0)
})
test('即使重新计算摘要也拒绝无效字段',async()=>{
 const a=answer([0,1,2],0)
 assert.equal((await verify({...a,signature:await sign(a)},base)).id,a.id)
 for(const change of [{price:-1},{price:1.234},{note:7},{note:'x'.repeat(501)},{at:'x'},{rank:[1,1,0]},{rank:[0,1]},{intent:3},{id:'bad'}]){
  const altered={...a,...change}
  await assert.rejects(verify({...altered,signature:await sign(altered)},base))
 }
 assert(money(99999999))
 assert(!money(Infinity))
})
test('CSV 处理引号、潜在公式和换行',()=>{
 const result=csv({...base,title:'试"卷\n一',answers:[answer([0,2,1],12)]})
 assert(result.includes('试""卷\n一'))
 assert(result.includes("' +SUM(1,2)"))
})
