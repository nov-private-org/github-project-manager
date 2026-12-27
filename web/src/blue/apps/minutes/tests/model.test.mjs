import test from 'node:test'
import assert from 'node:assert/strict'
import {createDoc,compare,values,organize,markdown,sensitive,move} from '../model.ts'
test('示例的 7 个值和原句一致',()=>{
 const rows=createDoc().items.flatMap(compare)
 assert.equal(rows.length,7)
 assert(rows.every(x=>x.before===x.after))
})
test('空行与同一行多条记录保留行号',()=>{
 const items=organize('\n决定：通过；待办：负责人：小李，截止日期：2026-12-31 提交报告。\n是否推迟？\n背景：冬季')
 assert.deepEqual(items.map(t=>[t.line,t.kind]),[[2,'决定'],[2,'行动'],[3,'争议'],[4,'其他']])
 assert.equal(items[1].owner,'小李')
 assert.equal(items[1].due,'2026-12-31')
})
test('金额、时间、百分数、符号和中文数值',()=>{
 assert.deepEqual(values('12月20日 14:30，￥1,200.80 和 -8.5%，八万元'),['12月20日','14:30','￥1,200.80','-8.5%','八万元'])
})
test('重复、变化、遗漏、新增分开计数',()=>{
 const [item]=organize('预算：8万元，8万元，9万元')
 assert.deepEqual(compare({...item,text:'8万元，7万元'}),[{before:'8万元',after:'8万元'},{before:'8万元',after:'7万元'},{before:'9万元',after:''}])
 assert.equal(compare({...item,text:item.text+'，7元'}).at(-1).before,'')
})
test('移动后保留出处，导出转义 HTML',()=>{
 const d=createDoc()
 const changed=move(d,d.items[5],-1)
 assert.equal(changed.items[1].line,6)
 assert(markdown(changed,true).includes('原文 L6'))
 assert(!markdown(createDoc('<img src=x onerror=alert(1)>'),true).includes('<img'))
})
test('阻止常见敏感格式',()=>{
 for(const s of ['13800000000','demo@example.invalid','密码','Bearer demo','https://example.invalid'])assert(sensitive(s))
 assert(!sensitive('下周评审'))
})
test('修订仅继承唯一未改原句，重新定位行号',async()=>{
 const {revise}=await import('../model.ts')
 const d=createDoc('行动：提交报告。')
 d.items[0].done=true
 d.items[0].owner='小张'
 const updated=revise(d,'会议\n'+d.source,'会议')
 assert.equal(updated.items[1].line,2)
 assert(updated.items[1].done)
 assert.equal(updated.items[1].owner,'小张')
 assert(revise(d,d.source+d.source,'会议').items.every(t=>!t.done))
 assert(!revise(d,'行动：提交周报。','会议').items[0].done)
})
