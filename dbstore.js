// 云端数据库统一存储层（写穿透 + 内存读缓存 + 定时刷新）
// ~/.repo-board 下所有文件读写映射到云端 Postgres 的 blobs 表：
//  - 写：立即同步落库，再更新内存缓存（绝不丢数据）
//  - 读：命中内存缓存，未命中时同步查库；定时异步刷新以感知另一台设备的改动
//  - 本地与线上共享同一份云端数据库，内容以 base64 存储，图片等二进制完整入库
//  - magpie 身份/配额文件：云端写进库，本地从库落地为只读镜像，确保两端账号校验一致
'use strict';
const fs = require('fs');
const path = require('path');
const { spawnSync, spawn } = require('child_process');

let confDir = null;
let url = null;
let gatewayPool = null;
const ATOMIC_GATEWAY_KEYS = new Set(['usage.json','stream-gateway-cooldowns.json']);
const atomicGatewayKey=key=>ATOMIC_GATEWAY_KEYS.has(key)||/^magpie-distill-[a-z0-9-]+\.json$/.test(key);
const SKIP = new Set(['db-conn.json', 'db.json']);
const MAGPIE_FILES = ['plugin-auth.json', 'quotas.json', 'usage.jsonl'];
const cache = new Map(); // key -> Buffer
let refreshing = false;
let lastSync = '';
const orig = {};
for (const m of ['readFileSync', 'writeFileSync', 'appendFileSync', 'renameSync',
  'unlinkSync', 'rmSync', 'mkdirSync', 'existsSync', 'statSync', 'lstatSync',
  'readdirSync', 'realpathSync', 'chmodSync']) orig[m] = fs[m];

