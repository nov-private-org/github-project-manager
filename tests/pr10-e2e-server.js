'use strict';
/* PR #10 隔离全栈浏览器验证用服务：内存 PGlite + 真 core-api + 真 web/dist。
   不连生产库、不读真实 ~/.repo-board、不调用外网；打印 LISTENING <port> 后由测试脚本驱动。 */
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const pglitePath = process.env.GPM_RADAR_TEST_PGLITE;
if (!pglitePath) { console.error('GPM_RADAR_TEST_PGLITE required'); process.exit(2); }
const {PGlite} = require(pglitePath);
const {createCoreApi} = require('../core-api/http');

const dist = path.resolve(__dirname, '..', 'web', 'dist');
const MIME = {'.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.json': 'application/json', '.ico': 'image/x-icon'};

(async () => {
  const db = new PGlite();
  const query = async (s, p) => {
    if (!p && s.includes('CREATE TABLE IF NOT EXISTS api_tokens')) { await db.exec(s); return {rows: [], rowCount: 0}; }
    const r = await db.query(s, p);
    return {...r, rowCount: r.affectedRows ?? r.rows.length};
  };
  const pool = {query, connect: async () => ({query, release() {}})};
  const core = createCoreApi({pool, enableTimers: false, inboxDbPath: '/tmp/nonexistent-pr10-e2e.sqlite', logger: {warn: console.error}});
  await core.ensureReady();
  if (process.env.GPM_MODULE_PAGING_FIXTURE === '1') {
    // Isolated, deterministic ordinary inbox fixture; radar fixtures use the real API.
    await query("INSERT INTO idea_modules(id,title,summary,is_project,updated_at) VALUES('paging-daily','合成日常分页模块','日常来源',false,'2020-01-01T00:00:00Z')");
    await query("INSERT INTO inspirations(id,external_key,title,detail,module_id) VALUES('paging-daily-item','paging-daily-item','合成日常素材','仅测试','paging-daily')");
    await query("INSERT INTO inspirations(id,external_key,title,summary,detail,needs_retry,retry_source) VALUES('retry-queue-fixture','retry-queue-fixture','合成本地待重试','合成本地待重试','仅测试',true,'queue'),('retry-peer-fixture','retry-peer-fixture','合成Mac待重试','合成Mac待重试','仅测试',true,'peer')");
  }
  const json = (res, code, obj) => { res.writeHead(code, {'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store'}); res.end(JSON.stringify(obj)); };
  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url, 'http://localhost');
    const p = url.pathname;
    if (p.startsWith('/api/v2/')) {
      const auth = String(req.headers.authorization || '');
      const ownerSession = req.headers['x-repo-board'] === '1' && !/^Bearer\s/i.test(auth);
      return core.handle(req, res, url, {ownerSession});
    }
    if (p === '/api/auth/status') return json(res, 200, {authenticated: true, login: 'fixture-owner'});
    if (p === '/api/version') return json(res, 200, {v: 'isolated-pr10-e2e'});
    if (p === '/api/repos') return json(res, 200, {repos: []});
    if (p === '/api/circles') return json(res, 200, {circles: [], repoCircles: {}});
    if (p.startsWith('/api/')) return json(res, 200, {ok: true, items: [], repos: [], alerts: [], tasks: [], projects: [], pools: [], state: {}, history: {items: [], total: 0}});
    // 静态资源 + SPA 回退
    let file = path.join(dist, p === '/' ? 'index.html' : p);
    if (!file.startsWith(dist)) { res.writeHead(403); return res.end(); }
    if (!fs.existsSync(file) || fs.statSync(file).isDirectory()) file = path.join(dist, 'index.html');
    const ext = path.extname(file);
    res.writeHead(200, {'Content-Type': MIME[ext] || 'application/octet-stream', 'Cache-Control': 'no-store'});
    fs.createReadStream(file).pipe(res);
  });
  server.listen(0, '127.0.0.1', () => console.log('LISTENING ' + server.address().port));
  process.on('SIGTERM', async () => { server.close(); await db.close(); process.exit(0); });
})().catch(e => { console.error(e); process.exit(1); });