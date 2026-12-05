/* ===== 想法管线本地演练场 =====
   驱动 worker.js 的真实管线逻辑，浏览器替代飞书渲染卡片、接收按钮点击。
   用法：node dev-server.mjs  →  http://localhost:8937 */
import http from 'node:http';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { processIdea, handleCardAction, reclassify } from './worker.js';

const DIR = path.dirname(fileURLToPath(import.meta.url));
const HOME = process.env.HOME;

/* --- env 拼装：真实 token + 真实模型 key --- */
function loadEnv() {
  const auth = JSON.parse(fs.readFileSync(HOME + '/.repo-board/auth.json', 'utf8'));
  const models = JSON.parse(fs.readFileSync(HOME + '/.repo-board/models.json', 'utf8'));
  const moda = models.providers.find(p => p.name === '魔搭');
  const zhipu = models.providers.find(p => p.name === '智谱');
  /* 主用魔搭（实测最稳），智谱 flash 降级 */
  return {
    GITHUB_TOKEN: auth.access_token,
    LLM_BASE_URL: moda ? moda.baseUrl : zhipu.baseUrl,
    LLM_API_KEY: moda ? moda.apiKey : zhipu.apiKey,
    LLM_MODEL: moda ? 'Qwen/Qwen3.5-27B' : 'glm-4.5-flash,glm-4.5-air',
    IDEA_API_TOKEN: 'localtest',
    _authFile: HOME + '/.repo-board/auth.json',
  };
}

/* --- 内存 KV  shim --- */
function memKv() {
  const m = new Map();
  return {
    async get(k, type) { const v = m.get(k); if (v == null) return null; return type === 'json' ? JSON.parse(v) : v; },
    async put(k, v) { m.set(k, String(v)); },
    async delete(k) { m.delete(k); },
  };
}

const env = loadEnv();
env.IDEA_KV = memKv();

/* token 活性检查 */
let tokenStatus = { ok: false, user: '' };
try {
  const r = await fetch('https://api.github.com/user', { headers: { Authorization: 'Bearer ' + env.GITHUB_TOKEN, 'User-Agent': 'idea-pipe-dev' } });
  if (r.ok) tokenStatus = { ok: true, user: (await r.json()).login };
} catch {}

/* --- 演练桩：不真建 issue、不真派 Devin --- */
const dryDeps = {
  async createIssue(token, repo, title) {
    return { html_url: `https://github.com/${repo}/issues/✳️演练`, number: 0, _dry: true };
  },
  async dispatchPr(e, repo, issue) {
    return { url: 'https://app.devin.ai/sessions/✳️演练-未真实派发', session_id: 'dry' };
  },
  async deleteIssue() { return null; },
  async closeIssue() { return { state: 'closed' }; },
};

function envFor(dry) {
  if (!dry) return env;
  /* 演练模式造假 Devin 钥匙，让 PR 按钮出现，完整走一遍按钮面 */
  return { ...env, DEVIN_API_KEY: env.DEVIN_API_KEY || 'dry-fake', DEVIN_ORG_ID: env.DEVIN_ORG_ID || 'dry-org' };
}

function json(res, data, status = 200) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
  res.end(JSON.stringify(data));
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://x');
  try {
    if (url.pathname === '/') {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end(fs.readFileSync(path.join(DIR, 'test-ui.html')));
      return;
    }
    if (url.pathname === '/api/config') {
      json(res, { token: tokenStatus, model: env.LLM_MODEL, base: env.LLM_BASE_URL.replace(/https?:\/\//, '').split('/')[0], devinReal: !!(env.DEVIN_API_KEY) });
      return;
    }
    if (url.pathname === '/api/say' && req.method === 'POST') {
      const body = JSON.parse(await readBody(req));
      const dry = body.dry !== false;
      const replies = [];
      const e = envFor(dry);
      await processIdea(e, String(body.text || ''), async (kind, payload) => { replies.push({ kind, payload }); });
      json(res, { replies, dry });
      return;
    }
    if (url.pathname === '/api/action' && req.method === 'POST') {
      const body = JSON.parse(await readBody(req));
      const dry = body.dry !== false;
      const e = envFor(dry);
      const deps = dry ? dryDeps : {};
      const ret = await handleCardAction(e, { value: body.value }, '你（本地演练）', deps);
      /* 改派：本地同步跑完直接回新卡片（生产是后台跑完 PUT 更新原卡片） */
      if (ret.toast && ret.toast.reclassify) {
        const rc = ret.toast.reclassify;
        delete ret.toast.reclassify;
        const card = await reclassify(e, rc.id, rc.repo);
        json(res, { toast: ret.toast, card: card || undefined, reclassified: true });
        return;
      }
      json(res, ret);
      return;
    }
    json(res, { error: 'not found' }, 404);
  } catch (e2) {
    json(res, { error: e2.message }, 500);
  }
});

function readBody(req) {
  return new Promise((resolve, reject) => {
    let d = '';
    req.on('data', c => d += c);
    req.on('end', () => resolve(d));
    req.on('error', reject);
  });
}

server.listen(8937, () => {
  console.log('演练场就绪  http://localhost:8937');
  console.log('token:', tokenStatus.ok ? '✓ ' + tokenStatus.user : '✗ 已失效——issue 真建会失败，先去 repo-board 重新登录');
  console.log('模型:', env.LLM_MODEL, '@', env.LLM_BASE_URL.split('/')[2]);
});
