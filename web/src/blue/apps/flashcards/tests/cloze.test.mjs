import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {analyze,blank} from '../cloze.ts'
import {backup,itemKey,read} from '../model.ts'
import {createDoc} from '../../minutes/model.ts'
const script=readFileSync(new URL('../../transcript/recognized.srt',import.meta.url),'utf8')
const minutes=createDoc().items.map(i=>i.kind+'：'+i.text).join('\n')
for(const [name,source,word] of [
 ['讲义','  液态水的标准沸点是100℃。地球绕太阳公转一周约需365天。','100℃'],
 ['纪要',minutes,'5.5%'],['转写',script,'用户访谈']]){
 test(name+' 保留精确出处，所有候选均可还原',()=>{
   const rows=analyze(source)
   const items=rows.map(r=>blank(r,0))
   console.log(name,items.map(i=>i.quiz.a))
   assert.ok(items.some(i=>i.card.a===word))
   assert.equal(new Set(items.map(itemKey)).size,items.length)
   for(const row of rows)row.words.forEach((_,index)=>{
     const i=blank(row,index)
     const b=i.blank
     assert.equal(source.split('\n')[i.line-1].slice(b.column,b.column+b.length),i.card.a)
     assert.equal(i.quiz.q.replace('____',i.quiz.a),row.text)
   })
   const ds=[{title:name,id:'doc',source,items,sample:false}]
   assert.deepEqual(read(backup(ds)),ds)
   items[0].blank.column=999999
   assert.throws(()=>read(backup(ds)))
 })
}
