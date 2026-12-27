import test from 'node:test'
import assert from 'node:assert/strict'
import {samples} from '../decks.ts'
import {survey,reply,readSurvey,readReply} from '../exchange.ts'
const source=survey(samples[0],'deadbeef-1234-1234-1234-123456789abc')
const row=[1,0,2,2,1,1]
const result=reply(source,row,true)
const json=JSON.stringify

test('问卷与答卷往返，含跳过',()=>{
 assert.deepEqual(Object.keys(source).sort(),['deck','kind','round'])
 assert.deepEqual(readSurvey(json(source)),source)
 assert.deepEqual(readReply(json(result),source).answers,row)
})
test('问卷拒绝额外字段、文本注入、非法选项、过大文件',()=>{
 for(const deck of [
  {...source.deck,name:'<img src=x>'},
  {...source.deck,questions:[['问题','同','同','提示']]},
  {...source.deck,questions:[['题目','甲','乙','\u202e文本']]},
  {...source.deck,questions:[]},
  {...source.deck,answers:row},
  {...source.deck,questions:Array(21).fill(samples[0].questions[0])}
 ])assert.throws(()=>readSurvey(json({...source,deck})))
 for(const t of ['{','x'.repeat(32769),json(result),json({...source,answers:row}),json({...source,round:'bad'})])
  assert.throws(()=>readSurvey(t))
})
test('未同意、错轮、篡改题目或无效答案均拒绝',()=>{
 assert.throws(()=>reply(source,row,false))
 for(const patch of [
  {round:source.round.replace('dead','beef')},{deck:samples[1]},
  {deck:{...source.deck,questions:[...source.deck.questions].reverse()}},
  {consent:false},{consent:'true'},{kind:source.kind},{extra:0},
  ...[[],null,[1,1,1,1,1,3],[1,1,1,1,1,'2'],[0,1,2,1,1,1,1]].map(answers=>({answers}))
 ])assert.throws(()=>readReply(json({...result,...patch}),source))
})
