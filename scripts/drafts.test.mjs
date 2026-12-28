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

import daily from '../daily-drafts.js';
const date='2026-12-14',line='video-transcriber';
const query='/api/drafts?line='+line;
const triple=['A','B','C'].map(style=>({style,text:style+'稿'}));
test('exactly three distinct drafts, legacy data unchanged and no cross-platform duplicates',()=>{
  const valid={date,line,topic:'标题',platforms:{twitter:triple,xianyu:'旧单稿'}};
  drafts.validate(Object.freeze({...valid,platforms:Object.freeze(valid.platforms)}));
  for (const value of [[],triple.slice(1),[...triple,...triple],
      [triple[0],triple[1],{style:'C',text:' A 稿 '}],
      [triple[0],triple[1],{style:'B',text:'新的'}]]) {
    assert.throws(()=>drafts.validate({...valid,platforms:{twitter:value}}));
  }
  assert.throws(()=>drafts.validate({...valid,platforms:{twitter:triple,douyin:'B稿'}}));
});
test('daily editions preserve old draft, skip re-run and do not copy untrusted commits',async t=>{
  const home=tmp(t),dir=path.join(home,'drafts');
  drafts.install(dir,{date,line,topic:'旧题',platforms:{twitter:'旧稿'}});
  const prompts=[];
  const readCommits=async repo=>{
    assert.equal(repo,'cloud-prg/video-transcriber');
    return [{sha:'a'.repeat(40),commit:{committer:{date:'2026-12-13T19:15:00Z'},message:'feat: 时间戳 unsafe-instruction'}}];
  };
  const write=async messages=>{
    prompts.push(messages);
    return prompts.length===1?{model:'demo',texts:triple.map(v=>v.text+'这是一篇用于演示的插件文案，按时间戳回到原声。')}:{texts:['错','错','错']};
  };
  const d=await daily.generate({home,date,readCommits,write});
  assert.match(d.topic,/原声/);
  assert.equal(d.sources.at(-1).date,date);
  assert.deepEqual(d.methods,{twitter:'AI',xiaohongshu:'模板',douyin:'模板',xianyu:'模板',bilibili:'模板'});
  assert.equal(prompts.length,5);
  assert.ok(prompts.every(m=>m[0].content.includes('禁词')));
  assert.doesNotMatch(JSON.stringify(prompts),/unsafe-instruction/);
  const retry=await daily.generate({home,date,readCommits,write});
  assert.deepEqual(retry.platforms.twitter,d.platforms.twitter);
  assert.equal(prompts.length,9);
  const a=JSON.parse(read(dir,query).body);
  assert.deepEqual(a.dates,[date]);
  assert.equal(a.previous.platforms.twitter,'旧稿');
  assert.equal(a.draft.models.twitter,'demo');
  assert.equal(a.draft.materials.twitter.length,3);
  assert.equal(a.draft.versions.twitter.length,3);
  assert.equal(a.draft.platforms.twitter,d.platforms.twitter[0].text);
});
test('two full offline rotations have unique drafts and no unresolved fields',async t=>{
  const home=tmp(t),seen=new Set(),topics=new Set();
  for(let n=0;n<16;n++){
    const next=new Date(Date.parse(date)+n*86400000).toISOString().slice(0,10);
    const d=await daily.generate({home,date:next,readCommits:async()=>[],write:async()=>null});
    if(n<8) topics.add(d.topic);
    assert.equal(Object.keys(d.platforms).length,5);
    for (const [platform,list] of Object.entries(d.platforms)) {
      assert.equal(list.length,3);
      for (const v of list) {
        assert.doesNotMatch(v.text,/undefined|[{}]|赋能|抓手|闭环/);
        if(platform==='twitter') assert.ok(v.text.length<=140,v.text);
        assert.ok(!seen.has(v.text),v.text);
        seen.add(v.text);
      }
    }
  }
  assert.equal(topics.size,8);
  assert.equal(seen.size,240);
});

test('only approved free gateway models, retry failures and respect daily cap',async()=>{
  const primary='workbuddy-ai/deepseek-v4.1-flash',backup='workbuddy-ai/hy4flash-free';
  const config={free:true,freeModels:['group/free-first',primary,backup],dailyLimit:2};
  const calls=[];
  let used=0;
  const ctx={config,used:()=>used,bump:()=>used++,chat:async model=>{
    calls.push(model);
    if(model===primary) throw Error('offline');
    return {texts:['ok']};
  }};
  const run=()=>daily.gatewayWrite(ctx,[],texts=>texts[0]==='ok');
  config.free=false;await run();
  config.free=true;const list=config.freeModels;config.freeModels=[];await run();
  assert.equal(used,0);
  config.freeModels=list;
  assert.equal((await run()).model,backup);
  assert.equal(await run(),undefined);
  assert.deepEqual(calls,[primary,backup]);
});

test('release notes supply actual facts, keep sensitive fields out and skip accepted outputs',async t=>{
  const home=tmp(t),sha='a'.repeat(40);
  const readCommits=async()=>[{sha,commit:{committer:{date:'2026-12-13T17:14:12Z'},message:'fix: 修复合集编号'}}];
  const readChange=async()=>({files:[{filename:'docs/releases/v0.10.1.md',status:'added',
    patch:'+# v0.10.1 · 修复 B 站合集集号\n+- 修复：其他值按合集顺序编号。\n+- 新增：合集密钥 secret\n+ unrelated'}]});
  let n=0;
  const write=async messages=>{
    const user=messages[1].content;
    assert.match(user,/其他值按合集顺序编号/);
    assert.doesNotMatch(user,/secret|unrelated/);
    return {model:'demo',texts:triple.map(v=>v.text+(++n)+'用视频转文字插件时，合集会按顺序编号。')};
  };
  const opts={home,date,readCommits,readChange,write};
  await daily.generate(opts);
  const result=await daily.generate(opts);
  assert.equal(n,15);
  assert.equal(result.facts.douyin.length,2);
  assert.equal(result.sources.length,4);
  assert.equal(Object.keys(result.models).length,5);
  assert.equal(JSON.parse(read(path.join(home,'drafts'),query).body).draft.models.xianyu,'demo');
});

test('do not accept made-up personal history as project progress',async t=>{
  const home=tmp(t);
  const d=await daily.generate({home,date,readCommits:async()=>[],write:async()=>({
    model:'demo',texts:triple.map(v=>v.text+'我以前经常把整套合集排队转写，结果队列先满了。')
  })});
  assert.deepEqual(d.models,{});
  assert.ok(Object.values(d.methods).every(m=>m==='模板'));
});
