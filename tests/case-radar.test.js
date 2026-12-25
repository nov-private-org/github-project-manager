'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { normalizedUrl, parseCase, plan } = require('../core-api/case-radar');

function fixture(id='sample-product-launch', url='https://www.douyin.com/video/123?utm_source=test') {
  return {
    id,title:'合成案例：普通开发者',topic:'垂直应用',use:'explain',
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
  assert.ok(p.queries.length>=10);
  for(const domain of ['douyin.com','bilibili.com','xiaohongshu.com','goofish.com','taobao.com'])assert.ok(p.queries.some(q=>q.includes(domain)));
  for(const source of ['v2ex.com','smzdm.com','chiphell.com','x.com','producthunt.com','indiehackers.com','reddit.com','news.ycombinator.com','IdeaBrowser','1dea.io','StartupIdeasDB','BigIdeasDB','Trend Seeker','公开销量榜'])assert.ok(p.queries.some(q=>q.includes(source)),source);
  assert.ok(!p.queries.some(q=>q.includes('TrustMRR')));
  assert.ok(p.prompt.includes('不能拿热度、点赞、累计销量、MRR、宣传收入代替连续实际订单'));
  assert.ok(p.prompt.includes('不自动联系作者或买家'));
  assert.ok(p.prompt.includes('论坛发言、晒单、推荐、口头付费意愿不能作为成交证据'));
  for(const word of ['后悔','回购','值得付费','worth paying for','would buy again','regret buying'])assert.ok(p.queries.some(q=>q.includes(word)),word);
  assert.ok(p.prompt.includes('2–3人工作室'));
  assert.ok(p.queries.some(q=>q.includes('site:douyin.com')&&q.includes('失败')));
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
  const c=fixture();c.claims[1].source_level='platform';c.claims[1].source_id='official';c.claims[1].verified='verified';c.claims[1].evidence={seller:'样本',listing_key:'fake-id',variant:'标准款',excerpt:'样本 fake-id 标准款 30天销售 15 USD',locator:'销售表'};assert.equal(parseCase(c).claims[1].verified,'verified');
});
test('拒绝缺失周期、来源引用、重复URL、空证据 pilot、假日期和错误币种',()=>{
  const bad=[c=>delete c.claims[0].period,c=>c.claims[0].source_id='missing',c=>c.sources[1].url=c.sources[0].url,c=>c.sources[0].observed_at='2026-02-30',c=>c.claims[0].currency='USD',c=>{c.claims[1].value=null},c=>c.sources[0].role='context'];
  for(const mutate of bad){const c=fixture();mutate(c);assert.throws(()=>parseCase(c))}
});
function marketFixture(){
  const c=fixture();c.use='pilot';c.sources[0].access='readable';c.sources.push(
    {id:'shop',label:'合成在售页',url:'https://item.taobao.com/item.htm?id=12345',role:'corroboration',access:'readable',observed_at:'2026-12-24'},
    {id:'bench',label:'合成类目基准',url:'https://market.example.com/bench',role:'context',access:'readable',observed_at:'2026-12-24'},
    {id:'risk',label:'合成AI影响资料',url:'https://market.example.com/risk',role:'context',access:'readable',observed_at:'2026-12-24'}
  );
  const scope={seller:'合成商户',listing_key:'12345',variant:'标准款'};
  for(const [value,period] of [[110,'2026-12-01/2026-12-07'],[100,'2026-12-08/2026-12-14']])c.claims.push({subject:'同款商品',metric:'sales_units',value,currency:null,comparator:'eq',period,source_level:'platform',verified:'verified',source_id:'shop',note:'合成平台期间销量',evidence:{...scope,excerpt:'合成商户 12345 标准款 '+period+' 销量 '+value,locator:'销量统计 '+period}});
  c.market={listing_status:'on_sale',listing_source_id:'shop',listing_note:'该日在售',listing_proof:{...scope,excerpt:'合成商户 12345 标准款 在售',locator:'商品 12345 购买按钮'},min_units_per_window:90,benchmark_source_id:'bench',benchmark_note:'合成类目基准',benchmark_excerpt:'类目每周基准 90 件',benchmark_locator:'类目榜单',sales_windows:[{claim_index:2,start:'2026-12-01',end:'2026-12-07'},{claim_index:3,start:'2026-12-08',end:'2026-12-14'}],ai_risk:'low',ai_rationale:'实体交付及复购价值，仍需验证',ai_source_ids:['risk'],ai_excerpt:'实体交付不能由软件替代',ai_locator:'报告履约段落'};return c;
}
const NOW=Date.parse('2026-12-24T12:00:00Z');
test('五平台正控：近期在售、两段等长连续销售、有来源基准、低AI风险才小试',()=>{
  const c=marketFixture(),p=parseCase(c,NOW);assert.equal(p.market.eligible,true);assert.equal(Object.values(p.market.checks).every(Boolean),true);
  assert.equal(normalizedUrl('https://item.taobao.com/item.htm?id=12345&spm=x'),'https://item.taobao.com/item.htm?id=12345');
  assert.equal(normalizedUrl('https://www.goofish.com/item?id=234&spm=x'),'https://www.goofish.com/item?id=234');
  assert.equal(normalizedUrl('https://www.xiaohongshu.com/discovery/item/0123456789abcdef01234567'),'https://www.xiaohongshu.com/explore/0123456789abcdef01234567');
});
test('反例：单次、累计、重叠、非连续、低于基准、波动、过期、未在售、AI风险不明均不可标 pilot',()=>{
 const changes=[
 c=>c.market.sales_windows.pop(),c=>c.claims[2].period='累计已售',c=>c.market.sales_windows[1].start='2026-12-05',c=>c.market.sales_windows[1].start='2026-12-09',c=>c.market.min_units_per_window=120,c=>{c.claims[2].value=400;c.claims[2].evidence.excerpt='合成商户 12345 标准款 2026-12-01/2026-12-07 销量 400'},c=>c.sources[2].observed_at='2026-10-01',c=>c.market.listing_status='off_sale',c=>c.market.ai_risk='unknown',c=>c.market.ai_source_ids=[],c=>c.claims[2].verified='pending',c=>delete c.market
 ];
 for(const change of changes){const c=marketFixture();change(c);assert.throws(()=>parseCase(c,NOW),/pilot/)}
});
test('不足以验证的普通案例仍可入档，不编造销量；历史证据过期不再符合',()=>{
 const c=marketFixture();c.use='explain';c.market.ai_risk='unknown';assert.equal(parseCase(c,NOW).market.eligible,false);
 const d=marketFixture();d.use='explain';assert.equal(parseCase(d,Date.parse('2027-02-01')).market.eligible,false);
});


