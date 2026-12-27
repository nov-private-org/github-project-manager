import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { csv,parse,header,stats,days,previousPeriod,issues,sample } from '../model.ts'

const row='场A,2026-10-02 16:15,10,200,0,10,0,8,2,300,'
const end='场A,2026-10-02 16:15,10,200,2,80,20,10,3,400,'
const next='场B,2026-10-03 16:15,5,70,0,40,0,1,1,100,'
const make=(...rows)=>parse([header,...rows].join('\r\n'))

test('逆序采样按分钟加权，点赞独立，观众不逐行相加',()=>{
 const s=make(end,row)
 assert.deepEqual(stats(s),{duration:10,uv:200,free:660,paid:160,peak:100,comments:18,shares:5,likes:700,avg:82,events:23})
 assert.match(issues(s[0])[0],/突变/)
})
test('跨场按时长合并，前期为紧邻的等长自然日',()=>{
 const s=make(next,end,row)
 assert.equal(stats(s).avg,68)
 assert.equal(stats(s).uv,270)
 assert.equal(days('2024-02-28','2024-03-01'),3)
 assert.deepEqual(previousPeriod(s,'2026-10-03','2026-10-03').list,[s[1]])
 assert.equal(previousPeriod(s,'2026-10-05','2026-10-01'),null)
})
test('文件样例、引号和逗号、公式防护',()=>{
 assert.deepEqual(parse(readFileSync(new URL('../sample.csv',import.meta.url),'utf8')),sample().slice(0,2))
 const list=make(row+'"测试,""发券"""')
 assert.equal(list[0].points[0].note,'测试,"发券"')
 list[0].title='=1+1'
 assert.equal(parse(csv(list))[0].title,"'=1+1")
 assert.deepEqual(parse(csv(list,false)),list)
})
test('重复和缺失采样、超界、错误日期、缺值、引号错误均阻止导入',()=>{
 for(const rows of [[row,row],[end],[row,end.replace(',2,80',',10,80')],[row.replace('10-02','02-30')],[row.replace(',8,',',,')],[row+'"错误'],[row,end.replace('200','201')],[row.replace('300','-1')]]){
   assert.throws(()=>make(...rows))
 }
})
test('零流量及采样不足、峰值超限、长间隔',()=>{
 const s=make('场B,2026-10-03 16:15,15,0,0,0,0,0,0,0,')
 assert.equal(stats(s).avg,0)
 assert.equal(issues(s[0]).length,2)
 assert.match(issues(make(row.replace('200','2'))[0])[0],/去重/)
})
import { reached } from '../model.ts'
test('达标累计与最长连续分钟不跨场',()=>{
 const s=make(next,end,row)
 assert.deepEqual(reached(s,40),{minutes:13,longest:8,count:2})
 assert.deepEqual(reached(s,10),{minutes:15,longest:10,count:2})
 assert.deepEqual(reached(s,101),{minutes:0,longest:0,count:0})
})
