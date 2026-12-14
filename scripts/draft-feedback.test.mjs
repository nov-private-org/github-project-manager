import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import drafts from '../drafts.js';
import feedback from '../draft-feedback.js';
import sync from '../draft-sync.js';
const date='2026-12-14',line='video-transcriber',platform='twitter';
const text='B 站的合集可以勾选其中几节进行转写。';
const target={date,line,platform,text,index:0,edition:'daily'};
const note='评论都在问怎么装，改成步骤开头。';
const revision='打开 B 站合集后先勾想看的分集，再点转写所选。';
function dir(t,seed=true) {
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'draft-sync-'));
  t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
  if(seed){
    const issue={date,line,topic:'B站合集，只转我想看的几集',methods:{twitter:'模板'},
      platforms:{twitter:['甲','乙','丙'].map(style=>({style,text:style+text}))}};
    drafts.install(path.join(root,'daily'),issue,[]);
    drafts.install(path.join(root,'daily',platform),{...issue,model:'test',facts:['已修复集号显示']},[]);
    fs.writeFileSync(path.join(root,'draft-worker.key'),'not for sync');
  }
  return root;
}
test('feedback keeps originals, scopes revision, and only remembers opt-in accepted notes',async t=>{
  const root=dir(t);
  const event=await feedback.change(root,{...target,action:'rewrite',note},async(messages,accept)=>{
    assert.match(messages[1].content,/已修复集号显示/);
    assert.match(messages[1].content,/评论都在问怎么装/);
    assert.equal(accept([text]),false);
    assert.equal(accept([revision]),true);
    return {model:'test',texts:[revision]};
  });
  assert.equal(event.before,text);
  assert.equal(event.text,revision);
  assert.deepEqual(feedback.preferences(root,date,line,platform),[]);
  await assert.rejects(feedback.change(root,{...target,index:1,action:'apply',id:event.id}));
  await feedback.change(root,{...target,action:'apply',id:event.id,remember:true});
  assert.deepEqual(feedback.preferences(root,date,line,platform),[note]);
  assert.deepEqual(feedback.preferences(root,date,line,'douyin'),[]);
  const failed=await feedback.change(root,{...target,action:'rewrite',note},async()=>null);
  assert.equal(failed.kind,'failed');
  assert.equal(failed.text,text);
  await assert.rejects(feedback.change(root,{...target,action:'edit',text:'github_pat_'+('x'.repeat(40))}));
  assert.equal(feedback.history(root,date).length,3);
});
test('sync merges immutable edits on SHA collision and restores a clean client without credentials',async t=>{
  const a=dir(t),b=dir(t,false);
  const edit=await feedback.change(a,{...target,action:'edit'});
  const other={...edit,id:'f'.repeat(36),text:revision};
  let remote,puts=0;
  const encode=d=>Buffer.from(JSON.stringify(d)).toString('base64');
  const gh=async(method,url,opts)=>{
    assert.equal(url,'repo/contents/drafts/'+date+'.json');
    if(method==='GET'){
      if(remote)return remote;
      throw Object.assign(Error(),{status:404});
    }
    puts++;
    if(puts===1){
      remote={sha:'stale',content:encode({schema:1,date,files:{},history:[other]})};
      throw Object.assign(Error(),{status:409});
    }
    assert.equal(opts.body.sha,'stale');
    remote={sha:'new',content:opts.body.content};
    return {content:remote};
  };
  await sync.syncDay(a,date,'repo',gh);
  await sync.syncDay(b,date,'repo',gh);
  assert.equal(puts,2);
  assert.equal(feedback.history(b,date).length,2);
  assert.equal(Object.keys(sync.snapshot(b,date).files).length,2);
  assert.equal(fs.existsSync(path.join(b,'draft-worker.key')),false);
  const remoteData=JSON.parse(Buffer.from(remote.content,'base64'));
  const bad={...remoteData,files:{'../auth.json':Object.values(remoteData.files)[0]}};
  assert.throws(()=>sync.merge(sync.snapshot(a,date),bad));
  remoteData.files[Object.keys(remoteData.files)[0]].topic='冲突稿';
  assert.throws(()=>sync.merge(sync.snapshot(a,date),remoteData),/冲突/);
});
test('sync refuses a public repo or changed account',async t=>{
  const root=dir(t);
  const create=user=>sync.create({dir:root,login:async()=>user,owner:'me',repo:async()=>'dedicated',mark:'专用',
    gh:async method=>{assert.equal(method,'GET');return {private:false,full_name:'me/dedicated',description:'专用'};}});
  assert.equal((await create('me').run()).state,'error');
  assert.equal((await create('other').run()).state,'error');
});

test('sync rejects nested credential fields even in valid draft files',t=>{
  const root=dir(t);
  const file=path.join(root,'daily',drafts.fileOf(line,date));
  const original=JSON.parse(fs.readFileSync(file));
  fs.writeFileSync(file,JSON.stringify({...original,metadata:{apiKey:'secret-example'}}));
  assert.throws(()=>sync.snapshot(root,date),/内容异常/);
});
