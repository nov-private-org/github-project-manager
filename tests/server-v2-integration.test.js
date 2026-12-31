'use strict';
/* server.js 路由/门禁/CSRF/Bearer 集成测试：子进程使用临时 HOME + 临时 Postgres 库（dbstore 也指向该临时库），
   绝不接触本机 8935 进程、生产库或真实 ~/.repo-board。 */
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const net = require('node:net');
const http = require('node:http');
const crypto = require('node:crypto');
const { execFileSync, spawn } = require('node:child_process');

const PG_BIN = process.env.TEST_PG_BIN || '/usr/lib/postgresql/14/bin';
const { Pool, Client } = require('../core-api/node_modules/pg');
const { migrate } = require('../core-api/db');

let tmpRoot, pgDir, pgPort, dbName, testUrl, baseUrl, child, pool, confDir, inboxDir;
let ownerCookie = '', createdToken = '', sampleImgName = '';

function freePort() {
  return new Promise((resolve, reject) => {
    const s = net.createServer();
    s.once('error', reject);
    s.listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => resolve(p)); });
  });
}

function rawReq(method, pathname, { headers = {}, body, external = false } = {}) {
  const h = { ...headers };
  if (external) h['x-forwarded-for'] = '203.0.113.9';
  const data = body !== undefined ? JSON.stringify(body) : null;
  if (data) { h['content-type'] = 'application/json'; h['content-length'] = Buffer.byteLength(data); }
  return new Promise((resolve, reject) => {
    const req = http.request({ host: '127.0.0.1', port: Number(new URL(baseUrl).port), method, path: pathname, headers: h, timeout: 10000 }, res => {
      const chunks = [];
      res.on('data', c => chunks.push(c));
      res.on('end', () => {
        const buf = Buffer.concat(chunks);
        let json = null;
        try { json = JSON.parse(buf.toString('utf8')); } catch {}
        resolve({ status: res.statusCode, headers: res.headers, buf, json, text: buf.toString('utf8') });
      });
    });
    req.on('error', reject);
    req.on('timeout', () => req.destroy(new Error('timeout')));
    if (data) req.write(data);
    req.end();
  });
}

