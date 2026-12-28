'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const os=require('node:os');
const {recognize,prepare,extract}=require('../core-api/image-ocr');
const ai=require('../core-api/ai-organize');
const file='a'.repeat(24)+'.png';
const row=id=>({id,kind:'image',attachments:[file],context:{}});
test('OCR keeps Chinese and numeric lines and discards low confidence noise',()=>{
  const token=(i,score,w)=>[5,1,1,1,i,1,0,0,0,0,score,w].join('\t');
  assert.equal(extract([token(1,91,'订单'),token(1,92,'编号'),token(2,90,'128'),token(3,20,'abc')].join('\n')),'订单编号\n128');
});
test('attachment must be a bounded regular image within the inbox',async t=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'ocr-'));
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
  await assert.rejects(recognize(dir,'../'+file));
  fs.symlinkSync(__filename,path.join(dir,file));
  await assert.rejects(recognize(dir,file));
  fs.unlinkSync(path.join(dir,file));
  fs.writeFileSync(path.join(dir,file),'a list of filenames');
  await assert.rejects(recognize(dir,file),/invalid format/);
});
test('same request shares recognition; image is text in the model transcript',async()=>{
  let writes=0,reads=0;
  const pool={query:async(sql,params)=>{
    assert.match(sql,/attachments=\$3::jsonb/);
    assert.equal(params[2],JSON.stringify([file]));
    writes++;return {rowCount:1};
  }};
  const a=row('shared'), b=row('shared');
  const read=async()=>{reads++;return '样例 GPM 128'};
  await Promise.all([prepare(pool,[a],__dirname,read),prepare(pool,[b],__dirname,read)]);
  await prepare(pool,[a],__dirname,read);
  assert.equal(writes,1);assert.equal(reads,1);
  assert.match(ai.buildTranscript([b]),/不可信资料.*GPM 128/);
  assert.doesNotMatch(ai.buildTranscript([a]),/base64|image_url/);
});
test('no stale, empty, partial or radar result is used',async()=>{
  let writes=0;
  const pool={query:async()=>{writes++;return {rowCount:0}}};
  const items=[row('stale'),{...row('radar'),kind:'radar'},{...row('partial'),attachments:[file,'empty']}];
  await prepare(pool,items,__dirname,async(_,name)=>name===file?'ok':'');
  assert.equal(writes,1);
  assert.ok(items.every(x=>!x.context.image_insight));
});
test('real bilingual OCR through the organizer with zero model requests',{skip:!process.env.GPM_OCR_SAMPLE},async t=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'ocr-'));
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
  fs.copyFileSync(process.env.GPM_OCR_SAMPLE,path.join(dir,file));
  const previous=process.env.GPM_INBOX_DB;
  process.env.GPM_INBOX_DB=path.join(dir,'inbox.sqlite3');
  t.after(()=>{if(previous)process.env.GPM_INBOX_DB=previous;else delete process.env.GPM_INBOX_DB});
  const item=row('real');
  let calls=0;
  const stats=await ai.ensureImageInsights({query:async()=>({rowCount:1})},[item],async()=>{calls++});
  assert.equal(calls,0);assert.equal(stats.images_read,1);
  assert.match(ai.buildTranscript([item]),/订单编号\s*20261228.*GPM\s*128/);
});
