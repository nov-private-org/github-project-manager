import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { parse,render,millis,stamp,issue } from '../cues.ts'
const sample=parse(readFileSync(new URL('../recognized.srt',import.meta.url),'utf8'))
test('offline sample round trip',()=>{
  assert.equal(sample.length,8)
  for (const f of ['srt','vtt']) assert.deepEqual(parse(render(sample,f)),sample)
  assert.match(render(sample,'log'),/00:00:04.112/)
})
test('time and VTT settings',()=>{
  assert.equal(millis(stamp(375012347)),375012347)
  const [c]=parse('\ufeffWEBVTT\r\n\r\nNOTE hi\r\n\r\nid\n00:00.02 --> 00:01.1 align:start\n一\n二')
  assert.deepEqual([c.start,c.end,c.text],[20,1100,'一\n二'])
})
test('no inferred timing or broken blocks',()=>{
  const rows=parse('甲\n乙')
  assert.equal(rows[0].start,null)
  assert.throws(()=>render(rows,'srt'))
  assert.throws(()=>parse('1\n00:00:01 --> 00:00:00\n反向'))
  assert.throws(()=>parse('没有时间','srt'))
  assert.throws(()=>millis('01:65.000'))
  assert.equal(issue(sample,1,5000),'超出媒体')
  assert.match(issue([sample[0],sample[0]],1,0),/重叠/)
})