test('反例：官网仅存在证明、伪装相同卖家外的来源或缺少短摘录，不可形成小试',()=>{
 const c=marketFixture();c.sources[2].url='https://developer.example.com/case';
 assert.throws(()=>parseCase(c,NOW),/不得标|pilot/);
 const d=marketFixture();d.claims[2].evidence.seller='不同卖家';d.claims[2].evidence.excerpt='不同卖家 12345 标准款 销量 110';assert.throws(()=>parseCase(d,NOW),/pilot/);
 const e=marketFixture();delete e.claims[2].evidence;assert.throws(()=>parseCase(e,NOW),/不得标/);
});

// Regression: a variant's name in a listing-wide count is not variant evidence;
// a coupon/recommendation/unequal time interval is not a comparable sales baseline.
test('scope, metric, unit, period regression: false positives downgraded to explain',()=>{
  const bad=[
    c=>c.claims[2].evidence.excerpt='合成商户 12345 标准款 2026-12-01/2026-12-07 全商品所有SKU 销量 110',
    c=>c.market.benchmark_excerpt='类目每周基准 90元优惠券',
    c=>c.market.benchmark_excerpt='类目每周推荐门槛 90 件',
    c=>c.market.benchmark_excerpt='类目每月基准 90 件',
    c=>c.market.benchmark_excerpt='类目每周支付订单基准 90 单',
    c=>c.claims[2].evidence.excerpt+=' 台',
    c=>c.claims[2].evidence.excerpt+='（累计销量）',
    c=>c.claims[2].evidence.locator='累计销量统计',
  ];
  for(const mutate of bad){const c=marketFixture();mutate(c);assert.throws(()=>parseCase(c,NOW),/pilot/);c.use='explain';assert.equal(parseCase(c,NOW).market.eligible,false);}
  const positive=marketFixture();assert.equal(parseCase(positive,NOW).market.eligible,true);
});

test('新增推荐论坛不可替代实际平台成交证据',()=>{
 for(const url of ['https://www.v2ex.com/t/123','https://post.smzdm.com/p/123/','https://www.chiphell.com/thread-123-1-1.html','https://www.reddit.com/r/test/comments/123/example/','https://news.ycombinator.com/item?id=123']){const c=marketFixture();c.sources.find(s=>s.id==='shop').url=url;assert.throws(()=>parseCase(c,NOW),/不得标|pilot/)}
});


test('雷达探索手册：实体+数字双赛道、八大消费节点与观察池',()=>{
  const p=plan('宠物用品');
  for(const node of ['618','双11','双12','春节','五一劳动节','端午节','中秋节','国庆节'])assert.ok(p.queries.some(q=>q.includes(node)),node);
  assert.ok(p.queries.some(q=>q.includes('site:jd.com')));
  assert.ok(p.queries.some(q=>q.includes('site:1688.com')));
  assert.ok(p.playbook && p.playbook.length>=20);
  assert.ok(p.prompt.includes('实体商品 / 硬件 / 本地服务'));
  assert.ok(p.prompt.includes('数字软件 / SaaS / 工具 / 插件 / 模板'));
  assert.ok(p.prompt.includes('自媒体 / 内容 / IP / 知识付费'));
  assert.ok(p.prompt.includes('不是题库答案'));
  assert.ok(p.prompt.includes('观察池'));
  assert.ok(p.prompt.includes('X/Twitter'));
  const {plan:radarPlan}=require('../core-api/radar-inbox');
  const rp=radarPlan('宠物用品');
  assert.ok(rp.prompt.includes('探索手册') && rp.prompt.includes('618') && rp.prompt.includes('观察池'));
  assert.ok(rp.prompt.includes('才可提交雷达入箱'));
});
