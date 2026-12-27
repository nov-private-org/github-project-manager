import test from 'node:test'
import assert from 'node:assert/strict'
import {analyze,unique,parse,header,csv,ratio,safeLink} from '../model.ts'
import {sample} from '../sample.ts'

test('independent rankings and overlap',()=>{
  const [a,b]=analyze(parse(sample).works)
  assert.deepEqual([a.both.length,b.both.length],[3,4])
  assert.deepEqual(a.views.top.map(w=>w.id),['A12','A11','A10','A09','A08'])
  assert.deepEqual(a.likes.top.map(w=>w.id),['A10','A12','A07','A08','A06'])
  assert.equal(a.views.median,80200)
  assert.equal(a.likes.median,3700)
  assert.equal(ratio(326800,a.views.median),'4.07')
})
test('inclusive dates and author selection recalculate median',()=>{
  const rows=parse(sample).works
  const [a]=analyze(rows,'2026-12-19','2026-12-24','南风创业记')
  assert.equal(a.views.median,247200)
  assert.equal(a.both.length,3)
  assert.equal(analyze(rows,'2027-01-01').length,0)
})
test('dedup last row, same ID different author, missing and zero',()=>{
  const rows=parse('作者,发布时间,作品ID,播放,赞\n甲,2024-2-29,01,900,0\n乙,2024/02/29,01,0,-\n甲,2024-2-29,01,,1.2万').works
  const [a,b]=analyze(unique(rows))
  assert.equal(a.likes.median,12000)
  assert.equal(a.views.n,0)
  assert.equal(b.views.n,1)
  assert.equal(b.likes.n,0)
  assert.equal(ratio(0,b.views.median),'')
})
test('spreadsheet paste, missing trailing column, invalid date and CSV quoting',()=>{
  const {works,errors}=parse('\ufeffcreator\tvideo_id\tdate\tviews\tlikes\r\nA\t01\t2026-02-29\t1\t2\r\nB\t04\t2026-1-1 10:00\t1,321\t')
  assert.equal(errors.length,1)
  assert.equal(works[0].views,1321)
  assert.equal(works[0].likes,null)
  const quoted=parse(header+'\n甲,1,"a,b""c\nd",2026-12-02,"1,002",1.3k,2,https://example.org')
  assert.equal(quoted.works[0].title,'a,b"c\nd')
  assert.equal(quoted.works[0].likes,1300)
  assert.deepEqual(parse(csv(analyze(quoted.works),'all')).works,quoted.works)
  assert.throws(()=>parse('作者,作品ID'))
  assert.throws(()=>parse(header+'\n"hi'))
})
test('formula and unsafe URLs',()=>{
  for(const s of ['javascript:alert(1)','data:text/html,x','https://me:pw@example.org'])assert.equal(safeLink(s),'')
  const rows=parse(header+'\n=cmd,1,@X,2026-01-01,8,2,1,javascript:alert(1)').works
  assert.match(csv(analyze(rows),'all'),/"'=cmd","1","'@X"/)
})
test('ties, export scope and insufficient samples',()=>{
  const data=parse(sample).works
  const g=analyze(data)
  assert.equal(parse(csv(g,'both')).works.length,7)
  assert.equal(parse(csv(g,'top')).works.length,13)
  const ties=analyze(data.map(w=>({...w,views:2})))[0]
  assert.equal(ties.views.top[0].id,'A12')
  assert.equal(ties.views.top.length,5)
})
test('optional campaign context stays outside work records and rankings',()=>{
  const groups=analyze(parse(sample).works)
  const original=JSON.stringify(groups)
  for(const scope of ['all','both','top']){
    const plain=csv(groups,scope)
    const annotated=csv(groups,scope,'=1,"test"\n下一行')
    assert.ok(!plain.includes('全局对照笔记'))
    assert.ok(annotated.includes('"\'=1,""test""\n下一行"'))
    assert.deepEqual(parse(annotated),parse(plain))
  }
  assert.equal(JSON.stringify(groups),original)
})
