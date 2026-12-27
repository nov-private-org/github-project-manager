import test from 'node:test'
import assert from 'node:assert/strict'
import {writeFileSync} from 'node:fs'
import {route,defaults,samples,parse,keywords,draft,report,sensitive,valid} from '../engine.ts'

// Independent expected candidate IDs, including all ambiguous matches.
const expected=['1','23','','4','2','3','1','2','13','4','','3','1','2','4','3','14','1','2','3','4','23','','']
const names={1:'产品体验',2:'内容运营',3:'用户研究',4:'工程效率'}
const display=ids=>ids.length===0?'未归类':(ids.length>1?'多义 · ':'')+[...ids].map(id=>names[id]).join('、')
const result=['# 示例逐条复核','','| 序号 | 灵感 | 预期 | 实际 | 命中词 | 草稿 |','|---|---|---|---|---|---|']
for(const [index,ids] of expected.entries()){
  const idea=samples[index]
  test(idea.text,()=>{
    const r=route(idea,defaults)
    const actual=r.hits.map(h=>h.project.id.slice(1)).sort().join('')
    assert.equal(actual,ids)
    assert.equal(r.status,ids.length===1?'已归类':ids?'多义':'未归类')
    assert.equal(r.project?.name, names[ids])
    if(ids.length===1)for(const k of ['项目','指令','交付物','验收'])assert.match(draft(r),new RegExp(k+'：.+'))
    else assert.equal(draft(r),'')
    result.push('| '+[index+1,idea.text,display(ids),display(actual),r.hits.flatMap(h=>h.words).join('、')||'无',draft(r)?'四项完整':'待指定'].join(' | ')+' |')
  })
}
test('样本互异且覆盖全表',()=>{
  assert.equal(new Set(samples.map(x=>x.text)).size,24)
  assert.equal(result.length,28)
  if(process.env.WRITE_RESULTS){
    writeFileSync(new URL('results.md',import.meta.url),result.join('\n')+'\n')
    writeFileSync(new URL('example.md',import.meta.url),report({projects:defaults,ideas:samples})+'\n')
  }
})
test('完整词边界与全半角',()=>{
  assert.equal(route({text:'science social'},defaults).status,'未归类')
  assert.equal(route({text:'ＣＩ流程'},defaults).project.id,'p4')
  assert.deepEqual(keywords('AA,ａａ； 访谈、访谈'),['aa','访谈'])
})
test('指定优先，撤销后多义，手改字段保留',()=>{
  const i={...samples[1],manual:'p4',edits:{output:'一页记录'}}
  assert.equal(route(i,defaults).project.id,'p4')
  assert.match(draft(route(i,defaults)),/一页记录/)
  assert.equal(route({...i,manual:undefined},defaults).status,'多义')
  assert.equal(draft(route({...i,edits:{output:' '}},defaults)),'')
})
test('导入去重、空行、保留段落',()=>{
  assert.deepEqual(parse('a\r\nb\ra\n \n c',false,[{text:'b'}]),{lines:['a','c'],skipped:2})
  assert.deepEqual(parse('a\nb',true,[]).lines,['a\nb'])
})
test('原文不渲染为 HTML，规则表转义',()=>{
  const text='<img src=x>|[link](javascript:0)'
  const md=report({projects:[{...defaults[0],name:text}],ideas:[{text}]})
  assert.ok(!md.includes('<img'))
  assert.ok(md.includes('\\|'))
})
test('敏感内容阻止转交',()=>{
  for(const s of ['邮箱 user@example.org','密钥：示例','手机号 13800000000'])assert.ok(sensitive(s))
  assert.ok(!sensitive(draft(route(samples[0],defaults))))
})
test('存储结构拒绝重复 ID 和错误字段',()=>{
  assert.ok(valid({projects:defaults,ideas:samples}))
  assert.ok(!valid({projects:defaults,ideas:[samples[0],samples[0]]}))
  assert.ok(!valid({projects:defaults,ideas:[{...samples[0],edits:{output:3}}]}))
})
