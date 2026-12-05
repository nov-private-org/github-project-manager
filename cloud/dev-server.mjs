/* ===== 想法管线本地演练场 =====
   驱动 worker.js 真实管线逻辑，浏览器替代飞书渲染卡片、接收按钮点击。
   用法：node dev-server.mjs  →  http://localhost:8937 */
import http from 'node:http';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { processIdea, handleCardAction, reclassify } from './worker.js';

const DIR = path.dirname(fileURLToPath(import.meta.url));
const HOME = process.env.HOME;

function loadBase() {
  const auth = JSON.parse(fs.readFileSync(HOME + '/.repo-board/auth.json', 'utf8'));
  const models = JSON.parse(fs.readFileSync(HOME + '/.repo-board/models.json', 'utf8'));
  return { auth, models };
}
const { auth, models } = loadBase();

function memKv() {
  const m = new Map();
  return {
    async get(k, type) { const v = m.get(k); if (v == null) return null; return type === 'json' ? JSON.parse(v) : v; },
    async put(k, v) { m.set(k, String(v)); },
    async delete(k) { m.delete(k); },
  };
}
const KV = memKv();

/* 模型目录：给前端的可选列表，标注免费/付费/停用 */
function modelCatalog() {
  return models.providers.filter(p => p.enabled).map(p => ({
    id: p.id, name: p.name, host: p.baseUrl.replace(/https?:\/\//, '').split('/')[0],
    providerFree: !!p.free,
    models: p.models.map(m => ({
      id: m,
      free: !!(p.freeModels || []).includes(m),
      default: m === p.defaultModel,
    })),
  }));
}

/* 按用户选择组装 env。安全铁律：自动降级只在同供应商的免费模型内，绝不掉进付费。
   token 每请求重读：repo-board 旋转 token 后演练场自动跟上，不用重启 */
function envFor({ dry, providerId, model, freeFallback }) {
  const prov = models.providers.find(p => p.id === providerId && p.enabled)
    || models.providers.find(p => p.id === 'modelscope')
    || models.providers[0];
  const picked = model && prov.models.includes(model) ? model : prov.defaultModel;
  const freebies = (prov.freeModels || []).filter(m => m !== picked);
  const chain = freeFallback === false ? picked : [picked, ...freebies].join(',');
  let tok = auth.access_token;
  try { tok = JSON.parse(fs.readFileSync(HOME + '/.repo-board/auth.json', 'utf8')).access_token || tok; } catch {}
  const env = {
    GITHUB_TOKEN: tok,
    LLM_BASE_URL: prov.baseUrl,
    LLM_API_KEY: prov.apiKey,
    LLM_MODEL: chain,
    IDEA_KV: KV,
    _provider: prov.name,
    _pickedFree: (prov.freeModels || []).includes(picked),
  };
  return env;
}

/* 演练桩 */
const dryDeps = {
  async createIssue(token, repo) { return { html_url: `https://github.com/${repo}/issues/✳️演练`, number: 0 }; },
  async deleteIssue() { return null; },
  async closeIssue() { return { state: 'closed' }; },
};

function json(res, data, status = 200) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
  res.end(JSON.stringify(data));
}
function readBody(req) {
  return new Promise((resolve, reject) => {
    let d = '';
    req.on('data', c => d += c);
    req.on('end', () => resolve(d));
    req.on('error', reject);
  });
}

