'use strict';
// Synthetic-only tests. No production endpoints, API tokens, real DB, actual
// owner data, or external network. Fixtures live in a disposable temp directory.
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const os=require('node:os');
const path=require('node:path');
const {execFileSync}=require('node:child_process');
const p=require('../scripts/owner-profile-preflight');
const D='a'.repeat(64), other='b'.repeat(64);
const now=Date.parse('2026-12-31T01:00:00Z');
const metadata={revision:1,digest:D};
const reports=()=>['01','02','03','04','05','06'].map(seatId=>({
  seatId,revision:metadata.revision,digest:D,pass:true,checkedAt:new Date(now-1000).toISOString()
}));
test('six different seats approve exact same revision and digest',()=>{
  assert.deepEqual(p.verifySeats(metadata,reports(),{now}).seats,['01','02','03','04','05','06']);
});
test('missing or duplicated seat fails closed',()=>{
  assert.throws(()=>p.verifySeats(metadata,reports().slice(0,5),{now}));
  const r=reports();r[5]=r[0];assert.throws(()=>p.verifySeats(metadata,r,{now}));
});
test('mismatch one digest, revision, false/string approval fail closed',()=>{
  for(const bad of [{digest:other},{revision:2},{pass:false},{pass:'true'}]){
    const r=reports();Object.assign(r[3],bad);assert.throws(()=>p.verifySeats(metadata,r,{now}));
  }
});
test('receipt rejects profile material, unlisted seat, stale/future time',()=>{
  for(const bad of [{ownerProfile:'synthetic forbidden payload'},{seatId:'07'},
    {checkedAt:new Date(now-3600000).toISOString()},{checkedAt:new Date(now+60000).toISOString()}]){
    const r=reports();Object.assign(r[1],bad);assert.throws(()=>p.verifySeats(metadata,r,{now}));
  }
  assert.throws(()=>p.verifySeats({...metadata,rawProfile:'synthetic forbidden payload'},reports(),{now}));
});
test('reports cannot bypass digest/revision validation',()=>{
  assert.throws(()=>p.verifySeats({revision:'',digest:D},reports(),{now}));
  assert.throws(()=>p.verifySeats({revision:1,digest:'not-a-digest'},reports(),{now}));
});
const tap=(tests=3,pass=3,fail=0,cancelled=0,skipped=0,todo=0)=>
  'TAP version 13\n# tests '+tests+'\n# pass '+pass+'\n# fail '+fail+'\n# cancelled '+cancelled+'\n# skipped '+skipped+'\n# todo '+todo+'\n';
