'use strict';
// Native, isolated PostgreSQL only. The fixture contains no owner data;
// actual pg_dump and pg_restore are required, not mocked.
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),net=require('node:net');
const {execFileSync,spawn}=require('node:child_process');
const {Client}=require('../core-api/node_modules/pg');
const {verifyBackupBundle}=require('../scripts/owner-profile-preflight');
const pgBin=process.env.TEST_PG_BIN;
const repo=path.resolve(__dirname,'..');
function available(binary){try{execFileSync(binary,['--version'],{stdio:'ignore'});return true;}catch{return false;}}
const ready=Boolean(pgBin&&['psql','pg_dump','pg_restore','openssl','tar'].every(available));
const run=(c,args,opts={})=>execFileSync(c,args,{stdio:['ignore','pipe','pipe'],...opts});
const start=(c,args,opts={})=>new Promise((ok,fail)=>{const child=spawn(c,args,{stdio:'ignore',...opts});child.on('error',fail);child.on('exit',code=>code===0?ok():fail(Error(c+' exited '+code)));});
function freePort(){return new Promise((ok,fail)=>{const s=net.createServer();s.once('error',fail);s.listen(0,'127.0.0.1',()=>{const p=s.address().port;s.close(()=>ok(p));});});}
test('encrypted backup preserves tooling and restores one exported PG snapshot during a concurrent update',{skip:!ready,timeout:60000},async t=>{
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'gpm-backup-snapshot-'));fs.chmodSync(root,0o700);
 const pg=path.join(root,'pg'),code=path.join(root,'repo-board'),cfg=path.join(root,'config'),backups=path.join(root,'backups'),key=path.join(root,'key');
 let running=false,old,writer,restored;
 t.after(async()=>{for(const c of [old,writer,restored]){if(c)await c.end().catch(()=>{});}if(running)try{run(path.join(pgBin,'pg_ctl'),['-D',pg,'stop','-m','fast','-w']);}catch{}fs.rmSync(root,{recursive:true,force:true});});
 run(path.join(pgBin,'initdb'),['-D',pg,'-U','postgres','--auth=trust','--no-locale','-E','UTF8']);
 const port=await freePort();
 run(path.join(pgBin,'pg_ctl'),['-D',pg,'-o','-p '+port+' -k '+root+' -c listen_addresses=127.0.0.1','-l',path.join(root,'pg.log'),'start','-w']);running=true;
 const url=name=>'postgres://postgres@127.0.0.1:'+port+'/'+name;
 const admin=new Client({connectionString:url('postgres')});await admin.connect();
 try{await admin.query('CREATE DATABASE source_fixture');await admin.query('CREATE DATABASE restore_fixture');}finally{await admin.end();}
 old=new Client({connectionString:url('source_fixture')});writer=new Client({connectionString:url('source_fixture')});await old.connect();await writer.connect();
 await writer.query("CREATE TABLE marker(t text); INSERT INTO marker VALUES ('before')");
 const files={'server.js':'synthetic server','core-api/migrations.sql':'synthetic migration','web/dist/index.html':'synthetic UI','.commandcode/settings.json':'synthetic private tool settings','.commandcode/taste/taste.md':'synthetic nested settings'};
 for(const [name,value] of Object.entries(files)){const f=path.join(code,name);fs.mkdirSync(path.dirname(f),{recursive:true,mode:0o700});fs.writeFileSync(f,value,{mode:0o600});}
 fs.mkdirSync(cfg,{mode:0o700});fs.mkdirSync(backups,{mode:0o700});fs.writeFileSync(path.join(cfg,'runtime.txt'),'synthetic state',{mode:0o600});fs.writeFileSync(key,'synthetic fixture only',{mode:0o600});
 await old.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
 const snapshot=(await old.query('SELECT pg_export_snapshot() AS id')).rows[0].id;
 assert.equal((await old.query('SELECT t FROM marker')).rows[0].t,'before');
 await writer.query("UPDATE marker SET t='after'");
 assert.equal((await writer.query('SELECT t FROM marker')).rows[0].t,'after');
 const env={...process.env,GPM_UPGRADE_BACKUP_ROOT:backups,GPM_UPGRADE_KEY_FILE:key,GPM_UPGRADE_DATABASE_URL:url('source_fixture'),GPM_UPGRADE_CODE_DIR:code,GPM_UPGRADE_CONFIG_DIR:cfg,GPM_UPGRADE_DB_SNAPSHOT:snapshot};
 await start('bash',[path.join(repo,'scripts/owner-profile-backup.sh'),'--perform'],{env});
 assert.equal((await old.query('SELECT t FROM marker')).rows[0].t,'before');await old.query('ROLLBACK');
 const dirs=fs.readdirSync(backups);assert.equal(dirs.length,1);const bundle=path.join(backups,dirs[0]);
 assert.equal(verifyBackupBundle(bundle,key).ok,true);
 const names=run('tar',['-tzf',path.join(bundle,'code.tar.gz')]).toString();assert.ok(!names.includes('.commandcode'));
 for(const name of ['.commandcode/settings.json','.commandcode/taste/taste.md']){
  const bytes=run('bash',['-c','set -euo pipefail; openssl enc -d -aes-256-cbc -pbkdf2 -pass "file:$1" -in "$2" | tar -xOzf - "$3"','config-fixture',key,path.join(bundle,'config-state.tar.gz.enc'),'repo-board/'+name]);
  assert.equal(bytes.toString(),files[name]);
 }
 const restoredCfg=run('bash',['-c','set -euo pipefail; openssl enc -d -aes-256-cbc -pbkdf2 -pass "file:$1" -in "$2" | tar -xOzf - config/runtime.txt','config-fixture',key,path.join(bundle,'config-state.tar.gz.enc')]);
 assert.equal(restoredCfg.toString(),'synthetic state');
 run('bash',['-c','set -euo pipefail; openssl enc -d -aes-256-cbc -pbkdf2 -pass "file:$1" -in "$2" | gzip -dc | pg_restore --exit-on-error --no-password -d "$3"','restore-fixture',key,path.join(bundle,'database.dump.gz.enc'),url('restore_fixture')]);
 restored=new Client({connectionString:url('restore_fixture')});await restored.connect();
 assert.equal((await restored.query('SELECT t FROM marker')).rows[0].t,'before');
 assert.equal((await writer.query('SELECT t FROM marker')).rows[0].t,'after');
});
