'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const {match,checkpoint,journal}=require('../workbuddy-audit');
const model='workbuddy-ai/deepseek-v4.1-flash';
const reply={id:'abc',model,usage:{prompt_tokens:12,completion_tokens:8,total_tokens:20,prompt_tokens_details:{cached_tokens:2}}};
const row={model,served:model,req:model,provider:'workbuddy-ai',providerAccount:'acct',response_id:'abc',
  status:200,in:10,out:8,cache_read:2,cache_write:0,credits:0};
test('receipt needs unique response, matching account, model and exact split including cached input',()=>{
  const verified=match(reply,model,[row],'acct');
  assert.equal(verified.total,20);
  assert.equal(verified.cached,2);
  for(const data of [[],[row,row],[row,{...row,response_id:'other'}],
    ...[{response_id:'b'},{status:429},{req:'different'},{served:'other'},{model:'other'},
      {credits:undefined},{credits:1},{cache_read:3},{cache_write:1},{providerAccount:'else'},
      {in:10.5},{out:-1},{in:NaN}].map(p=>[{...row,...p}])])
    assert.equal(match(reply,model,data,'acct'),undefined);
  for(const usage of [{},{...reply.usage,total_tokens:19},{...reply.usage,prompt_tokens_details:{cached_tokens:3}}])
    assert.equal(match({...reply,usage},model,[row],'acct'),undefined);
});
function tmp(t){
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'wb-audit-'));
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
  return dir;
}
test('checkpoint excludes old records, incomplete writes and rotated files',t=>{
  const file=path.join(tmp(t),'log');
  const line=JSON.stringify(row);
  fs.writeFileSync(file,line+'\n');
  const read=checkpoint('acct',file);
  assert.equal(read(reply,model),undefined);
  fs.appendFileSync(file,line);
  assert.equal(read(reply,model),undefined);
  fs.appendFileSync(file,'\n');
  assert.equal(read(reply,model).total,20);
  fs.renameSync(file,file+'.old');
  fs.writeFileSync(file,line+'\n'+line+'\n');
  assert.equal(read(reply,model),undefined);
});
test('interrupted request remains blocked after restart and manual release leaves an unresolved record',t=>{
  const dir=tmp(t),one=journal(dir);
  one.begin({started:1});
  const two=journal(dir);
  assert.ok(two.pending());
  assert.throws(()=>two.begin({started:2}));
  two.hold({kind:'receipt'});
  assert.ok(two.pending());
  two.clear();
  assert.ok(fs.readdirSync(dir).some(f=>f.startsWith('unresolved-')));
  two.begin({started:3});
  two.finish({usage:{total:20}});
  assert.equal(one.pending(),false);
  assert.deepEqual(fs.readFileSync(path.join(dir,'usage.jsonl'),'utf8').trim().split('\n').map(s=>JSON.parse(s).state),
    ['unverified','manually-enabled','verified']);
});
