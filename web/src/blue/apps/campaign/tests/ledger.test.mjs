import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {analyze,example,parse} from '../model.ts'
import {reconcile,orders,fields,demoLedger} from '../ledger.ts'
const fixture=name=>readFileSync(new URL(name,import.meta.url),'utf8')
const p={...example(),rows:parse(fixture('sample.csv')),cost:'60',demo:false}
const calc=(raw,plan=p)=>reconcile(plan,analyze(plan),raw)
test('两场样例核销守恒',()=>{
 const r=calc(demoLedger,example())
 assert.equal(r.sessions.length,2)
 assert.equal(r.total.net,423000)
 assert.equal(r.buckets.reduce((s,b)=>s+b.net,0),r.total.net)
 assert.equal(r.ratio,'1.43×')
})
test('全退、部分退款、待定、无效和待核实',()=>{
 const r=calc(fixture('cash.csv'))
 assert.deepEqual(r.buckets.map(x=>x.net),[0,12000,4000,0,0,0,8000])
 assert.equal(r.pending,1)
 assert.equal(r.total.net,24000)
 assert.equal(r.ratio,'2.00×')
})
test('先收款不追认；同线索多单分币相加',()=>{
 const raw=fields+'\n场,A,Anon02,2026-12-01,2,0,是\n场,B,Anon02,2026-12-15,0.1,0,是\n场,C,Anon02,2026-12-16,0.2,0,是'
 assert.equal(calc(raw).buckets[1].net,30)
 assert.equal(calc(raw).buckets.at(-1).net,200)
 for(const cost of ['','0'])assert.equal(calc(raw,{...p,cost}).ratio,'—')
})
test('重复、异常金额、异常日期、状态和危险编号',()=>{
 const row='场,A,Anon01,2026-12-15,5,0,是'
 for(const bad of [row+'\n'+row,row.replace('2026-12-15','2026-02-30'),row.replace('场','=1'),row.replace('是','1'),...['5,6','0,0','1,-1','1.001,0','1e3,0','NaN,0'].map(n=>row.replace('5,0',n))])
   assert.throws(()=>orders(fields+'\n'+bad))
})
