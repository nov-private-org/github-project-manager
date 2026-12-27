import test from 'node:test'
import assert from 'node:assert/strict'
import {example,empty,metrics,split,dictionary,delta} from '../model.ts'

test('示例、缺失值与变化',()=>{
  const [before,after]=example().map(t=>metrics(t,dictionary))
  assert.equal(before.hits,9)
  assert.equal(after.hits,0)
  assert.equal(delta(before.seconds,after.seconds),'-13')
  assert.equal(delta(before.speed,after.speed),'+57')
  assert.equal(metrics(empty(),dictionary).hits,null)
  assert.equal(delta(null,3),'—')
})
test('分段边界移动不丢字、不改序',()=>{
  const parts=['我建议。因为','需求','如','结束']
  const moved=split(parts,0,4,1)
  assert.deepEqual(moved,['我建议。','因为需求','如','结束'])
  assert.deepEqual(split(moved,1,2,-1),parts)
})
test('重叠词和重复词只算一次，特殊符号按字面匹配',()=>{
  const t={seconds:'',parts:['就是就是嗯。A2.*','就','是','']}
  assert.equal(metrics(t,'就、就是、就是、.*').hits,4)
  assert.equal(metrics(t,'就是').hits,2)
  assert.equal(metrics(t,'').hits,null)
  assert.equal(metrics(t,dictionary).length,9)
  assert.equal(metrics(t,dictionary).speed,null)
})

import {parseSrt,canTranscribe} from '../local.ts'
test('严格本机地址和录音边界',()=>{
  for(const host of ['localhost','127.0.0.1']){
    assert(canTranscribe(host,150*1024*1024,1800))
    assert(!canTranscribe(host,150*1024*1024+1,10))
    assert(!canTranscribe(host,10,1801))
    assert(!canTranscribe(host,0,10))
  }
  for(const host of ['localhost.example','127.0.0.2','[::1]'])assert(!canTranscribe(host,1,1))
})
test('SRT 多行、数字、空结果',()=>{
  assert.equal(parseSrt('\uFEFF1\r\n00:00:00,000 --> 00:00:01,000\r\n123\r\n理由\r\n\r\n2\r\n00:00:01.000 --> 00:00:02.000\n结束'),'123\n理由\n结束')
  assert.equal(parseSrt('error'),'')
})