test('TAP summary must have a positive count and all tests pass',()=>{
  assert.equal(p.verifyTap(tap()).pass,3);
  for(const s of [tap(0,0),tap(3,2,1),tap(3,2,0,1),tap(3,2,0,0,1),tap(3,2,0,0,0,1),tap()+tap(),
    tap()+'not ok 1 - contradictory test\n','TAP version 13\n# tests 3\n']) assert.throws(()=>p.verifyTap(s));
});
function temp(t){
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'gpm-synthetic-preflight-'));
  t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
  return root;
}
const files=['core-api/migrations.sql','server.js','web/dist/assets/synthetic.js','web/dist/index.html'];
function fixture(t){
  const root=temp(t);
  for(const f of files){const n=path.join(root,f);fs.mkdirSync(path.dirname(n),{recursive:true});fs.writeFileSync(n,'synthetic:'+f);}
  const m={commit:'1'.repeat(40),files:files.slice().sort().map(f=>({path:f,sha256:p.hashFile(path.join(root,f))}))};
  m.digest=p.manifestDigest(m);
  return {root,m};
}
test('manifest validates bytes and fails on changed migrations, source or built asset',t=>{
  const {root,m}=fixture(t);
  assert.equal(p.verifyFiles(root,m).files,4);
  for(const f of files){
    const n=path.join(root,f);const old=fs.readFileSync(n);
    fs.appendFileSync(n,'changed');
    assert.throws(()=>p.verifyFiles(root,m));
    fs.writeFileSync(n,old);
  }
});
test('manifest rejects traversal, secret file, missing asset, tampered digest',t=>{
  const {root,m}=fixture(t);
  for(const f of ['../other','.env','a/owner-profile.json','core-api/backup.key','/tmp/secret','a\\b','owner.profile.private.json','owner-profile-history.json','private-config.yaml','profile.json','主人画像.json','archive/画像历史.json','history.json']){
    const mm={commit:m.commit,files:[...m.files,{path:f,sha256:D}].sort((a,b)=>a.path<b.path?-1:1)};
    mm.digest=p.manifestDigest(mm);
    assert.throws(()=>p.verifyFiles(root,mm));
  }
  const mm={commit:m.commit,files:m.files.filter(x=>!x.path.includes('/assets/'))};mm.digest=p.manifestDigest(mm);
  assert.throws(()=>p.verifyFiles(root,mm));
  assert.throws(()=>p.verifyFiles(root,{...m,digest:other}));
});
test('sensitive names fail closed even when file exists, ordinary source/config stays deployable',()=>{
  for(const f of ['owner.private.json','owner-profile-history.json','OwnerProfileConfig.JSON',
    'profile.history.jsonl','private-config.yaml','config.json','history.csv','profile.json',
    'nested/private/export.json','private/history.yaml','主人画像.json','画像历史.json','用户画像原文.txt',
    'sample-private.json','foo/backup.dump.gz','a/settings.json','.ENV.local','tokens/private.json']){
    assert.equal(p.secretPath(f),true,'sensitive name accepted: '+f);
  }
  for(const f of ['core-api/owner-profile.js','tests/owner-profile.test.js','web/src/ownerProfile.ts',
    'web/src/components/OwnerProfilePanel.tsx','web/vite.config.ts','web/tsconfig.json',
    'idea-tags.seed.json','design-system/repo-board/tokens.json','.env.example','core-api/blue-history.js']){
    assert.equal(p.secretPath(f),false,'ordinary deployable file rejected: '+f);
  }
});
test('deployed file symlink is rejected even if its target SHA matches',t=>{
  const {root,m}=fixture(t);
  const f=path.join(root,'server.js');
  fs.renameSync(f,f+'.real');
  fs.symlinkSync(f+'.real',f);
  assert.throws(()=>p.verifyFiles(root,m));
});
test('private code archive verifies exact prior SHA and rejects stale/wrong baseline or secret filename',t=>{
  const root=temp(t), tree=path.join(root,'repo-board');
  for(const f of files){const n=path.join(tree,f);fs.mkdirSync(path.dirname(n),{recursive:true});fs.writeFileSync(n,'synthetic:'+f);}
  const out=path.join(root,'synthetic.tar.gz');
  const save=()=>{execFileSync('tar',['-czf',out,'repo-board'],{cwd:root});fs.chmodSync(out,0o600);};
  save();
  const baseline={serverSha256:p.hashFile(path.join(tree,'server.js')),
    migrationSha256:p.hashFile(path.join(tree,'core-api/migrations.sql')),
    indexSha256:p.hashFile(path.join(tree,'web/dist/index.html'))};
  assert.equal(p.verifyCodeBackup(out,Date.now()-10000,baseline).ok,true);
  assert.throws(()=>p.verifyCodeBackup(out,Date.now()+10000,baseline));
  assert.throws(()=>p.verifyCodeBackup(out,Date.now()-10000,{...baseline,serverSha256:other}));
  fs.chmodSync(out,0o644);assert.throws(()=>p.verifyCodeBackup(out,Date.now()-10000,baseline));
  fs.writeFileSync(path.join(tree,'.env'),'SYNTHETIC_NOT_A_SECRET');save();
  assert.throws(()=>p.verifyCodeBackup(out,Date.now()-10000,baseline));
  fs.unlinkSync(path.join(tree,'.env'));
  fs.symlinkSync('server.js',path.join(tree,'linked.js'));save();
  assert.throws(()=>p.verifyCodeBackup(out,Date.now()-10000,baseline),/symlink/);
});
test('DB backup rejects plaintext, malformed encrypted stream and residual plaintext',t=>{
  const root=temp(t), file=path.join(root,'gpm-synthetic.dump.gz.enc'),key=path.join(root,'synthetic.key');
  fs.writeFileSync(key,'SYNTHETIC_KEY_NOT_REAL',{mode:0o600});
  fs.writeFileSync(file,'SYNTHETIC_PLAINTEXT',{mode:0o600});
  assert.throws(()=>p.verifyDbBackup(file,key,Date.now()-10000));
  fs.writeFileSync(file,Buffer.from('Salted__\0\0\0\0INVALID'));
  assert.throws(()=>p.verifyDbBackup(file,key,Date.now()-10000));
  fs.writeFileSync(path.join(root,'.check.tmp'),'SYNTHETIC_RESIDUE',{mode:0o600});
  assert.throws(()=>p.verifyDbBackup(file,key,Date.now()-10000),/residue/);
});
test('seat receipt emits only the five metadata fields, never a profile',()=>{
  const expected={revision:1,digest:D};
  const body={owner_profile:{revision:1,version:1,digest:D,profile:{statements:[
    {id:'requireSoloFirstOrder',kind:'explicit',confidence:1,value:true},
    {id:'maxStartupCny',kind:'unknown',confidence:null,value:null}
  ]}}};
  assert.deepEqual(p.projectReceipt('06',expected,body,new Date(now).toISOString()),
    {seatId:'06',revision:1,digest:D,pass:true,checkedAt:new Date(now).toISOString()});
  const wrong=structuredClone(body);wrong.owner_profile.digest=other;
  assert.throws(()=>p.projectReceipt('06',expected,wrong));
  const leak=structuredClone(body);leak.owner_profile.profile.statements[0].statement='synthetic narrative';
  assert.throws(()=>p.projectReceipt('06',expected,leak));
  const inference=structuredClone(body);inference.owner_profile.profile.statements[0].kind='inference';
  assert.throws(()=>p.projectReceipt('06',expected,inference));
  const custom=structuredClone(body);custom.owner_profile.profile.statements.push({id:'privateNarrative',kind:'explicit',confidence:1,value:1});
  assert.throws(()=>p.projectReceipt('06',expected,custom));
  const arbitrary=structuredClone(body);arbitrary.owner_profile.profile.statements.push({id:'skills',kind:'explicit',confidence:1,value:['synthetic_private_text']});
  assert.throws(()=>p.projectReceipt('06',expected,arbitrary));
});
test('seat-check refuses non-loopback and production port before reading a token',async()=>{
  for(const u of ['https://example.invalid','http://127.0.0.1:8935/','http://localhost:1234/','http://127.0.0.1:1234/path']){
    await assert.rejects(p.seatCheck('06',u,{revision:1,digest:D},'/no/token/should/be/read'),/isolated/);
  }
});
test('synthetic encrypted config-state archive is readable, wrong key and plaintext fail',t=>{
  const root=temp(t), cfg=path.join(root,'synthetic-config'), tar=path.join(root,'tmp-synthetic.tar.gz'),
    enc=path.join(root,'config-state.tar.gz.enc'), key=path.join(root,'synthetic.key'), wrong=path.join(root,'different.key');
  fs.mkdirSync(cfg);
  fs.writeFileSync(path.join(cfg,'synthetic.json'),'{"synthetic":true}');
  fs.writeFileSync(key,'SYNTHETIC_KEY_NOT_REAL',{mode:0o600});
  fs.writeFileSync(wrong,'ANOTHER_SYNTHETIC_KEY',{mode:0o600});
  execFileSync('tar',['-czf',tar,'synthetic-config'],{cwd:root});
  execFileSync('openssl',['enc','-aes-256-cbc','-pbkdf2','-salt','-pass','file:'+key,'-in',tar,'-out',enc]);
  fs.chmodSync(enc,0o600);
  assert.equal(p.verifyConfigBackup(enc,key,Date.now()-10000).tarReadable,true);
  assert.throws(()=>p.verifyConfigBackup(enc,wrong,Date.now()-10000));
  fs.copyFileSync(tar,enc);fs.chmodSync(enc,0o600);
  assert.throws(()=>p.verifyConfigBackup(enc,key,Date.now()-10000),/not openssl/);
});
test('complete bundle must use five exact checksum entries, no plaintext residue, private external key',t=>{
  const root=temp(t), bundle=path.join(root,'bundle'), key=path.join(root,'synthetic.key');
  fs.mkdirSync(bundle,{mode:0o700});
  fs.writeFileSync(key,'SYNTHETIC_KEY_NOT_REAL',{mode:0o600});
  for(const name of ['baseline.json','started-at.txt','database.dump.gz.enc','code.tar.gz','config-state.tar.gz.enc'])
    fs.writeFileSync(path.join(bundle,name),name==='started-at.txt'?new Date().toISOString():'SYNTHETIC_PLACEHOLDER',{mode:0o600});
  fs.writeFileSync(path.join(bundle,'SHA256SUMS'),'bad checksum',{mode:0o600});
  assert.throws(()=>p.verifyBackupBundle(bundle,key),/checksum inventory/);
  fs.writeFileSync(path.join(bundle,'database.dump'),'SYNTHETIC_RESIDUE',{mode:0o600});
  assert.throws(()=>p.verifyBackupBundle(bundle,key),/residue/);
  assert.throws(()=>p.verifyBackupBundle(bundle,path.join(bundle,'database.dump')),/outside/);
});
