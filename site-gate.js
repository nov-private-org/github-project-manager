const { randomBytes, createHash, createHmac, timingSafeEqual } = require('node:crypto');
const TTL = 30 * 86400;
const cookie = '__Host-board';
const digest = text => createHash('sha256').update(text).digest();
const equal = (a,b) => timingSafeEqual(digest(a),digest(b));

function loginPage(res, failed) {
  res.writeHead(failed ? 403 : 401, {
    'Content-Type':'text/html; charset=utf-8', 'Cache-Control':'no-store',
    'Content-Security-Policy':"default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; frame-ancestors 'none'",
  });
  res.end(`<!doctype html><html lang="zh-CN"><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1"><title>登录工作台</title>
<style>body{margin:0;display:grid;min-height:100vh;place-items:center;background:#f4f6fa;color:#19263c;font:16px system-ui}
form{width:min(340px,80vw);padding:32px;background:white;border-radius:16px;box-shadow:0 8px 35px #142a5010}
h1{font-size:24px;margin:0 0 20px}input,button{box-sizing:border-box;width:100%;font:inherit;border:1px solid #d1d9e6;border-radius:8px;padding:12px;margin:6px 0 18px}
button{background:#2859de;color:white;cursor:pointer}small{color:#53637c}p{color:#ad3425}</style>
<form action="/site-login" method="post"><h1>登录项目工作台</h1>
${failed?'<p role="alert">用户名或密码有误</p>':''}
<label>用户名<input name="username" autocomplete="username" required autofocus></label>
<label>密码<input name="password" type="password" autocomplete="current-password" required></label>
<button>登录</button><small>此浏览器保持登录 30 天，请使用个人设备。</small></form></html>`);
  return false;
}

async function gate(req,res,config,load,save) {
  const pass = String(config.accessPass || '');
  if (!pass) return true;
  const local = ['127.0.0.1','::1','::ffff:127.0.0.1'].includes(req.socket.remoteAddress);
  const h = req.headers;
  if (local && !h['x-forwarded-for'] && !h['x-forwarded-proto'] && !h['x-real-ip']) return true;
  const route = req.url.split('?')[0];
  const expected = String(config.gateUser || 'board') + ':' + pass;
  const form = route === '/site-login' && req.method === 'POST';
  const reject = () => {
    res.writeHead(403, {'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store'});
    res.end(JSON.stringify({error:'工作台访问已过期，请刷新页面重新登录'}));
    return false;
  };
  if (form) {
    if (h.origin !== 'https://' + h.host || h['content-type'] !== 'application/x-www-form-urlencoded') return reject();
    const chunks = [];
    let size = 0;
    for await (const chunk of req) {
      if ((size += chunk.length) > 8192) return reject();
      chunks.push(chunk);
    }
    const fields = new URLSearchParams(Buffer.concat(chunks).toString());
    const user = fields.get('username');
    if (!user || user.includes(':') || !equal(user+':'+fields.get('password'),expected)) return loginPage(res,true);
  }
  // Only opaque session IDs reach the browser. Rotation of site credentials invalidates old records.
  const signature = id => createHmac('sha256',id).update(expected).digest('hex');
  const now = Date.now();
  const sessions = load().filter(s => s.until > now && s.until <= now + TTL*1000);
  const id = (h.cookie || '').match(/(?:^|;\s*)__Host-board=([a-f0-9]{64})(?:;|$)/)?.[1];
  const current = id && sessions.find(s => equal(s.hash,signature(id)));
  const set = (value,age) => res.setHeader('Set-Cookie',cookie+'='+value+'; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age='+age);
  if (form) {
    const next = randomBytes(32).toString('hex');
    save([...sessions.filter(s=>s!==current).slice(-63),{hash:signature(next),until:now+TTL*1000}]);
    set(next,TTL);
    res.writeHead(303,{Location:'/','Cache-Control':'no-store'});
    res.end();
    return false;
  }
  if (current) {
    if (route === '/api/auth/logout' && req.method === 'POST' && h['x-repo-board']==='1') {
      save(sessions.filter(s=>s!==current));
      set('',0);
    }
    return true;
  }
  // Keep authenticated deployment probes compatible, never challenge browser requests.
  if (!h['sec-fetch-mode'] && h.authorization?.startsWith('Basic ') &&
      equal(Buffer.from(h.authorization.slice(6),'base64').toString(),expected)) return true;
  if (req.method === 'GET' && !route.startsWith('/api/') &&
      (route === '/' || h['sec-fetch-dest'] === 'document')) return loginPage(res,false);
  return reject();
}
// 供 /api/v2 返回标准 JSON 401（而非 gate 的 403）时复用同一套会话/Basic/本机规则
function localBypass(req) {
  const h = req.headers;
  return ['127.0.0.1','::1','::ffff:127.0.0.1'].includes(req.socket.remoteAddress) &&
    !h['x-forwarded-for'] && !h['x-forwarded-proto'] && !h['x-real-ip'];
}
function verifySession(req, config, load) {
  const pass = String(config.accessPass || '');
  // The REST owner identity must fail closed when a remote request arrives
  // before settings loaded (or no access password is configured). Local
  // loopback remains supported. Bearer authentication is independent.
  if (localBypass(req)) return true;
  if (!pass) return false;
  const h = req.headers;
  const expected = String(config.gateUser || 'board') + ':' + pass;
  if (!h['sec-fetch-mode'] && h.authorization?.startsWith('Basic ') &&
      equal(Buffer.from(h.authorization.slice(6),'base64').toString(), expected)) return true;
  const signature = id => createHmac('sha256', id).update(expected).digest('hex');
  const now = Date.now();
  const sessions = (load() || []).filter(s => s.until > now && s.until <= now + TTL*1000);
  const id = (h.cookie || '').match(/(?:^|;\s*)__Host-board=([a-f0-9]{64})(?:;|$)/)?.[1];
  return !!(id && sessions.some(s => equal(s.hash, signature(id))));
}
module.exports = gate;
module.exports.verifySession = verifySession;
module.exports.localBypass = localBypass;
