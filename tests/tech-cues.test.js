'use strict';

const {test}=require('node:test');
const assert=require('node:assert/strict');
const {authorize}=require('../core-api/access');
const {propose,merge,save}=require('../core-api/tech-cues');
const baseline=propose(null);
const row=(id,title='Agent parallel coding')=>({url:'https://x.com/example/status/'+id,title});
const snapshot={sources:[{kind:'X',rows:[
  row('2134680206749352057'),row('2134680206749352058'),
  row('2134680206749352058'),row('2134680206749352059','Some coffee with friends!'),
  row('2134680206749352060','transcription <script>evil()</script>'),
  {url:'https://x.com.evil.org/demo/status/2134680206749352099',title:'context window'},
  {url:'https://x.com/fake/status/2134680206749352099?click=1',title:'context window'},
]},{kind:'other',rows:[row('2134680206749352061','context window')]}]};
test('selected X scripts have one hook, filming note and a verifiable source; no paid call required',()=>{
  assert.equal(baseline.items.length,12);
  assert.equal(new Set(baseline.items.map(x=>x.id)).size,12);
  for (const t of baseline.items) {
    assert.match(t.url,/^https:\/\/x\.com\/\w+\/status\/\d+$/);
    assert.ok(t.body.length>=100 && t.body.length<210);
    assert.ok(t.point && t.demo && t.body.includes('\n\n'));
    assert.doesNotMatch(t.body,/https?:|私信|关注我|下单|购买/);
  }
});
test('new posts generate one script per topic and never relay text from an untrusted feed',()=>{
  const result=propose(snapshot);
  assert.equal(result.items.length,14);
  assert.equal(result.checked,4);
  assert.equal(result.items.at(-1).id,'2134680206749352058');
  assert.doesNotMatch(JSON.stringify(result.items),/evil|<script>|\/fake\/|coffee/);
});
test('a saved draft survives feed replacement and always wins over generated text',()=>{
  const original=propose(snapshot).items.at(-1);
  const saved={story:{...original,body:'调整后的口播'},state:'recorded',revision:2};
  for(const feed of [baseline,propose(snapshot)]){
    const result=merge(feed,[saved]).items.filter(r=>r.title===original.title);
    assert.equal(result.length,1);
    assert.equal(result[0].body,'调整后的口播');
    assert.equal(result[0].state,'recorded');
    assert.equal(result[0].revision,2);
  }
});
test('save accepts only known drafts and guarded writes, never a client-supplied source or publishing request',async()=>{
  const story=baseline.items[0];
  const data={id:story.id,revision:0,state:'ready',body:'  试读  ',url:'https://evil.example'};
  let value;
  const db={query:async(_,params)=>{value=params;return {rows:[{revision:1}],rowCount:1};}};
  for(const invalid of [{body:' '},{state:'published'},{revision:-1},{body:'x'.repeat(601)},{id:'2134680206749359999'}]){
    await assert.rejects(save(db,null,{...data,...invalid}));
  }
  assert.equal(value,undefined);
  assert.deepEqual(await save(db,null,data),{revision:1});
  assert.equal(value[1].body,'试读');
  assert.equal(value[1].url,story.url);
  await assert.rejects(save({query:async()=>({rowCount:0})},null,{...data,revision:1}),{status:409});
  for(const method of ['GET','POST']) assert.equal(authorize({type:'token',scopes:['quest:write']},method,'/api/v2/tech-cues').ok,false);
});