/* token 活性（启动时查一次） */
let tokenStatus = { ok: false, user: '' };
try {
  const r = await fetch('https://api.github.com/user', { headers: { Authorization: 'Bearer ' + auth.access_token, 'User-Agent': 'idea-pipe-dev' } });
  if (r.ok) tokenStatus = { ok: true, user: (await r.json()).login };
} catch {}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://x');
  try {
    if (url.pathname === '/') {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end(fs.readFileSync(path.join(DIR, 'test-ui.html')));
      return;
    }
    if (url.pathname === '/api/config') {
      const cat = modelCatalog().map(p => ({ ...p, probe: probeStatus[p.id] || { state: 'probing' } }));
      json(res, { token: tokenStatus, catalog: cat });
      return;
    }
    if (url.pathname === '/api/say' && req.method === 'POST') {
      const body = JSON.parse(await readBody(req));
      const dry = body.dry !== false;
      const env = envFor(body);
      const t0 = Date.now();
      const replies = [];
      await processIdea(env, String(body.text || ''), async (kind, payload) => { replies.push({ kind, payload }); });
      /* 卡片回复附上完整草稿+调用元数据，供精细化渲染 */
      for (const rep of replies) {
        if (rep.kind !== 'card') continue;
        const act = (rep.payload.elements || []).find(e => e.tag === 'action');
        const id = act && act.actions[0] && act.actions[0].value && act.actions[0].value.id;
        if (id) rep.draft = await KV.get('draft_' + id, 'json');
      }
      json(res, {
        replies, dry,
        meta: {
          llm: env._llm || null,
          provider: env._provider,
          pickedFree: env._pickedFree,
          latencyMs: Date.now() - t0,
        },
      });
      return;
    }
    if (url.pathname === '/api/action' && req.method === 'POST') {
      const body = JSON.parse(await readBody(req));
      const dry = body.dry !== false;
      const env = envFor(body);
      const deps = dry ? dryDeps : {};
      const t0 = Date.now();
      const ret = await handleCardAction(env, { value: body.value }, '你（本地演练）', deps);
      if (ret.toast && ret.toast.reclassify) {
        const rc = ret.toast.reclassify;
        delete ret.toast.reclassify;
        const card = await reclassify(env, rc.id, rc.repo);
        if (card) {
          const act = (card.elements || []).find(e => e.tag === 'action');
          const id = act && act.actions[0] && act.actions[0].value && act.actions[0].value.id;
          const draft = id ? await KV.get('draft_' + id, 'json') : null;
          json(res, { toast: ret.toast, card, draft, reclassified: true, meta: { llm: env._llm || null, provider: env._provider, latencyMs: Date.now() - t0 } });
          return;
        }
        json(res, { toast: { type: 'warning', content: '改派重起草失败' } });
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

/* 活性探测：每个供应商只探「免费且默认」的那个模型，1 token 成本为零；付费模型一律不碰 */
const probeStatus = {};
async function probeProviders() {
  for (const p of models.providers.filter(x => x.enabled)) {
    const freebie = (p.freeModels || []).includes(p.defaultModel) ? p.defaultModel : (p.freeModels || [])[0];
    if (!freebie) { probeStatus[p.id] = { state: 'unknown', note: '无免费模型可探' }; continue; }
    const t0 = Date.now();
    try {
      const r = await fetch(p.baseUrl.replace(/\/$/, '') + '/chat/completions', {
        method: 'POST',
        signal: AbortSignal.timeout(20000),
        headers: { Authorization: 'Bearer ' + p.apiKey, 'Content-Type': 'application/json' },
        body: JSON.stringify({ model: freebie, messages: [{ role: 'user', content: '好' }], max_tokens: 3 }),
      });
      const d = await r.json().catch(() => null);
      const txt = d && d.choices && d.choices[0] && d.choices[0].message;
      if (txt) probeStatus[p.id] = { state: 'ok', latencyMs: Date.now() - t0, probed: freebie };
      else probeStatus[p.id] = { state: 'dead', note: JSON.stringify(d).slice(0, 80), probed: freebie };
    } catch (e) {
      probeStatus[p.id] = { state: 'dead', note: e.message, probed: freebie };
    }
  }
  console.log('探测结果:', Object.entries(probeStatus).map(([k, v]) => k + ':' + v.state).join(' '));
}

server.listen(8937, () => {
  console.log('演练场就绪  http://localhost:8937');
  console.log('token:', tokenStatus.ok ? '✓ ' + tokenStatus.user : '✗ 已失效');
  console.log('模型目录:', modelCatalog().map(p => p.name + '(' + p.models.length + ')').join(' '));
  probeProviders();
});