function inDir(p) {
  if (!confDir) return false;
  let r;
  try { r = path.resolve(String(p)); } catch { return false; }
  return r === confDir || r.startsWith(confDir + path.sep);
}
function toKey(p) { return path.relative(confDir, path.resolve(String(p))).split(path.sep).join('/'); }
function skip(key) { return !key || key.startsWith('.') || key.includes('/..') || SKIP.has(key); }
function sqlStr(s) { return "'" + String(s).replace(/'/g, "''") + "'"; }
function env() { return Object.assign({}, process.env, { PGCLIENTENCODING: 'UTF8', LC_ALL: 'C' }); }

function psql(sql, asyncMode = false) {
  const args = ['-X', '-q', '-t', '-A', '-v', 'ON_ERROR_STOP=1', '-d', url];
  if (asyncMode) {
    return new Promise((resolve, reject) => {
      const c = spawn('psql', args, { env: env() });
      let out = '', err = '', done = false;
      const timer = setTimeout(() => { if (!done) { done = true; c.kill('SIGKILL'); reject(new Error('云端数据库操作超时')); } }, 15000);
      c.stdout.on('data', d => out += d);
      c.stderr.on('data', d => err += d);
      c.on('error', e => { if (!done) { done = true; clearTimeout(timer); reject(e); } });
      c.on('close', code => { if (!done) { done = true; clearTimeout(timer); code === 0 ? resolve(out) : reject(new Error(err.trim().slice(0, 300))); } });
      c.stdin.end(sql);
    });
  }
  const r = spawnSync('psql', args, { input: sql, encoding: 'utf8', env: env(), maxBuffer: 64 * 1024 * 1024, timeout: 30000 });
  if (r.status !== 0) throw new Error('云端数据库操作失败: ' + (r.stderr || r.error || '').toString().trim().slice(0, 300));
  return r.stdout;
}
const pending = new Map(); // key -> { buf: Buffer|null, seq: number }（待落库/重试队列，按 key 合并最新值）
const ASYNC_WRITE = process.env.DBSTORE_ASYNC_WRITE === '1';
let writeSeq = 0;
let flushing = false;
function enqueueWrite(key, buf) {
  pending.set(key, { buf, seq: ++writeSeq });
  if (ASYNC_WRITE) void flushPending();
}
async function flushPending() {
  if (flushing) return;
  flushing = true;
  try {
    while (pending.size) {
      for (const [key, item] of [...pending.entries()]) {
        try {
          if (item.buf === null) await psql(`DELETE FROM blobs WHERE key=${sqlStr(key)};`, true);
          else await psql(upsertSql(key, item.buf), true);
          const cur = pending.get(key);
          if (cur && cur.seq === item.seq) pending.delete(key);
        } catch (e) {
          console.error('[dbstore] 写库失败，保留队列待重试:', String(e.message || e).slice(0, 120));
          return;
        }
      }
    }
  } finally { flushing = false; }
}
function upsertSql(key, buf) {
  return `INSERT INTO blobs(key,content,encoding,size,updated_at) VALUES (${sqlStr(key)},${sqlStr(buf.toString('base64'))},'base64',${buf.length},now())
        ON CONFLICT (key) DO UPDATE SET content=EXCLUDED.content, size=EXCLUDED.size, updated_at=now();`;
}
const inflightGet = new Set();
function getRaw(key) {
  if (cache.has(key)) return cache.get(key);
  if (ASYNC_WRITE) {
    // 服务运行期绝不因单键缓存未命中而 spawnSync 冻结事件循环：后台异步补拉，本轮先按未命中返回
    if (!inflightGet.has(key)) {
      inflightGet.add(key);
      void psql(`SELECT content FROM blobs WHERE key=${sqlStr(key)};`, true)
        .then(out => {
          out = String(out || '').trim();
          if (out) cache.set(key, Buffer.from(out, 'base64'));
        })
        .catch(() => {})
        .finally(() => { inflightGet.delete(key); });
    }
    return null;
  }
  let out;
  try { out = psql(`SELECT content FROM blobs WHERE key=${sqlStr(key)};`); }
  catch (e) { console.error('[dbstore] 读库失败:', String(e.message || e).slice(0, 120)); return null; }
  if (out === '') return null;
  const buf = Buffer.from(out.trim(), 'base64');
  cache.set(key, buf);
  return buf;
}
function putRaw(key, buf) {
  if(atomicGatewayKey(key)) throw new Error('共享网关账本必须经过事务接口');
  cache.set(key, buf);
  if (ASYNC_WRITE) { enqueueWrite(key, buf); return; }
  try { psql(upsertSql(key, buf)); }
  catch (e) { enqueueWrite(key, buf); console.error('[dbstore] 写库失败，暂存待重试:', String(e.message || e).slice(0, 120)); }
}
function delRaw(key) {
  if(atomicGatewayKey(key)) throw new Error('共享网关账本不能从缓存删除');
  cache.delete(key);
  if (ASYNC_WRITE) { enqueueWrite(key, null); return; }
  try { psql(`DELETE FROM blobs WHERE key=${sqlStr(key)};`); }
  catch (e) { enqueueWrite(key, null); console.error('[dbstore] 删库失败，暂存待重试:', String(e.message || e).slice(0, 120)); }
}
function listKeys() { return [...cache.keys()]; }
function toBuf(data) {
  if (Buffer.isBuffer(data)) return data;
  if (typeof data === 'string') return Buffer.from(data, 'utf8');
  return Buffer.from(String(data), 'utf8');
}
async function refresh() {
  if (refreshing) return;
  refreshing = true;
  try {
    // 数据库恢复后先重放暂存的写操作
    await flushPending();
    // 增量：只取上次刷新后变化的记录 + 全部 key（用于对齐删除），避免每次全量传输图片
    const out = await psql(
      `SELECT key, content FROM blobs WHERE updated_at > ${sqlStr(lastSync)} ORDER BY updated_at;`, true);
    const keysOut = await psql('SELECT key FROM blobs;', true);
    const valid = new Set(keysOut.split('\n').filter(Boolean));
    for (const line of out.split('\n')) {
      if (!line) continue;
      const i = line.indexOf('|');
      if (i < 0) continue;
      cache.set(line.slice(0, i), Buffer.from(line.slice(i + 1), 'base64'));
    }
    for (const k of [...cache.keys()]) if (!valid.has(k)) cache.delete(k);
    // 回退 5 秒容错，避免本机与云端时钟偏差导致漏同步
    lastSync = new Date(Date.now() - 5000).toISOString();
  } catch (e) { console.error('[dbstore] 刷新失败:', e.message); }
  finally { refreshing = false; }
}

// magpie 身份/配额文件：云端把真实文件写进库，本地从库落地为只读镜像
function syncMagpie() {
  const magpie = path.join(require('os').homedir(), '.config', 'magpie');
  const hasReal = orig.existsSync.call(fs, path.join(magpie, 'plugin-auth.json'));
  if (hasReal) {
    for (const name of MAGPIE_FILES) {
      try {
        const key = 'magpie/' + name;
        const buf = orig.readFileSync.call(fs, path.join(magpie, name));
        const cur = cache.get(key);
        if (cur && cur.equals(buf)) continue; // 内容未变不写库，避免每 10 秒全量刷 usage.jsonl
        putRaw(key, buf);
      } catch {}
    }
  } else {
    let made = false;
    for (const name of MAGPIE_FILES) {
      const buf = getRaw('magpie/' + name);
      if (buf === null) continue;
      if (!made) { try { orig.mkdirSync.call(fs, magpie, { recursive: true }); } catch {} made = true; }
      const dest = path.join(magpie, name);
      try {
        if (orig.existsSync.call(fs, dest) && orig.readFileSync.call(fs, dest).equals(buf)) continue;
        const tmp = dest + '.tmp';
        orig.writeFileSync.call(fs, tmp, buf, { mode: 0o600 });
        orig.renameSync.call(fs, tmp, dest);
      } catch {}
    }
  }
}

function patch() {
  fs.readFileSync = function (p, ...rest) {
    if (!inDir(p)) return orig.readFileSync.call(fs, p, ...rest);
    const key = toKey(p);
    if (skip(key)) return orig.readFileSync.call(fs, p, ...rest);
    const buf = getRaw(key);
    if (buf === null) { const e = new Error(`ENOENT: no such file or directory, open '${p}'`); e.code = 'ENOENT'; throw e; }
    const opt = rest[0];
    return (opt === 'utf8' || (opt && opt.encoding)) ? buf.toString(opt === 'utf8' ? 'utf8' : opt.encoding) : buf;
  };
  fs.writeFileSync = function (p, data, ...rest) {
    if (!inDir(p)) return orig.writeFileSync.call(fs, p, data, ...rest);
    const key = toKey(p);
    if (skip(key)) return orig.writeFileSync.call(fs, p, data, ...rest);
    putRaw(key, toBuf(data));
  };
  fs.appendFileSync = function (p, data, ...rest) {
    if (!inDir(p)) return orig.appendFileSync.call(fs, p, data, ...rest);
    const key = toKey(p);
    if (skip(key)) return orig.appendFileSync.call(fs, p, data, ...rest);
    putRaw(key, Buffer.concat([getRaw(key) || Buffer.alloc(0), toBuf(data)]));
  };
  fs.renameSync = function (a, b, ...rest) {
    const ia = inDir(a), ib = inDir(b);
    if (!ia && !ib) return orig.renameSync.call(fs, a, b, ...rest);
    const buf = ia ? getRaw(toKey(a)) : orig.readFileSync.call(fs, a);
    if (buf === null) { const e = new Error('ENOENT: ' + a); e.code = 'ENOENT'; throw e; }
    if (ib) putRaw(toKey(b), buf); else orig.writeFileSync.call(fs, b, buf);
    if (ia) delRaw(toKey(a)); else orig.unlinkSync.call(fs, a);
  };
  fs.unlinkSync = function (p, ...rest) {
    if (!inDir(p)) return orig.unlinkSync.call(fs, p, ...rest);
    const key = toKey(p);
    if (skip(key)) return orig.unlinkSync.call(fs, p, ...rest);
    delRaw(key);
  };
  fs.rmSync = function (p, opt, ...rest) {
    if (!inDir(p)) return orig.rmSync.call(fs, p, opt, ...rest);
    const prefix = toKey(p).replace(/\/$/, '');
    for (const key of listKeys()) {
      if (key === prefix || (opt && opt.recursive && key.startsWith(prefix + '/'))) delRaw(key);
    }
  };
  fs.mkdirSync = function (p, ...rest) { if (!inDir(p)) return orig.mkdirSync.call(fs, p, ...rest); return undefined; };
  fs.existsSync = function (p) {
    if (!inDir(p)) return orig.existsSync.call(fs, p);
    const key = toKey(p);
    if (skip(key)) return orig.existsSync.call(fs, p);
    if (getRaw(key) !== null) return true;
    const prefix = key + '/';
    for (const k of listKeys()) if (k.startsWith(prefix)) return true;
    return orig.existsSync.call(fs, p);
  };
  fs.statSync = function (p, ...rest) {
    if (!inDir(p)) return orig.statSync.call(fs, p, ...rest);
    const buf = getRaw(toKey(p));
    if (buf === null) { const e = new Error('ENOENT: ' + p); e.code = 'ENOENT'; throw e; }
    return { size: buf.length, isFile: () => true, isDirectory: () => false, mtime: new Date(), mtimeMs: Date.now() };
  };
  fs.lstatSync = function (p, ...rest) { return inDir(p) ? fs.statSync(p) : orig.lstatSync.call(fs, p, ...rest); };
  fs.readdirSync = function (p, ...rest) {
    if (!inDir(p)) return orig.readdirSync.call(fs, p, ...rest);
    const prefix = toKey(p).replace(/\/$/, '');
    const full = prefix === '' ? '' : prefix + '/';
    const set = new Set();
    for (const key of listKeys()) {
      if (skip(key) || !key.startsWith(full)) continue;
      set.add(key.slice(full.length).split('/')[0]);
    }
    return [...set];
  };
  fs.realpathSync = function (p, ...rest) { return inDir(p) ? path.resolve(String(p)) : orig.realpathSync.call(fs, p, ...rest); };
  fs.chmodSync = function (p, ...rest) { return inDir(p) ? undefined : orig.chmodSync.call(fs, p, ...rest); };
  try {
    const P = fs.promises;
    const o = { writeFile: P.writeFile, readFile: P.readFile, rename: P.rename, unlink: P.unlink, rm: P.rm, readdir: P.readdir, stat: P.stat };
    P.writeFile = async (p, ...r) => inDir(p) ? fs.writeFileSync(p, ...r) : o.writeFile.call(P, p, ...r);
    P.readFile = async (p, ...r) => inDir(p) ? fs.readFileSync(p, ...r) : o.readFile.call(P, p, ...r);
    P.rename = async (a, b, ...r) => inDir(a) || inDir(b) ? fs.renameSync(a, b) : o.rename.call(P, a, b, ...r);
    P.unlink = async (p, ...r) => inDir(p) ? fs.unlinkSync(p) : o.unlink.call(P, p, ...r);
    P.rm = async (p, opt, ...r) => inDir(p) ? fs.rmSync(p, opt) : o.rm.call(P, p, opt);
    P.readdir = async (p, ...r) => inDir(p) ? fs.readdirSync(p, ...r) : o.readdir.call(P, p, ...r);
    P.stat = async (p, ...r) => inDir(p) ? fs.statSync(p) : o.stat.call(P, p, ...r);
  } catch {}
}

function loadAllSync() {
  const out = psql('SELECT key, content FROM blobs;');
  cache.clear();
  for (const line of out.split('\n')) {
    if (!line) continue;
    const i = line.indexOf('|');
    if (i < 0) continue;
    cache.set(line.slice(0, i), Buffer.from(line.slice(i + 1), 'base64'));
  }
}
function attach(dir, connUrl) {
  confDir = path.resolve(dir);
  url = connUrl || process.env.DATABASE_URL;
  if (!url) {
    try { url = JSON.parse(orig.readFileSync.call(fs, path.join(confDir, 'db-conn.json'), 'utf8')).url; } catch {}
  }
  if (!url) throw new Error('缺少云端数据库连接串 DATABASE_URL / db-conn.json');
  // 云端库瞬时抖动（部署重启/隧道重建）不应让整个看板启动即退；后台每 10s 会补齐缓存
  try { psql('SELECT 1;'); loadAllSync(); }
  catch (e) { console.warn('[dbstore] 首次直连失败，后台重试:', e.message.slice(0, 160)); lastSync = new Date(0).toISOString(); }
  patch();
  lastSync = new Date(Date.now() - 5000).toISOString();
  syncMagpie();
  setInterval(() => {
    if (cache.size < 10) { try { loadAllSync(); } catch { /* 等待隧道恢复 */ } }
    else void refresh();
    syncMagpie();
  }, 10000).unref();
  if (!process.env.DBSTORE_QUIET) console.log('[dbstore] 已启用云端数据库直连，缓存', cache.size, '项');
  return { refresh, ping: () => psql('SELECT 1;'), count: () => cache.size };
}

function sharedPool(){
  if(!url)throw new Error('共享数据库尚未配置');
  if(!gatewayPool)gatewayPool=require('./core-api/db').createPool(url);
  return gatewayPool;
}
function gatewayState(){
  return require('./core-api/shared-gateway-state').createGatewayState({pool:sharedPool(),
    onCommitted:(key,buf)=>cache.set(key,buf)});
}
// Narrow owner/video file read-back only. Never open generic cached files or
// infer a committed record from a temporary pending cache.
async function readCommittedVideo(target){
  if(!inDir(target))throw Error('视频归档路径不属于当前工作台');
  const key=toKey(target);
  if(!/^video-history\/[\w-]+\/[\w-]+\.json$/.test(key))throw Error('视频归档路径不合法');
  return readCommittedMediaBlob(key);
}
// Internal relay receipt only, never a general cross-owner file access endpoint.
async function readCommittedRelay(owner){
  if(typeof owner!=='string'||!/^[\w-]+$/.test(owner))throw Error('账号无效');
  return readCommittedMediaBlob('idea-relay-'+owner+'.json');
}
async function readCommittedMediaBlob(key){
  const until=Date.now()+3000;
  while(pending.has(key)&&Date.now()<until){
    void flushPending();
    await new Promise(resolve=>setTimeout(resolve,30));
  }
  if(pending.has(key))throw Error('视频归档仍待提交');
  const rows=(await sharedPool().query('SELECT content,encoding FROM blobs WHERE key=$1',[key])).rows;
  if(pending.has(key))throw Error('视频归档仍待提交');
  if(!rows.length)return null;
  if(rows[0].encoding!=='base64'||typeof rows[0].content!=='string')throw Error('视频归档读回编码异常');
  return Buffer.from(rows[0].content,'base64');
}

function magpieBindingStore(){
  return require('./magpie-gateway').createBindingStore({pool:sharedPool(),key:'magpie-distill-'+process.platform+'.json',
    onCommitted:(key,buf)=>cache.set(key,buf)});
}
module.exports = { attach, psql, gatewayState, readCommittedVideo, readCommittedRelay, magpieBindingStore };
