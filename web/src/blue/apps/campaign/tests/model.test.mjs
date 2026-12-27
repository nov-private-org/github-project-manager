import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {analyze,parse,build,example,header,csv,evidence,shift} from '../model.ts'
const rows=parse(readFileSync(new URL('sample.csv',import.meta.url),'utf8'))
const base={...example(),rows,demo:false}
test('首次有效跨窗口去重，冲突待定',()=>{
 const a=analyze(base)
 assert.deepEqual([a.pre,a.post,a.duplicates,a.delta],[1,2,1,1])
 assert.deepEqual(a.stats.map(x=>x.post),[0,1,1])
 assert.equal(a.stats[1].total,2)
})
test('重复乱序、无效转有效与同日多来源',()=>{
 const r=rows[0], s=rows[1]
 const a=analyze({...base,rows:[s,{...r,valid:false},{...r,date:s.date}]})
 assert.equal(a.post,1)
 assert.equal(a.leads[0].reason,'同日多来源')
})
test('人工核定按日期与 ID 生效',()=>{
 const a=analyze({...base,reviews:{'2026-12-15|Anon03':'付费投放'}})
 assert.equal(a.stats[1].post,2)
 assert.equal(a.stats[2].post,0)
})
test('边界、空期和闰日',()=>{
 assert.equal(shift('2024-03-01',-1),'2024-02-29')
 const a=analyze({...base,start:'2027-01-01'})
 assert.equal(a.outside,5)
 assert.equal(a.delta,0)
 assert.equal(a.daily.length,14)
 const b=analyze({...base,rows:['06','07','20','21'].map(id=>({...rows[0],id,date:'2026-12-'+id}))})
 assert.deepEqual([b.outside,b.pre,b.post],[2,1,1])
})
test('无来源、未知和多个媒介不得归自然',()=>{
 for(const q of ['utm_medium=email','utm_medium=cpc&utm_medium=organic','utm_medium=']){
  assert.equal(evidence({...rows[0],url:'https://example.org/?'+q}).group,'待确定')
 }
 assert.equal(evidence({...rows[0],source:'待确定'}).group,'待确定')
})
test('CSV 引号、BOM 与异常拒绝',()=>{
 assert.equal(parse('\uFEFF'+header+'\r\n2026-12-01,T,,1,"https://example.org/?a=b,c"')[0].url,'https://example.org/?a=b,c')
 for(const row of ['2026-02-29,A,,1,','2026-01-01,=1,,1,','2026-01-01,A,x,1,','2026-01-01,A,,1,javascript:alert(1)','2026-01-01,A,,是','"','2026-01-01,A,,未知,'])assert.throws(()=>parse(header+'\n'+row))
 assert.throws(()=>parse(header))
 assert.throws(()=>parse('a'.repeat(2000001)))
})
test('链接保留锚点和查询，替换同名参数，拒绝凭据和危险协议',()=>{
 const u=new URL(build('https://example.org/?utm_medium=organic&a=2#tab','douyin','双 12','cpc',''))
 assert.equal(u.hash,'#tab')
 assert.equal(u.searchParams.get('a'),'2')
 assert.deepEqual(u.searchParams.getAll('utm_medium'),['cpc'])
 assert.equal(u.searchParams.get('utm_campaign'),'双 12')
 for(const invalid of ['https://guest@example.org','data:,hello'])assert.throws(()=>build(invalid,'x','y','organic',''))
})
test('导出防公式注入，保留负数和引号',()=>{
 assert.equal(csv([[' =1','"x"',-3]]),'\uFEFF"\' =1","""x""","-3"')
})
test('模拟样例每日合计与汇总一致',()=>{
 const a=analyze(example())
 assert.deepEqual([a.pre,a.post,a.delta,a.duplicates],[48,117,69,6])
 assert.equal(a.daily.flatMap(d=>d.counts).reduce((s,n)=>s+n,0),a.pre+a.post)
})
