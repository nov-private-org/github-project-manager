import test from 'node:test'
import assert from 'node:assert/strict'
import {spawnSync} from 'node:child_process'
import {evaluate} from '../engine.ts'
import sample from '../sample.json' with {type:'json'}
const plan=(updates={})=>({...structuredClone(sample),...updates})
const pool=(updates={})=>plan({pools:[{...sample.pools[0],...updates}],logs:[]})
test('all required pools, per-round contributions and serial time',()=>{
  const r=evaluate(sample)
  assert.equal(r.allowed,4)
  assert.deepEqual(r.pools.map(p=>p.capacity),[4,7])
  assert.equal(r.elapsed,696)
  assert.equal(r.seconds,360)
  assert.equal(r.low,1)
  assert.equal(r.history[0].gain,2)
  assert.equal(r.history[0].requests,8)
  assert.deepEqual(r.history[0].costs.map(a=>a.cost),[60,4])
  assert.equal(evaluate(plan({limit:3})).allowed,1)
})
test('dedup across imports and conflicts',()=>{
  const first=sample.logs[0]
  const r=evaluate(plan({logs:[...sample.logs,first]}))
  assert.equal(r.duplicates,1)
  assert.equal(r.elapsed,696)
  assert.throws(()=>evaluate(plan({logs:[...sample.logs,{...first,cost:3}]})),/冲突/)
  assert.throws(()=>evaluate(plan({logs:[...sample.logs,{...first,id:'another',gain:4}]})),/不一致/)
})
test('threshold is strict and only trailing run counts',()=>{
  assert.equal(evaluate(plan({minGain:2,patience:1})).decision,'ALLOW')
  const r=evaluate(plan({patience:1}))
  assert.equal(r.decision,'STOP')
  assert.equal(r.projectedSavedSeconds,2880)
  const next={...sample.logs[0],round:3,id:'3',gain:3}
  assert.equal(evaluate(plan({logs:[...sample.logs,next],patience:1})).low,0)
})
test('unverified, mismatch, omitted score, missing rounds, zero cost, depleted and empty stop',()=>{
  for(const p of [pool({verified:false}),pool({observed:1}),pool({cost:0}),pool({balance:500}),pool({balance:499}),plan({limit:2}),plan({logs:[sample.logs[0]]}),plan({logs:[sample.logs.at(-1)]}),plan({logs:[],pools:[]})]){
    assert.equal(evaluate(p).allowed,0)
    assert.equal(evaluate(p).decision,'STOP')
  }
  const p=plan()
  p.pools[0].observed=740
  assert.equal(evaluate(p).decision,'ALLOW')
})
test('decimal arithmetic and conservative reserve rounding',()=>{
  const p=pool({total:1,balance:.8,cost:.1})
  p.batch=1
  assert.equal(evaluate(p).allowed,3)
  p.pools[0].total=1.0001
  assert.equal(evaluate(p).allowed,2)
})
test('reject malformed fields, unsupported extra data and unsafe totals',()=>{
  for(const p of [null,[],plan({batch:0}),plan({seconds:'30'}),plan({command:'invalid'}),pool({reserve:-1}),pool({cost:.00001}),pool({calls:1000,cost:1e10}),plan({pools:[...sample.pools,sample.pools[0]]}),plan({logs:[{...sample.logs[0],pool:'missing'}]})]){
    assert.throws(()=>evaluate(p))
  }
})
test('stdin CLI agrees with engine and fails closed',()=>{
  for(const [input,code] of [[sample,0],[plan({limit:2}),2],[{},1],[null,1]]){
    const result=spawnSync(process.execPath,['cli.mjs'],{cwd:new URL('../',import.meta.url),input:input?JSON.stringify(input):'{',encoding:'utf8'})
    assert.equal(result.status,code)
    const output=JSON.parse(result.stdout)
    if(code===1)assert.equal(output.decision,'INVALID')
    else assert.deepEqual(output,evaluate(input))
  }
})
test('unverified or incomplete data alone cannot claim time savings',()=>{
  assert.equal(evaluate(pool({verified:false})).projectedSavedSeconds,0)
  assert.equal(evaluate(plan({logs:[sample.logs[0]]})).projectedSavedSeconds,0)
  assert.equal(evaluate(pool({balance:500})).projectedSavedSeconds,1800)
})

import {draftTitle,privateField,sensitive} from '../handoff.ts'
test('inbox four fields, edited instruction and incomplete drafts',()=>{
  const draft='项目：产品体验\n指令：请完成以下任务并记录实施步骤：优化搜索结果的空状态提示\n交付物：一份交互方案，附关键页面和状态说明\n验收：按步骤走通主流程，覆盖正常、空白和失败三种状态。'
  assert.equal(draftTitle(draft),'优化搜索结果的空状态提示')
  assert.equal(draftTitle(draft.replace(/指令：.*/, '指令：<b>文字</b>\n第二行')),'<b>文字</b>')
  assert.equal(draftTitle(draft.split('验收')[0]),'')
  assert.equal(draftTitle('{"command":"invalid"}'),'')
  assert.equal(sensitive(draft),false)
})
test('privacy checks cover all free text in both exports',()=>{
  const p=plan()
  assert.equal(privateField(p),'')
  p.logs[0].id='demo@example.org'
  assert.equal(privateField(p),'请求 ID')
  p.pools[0].unit='密钥：'
  assert.equal(privateField(p),'额度池名称或单位')
  p.title='用户 13800000000'
  assert.equal(privateField(p),'任务名')
})