before(async () => {
  tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'gpm-server-v2-test-'));
  pgDir = path.join(tmpRoot, 'pgdata');
  inboxDir = path.join(tmpRoot, 'inbox');
  fs.mkdirSync(inboxDir, { recursive: true });
  execFileSync(`${PG_BIN}/initdb`, ['-D', pgDir, '-U', 'postgres', '--auth=trust', '--no-locale', '-E', 'UTF8'], { stdio: 'pipe' });
  pgPort = await freePort();
  execFileSync(`${PG_BIN}/pg_ctl`, ['-D', pgDir, '-o', `-p ${pgPort} -k ${tmpRoot} -c listen_addresses=127.0.0.1`, '-l', path.join(tmpRoot, 'pg.log'), 'start', '-w'], { stdio: 'pipe', timeout: 60000 });
  const admin = new Client({ connectionString: `postgres://postgres@127.0.0.1:${pgPort}/postgres` });
  await admin.connect();
  dbName = 'gpm_test_' + crypto.randomBytes(6).toString('hex');
  await admin.query(`CREATE DATABASE "${dbName}"`);
  await admin.end();
  testUrl = `postgres://postgres@127.0.0.1:${pgPort}/${dbName}`;
  pool = new Pool({ connectionString: testUrl });
  // dbstore 需要的临时 blobs 表（仅在临时测试库内）
  await pool.query(`CREATE TABLE IF NOT EXISTS blobs (key text PRIMARY KEY, content text, encoding text, size integer, updated_at timestamptz NOT NULL DEFAULT now())`);
  await migrate(pool);

  const { DatabaseSync } = require('node:sqlite');
  const inboxDbPath = path.join(inboxDir, 'inbox.sqlite3');
  const db = new DatabaseSync(inboxDbPath);
  db.exec(`CREATE TABLE queue (id TEXT PRIMARY KEY, created INTEGER, version TEXT, payload TEXT, digest INTEGER, retry_at INTEGER DEFAULT 0, attempts INTEGER DEFAULT 0);`);
  db.prepare(`INSERT INTO queue (id, created, version, payload, digest) VALUES ('om_srv_1', ?, 'v1', ?, NULL)`)
    .run(Date.now(), JSON.stringify({ type: 'text', text: '集成测试云端消息', links: [], resources: [] }));
  const imgHash = crypto.createHash('sha256').update('img_srv_key_1').digest('hex').slice(0, 24);
  sampleImgName = `${imgHash}.jpg`;
  db.prepare(`INSERT INTO queue (id, created, version, payload, digest) VALUES ('om_srv_img', ?, 'v2', ?, NULL)`)
    .run(Date.now() + 1000, JSON.stringify({ type: 'image', text: '', links: [], resources: ['img_srv_key_1'] }));
  db.close();
  fs.writeFileSync(path.join(inboxDir, sampleImgName), Buffer.from([0xff, 0xd8, 0xff, 0xd9]));

  const fakeHome = path.join(tmpRoot, 'home');
  confDir = path.join(fakeHome, '.repo-board');
  fs.mkdirSync(confDir, { recursive: true });
  const settingsJson = JSON.stringify({ accessPass: 'srv-test-pass-123', gateUser: 'board', clientId: 'Iv1.test' });
  fs.writeFileSync(path.join(confDir, 'settings.json'), settingsJson);
  // dbstore 以 Postgres blobs 为真源，预置 settings.json 使门禁口令与线上一致加载
  await pool.query(`INSERT INTO blobs (key, content, encoding, size, updated_at) VALUES ('settings.json', $1, 'base64', $2, now())`,
    [Buffer.from(settingsJson).toString('base64'), Buffer.byteLength(settingsJson)]);

  const port = await freePort();
  baseUrl = `http://127.0.0.1:${port}`;
  child = spawn(process.execPath, ['server.js'], {
    cwd: path.resolve(__dirname, '..'),
    env: {
      PATH: process.env.PATH, HOME: fakeHome, XDG_CONFIG_HOME: path.join(fakeHome, '.config'),
      NODE_USE_ENV_PROXY: '0', NO_COLOR: '1',
      REPO_BOARD_HOME: confDir, PORT: String(port), BIND_HOST: '127.0.0.1',
      DATABASE_URL: testUrl, GPM_PG_URL: testUrl, GPM_INBOX_DB: inboxDbPath, GPM_CORE_API_ENABLE: '1',
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let logs = '';
  child.stdout.on('data', d => { logs += d.toString().slice(-4000); });
  child.stderr.on('data', d => { logs += d.toString().slice(-4000); });

  const deadline = Date.now() + 30000;
  for (;;) {
    try {
      const r = await rawReq('GET', '/api/auth/status', { headers: { 'x-repo-board': '1' } });
      if (r.status === 200 || r.status === 401) break;
    } catch {}
    if (child.exitCode !== null) throw new Error('server.js 提前退出: ' + logs);
    if (Date.now() > deadline) throw new Error('等待 server.js 启动超时: ' + logs);
    await new Promise(r => setTimeout(r, 300));
  }
});

after(async () => {
  if (child && child.exitCode === null) {
    child.kill('SIGKILL');
    await new Promise(r => child.once('exit', r));
  }
  if (pool) await pool.end().catch(() => {});
  if (pgDir && fs.existsSync(pgDir)) {
    try { execFileSync(`${PG_BIN}/pg_ctl`, ['-D', pgDir, 'stop', '-m', 'fast', '-w'], { stdio: 'pipe', timeout: 30000 }); } catch {}
  }
  if (tmpRoot && tmpRoot.startsWith(path.join(os.tmpdir(), 'gpm-server-v2-test-'))) fs.rmSync(tmpRoot, { recursive: true, force: true });
});

test('server.js 集成：/quests SPA、/api/v2 门禁/CSRF/Bearer 协调与 owner 权限', async () => {
  // SPA 路由（本机门禁放行）
  const spa = await rawReq('GET', '/quests');
  assert.equal(spa.status, 200);
  assert.ok(spa.text.includes('<html') || spa.text.includes('<!doctype'), '返回 SPA HTML');

  // 无 Token 裸请求 -> 401（即使本机回环）
  assert.equal((await rawReq('GET', '/api/v2/inspirations/unprocessed')).status, 401);
  // 模拟公网代理来源无 Cookie 带 x-repo-board -> 401
  assert.equal((await rawReq('GET', '/api/v2/inspirations/unprocessed', { headers: { 'x-repo-board': '1' }, external: true })).status, 401);

  // 网页登录获取 owner Cookie
  const loginData = new URLSearchParams({ username: 'board', password: 'srv-test-pass-123' }).toString();
  const loginRes = await new Promise((resolve, reject) => {
    const req = http.request({ host: '127.0.0.1', port: Number(new URL(baseUrl).port), method: 'POST', path: '/site-login',
      headers: { host: new URL(baseUrl).host, origin: 'https://' + new URL(baseUrl).host, 'content-type': 'application/x-www-form-urlencoded', 'x-forwarded-for': '203.0.113.9' } }, res => {
      res.resume(); res.on('end', () => resolve(res));
    });
    req.on('error', reject); req.end(loginData);
  });
  assert.equal(loginRes.statusCode, 303);
  ownerCookie = String(loginRes.headers['set-cookie'][0]).split(';')[0];

  // owner Cookie 但缺 x-repo-board -> 403
  assert.equal((await rawReq('GET', '/api/v2/quests', { headers: { cookie: ownerCookie }, external: true })).status, 403);
  // owner Cookie + x-repo-board -> 200
  assert.equal((await rawReq('GET', '/api/v2/quests', { headers: { cookie: ownerCookie, 'x-repo-board': '1' }, external: true })).status, 200);

  // 网页会话生成 Token
  const created = await rawReq('POST', '/api/v2/tokens', {
    headers: { cookie: ownerCookie, 'x-repo-board': '1' }, external: true,
    body: { name: 'integration-agent', scopes: ['inspiration:read', 'quest:read', 'quest:write', 'quest:execute'], expiresDays: 1 },
  });
  assert.equal(created.status, 200, created.text);
  const token = created.json.token;
  createdToken = token;

  // Bearer 免 Cookie 免 x-repo-board 可调业务接口（模拟经 Nginx 公网进入）
  assert.equal((await rawReq('GET', '/api/v2/inspirations/unprocessed', { headers: { authorization: `Bearer ${token}` }, external: true })).status, 200);
  // 但 Bearer 禁止调管理接口（Token 管理/审批/验收）
  assert.equal((await rawReq('POST', '/api/v2/tokens', { headers: { authorization: `Bearer ${token}` }, external: true, body: { name: 'x', scopes: ['quest:read'] } })).status, 403);
  assert.equal((await rawReq('POST', '/api/v2/quests/approve', { headers: { authorization: `Bearer ${token}` }, external: true, body: { ids: ['x'], decision: 'approve' } })).status, 403);
  assert.equal((await rawReq('POST', '/api/v2/quests/review', { headers: { authorization: `Bearer ${token}` }, external: true, body: { ids: ['x'], decision: 'approve' } })).status, 403);

  // 立即检查触发云端原生同步，/api/video inboxStatus 返回今天的新消息
  const syncRes = await rawReq('POST', '/api/video', {
    headers: { 'x-repo-board': '1', cookie: ownerCookie }, body: { action: 'inboxStatus' },
  });
  if (syncRes.status === 200) {
    assert.ok(Array.isArray(syncRes.json.recent));
    assert.ok(syncRes.json.cloudNative && syncRes.json.cloudNative.ok, 'inboxStatus 合并了云端原生 sqlite 数据');
  }

  // Token 管理列表不泄露 token_hash
  const list = await rawReq('GET', '/api/v2/tokens', { headers: { cookie: ownerCookie, 'x-repo-board': '1' }, external: true });
  assert.ok(!JSON.stringify(list.json).includes('token_hash'));
});

test('图片代理门禁与防穿越 + gpm-cli 零依赖调用', async () => {
  const pub = await rawReq('GET', `/inbox-attachment/${sampleImgName}`, { headers: { 'x-repo-board': '1' }, external: true });
  assert.equal(pub.status, 403, '未登录公网访问图片代理被 siteGate 拦截');
  const auth = await rawReq('GET', `/inbox-attachment/${sampleImgName}`, { headers: { cookie: ownerCookie }, external: true });
  assert.equal(auth.status, 200);
  assert.equal(auth.headers['content-type'], 'image/jpeg');
  assert.equal(auth.buf.length, 4);
  const traversal = await rawReq('GET', '/inbox-attachment/..%2f..%2fetc%2fpasswd', { headers: { cookie: ownerCookie }, external: true });
  assert.ok([403, 404].includes(traversal.status));

  const manualSync = await rawReq('POST', '/api/v2/inspirations/sync', { headers: { cookie: ownerCookie, 'x-repo-board': '1' }, external: true, body: {} });
  assert.equal(manualSync.status, 200);
  const { execFileSync } = require('node:child_process');
  const out = execFileSync(process.execPath, ['scripts/gpm-cli.js', 'inbox-list', '--limit', '5'], {
    env: { PATH: process.env.PATH, GPM_URL: baseUrl, GPM_TOKEN: createdToken }, encoding: 'utf8',
  });
  const parsed = JSON.parse(out);
  assert.ok(Array.isArray(parsed.items));
  assert.ok(parsed.items.some(i => i.title.includes('集成测试云端消息') || i.summary.includes('集成测试云端消息')), 'CLI 拉到同步后的云端灵感（或稍后同步后包含）');
});

test('随手稿和媒体只接受工作台会话，不接受 Agent Token 或跨站写入', async () => {
  const route='/api/drafts/quick';
  const headers={'x-repo-board':'1',cookie:ownerCookie};
  const create={action:'create',id:crypto.randomUUID(),source:'手机上写一条动态'};
  for (const url of [route,route+'/media?id='+crypto.randomUUID()]) {
    for (const method of ['GET','POST']) {
      for (const incomplete of [{cookie:ownerCookie},{'x-repo-board':'1',authorization:'Bearer '+createdToken},
        {...headers,authorization:'Bearer '+createdToken}]) {
        const r=await rawReq(method,url,{headers:incomplete,external:true,body:method==='POST'?create:undefined});
        assert.equal(r.status,403);
      }
    }
  }
  const call = body=>rawReq('POST',route,{headers,external:true,body});
  assert.equal((await call(create)).status,200);
  assert.equal((await call({action:'generate',id:create.id,platforms:['twitter']})).status,409);
  const edit={id:create.id,action:'edit',platform:'twitter',version:0,rev:0,title:'',body:'我的第一条短帖'};
  assert.equal((await call(edit)).status,200);
  assert.equal((await call({...edit,body:'另一个设备的旧版本'})).status,409);
  const read=await rawReq('GET',route+'?id='+create.id,{headers,external:true});
  assert.equal(read.headers['cache-control'],'no-store');
  assert.equal(read.json.draft.edits['twitter:0'].body,edit.body);
  assert.equal(read.json.draft.posts.length,0);
});

if (process.env.GPM_QUICK_BROWSER_TEST === '1') {
  test('真实浏览器验证慢网新建、手机与电脑续编、断网冲突保留双方内容', () => {
    execFileSync('python3', [path.join(__dirname, 'quick-ui.py')], {
      env: {...process.env, GPM_TEST_ORIGIN:baseUrl, GPM_TEST_COOKIE:ownerCookie},
      timeout:90000, stdio:'inherit',
    });
  });
}

test('seasonal travel separate SPA and owner HTTP data path (synthetic import; no network query)', async () => {
  for (const pathname of ['/travel','/travel/','/?view=rental','/radar','/?view=jobs']) {
    const r=await rawReq('GET',pathname);assert.equal(r.status,200,pathname);assert.match(r.text,/<html|<!doctype/i,pathname);
  }
  const base='/api/travel/runs', h={'x-repo-board':'1'};
  assert.equal((await rawReq('GET',base)).status,403);
  assert.equal((await rawReq('GET',base,{headers:{...h,authorization:'Bearer synthetic'}})).status,403);
  assert.equal((await rawReq('GET',base,{headers:{...h,'sec-fetch-site':'cross-site'}})).status,403);
  assert.equal((await rawReq('GET',base,{headers:h,external:true})).status,403);
  const rentalBefore=await rawReq('GET','/api/rental/runs',{headers:h});
  assert.equal(rentalBefore.status,200);
  const initial=await rawReq('GET',base,{headers:h});
  assert.equal(initial.status,200);assert.equal(initial.json.rows.length,68);assert.equal(initial.json.runs.length,0);
  assert.equal(initial.json.regions.nodes.length,3212);assert.equal(initial.json.coverageStats.coveredProvinceCount,34);
  assert.equal(initial.json.rows.filter(r=>r.sourceId.startsWith('curated:')).length,7);
  assert.equal(initial.json.rows.filter(r=>r.sourceId==='national-reference').length,61);
  assert.equal((await rawReq('POST',base,{headers:h,body:{action:'collect',sourceId:'national-reference'}})).status,400);
  const payload={action:'import',data:{version:1,rows:[{place:'合成HTTP旅行地点',region:'测试区域',country:'中国',category:'nature',seasons:['spring'],months:[3],seasonBasis:'合成三月测试',provider:'合成测试来源',sourceUrl:'https://example.org/fixture',publishedDate:'2026-03-01'},{place:'合成HTTP旅行地点',region:'测试区域',country:'中国',category:'nature',seasons:['autumn'],months:[10],seasonBasis:'合成十月测试',provider:'合成测试来源',sourceUrl:'https://example.org/fixture',publishedDate:'2026-10-01'}]}};
  const imported=await rawReq('POST',base,{headers:h,body:payload});
  assert.equal(imported.status,202);
  const after=await rawReq('GET',base,{headers:h});
  assert.equal(after.status,200);assert.equal(after.json.rows.length,70);
  assert.deepEqual(after.json.rows.filter(r=>initial.json.rows.some(old=>old.id===r.id)),initial.json.rows);
  assert.deepEqual(after.json.rows.filter(r=>r.place==='合成HTTP旅行地点').map(r=>r.seasons[0]).sort(),['autumn','spring']);
  assert.equal(after.json.rows.find(r=>r.place==='合成HTTP旅行地点').evidence,'user-import');
  assert.ok(after.json.rows.every(r=>r.isLive===false&&r.currentStatus==='unknown'));
  assert.deepEqual((await rawReq('GET','/api/rental/runs',{headers:h})).json,rentalBefore.json);
  assert.ok(fs.existsSync(path.join(confDir+'-travel','seasonal-travel-v1.json')));
  assert.equal(fs.existsSync(path.join(confDir,'seasonal-travel-v1.json')),false);
  if(process.env.GPM_TRAVEL_BROWSER==='1'){
    const script=path.resolve(__dirname,'../web/fieldkit-tests/seasonal-travel-browser.py');
    const output=execFileSync('python',[script],{encoding:'utf8',timeout:90000,env:{...process.env,GPM_TRAVEL_TEST_URL:baseUrl}});
    console.log(output.trim());
  }
});
