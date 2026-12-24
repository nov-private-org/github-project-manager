'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { normalizedUrl, parseCase, plan } = require('../core-api/case-radar');

function fixture(id='sample-product-launch', url='https://www.douyin.com/video/123?utm_source=test') {
  return {
    id,title:'合成案例：普通开发者',topic:'垂直应用',use:'pilot',
    reason:'原帖自报数据；官网仅佐证产品存在。与未获付费的普通样本比较。',
    next_check:'48小时内验证有无用户愿意付费，不先扩功能。',
    sources:[
      {id:'origin',label:'原帖',url,role:'origin',access:'indexed',observed_at:'2026-12-24'},
      {id:'official',label:'产品官网',url:'https://product.example.com/case',role:'corroboration',access:'readable',observed_at:'2026-12-24'}
    ],
    claims:[
      {subject:'合成产品',metric:'active_users',value:200,currency:null,comparator:'gt',period:'DAU',source_level:'self_report',verified:'pending',source_id:'origin',note:'作者自报，未独立证实'},
      {subject:'合成产品',metric:'sales',value:15,currency:'USD',comparator:'eq',period:'过去30天',source_level:'self_report',verified:'pending',source_id:'origin',note:'非利润'}
    ]
  };
}
test('公开搜索路线含原始平台、官网反查、普通失败对照与无付费纪律',()=>{
  const p=plan('宠物SaaS');
  assert.equal(p.queries.length,6);
  assert.ok(p.queries.some(q=>q.includes('site:douyin.com/video')&&q.includes('失败')));
  assert.ok(p.queries.some(q=>q.includes('site:bilibili.com/video')&&q.includes('宠物SaaS')));
  for(const phrase of ['反查','官网/商店只证明','pending','48小时','不自动建任务','禁止绕登录'])assert.ok(p.prompt.includes(phrase),phrase);
});
test('公开URL规范化和凭据拒绝',()=>{
  assert.equal(normalizedUrl('https://www.douyin.com/video/123?utm_source=test#x'),'https://www.douyin.com/video/123');
  assert.equal(normalizedUrl('https://www.bilibili.com/video/BV123?spm=a'),'https://www.bilibili.com/video/BV123');
  for(const value of ['http://example.com/x','https://u:p@example.com','https://127.0.0.1/a','https://10.1.2.3/a','https://foo.local/a','https://v.douyin.com/abc','https://b23.tv/abc','https://example.com/?token=abc','javascript:alert(1)'])assert.throws(()=>normalizedUrl(value),/HTTPS|短链|凭据/);
});
test('DAU、销售额、未知值可共存且不混为利润',()=>{
  const c=fixture();c.claims.push({subject:'合成产品',metric:'profit',value:null,currency:null,comparator:'unknown',period:'30天',source_level:'self_report',verified:'pending',source_id:'origin',note:'利润未披露'});
  const p=parseCase(c);
  assert.equal(p.sources[0].url,'https://www.douyin.com/video/123');
  assert.deepEqual(p.claims.map(v=>v.metric),['active_users','sales','profit']);
  assert.equal(p.claims[2].value,null);
});
test('不可信自报、官网存在、仅索引不能自动标为已核实',()=>{
  for(const level of ['self_report','official','public_media','interview','audited']){
    const c=fixture();c.claims[1].source_level=level;c.claims[1].verified='verified';assert.throws(()=>parseCase(c),/不得标/);
  }
  const c=fixture();c.claims[1].source_level='platform';c.claims[1].source_id='official';c.claims[1].verified='verified';assert.equal(parseCase(c).claims[1].verified,'verified');
});
test('拒绝缺失周期、来源引用、重复URL、空证据 pilot、假日期和错误币种',()=>{
  const bad=[c=>delete c.claims[0].period,c=>c.claims[0].source_id='missing',c=>c.sources[1].url=c.sources[0].url,c=>c.sources[1].access='unavailable',c=>c.sources[0].observed_at='2026-02-30',c=>c.claims[0].currency='USD',c=>{c.claims[1].value=null},c=>c.sources[0].role='context'];
  for(const mutate of bad){const c=fixture();mutate(c);assert.throws(()=>parseCase(c))}
});
module.exports={fixture};
