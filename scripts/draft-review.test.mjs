import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import drafts from '../drafts.js';
import workflow from '../draft-review.js';
import cloud from '../draft-cloud-image.js';
import worker from './draft-render.js';
const line='video-transcriber',date='2026-12-14',platform='twitter';
const text='在 B站 合集勾选分集后再转写，可以只转自己要看的几节。';
const base={line,date,topic:'B站合集，只转我想看的几集',methods:{twitter:'模板'}};
const versions=['甲','乙','丙'].map(style=>({style,text:style+text}));
const png='iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=';
function setup(t) {
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'review-'));
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
  const daily=path.join(dir,'daily');
  drafts.install(daily,{...base,platforms:{twitter:versions}},[]);
  drafts.install(path.join(daily,platform),{...base,platforms:{twitter:versions},model:'test',facts:['合集']},[]);
  let revision='';
  const act=(action,fields={})=>{
    const v=workflow.review(dir,{date,platform,index:0,text,revision,action,...fields});
    revision=v.revision;
    return v;
  };
  return {dir,act};
}
const verify={confirmed:true,slots:[{kind:'upload',prompt:'本人操作图'},{kind:'local',prompt:'视频胶片转为纸页'}]};
test('human checks, two image sources, replacement and final approval',t=>{
  const {dir,act}=setup(t);
  assert.throws(()=>act('verify',{...verify,confirmed:false}));
  assert.throws(()=>act('verify',{...verify,text:text+'保证收益'}));
  assert.throws(()=>act('verify',{...verify,platform:'../test'}));
  assert.ok(act('inspect',{text:text+'销量增长了99倍'}).checks.warnings.length);
  const {state}=act('verify',verify);
  const [a,b]=state.slots;
  assert.throws(()=>act('approve',{confirmed:true}));
  const job=workflow.claim(dir,'local');
  assert.equal(job.id,b.id);
  assert.equal(workflow.claim(dir,'local'),null);
  assert.equal(workflow.claim(dir,'cloud'),null);
  workflow.finish(dir,'local',{...job,data:png});
  assert.throws(()=>workflow.finish(dir,'local',{...job,data:png}));
  assert.throws(()=>act('accept',{slot:b.id}),/刷新/);
  act('inspect');
  act('accept',{slot:b.id});
  assert.throws(()=>act('upload',{slot:a.id,data:'xyz'}));
  act('upload',{slot:a.id,data:png});
  act('accept',{slot:a.id});
  act('upload',{slot:a.id,data:png});
  assert.throws(()=>act('approve',{confirmed:true}));
  act('accept',{slot:a.id});
  assert.throws(()=>act('approve',{text:text+'其他内容',confirmed:true}));
  assert.throws(()=>act('approve',{confirmed:false}));
  assert.ok(act('approve',{confirmed:true}).state.approvedAt);
  assert.throws(()=>act('redo',{slot:b.id}));
  const res={writeHead(){},end(body){this.body=JSON.parse(body)}};
  drafts.serve({method:'GET',headers:{'x-repo-board':'1'}},res,new URL('http://localhost/api/drafts?line='+line),dir);
  assert.ok(res.body.draft.reviews.twitter.approvedAt);
  assert.ok(res.body.draft.reviews.twitter.slots.every(s=>s.acceptedAt));
  act('reset');
  assert.equal(act('inspect').state,null);
});
test('changing copy cancels old result, pure text still needs final review',t=>{
  const {dir,act}=setup(t);
  act('verify',verify);
  const job=workflow.claim(dir,'local');
  act('inspect');
  const changed={index:1,text:text+'改稿'};
  act('verify',{...changed,confirmed:true,slots:[]});
  assert.throws(()=>workflow.finish(dir,'local',{...job,data:png}));
  assert.throws(()=>act('approve',{confirmed:true}));
  assert.ok(act('approve',{...changed,confirmed:true}).state.approvedAt);
});
test('local bridge only submits one job, checks identity and downloads corresponding PNG',async()=>{
  const job={date,width:864,height:1152,prompt:'纸页'};
  const local={id:3,dir:'custom',items:[{base:'纸页-1',status:'done'}]};
  const calls=[];
  const data=await worker.render(job,async(route,body)=>{
    calls.push(route);
    if(body){assert.equal(body.count,1);assert.deepEqual(body.prompts,['纸页']);return {job:local};}
    if(route.endsWith('jobs')) return {jobs:[local]};
    return Buffer.from(png,'base64');
  },async()=>{});
  assert.equal(data,png);
  assert.equal(calls.length,3);
  assert.equal(calls.at(-1),'/imagegen/out/custom/'+encodeURIComponent('纸页-1')+'.png');
  await assert.rejects(worker.render(job,async()=>({job:{...local,items:[{base:'../etc'}]}})));
});
test('free cloud image route cannot fall back to other models or follow arbitrary URLs',async()=>{
  const config={free:true,freeModels:['cogview-3-flash'],dailyLimit:3};
  const provider={apiKey:'test'};
  assert.ok(cloud.allowed(config,provider));
  assert.ok(!cloud.allowed({...config,free:false},provider));
  assert.ok(!cloud.allowed({...config,freeModels:['other']},provider));
  let calls=0;
  await assert.rejects(cloud.generate('风景','test',async(url,opts)=>{
    calls++;
    assert.equal(JSON.parse(opts.body).model,'cogview-3-flash');
    return Response.json({data:[{url:'https://example.org/file'}]});
  }));
  assert.equal(calls,1);
});
