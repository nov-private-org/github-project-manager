import test from 'node:test'
import assert from 'node:assert/strict'
import {parse,processRows,sample,suspicious} from '../engine.ts'
test('demo and consistent replacements',()=>{
 const result=processRows(sample,[])
 assert.equal(result[0].who,result[2].who)
 assert.ok(result[5].line.includes(result[0].who))
 assert.ok(result.every(r=>!suspicious(r.line)))
 assert.ok(!/林夏|@|110101|summer|138/.test(result.map(r=>r.line).join('')))
})
test('CSV encodings, JSON projection and text',()=>{
 const row={body:'a,"b"\nc',speaker:'甲'}
 assert.deepEqual(parse('\ufeff发送者,内容\r\n甲,"a,""b""\nc"','csv'),[row])
 assert.deepEqual(parse(JSON.stringify({messages:[{...row,from:'甲',private:'drop'}]}),'json'),[row])
 assert.deepEqual(parse('甲：你好','txt'),[{speaker:'甲',body:'你好'}])
})
test('bad inputs fail closed',()=>{
 for(const [str,ext] of [['{','json'],['[]','json'],['[{}]','json'],['a,b\nx','csv'],['text\n"abc','csv'],['','txt'],['123','pdf']])assert.throws(()=>parse(str,ext))
})
test('literal metacharacters, normalization and overlap',()=>{
 const result=processRows(parse('姓名：张三\n张三用１３８０００００１２３ 联系 a@demo.org [.*]','txt'),['[.*]','demo'].map(word=>({word,kind:'自定义'})))
 assert.match(result[1].line,/姓名01.*手机号.*邮箱.*自定义/)
 assert.doesNotMatch(result[1].line,/张三|a@|demo/)
})
test('second scan catches likely residue',()=>{
 for(const text of ['+1 (555) 888-7777','@demo','https://example.org','验证码：3210','138\u200b00000123']) assert.ok(suspicious(text),text)
})
test('do not hide sensitive labels as speaker names',()=>{
 for(const row of processRows(parse('密码：abcde\n住址：某地','txt'),[])) assert.ok(suspicious(row.line))
 const row=processRows(parse('你好，明天见！','txt'),[])[0]
 assert.equal(row.line,'你好，明天见！')
})
test('transcript speakers and minutes labels survive interchange',()=>{
 const rows=parse('[未定时] 甲乙：复核\n[00:00:01.000 – 00:00:02.000] 甲乙：完成\n决定：复核','txt')
 const result=processRows(rows,[])
 assert.equal(result[0].who,'【姓名01】')
 assert.equal(result[1].who,result[0].who)
 assert.match(result[1].line,/00:00:01/)
 assert.equal(result[2].line,'决定：复核')
})
