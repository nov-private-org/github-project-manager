const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {execFileSync}=require('node:child_process');
const script=path.resolve(__dirname,'../scripts/rotate-deploy-backups.sh');
test('rotate only validated deployment archives after checking the current pointer',t=>{
  const home=fs.mkdtempSync(path.join(require('node:os').tmpdir(),'backup-test-'));
  t.after(()=>fs.rmSync(home,{recursive:true,force:true}));
  const dir=path.join(home,'backups');
  fs.mkdirSync(dir);
  for(const name of ['server.js','web/dist/index.html','core-api/package.json']){
    const file=path.join(home,'repo-board',name);
    fs.mkdirSync(path.dirname(file),{recursive:true});
    fs.writeFileSync(file,'sample');
  }
  const archive=n=>'repo-board-pre-batch1-20261226-14000'+n+'.tar.gz';
  const run=n=>execFileSync('bash',[script,archive(n)],{env:{...process.env,HOME:home},stdio:'pipe'});
  const save=n=>execFileSync('tar',['-czf',path.join(dir,archive(n)),'repo-board'],{cwd:home});
  const exists=name=>fs.existsSync(path.join(dir,name));
  for(const i of [1,2,3,4])save(i);
  fs.writeFileSync(path.join(dir,'latest-pre-batch1.txt'),archive(5));
  fs.writeFileSync(path.join(dir,archive(5)),'broken');
  fs.writeFileSync(path.join(dir,'database.tar.gz'),'db');
  fs.symlinkSync('database.tar.gz',path.join(dir,archive(0)));
  assert.throws(()=>run(5));
  assert.ok(exists(archive(1)));
  save(5);
  run(4);
  assert.ok(exists(archive(1)));
  run(5);
  assert.deepEqual([1,2,3,4,5].map(i=>exists(archive(i))),[false,false,true,true,true]);
  assert.ok(exists(archive(0))&&exists('database.tar.gz'));
});
