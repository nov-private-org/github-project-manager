const test = require('node:test');
const assert = require('node:assert/strict');
const {readPilot} = require('../people-dot');
const read = (report,id='qingque-01') => readPilot(async (method,path)=>{
  assert.equal(method,'GET');
  assert.equal(path,'/repos/nov-private-org/competitor-flow/contents/people.json?ref=codex%2Fdot-people');
  return {type:'file',encoding:'base64',content:Buffer.from(JSON.stringify({id,name:'青雀',report})).toString('base64')};
});
test('one matching slot, only cited plain data',async()=>{
  assert.deepEqual(await read(null),{report:null});
  const report={result:'模拟',usage:'未知',sources:['https://example.org/']};
  assert.deepEqual(await read({...report,extra:1}),{report});
  await assert.rejects(read(report,'other'));
  for(const sources of [[],['javascript:alert(1)'],['https://127.0.0.1'],['https://user@site.org']])
    await assert.rejects(read({...report,sources}));
  await assert.rejects(read({...report,usage:''}));
});
