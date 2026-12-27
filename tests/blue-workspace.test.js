'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {validate}=require('../blue-media');
const data=require('../web/src/blue/docs/board.json');
const labels=require('../web/src/blue/src/labels.json');
const cases=require('../web/src/blue/src/rank19.json');
const catalog={...require('../core-api/quest-products.json'),...require('../core-api/quest-economics.json')};

test('all 20 modules, 19 commercial comparisons and original quests resolve in GPM',()=>{
  assert.equal(data.length,20);assert.equal(labels.length,20);
  assert.equal(new Set(data.map(x=>x.slug)).size,20);
  assert.equal(new Set(data.map(x=>x.link)).size,20);
  const src=path.join(__dirname,'../web/src/blue');
  const index=fs.readFileSync(path.join(src,'src/main.tsx'),'utf8');
  for(const item of data){
    assert.ok(fs.existsSync(path.join(src,'apps',item.slug,'App.tsx')));
    assert.ok(index.includes("import('../apps/"+item.slug+"/App')"));
  }
  assert.equal(cases.length,19);
  for(const href of [...data.map(x=>x.link),...cases.map(x=>x.task)]){
    assert.match(href,/^\/radar\?quest=[\da-f-]{36}#quests$/);
    assert.ok(catalog[new URL(href,'http://localhost').searchParams.get('quest')]);
  }
});
const local=()=>({method:'POST',socket:{remoteAddress:'127.0.0.1'},headers:{'x-lab-local':'1',
  host:'127.0.0.1:8935',origin:'http://127.0.0.1:8935','content-type':'application/pdf','content-length':'144'}});
const pdf='/api/blue/local/read-pdf';
test('local processing requires matching origin, loopback, a bounded size and correct file type',()=>{
  assert.equal(validate(local(),pdf).limit,16*1024*1024);
  for(const fields of [{origin:'https://example.org'},{'x-forwarded-for':'127.0.0.1'},{'sec-fetch-site':'cross-site'},
    {'content-length':'0'},{'content-length':String(16*1024*1024+1)},{'content-type':'image/png'},{'x-lab-local':undefined}]){
    const input=local();Object.assign(input.headers,fields);assert.throws(()=>validate(input,pdf));
  }
  const remote=local();remote.socket.remoteAddress='192.0.2.1';
  assert.throws(()=>validate(remote,pdf),{status:403});
  assert.throws(()=>validate(local(),'/arbitrary'),{status:403});
  const input=local();input.headers['content-type']='application/octet-stream';
  assert.equal(validate(input,'/api/blue/local/transcribe').limit,150*1024*1024);
});
