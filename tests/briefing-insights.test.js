const test=require('node:test');
const assert=require('node:assert/strict');
const {analyze,enrich,search}=require('../briefing-insights');
const feed={sources:[]};
test('translated excerpts and intent, without deriving labels from URLs',()=>{
  assert.deepEqual(analyze({title:'Introducing a new tool https://a.com/video',zh:'工具发布了。'}),{summary:'工具发布了。',intent:'发布',subjects:[]});
  assert.equal(analyze({title:'想看吗？'}).intent,'提问');
  assert.ok(analyze({title:'中'.repeat(200)}).summary.length<=97);
});
test('shared subjects count distinct authors, ignore other feeds and leave input intact',()=>{
  const a={kind:'X',origin:'https://x.com/a',rows:[{title:'agent'},{title:'agent'}]};
  const input={sources:[a,{...a,kind:'发现',origin:'https://x.com/b'},{...a,kind:'AI',origin:'c'}]};
  assert.deepEqual(enrich(input).shared,[{topic:'Agent',count:2}]);
  assert.equal(a.rows[0].intent,undefined);
});
test('troubleshooting requires both symptom and tool, with no generic filler',()=>{
  const rows=search(feed,'React 页面滚动很卡，怎么查？');
  assert.deepEqual(rows.map(r=>r.url),['https://x.com/aidenybai/status/1861442057598062653']);
  assert.equal(search(feed,'Vue 页面滚动很卡').length,0);
  assert.equal(search(feed,'反复纠正Agent')[0].author,'poteto');
  assert.equal(search(feed,'未知的蓝屏乱码').length,0);
});
test('camera workflow comes before demo, deduplicating the live copy',()=>{
  const url='https://x.com/Khazix0918/status/2132275712455540912';
  const rows=search({sources:[{kind:'X',rows:[{url,title:'视频'}]}]},'视频切换很僵，怎么让镜头连起来');
  assert.equal(rows[0].intent,'教程');
  assert.equal(rows.filter(r=>r.url===url).length,1);
  assert.equal(analyze({title:'releasing a plugin, slow down AI progress'}).subjects.length,0);
});
test('quotes the sentence matching the question, not a generic introduction',()=>{
  const source={kind:'发现',origin:'https://x.com/example',name:'Example',rows:[
    {url:'https://x.com/example/status/1',title:'今天先说说我最近的新项目。数据库查询延迟降了一半。'}]};
  const rows=search(enrich({sources:[source]}),'数据库查询太慢');
  assert.equal(rows[0].summary,'数据库查询延迟降了一半。');
});
