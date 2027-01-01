// node --experimental-strip-types --test scripts/manuscript.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import {inspect,sourceLedger,styleWarnings} from '../web/src/components/manuscript/review.ts';
import {analyzeDraft,characterCount} from '../web/src/components/manuscript/format.ts';

test('directions, source ledger, claims and exact selection',()=>{
  const ledger=sourceLedger([{name:'bad',date:'',url:'javascript:alert(1)'}],['耗时下降20%。','耗时下降20%。']);
  assert.equal(ledger.length,1);
  assert.match(inspect('我给插件加了这个功能。',ledger)[0].reason,/开发者身份/);
  assert.equal(inspect('给插件加了这个功能。',ledger).length,0);
  const body='标题\n  耗时上升20%。我连续用了三个月。';
  const findings=inspect(body,ledger);
  assert.equal(findings.length,2);
  assert.match(findings[0].reason,/方向/);
  assert.match(findings[1].reason,/本人经历/);
  for(const {start,sentence} of findings)assert.equal(body.slice(start,start+sentence.length),sentence);
  assert.equal(findings[0].excerpt,'耗时下降20%。');
  assert.match(inspect('耗时下降2.5%。',ledger)[0].reason,/2.5%/);
  assert.match(inspect('收益25%',sourceLedger([{url:'https://example.org',name:'收益25%',date:''}],[]))[0].reason,/未列出/);
});
test('step labels do not become claims or block editing',()=>{
  assert.deepEqual(inspect('1️⃣ 打开\n2. 选择\n【字幕3】开始\n我会标记成待核实。',[]),[]);
  assert.ok(inspect('数据：待核实',[])[0].hard);
  assert.match(inspect('1️⃣ 提升20%',[])[0].reason,/20%/);
  assert.deepEqual(styleWarnings('综上所述'),['综上所述']);
});
test('format checks are platform specific and do not assert truth',()=>{
  assert.equal(characterCount('👩‍💻'),1);
  assert.equal(analyzeDraft('标题\n文字',true,true).issues.length,0);
  assert.deepEqual(analyzeDraft('长'.repeat(21)+'\n文',true,false).issues.map(i=>i.title),['标题长度','封面']);
  assert.deepEqual(analyzeDraft('文'.repeat(125),false,false).issues.map(i=>i.title),['段落节奏','句子长度']);
});

import {published,duplicates} from '../web/src/components/manuscript/comparison.ts';
test('compare other published posts only and surface experience and marketing claims',()=>{
  const keys=['a','b','c','d'].map(k=>'gpm:draft:vt:today:xhs:desk:'+k);
  const text='这次实际测试了一条关于版本控制的教程，插件把软件的名称转错了。';
  const values=['{',...['已发布','待修改','已发布'].map(stage=>JSON.stringify({stage,text}))];
  const rows=published({length:4,key:i=>keys[i],getItem:k=>values[keys.indexOf(k)]},keys[3]);
  assert.equal(rows.length,1);
  assert.equal(duplicates(text+'再试试',rows).length,1);
  assert.equal(duplicates('别的文章',rows).length,0);
  assert.equal(duplicates('',rows).length,0);
  assert.ok(inspect('我点了时间戳。',[])[0].personal);
  assert.match(inspect('保证涨粉',[])[0].reason,/承诺/);
});
