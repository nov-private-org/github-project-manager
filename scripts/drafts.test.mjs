import test from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';
import fs from 'node:fs';
import drafts from '../drafts.js';

const card={title:'甲',unit:'同比',credit:'来源',source:0,note:'解读',rows:[['A','1'],['B','2'],['C','3']]};
const issue={date:'2025-02-01',topic:'题',xueqiu:'甲',taoguba:'乙',cards:[card,card],
  sources:[{date:'2025-01-31',name:'表',url:'https://example.org/'}]};
const png=Buffer.from('89504e470d0a1a0a0000000d494844520000043800000546','hex');
const images=[png,Buffer.concat([png,Buffer.from('x')])];
function tmp(t){
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'bx-'));
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
  return dir;
}
function read(dir,url='/api/drafts',headers={'x-repo-board':'1'}){
  const res={writeHead(status){this.status=status},end(body){this.body=body}};
  drafts.serve({method:'GET',headers},res,new URL(url,'http://localhost'),dir);
  return res;
}
test('validate date, separate versions, source and images',t=>{
  assert.throws(()=>drafts.validate({...issue,date:'2025-02-29'}));
  assert.throws(()=>drafts.validate({...issue,taoguba:'甲'}));
  assert.throws(()=>drafts.validate({...issue,sources:[]}));
  assert.throws(()=>drafts.validate({...issue,sources:[{...issue.sources[0],url:'javascript:alert(0)'}]}));
  assert.throws(()=>drafts.install(tmp(t),issue,[png]));
});
test('dates are ordered, no future or mislabeled stale copy, no overwrite',t=>{
  const dir=tmp(t);
  assert.equal(JSON.parse(read(dir).body).draft,null);
  drafts.install(dir,issue,images);
  drafts.install(dir,issue,images);
  assert.throws(()=>drafts.install(dir,{...issue,topic:'覆盖'},images));
  drafts.install(dir,{...issue,date:'2099-01-01'},images);
  drafts.install(dir,{...issue,date:'2025-02-02'},images);
  const archive=JSON.parse(read(dir).body);
  assert.deepEqual(archive.dates,['2025-02-02','2025-02-01']);
  assert.equal(archive.draft.date,'2025-02-02');
  assert.equal(JSON.parse(read(dir,'/api/drafts?date=2025-02-01').body).draft.date,issue.date);
  assert.equal(read(dir,'/api/drafts?date=2099-01-01').status,404);
});
test('board header, no arbitrary file reads, valid image fetch',t=>{
  const dir=tmp(t);
  drafts.install(dir,issue,images);
  assert.equal(read(dir,'/api/drafts',{}).status,403);
  assert.equal(read(dir,'/api/drafts?date=..%2Fauth').status,404);
  assert.equal(read(dir,'/drafts/images/auth.json').status,404);
  assert.deepEqual(read(dir,'/drafts/images/'+drafts.digest(png)+'.png').body,png);
});
