'use strict';
// Run the actual dbstore monkeypatch, including the node:fs/promises alias,
// against a local fake psql executable. Only synthetic fixture secrets exist.
const {test}=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),fsp=require('node:fs/promises'),path=require('node:path'),os=require('node:os');
const {spawnSync}=require('node:child_process');
const {create,privateDir}=require('../model-router');
const {isPrivateKey}=require('../private-blob-policy');
const fake='fixture-secret-never-shared';
const oldName='model-routes.private.json';
const legacyTemp=oldName+'.00000000-0000-4000-8000-000000000000';
const exhausted=()=>{throw Object.assign(Error('free exhausted'),{exhausted:true});};
test('actual patched fs: host-only model state, legacy presence only, no blob content reads/upserts or cross-rename',async t=>{
  const top=fs.mkdtempSync(path.join(os.tmpdir(),'private-route-regression-')),home=path.join(top,'home'),bin=path.join(top,'bin');
  const sqlLog=path.join(top,'sql.log'),mode=path.join(top,'legacy-mode');
  fs.mkdirSync(home);fs.mkdirSync(bin);fs.writeFileSync(mode,'f');fs.writeFileSync(sqlLog,'');
  t.after(()=>fs.rmSync(top,{recursive:true,force:true}));
  const normal=Buffer.from('ordinary').toString('base64');
  const stale=Buffer.from('fixture-old-shared-key').toString('base64');
  fs.writeFileSync(path.join(bin,'psql'),`#!/usr/bin/env node
const fs=require('fs'),sql=fs.readFileSync(0,'utf8');
fs.appendFileSync(${JSON.stringify(sqlLog)},JSON.stringify(sql)+'\\n');
if(sql.includes('SELECT 1;'))process.stdout.write('1\\n');
else if(sql.includes('SELECT EXISTS')){ const v=fs.readFileSync(${JSON.stringify(mode)},'utf8');if(v==='err')process.exit(1);process.stdout.write(v+'\\n'); }
else if(sql.includes('SELECT key, content')) {
  if(!sql.includes('key !~')){process.stdout.write(${JSON.stringify(oldName+'|'+stale+'\n'+legacyTemp+'|'+stale+'\n')});}
  process.stdout.write('ordinary.json|${normal}\\n');
}
else if(sql.includes('SELECT key FROM blobs'))process.stdout.write('ordinary.json\\n');
else if(sql.includes('SELECT content')&&sql.includes(${JSON.stringify(oldName)}))process.stdout.write(${JSON.stringify(stale+'\n')});
`,{mode:0o755});
  process.env.PATH=bin+path.delimiter+process.env.PATH;process.env.DBSTORE_QUIET='1';
  delete process.env.DBSTORE_ASYNC_WRITE;
  const db=require('../dbstore').attach(home,'postgres://fixture@127.0.0.1:1/never');
  assert.equal(fs.readFileSync(path.join(home,'ordinary.json'),'utf8'),'ordinary');
  assert.throws(()=>fs.readFileSync(path.join(home,oldName)),{code:'ENOENT'});
  assert.throws(()=>fs.readFileSync(path.join(home,legacyTemp)),{code:'ENOENT'});
  assert(!fs.readdirSync(home).some(isPrivateKey));
  const calls=[];
  const ctx={home,free:exhausted,hasCli:()=>true,cli:async()=>{calls.push('cli');return{text:'cli'};},
    chat:async(p)=>{assert.equal(p.apiKey,fake);calls.push('paid');return 'paid';}};
  const router=create(ctx);
  const add=()=>router.admin('gpm',{action:'add',vendor:'openai',model:'fixture',limit:2,key:fake});
  const state=await add();
  assert.equal(state.privateStoreBlocked,null);
  assert(!JSON.stringify(state).includes(fake));
  const dir=privateDir(home),file=path.join(dir,oldName);
  assert.equal((await fsp.stat(dir)).mode&0o777,0o700);
  assert.equal((await fsp.stat(file)).mode&0o777,0o600);
  assert((await fsp.readFile(file,'utf8')).includes(fake));
  assert.equal((await router.route('gpm',[])).text,'paid');
  assert.equal((await create(ctx).admin('gpm')).paid[0].used,1);
  // Both old local final/temp paths and the sibling final path cannot be
  // renamed into ordinary blobs; ordinary blobs cannot become credentials.
  const oldFile=path.join(home,legacyTemp),legacyFinal=path.join(home,oldName),plain=path.join(home,'ordinary-copy.json');
  await fsp.writeFile(oldFile,'fixture-legacy-local',{mode:0o600});
  await assert.rejects(fsp.rename(oldFile,plain),{code:'EXDEV'});
  await assert.rejects(fsp.rename(file,plain),{code:'EXDEV'});
  await assert.rejects(fsp.rename(path.join(home,'ordinary.json'),legacyFinal),{code:'EXDEV'});
  await fsp.rename(oldFile,legacyFinal);
  assert.equal((await fsp.stat(legacyFinal)).mode&0o777,0o600);
  assert.match((await router.admin('gpm')).privateStoreBlocked,/旧路由记录/);
  await assert.rejects(add(),/轮换旧密钥/);
  await assert.rejects(router.route('gpm',[]),/轮换旧密钥/);
  assert.deepEqual(calls,['paid']);
  await fsp.unlink(legacyFinal); // only synthetic fixture, never real records
  for(const result of ['t','err']){
    fs.writeFileSync(mode,result);
    assert((await router.admin('gpm')).privateStoreBlocked);
    await assert.rejects(router.admin('gpm',{action:'doubao',enabled:true}));
    await assert.rejects(router.route('gpm',[]),{status:429});
    ctx.free=async()=>assert.fail('old cooldown uncertain: even free route should pause');
    await assert.rejects(router.route('gpm',[]),{status:429});
    ctx.free=exhausted;
  }
  assert.deepEqual(calls,['paid']);
  fs.writeFileSync(mode,'f');
  assert.equal((await router.route('gpm',[])).text,'paid');
  await assert.rejects(router.route('gpm',[]),{status:429});
  assert.deepEqual(calls,['paid','paid']); // no budget reset after blocking
  await db.refresh();
  // VT's existing filesystem socket directory remains local and is excluded.
  const sockDir=path.join(home,'private-router');fs.mkdirSync(sockDir,{mode:0o700});
  await fsp.writeFile(path.join(sockDir,'marker'),'fixture-socket-dir');
  assert.deepEqual(await fsp.readdir(sockDir),['marker']);
  assert.equal((await fsp.stat(sockDir)).mode&0o777,0o700);
  // Migration must exclude older local names, entire private directories and
  // symlink aliases even when given the parent of the shared tree.
  await fsp.writeFile(legacyFinal,'fixture-legacy-local');
  await fsp.writeFile(oldFile,'fixture-legacy-temp');
  fs.writeFileSync(path.join(top,'ordinary-file'),'migration-ordinary');
  fs.symlinkSync(file,path.join(top,'alias'));
  const migration=spawnSync(process.execPath,[path.join(__dirname,'../docs/plan/postgres/migrate-to-db.js'),top],
    {encoding:'utf8',env:{...process.env,DATABASE_URL:'postgres://fixture@127.0.0.1:1/never'}});
  assert.equal(migration.status,0,migration.stderr);
  // The fake log itself is inside the scanned top; its contents contain only
  // query metadata; exclude the migration's own SQL log payload below.
  const sqls=fs.readFileSync(sqlLog,'utf8').trim().split('\n').map(JSON.parse);
  const contentReads=sqls.filter(s=>s.includes('SELECT key, content')||s.includes('SELECT content FROM blobs'));
  assert(contentReads.every(s=>s.includes('key !~')||!s.includes(oldName)));
  assert(sqls.filter(s=>s.includes('SELECT EXISTS')).length>=4);
  const inserts=sqls.filter(s=>s.includes('INSERT INTO blobs')).join('\n');
  for(const forbidden of [fake,'fixture-old-shared-key','fixture-legacy-local','fixture-legacy-temp','fixture-socket-dir']){
    assert(!inserts.includes(Buffer.from(forbidden).toString('base64')));
    assert(!inserts.includes(forbidden));
  }
  assert(!inserts.includes("'home/model-routes.private.json"));
  assert(!inserts.includes("'home.private-router/"));
  assert(!inserts.includes("'home/private-router/"));
  assert(!inserts.includes("'alias'"));
  assert(inserts.includes("'ordinary-file'"));
  assert(!sqls.some(s=>s.startsWith('DELETE')&&s.includes(oldName)));
});
test('new directory or key file with unsafe mode/symlink refuses to read or send',async t=>{
  const parent=await fsp.mkdtemp(path.join(os.tmpdir(),'private-route-mode-')),home=path.join(parent,'home');
  await fsp.mkdir(home);t.after(()=>fsp.rm(parent,{recursive:true,force:true}));
  const dir=privateDir(home);
  await fsp.mkdir(dir,{mode:0o755});
  const ctx={home,free:async()=>assert.fail('must not use unsafe state'),hasCli:()=>false,chat:async()=>assert.fail('must not send')};
  await assert.rejects(create(ctx).admin('gpm'),/目录权限不安全/);
  await fsp.chmod(dir,0o700);
  const victim=path.join(parent,'victim'),keyFile=path.join(dir,oldName);
  await fsp.writeFile(victim,'synthetic fixture',{mode:0o600});
  await fsp.symlink(victim,keyFile);
  await assert.rejects(create(ctx).route('gpm',[]),{code:'ELOOP'});
  await fsp.unlink(keyFile);
  await fsp.writeFile(keyFile,'{}',{mode:0o644});
  await assert.rejects(create(ctx).admin('gpm'),/文件权限不安全/);
});
