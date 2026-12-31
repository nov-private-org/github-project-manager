#!/usr/bin/env node
'use strict';
// Read-only deployment/approval verification. No network except explicit health
// check of the current server's loopback; no backup creation, deployment, DB
// mutation, credential output, or simulated production receipt generation.
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const {spawnSync} = require('node:child_process');

const SEATS = Object.freeze(['01','02','03','04','05','06']);
const HEX = /^[0-9a-f]{64}$/;
const COMMIT = /^[0-9a-f]{40}$/;
const BOOT = /^\d+-\d+(?:\.\d+)?$/;
const MANDATORY = ['server.js','core-api/migrations.sql','web/dist/index.html'];
function need(ok, msg) { if (!ok) throw new Error(msg); }
function sha(x) { return crypto.createHash('sha256').update(x).digest('hex'); }
function readJSON(p) { return JSON.parse(fs.readFileSync(p, 'utf8')); }
function ownKeys(obj, want) {
  return obj && typeof obj === 'object' && !Array.isArray(obj) &&
    Object.keys(obj).length===want.length&&want.every(key=>Object.hasOwn(obj,key));
}
function revisionOK(rev) {
  return Number.isSafeInteger(rev) && rev >= 1;
}
function validTime(s) {
  return typeof s === 'string' &&
    /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?(?:Z|[+-]\d{2}:\d{2})$/.test(s) &&
    Number.isFinite(Date.parse(s));
}
function verifySeats(expected, reports, {now=Date.now(), maxAgeMs=30*60*1000}={}) {
  need(ownKeys(expected,['revision','digest']) && revisionOK(expected.revision) &&
    HEX.test(expected.digest), 'invalid expected revision/digest; use actual owner API readback metadata only');
  need(Array.isArray(reports) && reports.length === SEATS.length, 'exactly six seat receipts required');
  const seen = new Set();
  for (const r of reports) {
    need(ownKeys(r,['seatId','revision','digest','pass','checkedAt']), 'receipt contains missing or unexpected fields');
    need(SEATS.includes(r.seatId) && !seen.has(r.seatId), 'unknown or duplicate seat');
    need(r.pass === true && r.revision === expected.revision && r.digest === expected.digest, 'seat approval or exact revision/digest mismatch');
    need(validTime(r.checkedAt), 'invalid seat timestamp');
    const t = Date.parse(r.checkedAt);
    need(t <= now+30000 && t >= now-maxAgeMs, 'stale or future seat check');
    seen.add(r.seatId);
  }
  need(seen.size === SEATS.length, 'missing seat');
  // Structural consistency only. The caller must collect each actual API read
  // independently from the named agent, not generate these five fields locally.
  return {ok:true, seats:[...SEATS], revision:expected.revision, digest:expected.digest, source:'caller-supplied actual API receipts; structural check'};
}
function safeRel(rel) {
  return typeof rel === 'string' && rel.length>0 && !/[\\\x00-\x1f]/.test(rel) &&
    !path.isAbsolute(rel) && rel.split('/').every(s=>s && s!=='.' && s!=='..');
}
function secretPath(rel) {
  return rel.split('/').some(s=>{
    // Application code (owner-profile.js, OwnerProfilePanel.tsx) may deploy.
    // Raw profile/config/history/credentials and private fixture exports may not.
    if(/^(?:\.git|\.ssh|\.repo-board|private(?:[-_.]data)?|secrets?|credentials?|owner[-_.]?profile|profile[-_.]history|private[-_.]history|id_(?:rsa|ed25519|ecdsa)(?:\.pub)?|.*\.(?:pem|key|p12|pfx|sqlite3?|db|dump)(?:\.gz)?)$/i.test(s)) return true;
    if(/^\.env(?:\.|$)/i.test(s)&&s!=='.env.example') return true;
    if(/(?:^|[._-])private\.json$/i.test(s)) return true;
    const data=/\.(?:jsonl?|ndjson|ya?ml|toml|ini|env|conf|cfg|csv|tsv|txt|md|log)(?:\.gz)?$/i.test(s);
    if(!data) return false;
    const simple=s.replace(/[._-]/g,'').toLowerCase();
    return /^(?:ownerprofile|privateprofile|personalprofile|userprofile|profilehistory|profileconfig|profilesettings|profileraw|profileprivate|privateconfig|privatehistory|historyprofile|historyprivate|ownerhistory|ownerconfig|ownerdata|credentials|secret|apikeys|accesstokens|authtokens)/.test(simple) ||
      /^(?:profile|config|settings|history|private|db-conn|backup)\.(?:jsonl?|ndjson|ya?ml|toml|ini|env|conf|cfg|csv|tsv|txt|md|log)(?:\.gz)?$/i.test(s) ||
      /(?:^|[._-])(?:private|secret|sensitive|credential|credentials)(?:[._-]|$)/i.test(s) ||
      /(?:主人画像|个人画像|用户画像|画像原文|画像历史|私密|私有|隐私|机密|密钥)/.test(s);
  });
}
function regular(root, rel) {
  need(safeRel(rel) && !secretPath(rel), 'unsafe or sensitive manifest path');
  const base=path.resolve(root), absolute=path.resolve(base,rel);
  need(absolute.startsWith(base+path.sep), 'path escapes deployment tree');
  let cur=base;
  for(const part of rel.split('/')) {
    cur=path.join(cur,part);
    const st=fs.lstatSync(cur);
    need(!st.isSymbolicLink(), 'symlink in deployment tree');
  }
  need(fs.statSync(absolute).isFile(), 'non-regular deployment file');
  return absolute;
}
function hashFile(file) {
  const hash=crypto.createHash('sha256'), fd=fs.openSync(file,'r');
  try {
    const buf=Buffer.allocUnsafe(64*1024);
    let n; while((n=fs.readSync(fd,buf,0,buf.length,null))!==0) hash.update(buf.subarray(0,n));
    return hash.digest('hex');
  } finally { fs.closeSync(fd); }
}
function run(cmd,args,opts={}) {
  const result=spawnSync(cmd,args,{encoding:'utf8',maxBuffer:16*1024*1024,timeout:120000,...opts});
  need(!result.error && result.status===0, 'read-only command did not complete successfully: '+cmd);
  return result.stdout;
}
function deployTracked(rel) {
  return !rel.split('/').some(x=>x==='node_modules'||x==='.git'||x==='.DS_Store'||x.endsWith('.log')||x==='nohup.out') &&
    !/^(?:\.commandcode\/|web\/\.playwright-cli\/|build-dmg\/|build-release\/|随身笔记\.md$)/.test(rel);
}
function walk(root, rel) {
  const absolute=path.resolve(root,rel);
  need(!fs.lstatSync(absolute).isSymbolicLink() && fs.statSync(absolute).isDirectory(), 'missing or unsafe build tree');
  return fs.readdirSync(absolute,{withFileTypes:true}).flatMap(e=>{
    const name=rel+'/'+e.name;
    need(!e.isSymbolicLink(), 'symlink in build tree');
    if(e.isDirectory()) return walk(root,name);
    need(e.isFile(), 'non-regular build asset');
    return [name];
  });
}
function manifestDigest(m) { return sha(JSON.stringify({commit:m.commit,files:m.files})); }
function captureManifest(root) {
  const cwd=path.resolve(root);
  const commit=run('git',['rev-parse','HEAD'],{cwd}).trim();
  need(COMMIT.test(commit), 'invalid git revision');
  need(run('git',['status','--porcelain','--untracked-files=all'],{cwd}).trim()==='', 'source working tree is not clean; commit final reviewed files before capture');
  const tracked=run('git',['ls-files','-z'],{cwd}).split('\0').filter(Boolean).filter(deployTracked);
  const list=[...new Set([...tracked,...walk(cwd,'web/dist')])].sort();
  const files=list.map(rel=>({path:rel,sha256:hashFile(regular(cwd,rel))}));
  const m={commit,files};
  need(MANDATORY.every(p=>list.includes(p)), 'manifest missing mandatory deployment files');
  need(files.some(x=>x.path.startsWith('web/dist/assets/')), 'manifest missing build assets');
  return {...m,digest:manifestDigest(m)};
}
function verifyManifest(m) {
  need(ownKeys(m,['commit','files','digest']) && COMMIT.test(m.commit) &&
    HEX.test(m.digest) && Array.isArray(m.files), 'invalid deployment manifest');
  let previous='';
  for (const f of m.files) {
    need(ownKeys(f,['path','sha256']) && safeRel(f.path) && !secretPath(f.path) &&
      HEX.test(f.sha256) && f.path>previous,'invalid, duplicate or unsorted manifest entry');
    previous=f.path;
  }
  need(MANDATORY.every(p=>m.files.some(f=>f.path===p)), 'missing mandatory deployment file');
  need(m.files.some(f=>f.path.startsWith('web/dist/assets/')), 'missing build assets');
  need(m.digest===manifestDigest(m),'manifest digest mismatch');
}
function verifyFiles(root,m) {
  verifyManifest(m);
  for (const f of m.files) need(hashFile(regular(root,f.path))===f.sha256,'deployed file SHA mismatch');
  // The current deployment intentionally retains old immutable asset chunks;
  // verify all expected chunks, not absence of older files.
  return {ok:true,commit:m.commit,digest:m.digest,files:m.files.length};
}
function verifyTap(tap) {
  const count=(k)=>{
    const re=new RegExp('^# '+k+' (\\d+)\\s*$','gm');
    const matches=[...tap.matchAll(re)];
    need(matches.length===1,'missing or ambiguous TAP summary: '+k);
    return Number(matches[0][1]);
  };
  const tests=count('tests'), pass=count('pass'), fail=count('fail');
  need(tests>0 && tests===pass && fail===0 && count('cancelled')===0 &&
    count('skipped')===0 && count('todo')===0 && !/^not ok\b/m.test(tap), 'tests failed, empty, cancelled or skipped');
  return {ok:true,tests,pass,fail,source:'TAP structural validation; caller must attest actual exit code 0'};
}
function privateRegular(file, since) {
  const st=fs.lstatSync(file);
  need(st.isFile() && !st.isSymbolicLink() && (st.mode&0o077)===0 && st.size>0, 'backup/key not private regular readable file');
  fs.accessSync(file,fs.constants.R_OK);
  if(since!==undefined) need(st.mtimeMs>=since && st.mtimeMs<=Date.now()+30000,'backup not fresh for this deployment');
}
function verifyCodeBackup(file,since,baseline) {
  need(ownKeys(baseline,['serverSha256','migrationSha256','indexSha256']) &&
    Object.values(baseline).every(x=>typeof x==='string' && HEX.test(x)), 'need actual prior production code SHA baseline');
  privateRegular(file,since);
  const names=run('tar',['-tzf',file]).trim().split('\n');
  const listing=run('tar',['-tvzf',file]).trim().split('\n');
  need(listing.length===names.length&&listing.every(line=>/^[-d]/.test(line)),
    'code archive contains symlink, hardlink or special member');
  const required={'repo-board/server.js':baseline.serverSha256,
    'repo-board/core-api/migrations.sql':baseline.migrationSha256,
    'repo-board/web/dist/index.html':baseline.indexSha256};
  need(names.length>3,'empty code archive');
  for(const full of names) {
    const name=full.replace(/\/$/,'');
    need(safeRel(name)&& name.split('/')[0]==='repo-board'&&!secretPath(name),'unsafe or sensitive name in code archive');
  }
  // List and hash only known required code files; never extract anything.
  for(const [p,want] of Object.entries(required)) {
    need(names.filter(n=>n===p).length===1,'code archive missing/duplicates required file');
    const buf=run('tar',['-xOzf',file,p],{encoding:null});
    need(sha(buf)===want,'code rollback archive does not match prior actual deployed SHA');
  }
  return {ok:true,sha256:hashFile(file),privateMode:true,requiredBaselineMatches:true,
    limitation:'archive path/type checks do not prove all source contents free of secrets; review tracked files separately'};
}
function verifyDbBackup(file,key,since) {
  privateRegular(file,since); privateRegular(key);
  const fd=fs.openSync(file,'r'),magic=Buffer.alloc(8);
  try{need(fs.readSync(fd,magic,0,8,0)===8&&magic.toString('ascii')==='Salted__','not an openssl salted encrypted archive');}
  finally{fs.closeSync(fd);}
  // pg-backup.sh creates a plaintext .check.tmp during its own verification;
  // fail closed if any such file or plaintext dump is left behind.
  for(const name of fs.readdirSync(path.dirname(file))) {
    need(!/^\.check\.tmp$|^\.?gpm-.*\.dump(?:\.gz)?$|^\.gpm-.*\.part$/.test(name),
      'plaintext or incomplete backup residue found');
  }
  // No plaintext materialization: verify whole gzip stream then verify the PG
  // TOC independently, draining pipe after pg_restore exits. No stdout/stderr
  // from decryption or TOC is emitted. Pass the key FILE, not secret bytes.
  const verify=spawnSync('bash',['-c',`set -euo pipefail
openssl enc -d -aes-256-cbc -pbkdf2 -pass "file:$2" -in "$1" | gzip -t
openssl enc -d -aes-256-cbc -pbkdf2 -pass "file:$2" -in "$1" | gzip -dc | {
  set +e
  pg_restore -l >/dev/null
  rc=$?
  cat >/dev/null
  exit "$rc"
}`,'verify-db',file,key],{stdio:'ignore',timeout:300000});
  need(!verify.error&&verify.status===0,'encrypted DB archive decryption/gzip/pg_restore TOC check failed or unavailable');
  return {ok:true,sha256:hashFile(file),encrypted:true,privateMode:true,gzipIntegrity:true,tocReadable:true,
    limitation:'TOC and gzip verified; isolated full restore is separate'};
}
function verifyConfigBackup(file,key,since) {
  privateRegular(file,since); privateRegular(key);
  const fd=fs.openSync(file,'r'),magic=Buffer.alloc(8);
  try{need(fs.readSync(fd,magic,0,8,0)===8&&magic.toString('ascii')==='Salted__','config-state backup is not openssl encrypted');}
  finally{fs.closeSync(fd);}
  const check=spawnSync('bash',['-c',`set -euo pipefail
openssl enc -d -aes-256-cbc -pbkdf2 -pass "file:$2" -in "$1" | gzip -t
openssl enc -d -aes-256-cbc -pbkdf2 -pass "file:$2" -in "$1" | tar -tzf - >/dev/null`,'verify-config',file,key],
    {stdio:'ignore',timeout:300000});
  need(!check.error&&check.status===0,'encrypted config-state backup is unreadable');
  return {ok:true,sha256:hashFile(file),encrypted:true,gzipIntegrity:true,tarReadable:true};
}
function verifyBackupBundle(directory,key) {
  const st=fs.lstatSync(directory);
  need(st.isDirectory()&&!st.isSymbolicLink()&&(st.mode&0o077)===0,'backup bundle directory must be private');
  const base=fs.realpathSync(directory), realKey=fs.realpathSync(key);
  need(!realKey.startsWith(base+path.sep),'encryption key must stay outside backup bundle');
  privateRegular(key);
  const members=['baseline.json','started-at.txt','database.dump.gz.enc','code.tar.gz','config-state.tar.gz.enc'];
  const expected=[...members,'SHA256SUMS'].sort();
  const actual=fs.readdirSync(base).sort();
  need(actual.length===expected.length&&actual.every((x,i)=>x===expected[i]),'backup bundle missing artifact or contains unexpected/plaintext/incomplete residue');
  const file=name=>path.join(base,name);
  for(const name of expected)privateRegular(file(name));
  const started=fs.readFileSync(file('started-at.txt'),'utf8').trim();
  need(validTime(started)&&Date.parse(started)<=Date.now()+30000&&Date.parse(started)>=Date.now()-4*60*60*1000,
    'backup bundle must be fresh for the current paused deployment');
  const since=Date.parse(started);
  const sums=fs.readFileSync(file('SHA256SUMS'),'utf8').trim().split('\n');
  need(sums.length===members.length,'backup checksum inventory incomplete');
  const observed=new Set();
  for(const line of sums) {
    const m=/^([0-9a-f]{64})  ([A-Za-z0-9_.-]+)$/.exec(line);
    need(m&&members.includes(m[2])&&!observed.has(m[2])&&hashFile(file(m[2]))===m[1],
      'backup artifact SHA mismatch or unsafe checksum member');
    observed.add(m[2]);
  }
  return {ok:true,startedAt:started,checksumCount:observed.size,
    db:verifyDbBackup(file('database.dump.gz.enc'),key,since),
    code:verifyCodeBackup(file('code.tar.gz'),since,readJSON(file('baseline.json'))),
    config:verifyConfigBackup(file('config-state.tar.gz.enc'),key,since)};
}
function projectReceipt(seatId,expected,body,checkedAt=new Date().toISOString()) {
  need(SEATS.includes(seatId),'invalid seat');
  need(ownKeys(expected,['revision','digest'])&&Number.isSafeInteger(expected.revision)&&expected.revision>0&&HEX.test(expected.digest),
    'invalid expected actual API metadata');
  need(ownKeys(body,['owner_profile']),'unexpected radar profile envelope');
  const r=body.owner_profile;
  need(ownKeys(r,['revision','version','digest','profile'])&&r.version===1&&r.revision===expected.revision&&r.digest===expected.digest,
    'actual radar readback revision/digest mismatch');
  need(ownKeys(r.profile,['statements'])&&Array.isArray(r.profile.statements)&&r.profile.statements.length<=100,
    'invalid least-privileged projection');
  const ids=new Set();
  // Independent fail-closed projection contract, deliberately narrower than
  // the owner's full record and tied to version 1 of the external API.
  const numbers=new Set(['maxStartupCny','targetValidationDays','maxTeamSize','preferredTeamSize','availableHoursPerWeek']);
  const bools=new Set(['requireSoloFirstOrder','requireNoSpecialNetwork','separateLivingReserve']);
  const ranges=new Set(['monthlyNetTarget','initialMonthlyNetTarget','stageTargetWeeklyOrders','stageTargetMonthlyOrders']);
  const arrays=new Set(['skills','preferredWorkflows','excludedCategories','priorities','depriorities']);
  const publicTokens=new Set([
    'frontend_engineering','react','typescript','javascript','html_css','vibe_coding','ai_agent','automation',
    'online_first','solo_first','visual_learning','hands_on','structured_ranking','observe_imitate_feedback',
    'ai_assisted_information_processing','self_directed','low_inventory','self_service',
    'illegal_or_deceptive','high_financing','brand_endorsement','complex_low_level_engineering','custom_hardware',
    'long_professional_training','heavy_personal_ip','heavy_social_dependency','high_after_sales','high_inventory','high_fixed_cost',
    'p0_physical_light_asset','p0_physical_digital','p1_vertical_ecommerce','p1_cross_border_niche_consumer',
    'p1_small_business_ai_automation','p2_low_complexity_vertical_software','p2_other_evidence_supported',
    'avoid_custom_hardware','avoid_hiring','avoid_fundraising'
  ]);
  const n=x=>typeof x==='number'&&Number.isFinite(x)&&x>=0;
  for(const item of r.profile.statements) {
    need(ownKeys(item,['id','kind','confidence','value'])&&typeof item.id==='string'&&!ids.has(item.id)&&
      ['explicit','observation','unknown'].includes(item.kind), 'projection may expose private narrative or inference');
    ids.add(item.id);
    need(item.kind==='unknown' ? item.value===null&&item.confidence===null :
      typeof item.confidence==='number'&&Number.isFinite(item.confidence)&&item.confidence>=0&&item.confidence<=1,
      'invalid projected confidence or unknown value');
    const v=item.value;
    need(numbers.has(item.id)||bools.has(item.id)||ranges.has(item.id)||arrays.has(item.id),'unknown projected policy ID');
    need(v===null||numbers.has(item.id)&&n(v)||bools.has(item.id)&&typeof v==='boolean'||
      ranges.has(item.id)&&Array.isArray(v)&&v.length===2&&v.every(n)&&v[0]<=v[1]||
      arrays.has(item.id)&&Array.isArray(v)&&v.length<=50&&v.every(x=>publicTokens.has(x)),
      'unexpected free-form projected value');
  }
  return {seatId,revision:r.revision,digest:r.digest,pass:true,checkedAt};
}
async function seatCheck(seatId,origin,metadata,tokenFile) {
  need(SEATS.includes(seatId),'invalid seat ID');
  const url=new URL(origin);
  // This command is ONLY for local isolated integration. Production receipt
  // acquisition must be independently authorized and done by each real seat.
  need(url.protocol==='http:'&&url.hostname==='127.0.0.1'&&url.port&&
    Number(url.port)>=1024&&url.port!=='8935'&&url.pathname==='/'&&!url.search&&!url.hash&&
    !url.username&&!url.password,'seat-check requires an isolated loopback port, not production');
  privateRegular(tokenFile);
  const token=fs.readFileSync(tokenFile,'utf8').trim();
  need(/^gpm_live_[A-Za-z0-9_-]{43}$/.test(token),'bad scoped synthetic token file');
  const response=await fetch(new URL('/api/v2/radar/profile',url),{
    headers:{authorization:'Bearer '+token},signal:AbortSignal.timeout(6000),redirect:'error',cache:'no-store'
  });
  need(response.status===200&&(response.headers.get('cache-control')||'').includes('no-store'),
    'radar readback rejected or cache policy missing');
  const raw=await response.text();
  need(Buffer.byteLength(raw,'utf8')<=128*1024,'oversized readback');
  return projectReceipt(seatId,metadata,JSON.parse(raw));
}
async function health(before) {
  need(typeof before==='string'&&BOOT.test(before),'need previous actual boot identifier');
  need(run('systemctl',['is-active','repo-board']).trim()==='active','repo-board service inactive');
  const response=await fetch('http://127.0.0.1:8935/api/version',{
    headers:{'x-repo-board':'1'},signal:AbortSignal.timeout(5000),redirect:'error'
  });
  need(response.status===200,'local authenticated version route not healthy');
  const value=await response.json();
  need(ownKeys(value,['v'])&&typeof value.v==='string'&&BOOT.test(value.v)&&value.v!==before,'boot identifier missing or unchanged');
  return {ok:true,bootId:value.v,warning:'boot ID is not source commit; verify deployed file manifest plus external authenticated homepage separately'};
}
async function main(argv) {
  const [mode,...a]=argv;
  switch(mode) {
    case 'manifest': need(a.length===1,'manifest <clean-repo>'); return captureManifest(a[0]);
    case 'files': need(a.length===2,'files <deployed-tree> <manifest.json>'); return verifyFiles(a[0],readJSON(a[1]));
    case 'seats': need(a.length===2,'seats <expected-actual-api-metadata.json> <six-actual-receipts.json>'); return verifySeats(readJSON(a[0]),readJSON(a[1]));
    case 'tap': need(a.length===2&&a[1]==='0','tap <actual-node-test-output> <actual-exit-code-0>'); return verifyTap(fs.readFileSync(a[0],'utf8'));
    case 'backups': {
      need(a.length===5&&validTime(a[3]),'backups <encrypted-db> <key-file> <code-tar.gz> <deployment-start-ISO> <actual-prior-shas.json>');
      const since=Date.parse(a[3]);
      return {db:verifyDbBackup(a[0],a[1],since), code:verifyCodeBackup(a[2],since,readJSON(a[4]))};
    }
    case 'backup-bundle': need(a.length===2,'backup-bundle <private-backup-dir> <external-key-file>'); return verifyBackupBundle(a[0],a[1]);
    case 'health': need(a.length===1,'health <previous-boot-id>'); return health(a[0]);
    case 'seat-check': need(a.length===4,'seat-check <01..06> <isolated-loopback-origin> <expected-metadata.json> <scoped-synthetic-token-file>'); return seatCheck(a[0],a[1],readJSON(a[2]),a[3]);
    default: throw new Error('unknown mode; use manifest/files/seats/tap/backups/backup-bundle/health/seat-check');
  }
}
if(require.main===module) main(process.argv.slice(2)).then(r=>console.log(JSON.stringify(r))).catch(()=>{
  // Errors can contain paths or arbitrary input; never echo secret-bearing
  // content. Use exit status; caller can debug locally with synthetic fixtures.
  console.error('preflight FAILED (check arguments, freshness, integrity and actual evidence; no production write performed)');
  process.exitCode=1;
});
module.exports={verifySeats,verifyTap,captureManifest,verifyManifest,verifyFiles,verifyCodeBackup,verifyDbBackup,verifyConfigBackup,verifyBackupBundle,safeRel,secretPath,manifestDigest,hashFile,health,projectReceipt,seatCheck};
