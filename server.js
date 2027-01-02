#!/usr/bin/env node
// repo-board 服务端：Device Flow 登录、仓库看板、本地圈子、批量克隆、多模型网关（AI 对话 / 自动建项目）
const http = require('http');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFile, spawn } = require('child_process');
const { opflowSeeds, opflowModeMap, opflowNeedsMap } = require('./opflow-seeds');

const PORT = Number(process.env.PORT || 8935);
const BOOT_VERSION = Date.now() + '-' + (() => { try { return fs.statSync(path.join(__dirname, 'index.html')).mtimeMs; } catch { return 0; } })();
const CONF_DIR = process.env.REPO_BOARD_HOME || path.join(os.homedir(), '.repo-board');
// 统一存储：所有 ~/.repo-board 读写实时落到云端数据库（本地与线上共享同一份）
process.env.DBSTORE_ASYNC_WRITE = '1';
require('./dbstore').attach(CONF_DIR);
const AUTH_FILE = path.join(CONF_DIR, 'auth.json');
const PAT_FILE = path.join(CONF_DIR, 'github-pat');
const SETTINGS_FILE = path.join(CONF_DIR, 'settings.json');
const MODELS_FILE = path.join(CONF_DIR, 'models.json');
const CIRCLES_FILE = path.join(CONF_DIR, 'circles.json');
const STAGED_FILE = path.join(CONF_DIR, 'staged.json');
const USAGE_FILE = path.join(CONF_DIR, 'usage.json');
const REPO_RE = /^[A-Za-z0-9._-]+\/[A-Za-z0-9._-]+$/;
const STEP_RE = /^step:[A-Za-z0-9._-]{1,80}$/;
const NAME_RE = /^[A-Za-z0-9._-]{1,100}$/;
const MAX_BODY = 8 * 1024 * 1024;
const MAX_FILES = 120;
const MAX_PROJECT_BYTES = 2 * 1024 * 1024;

const DEFAULT_PROVIDERS = [
  { id: 'qianfan', name: '百度千帆', baseUrl: 'https://qianfan.baidubce.com/v2', models: ['deepseek-v4-pro', 'ernie-5.1', 'glm-5.4', 'qwen3.5-27b', 'ernie-5.5-flash-preview'], defaultModel: 'deepseek-v4-pro', apiKey: '', enabled: true, free: false, freeModels: [], dailyLimit: 100 },
  { id: 'zhipu', name: '智谱', baseUrl: 'https://open.bigmodel.cn/api/paas/v4', models: ['glm-4.5-flash'], defaultModel: 'glm-4.5-flash', apiKey: '', enabled: true, free: false, freeModels: [], dailyLimit: 100 },
  { id: 'modelscope', name: '魔搭', baseUrl: 'https://api-inference.modelscope.cn/v1', models: ['Qwen/Qwen3.5-27B', 'ZhipuAI/GLM-4.7-Flash'], defaultModel: 'Qwen/Qwen3.5-27B', apiKey: '', enabled: true, free: false, freeModels: [], dailyLimit: 100 },
  { id: 'siliconflow', name: '硅基流动', baseUrl: 'https://api.siliconflow.cn/v1', models: ['Qwen/Qwen2.5-7B-Instruct'], defaultModel: 'Qwen/Qwen2.5-7B-Instruct', apiKey: '', enabled: false, free: false, freeModels: [], dailyLimit: 100 },
];

const sleep = ms => new Promise(r => setTimeout(r, ms));
const bad = (msg, status = 400) => Object.assign(new Error(msg), { status });

/* ===== 本地状态（~/.repo-board，0600，不进 git） ===== */
function ensureConf() { fs.mkdirSync(CONF_DIR, { recursive: true, mode: 0o700 }); }
function readJson(file, fallback) { try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return fallback; } }
function writeJson(file, data) {
  ensureConf();
  const tmp = file + '.' + process.pid + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(data, null, 2), { mode: 0o600 });
  fs.renameSync(tmp, file);
  try { fs.chmodSync(file, 0o600); } catch {}
}
function settings() {
  return Object.assign({
    clientId: process.env.GITHUB_CLIENT_ID || '',
    cloneDir: path.join(os.homedir(), 'github'),
    projectsDir: path.join(os.homedir(), 'repo-board-projects'),
  }, readJson(SETTINGS_FILE, {}));
}
function auth() { const a = readJson(AUTH_FILE, null); return a && a.access_token ? a : null; }

/* 安全策略：闲置超过 30 天会话作废——本地销毁凭证。127.0.0.1 本地服务的威胁模型下，过短的闸门只是反复逼用户重新登录的自残。 */
const SESSION_IDLE_MS = 30 * 86400e3;
let patLoginCache = null;
function patToken() {
  try { const t = fs.readFileSync(PAT_FILE, 'utf8').trim(); return t || null; } catch { return null; }
}
function token() {
  const a = auth();
  if (!a) return patToken();
  const now = Date.now();
  const last = Date.parse(a.last_used || a.obtained_at || '') || 0;
  if (now - last > SESSION_IDLE_MS) { try { fs.rmSync(AUTH_FILE, { force: true }); } catch {} return null; }
  if (now - last > 60e3) writeJson(AUTH_FILE, { ...a, last_used: new Date(now).toISOString() });
  return a.access_token;
}
/* 当前登录名：OAuth 直取；PAT 兜底态 auth()=null，向 /user 问一次后缓存进内存（PAT 登录名稳定） */
async function currentLogin() {
  const a = auth();
  if (a) return a.login || '';
  if (!patToken()) return '';
  if (!patLoginCache) {
    try { const u = await gh('GET', '/user'); patLoginCache = u && u.login ? u.login : ''; } catch { patLoginCache = ''; }
  }
  return patLoginCache;
}
function models() { const m = readJson(MODELS_FILE, null); return m && Array.isArray(m.providers) ? m : { providers: DEFAULT_PROVIDERS.map(p => ({ ...p })) }; }
function circles() { const c = readJson(CIRCLES_FILE, { circles: [] }); if (!Array.isArray(c.circles)) c.circles = []; return c; }
function staged() { const s = readJson(STAGED_FILE, { projects: [] }); if (!Array.isArray(s.projects)) s.projects = []; return s; }
function redact(s) {
  let t = String(s == null ? '' : s);
  const a = auth();
  if (a) t = t.split(a.access_token).join('***');
  for (const p of models().providers) if (p.apiKey) t = t.split(p.apiKey).join('***');
  return t.replace(/\b(gho|ghp|ghu|ghs|ghr)_[A-Za-z0-9]+/g, '***').replace(/github_pat_[A-Za-z0-9_]+/g, '***');
}

/* ===== token 自动续命：access token 8 小时过期，refresh token 6 个月滚动续期。
   旋转式（用一次旧 refresh 即作废），必须单飞+原子落盘，否则并发刷新会互相掐死链子 ===== */
const renewal = require('./github-oauth').createRenewal({
  load:auth, save:rec=>writeJson(AUTH_FILE,rec), idle:SESSION_IDLE_MS,
  client:a=>a.client_id || settings().clientId, send:deviceRequest,
});
const checkExpiry=()=>renewal.renew().catch(()=>console.warn('GitHub 续期状态保存失败'));
setTimeout(checkExpiry,1500).unref();
setInterval(checkExpiry,300000).unref();

/* ===== GitHub API：用自己登录换来的 token，不碰本机 gh 登录态 ===== */
async function gh(method, pathname, opts = {}) {
  const session=auth();
  const tk = token();
  if (!tk) { const e = new Error('尚未登录 GitHub'); e.status = 401; throw e; }
  const url = pathname.startsWith('http') ? pathname : 'https://api.github.com' + pathname;
  let lastErr;
  for (let i = 0; i < 3; i++) {
    try {
      const res = await fetch(url, {
        method,
        signal: AbortSignal.timeout(30000),
        headers: {
          Authorization: 'Bearer ' + tk,
          Accept: opts.accept || 'application/vnd.github+json',
          'X-GitHub-Api-Version': '2022-11-28',
          'User-Agent': 'repo-board',
          ...(opts.body ? { 'Content-Type': 'application/json' } : {}),
        },
        body: opts.body ? JSON.stringify(opts.body) : undefined,
      });
      const text = await res.text();
      let data = null;
      try { data = text ? JSON.parse(text) : null; } catch { data = text; }
      if (!res.ok) {
        if (res.status === 401 && !opts._rf) {
          const rr = await renewal.renew(tk);
          const latest=auth();
          if (session && latest && latest.login===session.login && latest.access_token!==tk &&
              (rr?.renewed || latest.sessionId && latest.sessionId===session.sessionId))
            return gh(method, pathname, { ...opts, _rf: 1 });
          if(rr?.reason==='incorrect_client_credentials')throw bad('GitHub 拒绝了续期所用的应用凭据，请在工作台重新授权',401);
          if(rr?.reason && !['bad_refresh_token','invalid_grant'].includes(rr.reason))
            throw bad('GitHub 续期暂时不可用，已保留授权，稍后自动重试',503);
        }
        const e = new Error((data && data.message) || ('HTTP ' + res.status));
        e.status = res.status;
        if (res.status === 401) e.message = 'GitHub 未接受当前授权，请在工作台重新授权';
        throw e;
      }
      return data;
    } catch (e) {
      if (e.status) throw e;
      lastErr = e;
      await sleep(800);
    }
  }
  throw lastErr;
}
async function ghAll(pathname, maxPages = 10) {
  const out = [];
  const sep = pathname.includes('?') ? '&' : '?';
  for (let page = 1; page <= maxPages; page++) {
    const d = await gh('GET', `${pathname}${sep}per_page=100&page=${page}`);
    if (!Array.isArray(d) || !d.length) break;
    out.push(...d);
    if (d.length < 100) break;
  }
  return out;
}
const slim = r => ({
  name: r.name, full_name: r.full_name, private: r.private, fork: r.fork, archived: r.archived,
  description: r.description, topics: r.topics || [], pushed_at: r.pushed_at, created_at: r.created_at,
  default_branch: r.default_branch, language: r.language, size: r.size, open_issues_count: r.open_issues_count, stargazers_count: r.stargazers_count || 0,
  owner: r.owner && r.owner.login,
});
/* ===== 仓库列表：用户仓与组织仓并行拉取；缓存秒回 + 后台静默刷新（SWR）+ 磁盘快照，
   手动 ?refresh=1 才同步等待 GitHub 最新结果；本地写操作精确回写缓存 ===== */
const REPOS_CACHE_FILE = path.join(CONF_DIR, 'repos-cache.json');
let repoCacheData = null;
let repoInflight = null;
async function fetchReposLive() {
  const byName = new Map();
  const userP = (async () => {
    for (const r of await ghAll('/user/repos?affiliation=owner,collaborator,organization_member&sort=updated')) byName.set(r.full_name, slim(r));
  })();
  const orgsP = (async () => {
    try {
      const orgs = await ghAll('/user/orgs');
      await Promise.all(orgs.map(async o => {
        try {
          for (const r of await ghAll(`/orgs/${encodeURIComponent(o.login)}/repos`)) if (!byName.has(r.full_name)) byName.set(r.full_name, slim(r));
        } catch {}
      }));
    } catch {}
  })();
  await Promise.all([userP, orgsP]);
  return [...byName.values()];
}
function refreshReposLive() {
  if (repoInflight) return repoInflight;
  repoInflight = (async () => {
    try {
      const data = await fetchReposLive();
      repoCacheData = { t: Date.now(), data };
      writeJson(REPOS_CACHE_FILE, { t: repoCacheData.t, data });
      return data;
    } finally { repoInflight = null; }
  })();
  return repoInflight;
}
async function listRepos(force = false) {
  if (!repoCacheData) {
    const disk = readJson(REPOS_CACHE_FILE, null);
    if (disk && Array.isArray(disk.data) && disk.data.length) repoCacheData = { t: Number(disk.t) || 0, data: disk.data };
  }
  if (force) {
    try { return await refreshReposLive(); }
    catch (e) { if (repoCacheData) return repoCacheData.data; throw e; }
  }
  if (repoCacheData) {
    if (Date.now() - repoCacheData.t >= 90000 && !repoInflight) void refreshReposLive().catch(() => {});
    return repoCacheData.data;
  }
  try { return await refreshReposLive(); }
  catch (e) { if (repoCacheData) return repoCacheData.data; throw e; }
}
function patchRepoCache(fullName, patch) {
  if (!repoCacheData) return;
  const r = repoCacheData.data.find(x => x.full_name === fullName);
  if (r) Object.assign(r, patch);
}
function dropRepoCache(fullName) {
  if (repoCacheData) repoCacheData.data = repoCacheData.data.filter(x => x.full_name !== fullName);
}

/* ===== 待办看板：全仓 open issues/PRs 聚合。只读 GitHub 状态，本地零副作用，5 分钟缓存 ===== */
const TODO_TTL = 5 * 60 * 1000;
let todoCache = null;
async function fetchTodoChunk(repos) {
  const parts = repos.map((r, i) => {
    const [owner, name] = r.split('/');
    return `r${i}:repository(owner:"${owner}",name:"${name}"){` +
      `issues(states:OPEN,first:6,orderBy:{field:UPDATED_AT,direction:DESC}){totalCount nodes{number title updatedAt url author{login}}}` +
      `pullRequests(states:OPEN,first:6,orderBy:{field:UPDATED_AT,direction:DESC}){totalCount nodes{number title updatedAt url isDraft author{login}}}` +
      `}`;
  });
  const d = await gh('POST', '/graphql', { body: { query: 'query{' + parts.join('') + '}' } });
  if (!d || !d.data) throw new Error((d && d.errors && d.errors[0] && d.errors[0].message) || 'GraphQL 返回异常');
  const out = {};
  for (let i = 0; i < repos.length; i++) {
    const node = d.data['r' + i];
    if (!node) continue;
    out[repos[i]] = {
      issues: { total: node.issues.totalCount, items: node.issues.nodes },
      prs: { total: node.pullRequests.totalCount, items: node.pullRequests.nodes },
    };
  }
  return out;
}
async function fetchTodo() {
  if (todoCache && Date.now() - todoCache.t < TODO_TTL) return todoCache.data;
  const repos = (await listRepos()).map(r => r.full_name);
  const result = {};
  const chunks = [];
  for (let i = 0; i < repos.length; i += 8) chunks.push(repos.slice(i, i + 8));
  await Promise.all(Array.from({ length: Math.min(4, chunks.length) }, async () => {
    while (chunks.length) {
      const chunk = chunks.shift();
      try { Object.assign(result, await fetchTodoChunk(chunk)); } catch { /* 单块失败不拖死全部 */ }
    }
  }));
  const data = { repos: result, at: Date.now() };
  todoCache = { t: Date.now(), data };
  return data;
}

/* 待办内联操作：详情（正文+评论流+PR 专属字段）、发评论、开/关 */
async function todoDetail(repo, number, isPr) {
  const [owner, name] = repo.split('/');
  const kind = isPr ? 'pullRequest' : 'issue';
  const extra = isPr ? ' isDraft additions deletions changedFiles headRefName baseRefName' : '';
  const q = `query{repository(owner:"${owner}",name:"${name}"){${kind}(number:${number}){number title state body createdAt updatedAt url author{login} labels(first:10){nodes{name}} comments(last:25){totalCount nodes{author{login} body createdAt}}${extra}}}}`;
  const d = await gh('POST', '/graphql', { body: { query: q } });
  const node = d && d.data && d.data.repository && d.data.repository[kind];
  if (!node) throw new Error((d && d.errors && d.errors[0] && d.errors[0].message) || '找不到该条目');
  return node;
}

/* ===== 分支：N+1 合并成一次 GraphQL（别名批量），本机内存缓存 10 分钟 ===== */
const BR_TTL = 10 * 60 * 1000;
const brCache = new Map();
function brFields(since) {
  return `refs(refPrefix:"refs/heads/",first:100){nodes{name target{...on Commit{committedDate messageHeadline oid all:history(first:1){totalCount} recent:history(first:1,since:"${since}"){totalCount}}}}}`;
}
async function fetchBranchesChunk(repos) {
  const since = new Date(Date.now() - 90 * 864e5).toISOString();
  const parts = repos.map((r, i) => {
    const [owner, name] = r.split('/');
    return `r${i}:repository(owner:"${owner}",name:"${name}"){${brFields(since)}}`;
  });
  const d = await gh('POST', '/graphql', { body: { query: 'query{' + parts.join('') + '}' } });
  if (!d || !d.data) throw new Error((d && d.errors && d.errors[0] && d.errors[0].message) || 'GraphQL 返回异常');
  const out = {};
  for (let i = 0; i < repos.length; i++) {
    const node = d.data['r' + i];
    out[repos[i]] = node && node.refs ? node.refs.nodes : [];
  }
  return out;
}
async function listBranchesBatch(repos) {
  const valid = [...new Set(repos)].filter(r => REPO_RE.test(r)).slice(0, 100);
  const now = Date.now();
  const result = {};
  const missing = [];
  for (const r of valid) {
    const c = brCache.get(r);
    if (c && now - c.t < BR_TTL) result[r] = c.nodes;
    else missing.push(r);
  }
  const chunks = [];
  for (let i = 0; i < missing.length; i += 8) chunks.push(missing.slice(i, i + 8));
  await Promise.all(Array.from({ length: Math.min(4, chunks.length) }, async () => {
    while (chunks.length) {
      const chunk = chunks.shift();
      try {
        const out = await fetchBranchesChunk(chunk);
        for (const r of chunk) {
          brCache.set(r, { t: now, nodes: out[r] || [] });
          result[r] = out[r] || [];
        }
      } catch (e) {
        for (const r of chunk) if (!result[r]) result[r] = { error: redact(e.message) };
      }
    }
  }));
  return result;
}

async function repoInfo(repo) {
  if (!REPO_RE.test(repo)) throw bad('仓库名非法');
  const r = await gh('GET', `/repos/${repo}`);
  let readme = '';
  try {
    const raw = await gh('GET', `/repos/${repo}/readme`, { accept: 'application/vnd.github.raw' });
    readme = String(typeof raw === 'string' ? raw : JSON.stringify(raw)).slice(0, 6000);
  } catch {}
  return {
    repo: r.full_name, description: r.description || '', topics: r.topics || [], language: r.language || '',
    private: r.private, archived: r.archived, stars: r.stargazers_count, forks: r.forks_count,
    default_branch: r.default_branch, size_kb: r.size, homepage: r.homepage || '',
    license: (r.license && r.license.spdx_id) || '', pushed_at: r.pushed_at, created_at: r.created_at,
    readme, readme_truncated: readme.length >= 6000,
  };
}
function safeRepoPath(p) {
  const s = String(p || '').replace(/^\/+/, '').replace(/\/+$/, '');
  if (s.includes('..') || s.includes('\0')) throw bad('路径非法');
  return s.split('/').filter(Boolean).map(encodeURIComponent).join('/');
}
async function listRepoFiles(repo, dirPath) {
  if (!REPO_RE.test(repo)) throw bad('仓库名非法');
  const d = await gh('GET', `/repos/${repo}/contents/${safeRepoPath(dirPath)}`);
  const arr = Array.isArray(d) ? d : [d];
  return { repo, path: String(dirPath || ''), files: arr.slice(0, 200).map(f => ({ path: f.path, type: f.type, size: f.size })) };
}
async function readRepoFile(repo, filePath, ref) {
  if (!REPO_RE.test(repo)) throw bad('仓库名非法');
  const q = ref ? `?ref=${encodeURIComponent(String(ref))}` : '';
  const raw = await gh('GET', `/repos/${repo}/contents/${safeRepoPath(filePath)}${q}`, { accept: 'application/vnd.github.raw' });
  const text = typeof raw === 'string' ? raw : JSON.stringify(raw);
  return { repo, path: String(filePath), ref: ref || '默认分支', truncated: text.length > 8000, content: text.slice(0, 8000) };
}

/* ===== Device Flow 登录 ===== */
const { oauthAgent, oauthPost } = require('./github-oauth');
const routes = readJson(path.join(CONF_DIR, 'github-routes.json'), {});
const addresses = routes.until > Date.now() && Array.isArray(routes.addresses)
  ? routes.addresses.filter(ip => require('node:net').isIPv4(ip)).slice(0, 3) : [];
const githubAgent = routes.enabled === true ? oauthAgent(addresses, undefined, routes.until, routes.localRelay === true) : null;
async function deviceRequest(route, fields) {
  const body = new URLSearchParams(fields);
  try {
    if (githubAgent) return await oauthPost(route, body, githubAgent);
    const res = await fetch('https://github.com' + route, {
      method:'POST', signal:AbortSignal.timeout(15000), headers:{Accept:'application/json'}, body,
    });
    if (res.status >= 500 || res.status === 429) throw new Error();
    return await res.json();
  } catch {
    throw Object.assign(new Error('工作台暂时连不上 GitHub，授权结果尚未取回'), {status:503});
  }
}
async function deviceStart(scopes) {
  const { clientId } = settings();
  if (!clientId) { const e = new Error('尚未配置 OAuth App Client ID'); e.status = 400; throw e; }
  const d = await deviceRequest('/login/device/code', { client_id: clientId, scope: scopes.join(' ') });
  if (!d.device_code) throw new Error(d.error_description || d.error || '申请验证码失败');
  return { device_code: d.device_code, user_code: d.user_code, verification_uri: d.verification_uri, expires_in: d.expires_in, interval: d.interval || 5 };
}
async function devicePoll(deviceCode) {
  const { clientId } = settings();
  const d = await deviceRequest('/login/oauth/access_token', { client_id: clientId, device_code: deviceCode, grant_type: 'urn:ietf:params:oauth:grant-type:device_code' });
  if (!d.access_token) return { ok: false, error: d.error || 'unknown', interval: d.interval };
  const nowIso = new Date().toISOString();
  const rec = { client_id:clientId, sessionId:crypto.randomUUID(), refresh_token_expires_in:d.refresh_token_expires_in||0, access_token: d.access_token, refresh_token: d.refresh_token || '', expires_in: d.expires_in || 0, scopes: d.scope || '', login: '', obtained_at: nowIso, last_used: nowIso };
  writeJson(AUTH_FILE, rec);
  // Exchange succeeded. Profile lookup can be retried without consuming the code again.
  return { ok: true, login: await completeLogin(rec) };
}
async function completeLogin(rec) {
  if (rec.login) return rec.login;
  try {
    const me = await gh('GET', '/user');
    const latest = auth();
    if (!me.login || latest?.access_token !== rec.access_token) throw new Error();
    writeJson(AUTH_FILE, { ...latest, login:me.login });
    return me.login;
  } catch (e) {
    if (e.status === 401) throw e;
    throw Object.assign(new Error('已保存 GitHub 授权，正在重试读取账号'), {status:503});
  }
}

/* ===== 本机 git：token 只走环境变量，不进 URL、不进 argv ===== */
function gitEnv() { return { ...process.env, GIT_TERMINAL_PROMPT: '0', GH_TOKEN: token() || '', GIT_CONFIG_NOSYSTEM: '1' }; }
const CRED = ['-c', 'credential.helper=!f() { echo username=x-access-token; echo "password=$GH_TOKEN"; }; f'];
function runGit(args, opts = {}) {
  return new Promise(resolve => {
    execFile('git', args, { cwd: opts.cwd, env: gitEnv(), maxBuffer: 32 * 1024 * 1024, timeout: opts.timeout || 900000 }, (err, stdout, stderr) => {
      resolve({ ok: !err, out: (stdout || '').trim(), err: err ? redact(stderr || err.message) : '' });
    });
  });
}
function resolveDir(input, fallback) {
  let d = String(input || '').trim() || fallback;
  if (d === '~') d = os.homedir();
  else if (d.startsWith('~/')) d = path.join(os.homedir(), d.slice(2));
  if (d.includes('\0') || !path.isAbsolute(d)) throw bad('目录必须是绝对路径或以 ~/ 开头');
  const real = path.resolve(d);
  if (real === '/') throw bad('不能直接克隆到根目录');
  return real;
}
async function cloneOne(repo, dir, update) {
  if (!REPO_RE.test(repo)) return { repo, ok: false, msg: '仓库名非法' };
  const target = path.join(dir, repo.split('/')[1]);
  const expected = 'https://github.com/' + repo;
  if (fs.existsSync(target)) {
    if (!fs.statSync(target).isDirectory()) return { repo, ok: false, msg: '目标已存在且不是目录: ' + target };
    const cur = await runGit(['-C', target, 'remote', 'get-url', 'origin']);
    if (!cur.ok) return { repo, ok: false, msg: '目标目录已存在但不是 git 仓库: ' + target };
    const curUrl = cur.out.replace(/\.git$/, '').replace(/^git@github\.com:/, 'https://github.com/');
    if (curUrl !== expected) return { repo, ok: false, msg: '目标目录已存在且指向 ' + curUrl };
    if (!update) return { repo, ok: true, msg: '已存在（跳过）', path: target, skipped: true };
    const pull = await runGit([...CRED, '-C', target, 'pull', '--ff-only']);
    return pull.ok ? { repo, ok: true, msg: '已更新到最新', path: target } : { repo, ok: false, msg: 'pull 失败: ' + pull.err.slice(0, 200), path: target };
  }
  const r = await runGit([...CRED, 'clone', expected + '.git', target], { cwd: dir });
  return r.ok ? { repo, ok: true, msg: '克隆完成', path: target } : { repo, ok: false, msg: '克隆失败: ' + r.err.slice(0, 300) };
}
async function cloneAll(repos, dir, update, onEach) {
  const queue = repos.slice();
  const results = [];
  const worker = async () => {
    while (queue.length) {
      const r = await cloneOne(queue.shift(), dir, update);
      results.push(r);
      if (onEach) onEach(r);
    }
  };
  await Promise.all(Array.from({ length: Math.max(1, Math.min(4, queue.length)) }, worker));
  return results;
}
/* ===== macOS 原生选目录：调系统「选择文件夹」对话框，拿到绝对路径 ===== */
function pickDirNative() {
  return new Promise((resolve, reject) => {
    /* Linux：zenity → kdialog → yad 逐个尝试；取消=退出码非0且无输出 */
    if (process.platform === 'linux') {
      const env = { ...process.env };
      if (!env.DISPLAY && !env.WAYLAND_DISPLAY) {
        /* 本机 X 常开在非 0 号显示（GDM 多会话），扫 /tmp/.X11-unix 兜底 */
        try {
          const xs = fs.readdirSync('/tmp/.X11-unix').filter(f => /^X\d+$/.test(f)).sort();
          if (xs.length) env.DISPLAY = ':' + xs[0].slice(1);
        } catch {}
        if (!env.DISPLAY) env.DISPLAY = ':0';
      }
      const home = env.HOME || '/';
      const tries = [
        ['zenity', ['--file-selection', '--directory', '--filename=' + home + '/']],
        ['kdialog', ['--getexistingdirectory', home]],
        ['yad', ['--file-selection', '--directory', '--filename=' + home + '/']],
      ];
      let i = 0, lastErr = null;
      const attempt = () => {
        if (i >= tries.length) return reject(new Error('没有可用的系统选目录工具（需要 zenity/kdialog/yad 之一）: ' + (lastErr || '')));
        const [bin, args] = tries[i++];
        execFile(bin, args, { timeout: 300000, maxBuffer: 1024 * 1024, env }, (err, stdout, stderr) => {
          if (err) {
            const t = String(stderr || err.message || '');
            if (/not found|ENOENT|no such file/i.test(t) || err.code === 'ENOENT') return attempt();
            if (!String(stdout || '').trim()) return resolve({ cancelled: true });
            lastErr = t.slice(0, 120); return attempt();
          }
          const p = String(stdout || '').trim().split('\n')[0].trim().replace(/\/+$/, '');
          if (!p || !path.isAbsolute(p)) return resolve({ cancelled: true });
          resolve({ path: p });
        });
      };
      return attempt();
    }
    if (process.platform !== 'darwin') return reject(bad('只有 macOS/Linux 支持系统选目录，请手动输入路径'));
    execFile('osascript', [
      '-e', 'tell application "System Events" to activate',
      '-e', 'set f to choose folder with prompt "选择文件夹" default location (path to home folder)',
      '-e', 'POSIX path of f',
    ], { timeout: 300000, maxBuffer: 1024 * 1024 }, (err, stdout, stderr) => {
      if (err) {
        const t = String(stderr || err.message || '');
        if (/User canceled|用户取消|-128/.test(t)) return resolve({ cancelled: true });
        return reject(new Error('打不开系统选目录框：' + t.slice(0, 200)));
      }
      const p = String(stdout || '').trim().replace(/\/+$/, '');
      if (!p || !path.isAbsolute(p)) return reject(new Error('系统返回的目录异常'));
      resolve({ path: p });
    });
  });
}

const jobs = new Map();
function startCloneJob(repos, dir, update) {
  const id = Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
  const job = { id, dir, total: repos.length, done: 0, results: [], finished: false };
  jobs.set(id, job);
  cloneAll(repos, dir, update, r => { job.results.push(r); job.done++; })
    .catch(e => { job.error = redact(e.message); })
    .finally(() => { job.finished = true; setTimeout(() => jobs.delete(id), 10 * 60 * 1000); });
  return job;
}
async function localStatus(dir, repos) {
  const out = [];
  for (const repo of repos) {
    const target = path.join(dir, repo.split('/')[1]);
    if (!fs.existsSync(target)) { out.push({ repo, state: '未克隆' }); continue; }
    const br = await runGit(['-C', target, 'rev-parse', '--abbrev-ref', 'HEAD']);
    const st = await runGit(['-C', target, 'status', '--porcelain']);
    const last = await runGit(['-C', target, 'log', '-1', '--format=%h %ad %s', '--date=short']);
    out.push({ repo, path: target, branch: br.ok ? br.out : '?', dirty: st.ok ? st.out.split('\n').filter(Boolean).length : 0, last: last.ok ? last.out : '' });
  }
  return out;
}

/* ===== 圈子：GitHub 私有同步仓 repo-board-circles-sync 里的 circles.json 是真相，本地文件只是离线缓存。
   换台设备登录即漫游；写操作永远基于远端最新状态改完写回（sha 冲突自动重试），多设备不互相覆盖。
   旧名 repo-board-sync 的同步仓会被自动改名收编到新名，用户无感 ===== */
const SYNC_REPO = 'repo-board-circles-sync';
const LEGACY_SYNC_REPO = 'repo-board-sync';
const SYNC_MARK = 'Git Project Manager 专用';
const SYNC_DESC = SYNC_MARK + '：本仓库存放该工具的「圈子」分组数据，用于多设备云同步（自动生成，请勿删除或归档）';
let syncMem = null;
let syncLoading = null;
let syncRepoName = null;
/* 同步状态：界面右上角云芯片读这个，让漫游不再是黑盒 */
let syncState = { state: 'pending', repo: '', at: 0, err: '' };
function setSync(state, err) { syncState = { state, repo: syncRepoName || '', at: Date.now(), err: err || '' }; }
function normCircle(n) {
  const s = String(n || '').trim();
  if (!s || s.length > 40) throw bad('圈子名不能为空，且不超过 40 个字符');
  if (/[\u0000-\u001f\/\\]/.test(s)) throw bad('圈子名不能包含 / \\ 或控制字符');
  return s;
}
function guardSyncRepo(repo) {
  if (/\/repo-board-(circles-)?sync(-\d+)?$/i.test(String(repo || ''))) {
    throw bad('「' + SYNC_REPO + '」是圈子同步数据仓库，删了/归档了圈子就全丢了，本工具拒绝对它下手。真要处置请到 github.com 手动操作');
  }
}
let syncRepoOwner = '';
/* 旧名同步仓收编：返回第一个带专用标记且名字未被重定向污染的旧式仓库名 */
async function findLegacySyncRepo(login) {
  for (let i = 0; i < 10; i++) {
    const name = i === 0 ? LEGACY_SYNC_REPO : LEGACY_SYNC_REPO + '-' + i;
    let r = null;
    try { r = await gh('GET', `/repos/${login}/${name}`); } catch (e) { if (e.status !== 404) throw e; }
    /* r.name!==name 说明命中的是改名后的 301 重定向，不是真身，跳过 */
    if (r && r.name === name && String(r.description || '').includes(SYNC_MARK)) return name;
  }
  return null;
}
async function ensureSyncRepo() {
  const login = await currentLogin();
  if (!login) throw new Error('无法确定 GitHub 登录名');
  if (syncRepoName && syncRepoOwner === login) return syncRepoName;
  syncRepoName = null;
  for (let i = 0; i < 10; i++) {
    const name = i === 0 ? SYNC_REPO : SYNC_REPO + '-' + i;
    let r = null;
    try { r = await gh('GET', `/repos/${login}/${name}`); } catch (e) { if (e.status !== 404) throw e; }
    if (!r) {
      const legacy = await findLegacySyncRepo(login);
      if (legacy) {
        /* 旧版同步仓直接改名收编，数据零搬迁 */
        await gh('PATCH', `/repos/${login}/${legacy}`, { body: { name, description: SYNC_DESC } });
      } else {
        await gh('POST', '/user/repos', { body: { name, private: true, auto_init: true, description: SYNC_DESC } });
      }
      syncRepoName = name; syncRepoOwner = login;
      return name;
    }
    if (String(r.description || '').includes(SYNC_MARK)) { syncRepoName = name; syncRepoOwner = login; return name; }
    /* 存在但不是我们的同步仓：撞名，顺延试下一个 */
  }
  throw new Error(SYNC_REPO + ' 系列名字全被占了，请手动腾出 ' + SYNC_REPO + ' 或 ' + SYNC_REPO + '-1');
}
async function remoteReadCircles() {
  const login = await currentLogin();
  const repo = await ensureSyncRepo();
  try {
    const d = await gh('GET', `/repos/${login}/${repo}/contents/circles.json`);
    const text = Buffer.from(String(d.content || '').replace(/\n/g, ''), 'base64').toString('utf8');
    const data = JSON.parse(text);
    return { data: data && Array.isArray(data.circles) ? { circles: data.circles } : { circles: [] }, sha: d.sha };
  } catch (e) {
    if (e.status === 404) return null;
    throw e;
  }
}
async function remoteWriteCircles(data, sha) {
  const login = await currentLogin();
  const repo = await ensureSyncRepo();
  const body = { message: 'chore: sync circles (repo-board)', content: Buffer.from(JSON.stringify({ circles: data.circles }, null, 2)).toString('base64') };
  if (sha) body.sha = sha;
  const d = await gh('PUT', `/repos/${login}/${repo}/contents/circles.json`, { body });
  return d && d.content && d.content.sha;
}
function cacheCircles(data, sha) {
  syncMem = { data, sha: sha || null, t: Date.now() };
  writeJson(CIRCLES_FILE, { circles: data.circles, migrated: true });
}
async function loadCirclesRemote() {
  await ensureSyncRepo();
  const r = await remoteReadCircles();
  const local = circles();
  if (!r) {
    const data = { circles: local.circles || [] };
    let sha = null;
    if (data.circles.length) sha = await remoteWriteCircles(data, null);
    cacheCircles(data, sha);
    return data;
  }
  if (!local.migrated && (local.circles || []).length) {
    /* 一次性迁移：把这台机器上云同步出现之前就有的本地圈子并进远端（同名圈子仓库取并集） */
    const names = new Set(r.data.circles.map(c => c.name));
    let dirty = false;
    for (const lc of local.circles) {
      const rc = r.data.circles.find(x => x.name === lc.name);
      if (!rc) { r.data.circles.push(lc); dirty = true; }
      else {
        const merged = [...new Set([...rc.repos, ...lc.repos])];
        if (merged.length !== rc.repos.length) { rc.repos = merged; dirty = true; }
      }
    }
    let sha = r.sha;
    if (dirty) sha = await remoteWriteCircles(r.data, r.sha);
    cacheCircles(r.data, sha);
    return r.data;
  }
  cacheCircles(r.data, r.sha);
  return r.data;
}
function refreshCirclesRemoteBg() {
  if (syncLoading) return syncLoading;
  syncLoading = (async () => {
    try { const d = await loadCirclesRemote(); setSync('ok'); return d; }
    catch (e) { setSync('offline', e.message); return null; }
    finally { syncLoading = null; }
  })();
  return syncLoading;
}
async function ensureCirclesLoaded(force = false) {
  if (force) {
    if (syncLoading) { try { await syncLoading; } catch {} }
    return (await refreshCirclesRemoteBg()) || circles();
  }
  if (syncMem) {
    if (Date.now() - syncMem.t >= 60000 && !syncLoading) void refreshCirclesRemoteBg();
    return syncMem.data;
  }
  const local = circles();
  if (local && Array.isArray(local.circles)) {
    syncMem = { data: local, sha: null, t: 0 };
    void refreshCirclesRemoteBg();
    return syncMem.data;
  }
  return (await refreshCirclesRemoteBg()) || local;
}
async function mutateCircles(fn) {
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const fresh = await remoteReadCircles();
      const data = fresh ? fresh.data : { circles: [] };
      const sha = fresh ? fresh.sha : null;
      fn(data);
      const newSha = await remoteWriteCircles(data, sha);
      cacheCircles(data, newSha);
      setSync('ok');
      return data;
    } catch (e) {
      if (attempt === 0 && (e.status === 409 || e.status === 422)) continue;
      throw e;
    }
  }
}
async function findCircleAsync(name) {
  const d = await ensureCirclesLoaded();
  return d.circles.find(c => c.name === name) || null;
}
async function saveCircleRemote(name, note) {
  return mutateCircles(data => {
    let e = data.circles.find(x => x.name === name);
    if (e) { if (note != null) e.note = String(note).slice(0, 120); }
    else data.circles.push({ name, note: String(note || '').slice(0, 120), repos: [], created_at: new Date().toISOString() });
  });
}
async function editCircleReposRemote(name, repos, op) {
  return mutateCircles(data => {
    const e = data.circles.find(x => x.name === name);
    if (!e) throw bad('圈子不存在：' + name, 404);
    const set = new Set(e.repos);
    for (const r of repos) { if (!REPO_RE.test(r)) continue; if (op === 'remove') set.delete(r); else set.add(r); }
    e.repos = [...set];
  });
}
async function deleteCircleRemote(name) {
  return mutateCircles(data => { data.circles = data.circles.filter(x => x.name !== name); });
}

/* ===== 技能包：skills.json 与 circles.json/graphs.json 同住同步仓，同套「远端为真相、本地为缓存」机制。
   结构 {skills:[{id,name,icon,desc,content,builtin}]}：聊天里用 / 唤起，模糊查询，选中后注入对话上下文。
   预置技能在远端为空时自动播种；用户可改可删可加，全设备漫游 ===== */
const SKILLS_FILE = path.join(CONF_DIR, 'skills.json');
let skillsMem = null;
let skillsLoading = null;
const SKILL_SEEDS = [
  { id: 'desc-doctor', name: '描述医生', icon: '🩺', builtin: true,
    desc: '体检仓库描述，把敷衍/缺失的描述重写成高质量版本',
    content: `你是仓库描述医生。用户会给你仓库名或现有描述（也可能让你直接分析当前看板里的仓库）。对每个仓库：
1. 先判断现有描述的问题：缺失/敷衍/看不懂在干嘛/没有价值主张
2. 按这个公式重写：「一句话价值主张（谁用来干什么）+ 核心能力 2-3 点 + 关键技术栈」
3. 中文为主，不超过 80 字，禁用「这是一个」「本项目」这类废话开头
4. 输出格式：仓库名 → 新描述，逐条列出，附一句改写理由
描述质量直接决定想法管线的分类准确性，你的产出会被认真使用。` },
  { id: 'clean-advisor', name: '清仓顾问', icon: '🧹', builtin: true,
    desc: '按体积/新鲜度/重复度/不可替代性给本地仓库去留建议',
    content: `你是本地仓库清仓顾问。用户会描述或粘贴本地仓库扫描结果。对每个仓库按四维评估：
1. 体积成本：占多少磁盘，值不值这个价
2. 新鲜度：最后提交距今多久，超 1 年未动且非自己的重点标记为「冷」
3. 重复度：同一仓库多处克隆的，只保留最新最干净的一份
4. 不可替代性：自己的原创仓（有未推送 commit 的）= 绝不可删；他人/fork 的 = 随时可再克隆，删除零成本
输出分三档：「放心删」（附预计释放空间）、「建议归档观察」、「打死别动」。直接给结论，不和稀泥。` },
  { id: 'idea-anatomy', name: '想法解剖', icon: '🔬', builtin: true,
    desc: '把一闪而过的想法拆成可验证的最小行动路径',
    content: `你是想法解剖师。用户丢来一个原始想法，你严格按五段式拆解：
1. 问题本质：这个想法真正解决的痛点是什么（一句话，不许复述原话）
2. 目标用户：谁会真的用/付钱，具体到人群画像
3. 现有方案：用户现在怎么解决这个问题的（包括「忍着」这个选项）
4. 最小验证：48 小时内能做的、成本最低的验证动作是什么
5. 风险清单：最可能让这件事黄掉的 2-3 个原因
要求：每段不超过 3 行；没有信息就标「未知」并指出该补什么调研；禁止空洞鼓励，结尾给「值得做/观望/劝退」的明确判断和一句理由。` },
];
function normSkills(g) {
  const out = { skills: [] };
  const arr = g && Array.isArray(g.skills) ? g.skills : [];
  for (const s of arr) {
    if (!s || typeof s !== 'object') continue;
    const name = String(s.name || '').trim();
    if (!name || name.length > 30) continue;
    out.skills.push({
      id: String(s.id || name).replace(/[^\w-]/g, '-').slice(0, 40),
      name,
      icon: String(s.icon || '🔧').slice(0, 4),
      desc: String(s.desc || '').slice(0, 120),
      content: String(s.content || '').slice(0, 8000),
      builtin: !!s.builtin,
      ...(s.src && typeof s.src === 'object' ? { src: { repo: String(s.src.repo || '').slice(0, 100), path: String(s.src.path || '').slice(0, 200) } } : {}),
    });
  }
  return out;
}
async function remoteReadSkills() {
  const login = await currentLogin();
  const repo = await ensureSyncRepo();
  try {
    const d = await gh('GET', `/repos/${login}/${repo}/contents/skills.json`);
    const text = Buffer.from(String(d.content || '').replace(/\n/g, ''), 'base64').toString('utf8');
    return { data: normSkills(JSON.parse(text)), sha: d.sha };
  } catch (e) {
    if (e.status === 404) return null;
    throw e;
  }
}
async function remoteWriteSkills(data, sha) {
  const login = await currentLogin();
  const repo = await ensureSyncRepo();
  const body = { message: 'chore: sync skills (repo-board)', content: Buffer.from(JSON.stringify(data, null, 2)).toString('base64') };
  if (sha) body.sha = sha;
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const d = await gh('PUT', `/repos/${login}/${repo}/contents/skills.json`, { body });
      return d && d.content && d.content.sha;
    } catch (e) {
      /* sha 冲突：重读最新 sha 再来 */
      if (e.status === 409 || e.status === 422) {
        const r = await remoteReadSkills();
        body.sha = r ? r.sha : undefined;
        continue;
      }
      throw e;
    }
  }
  throw new Error('skills 写入冲突重试耗尽');
}
async function ensureSkillsLoaded() {
  if (skillsMem && Date.now() - skillsMem.t < 60000) return skillsMem.data;
  if (skillsLoading) return skillsLoading;
  skillsLoading = (async () => {
    try {
      const r = await remoteReadSkills();
      if (r) {
        /* 远端有：若缺新预置技能则补齐 */
        const missing = SKILL_SEEDS.filter(sd => !r.data.skills.some(s => s.id === sd.id));
        if (missing.length) {
          r.data.skills.push(...missing.map(s => ({ ...s })));
          const sha = await remoteWriteSkills(r.data, r.sha);
          skillsMem = { data: r.data, sha, t: Date.now() };
        } else {
          skillsMem = { data: r.data, sha: r.sha, t: Date.now() };
        }
      } else {
        /* 远端空：播种预置技能 */
        const data = normSkills({ skills: SKILL_SEEDS });
        const sha = await remoteWriteSkills(data, null);
        skillsMem = { data, sha, t: Date.now() };
      }
      writeJson(SKILLS_FILE, skillsMem.data);
      return skillsMem.data;
    } catch (e) {
      /* 离线降级本地缓存 */
      const local = readJson(SKILLS_FILE, null);
      if (local) return normSkills(local);
      return normSkills({ skills: SKILL_SEEDS });
    } finally { skillsLoading = null; }
  })();
  return skillsLoading;
}
async function saveSkills(data) {
  const norm = normSkills(data);
  const sha = await remoteWriteSkills(norm, skillsMem ? skillsMem.sha : null);
  skillsMem = { data: norm, sha, t: Date.now() };
  writeJson(SKILLS_FILE, norm);
  return norm;
}

/* ===== 项目图库·多快照：graphs.json 与 circles.json 同住一个同步仓，同套「远端为真相、本地为缓存、sha 冲突重试」机制。
   结构 {current, snapshots:{name:{nodes,edges}}}：一个快照=一条副业赛道，通用仓库可出现在多个快照里。
   nodes 以仓库全名为键：{ "owner/repo": {x,y,note} }；edges: [{from,to,dir,label}]，dir 只有 fwd/both。
   旧版单图 graph.json 首次访问自动迁移为「默认」快照 ===== */
const GRAPH_FILE = path.join(CONF_DIR, 'graph.json');
const GRAPHS_FILE = path.join(CONF_DIR, 'graphs.json');
let graphMem = null;
let graphLoading = null;
function graphLocal() { const g = readJson(GRAPH_FILE, null); return normGraph(g || {}); }
function normSnapName(n) {
  const s = String(n || '').trim();
  if (!s || s.length > 40) throw bad('快照名不能为空，且不超过 40 个字符');
  if (/[\u0000-\u001f\/\\]/.test(s)) throw bad('快照名不能包含 / \\ 或控制字符');
  return s;
}
function normGraphs(g) {
  const out = { current: '默认', snapshots: {} };
  if (g && typeof g === 'object') {
    if (typeof g.current === 'string' && g.current.trim()) out.current = g.current.trim().slice(0, 40);
    const snaps = g.snapshots && typeof g.snapshots === 'object' ? g.snapshots : {};
    for (const k of Object.keys(snaps)) {
      try { out.snapshots[normSnapName(k)] = normGraph(snaps[k]); } catch (e) { /* 跳过坏快照 */ }
    }
  }
  if (!Object.keys(out.snapshots).length) out.snapshots['默认'] = { nodes: {}, edges: [] };
  if (!out.snapshots[out.current]) out.current = Object.keys(out.snapshots)[0];
  return out;
}
function graphsLocal() {
  const g = readJson(GRAPHS_FILE, null);
  if (g) return normGraphs(g);
  /* 本地旧版单图缓存迁移 */
  const old = readJson(GRAPH_FILE, null);
  if (old && (old.nodes || old.edges)) return normGraphs({ current: '默认', snapshots: { '默认': old } });
  return normGraphs({});
}
function graphNodeKeyOk(k) { return REPO_RE.test(k) || STEP_RE.test(k); }
function normStepStatus(s) { return ['todo', 'doing', 'done', 'blocked', 'skipped'].includes(s) ? s : 'todo'; }
/* 执行类别：human=必须你本人出面（硬性原材料/实名/拍板）；ai=技术+美术实现 AI 可独立推进；
   semi=运营/内容，你出创意与提示词、AI 出稿、你确认发布；research=市场/竞品/供需调研，没证据不许动手。
   优先级：节点自带 mode > 种子节点键对照表 > 按 owner 文本推断（老数据与模型生成的快照都能上色） */
const SEED_MODE = opflowModeMap();
const SEED_NEEDS = opflowNeedsMap();
const EXEC_MODES = ['human', 'ai', 'semi', 'research'];
function normExecMode(n, key) {
  if (n && EXEC_MODES.includes(n.mode)) return n.mode;
  if (SEED_MODE[key]) return SEED_MODE[key];
  const o = String((n && n.owner) || '');
  if (/调研|research/i.test(o)) return 'research';
  if (/ai/i.test(o) && /你/.test(o)) return 'semi';
  if (/ai/i.test(o)) return 'ai';
  if (/你|人工|本人/.test(o)) return 'human';
  return 'semi';
}
function normGraphMeta(m) {
  const out = {};
  if (!m || typeof m !== 'object') return out;
  if (m.type === 'process') out.type = 'process';
  if (m.title) out.title = String(m.title).slice(0, 80);
  if (m.product) out.product = String(m.product).slice(0, 80);
  if (/^\d{4}-\d{2}-\d{2}$/.test(String(m.start || ''))) out.start = String(m.start);
  if (Number.isFinite(Number(m.schema))) out.schema = Math.max(1, Math.min(99, Number(m.schema)));
  return out;
}
function planFields(n) {
  const fields = {};
  if (typeof n.planDate === 'string' && (n.planDate === '' || (/^\d{4}-\d{2}-\d{2}$/.test(n.planDate) &&
      Number.isFinite(Date.parse(n.planDate)) && new Date(n.planDate).toISOString().slice(0, 10) === n.planDate))) {
    fields.planDate = n.planDate;
  }
  if (Number.isInteger(n.minutes) && n.minutes >= 0 && n.minutes <= 1440) fields.minutes = n.minutes;
  if (['ai', 'finance', 'other'].includes(n.track)) fields.track = n.track;
  return fields;
}
function normGraph(g) {
  const out = { nodes: {}, edges: [], meta: normGraphMeta(g && g.meta) };
  const rawNodes = g && g.nodes && typeof g.nodes === 'object' ? g.nodes : {};
  for (const k of Object.keys(rawNodes)) {
    if (!graphNodeKeyOk(k)) continue;
    const n = rawNodes[k] || {};
    const x = Number(n.x), y = Number(n.y);
    const base = {
      x: Number.isFinite(x) ? Math.max(-20000, Math.min(20000, x)) : 0,
      y: Number.isFinite(y) ? Math.max(-20000, Math.min(20000, y)) : 0,
      note: String(n.note || '').slice(0, 500)
    };
    if (STEP_RE.test(k) || n.kind === 'step') {
      out.nodes[k] = Object.assign(base, {
        kind: 'step',
        ...planFields(n),
        title: String(n.title || k.replace(/^step:/, '')).slice(0, 80),
        phase: String(n.phase || '').slice(0, 60),
        time: String(n.time || '').slice(0, 80),
        status: normStepStatus(n.status),
        mode: normExecMode(n, k),
        needs: String(n.needs || SEED_NEEDS[k] || '').slice(0, 200),
        owner: String(n.owner || '').slice(0, 40),
        output: String(n.output || '').slice(0, 160),
        sop: String(n.sop || '').slice(0, 1600),
        lane: String(n.lane || '').slice(0, 60),
        order: Number.isFinite(Number(n.order)) ? Math.max(0, Math.min(9999, Number(n.order))) : 0
      });
    } else {
      out.nodes[k] = base;
    }
  }
  const rawEdges = Array.isArray(g && g.edges) ? g.edges : [];
  for (const e of rawEdges) {
    if (!e || !graphNodeKeyOk(e.from || '') || !graphNodeKeyOk(e.to || '')) continue;
    if (e.from === e.to) continue;
    out.edges.push({
      from: e.from, to: e.to,
      dir: e.dir === 'both' ? 'both' : 'fwd',
      label: String(e.label || '').slice(0, 120)
    });
  }
  /* 悬空引用清理：边两端必须在 nodes 里 */
  out.edges = out.edges.filter(e => out.nodes[e.from] && out.nodes[e.to]);
  return out;
}
async function remoteReadGraphs() {
  const login = await currentLogin();
  const repo = await ensureSyncRepo();
  try {
    const d = await gh('GET', `/repos/${login}/${repo}/contents/graphs.json`);
    const text = Buffer.from(String(d.content || '').replace(/\n/g, ''), 'base64').toString('utf8');
    return { data: normGraphs(JSON.parse(text)), sha: d.sha, fresh: true };
  } catch (e) {
    if (e.status === 404) return null;
    throw e;
  }
}
async function remoteWriteGraphs(data, sha) {
  const login = await currentLogin();
  const repo = await ensureSyncRepo();
  const body = { message: 'chore: sync graphs (repo-board)', content: Buffer.from(JSON.stringify(data, null, 2)).toString('base64') };
  if (sha) body.sha = sha;
  const d = await gh('PUT', `/repos/${login}/${repo}/contents/graphs.json`, { body });
  return d && d.content && d.content.sha;
}
/* 一次性迁移：远端有旧版 graph.json 且没有 graphs.json 时，收编为「默认」快照 */
async function remoteReadLegacyGraph() {
  const login = await currentLogin();
  const repo = await ensureSyncRepo();
  try {
    const d = await gh('GET', `/repos/${login}/${repo}/contents/graph.json`);
    const text = Buffer.from(String(d.content || '').replace(/\n/g, ''), 'base64').toString('utf8');
    return normGraph(JSON.parse(text));
  } catch (e) { return null; }
}
function cacheGraphs(data, sha) {
  graphMem = { data, sha: sha || null, t: Date.now() };
  writeJson(GRAPHS_FILE, data);
}
async function loadGraphsRemote() {
  const r = await remoteReadGraphs();
  if (graphMem && (graphPending.length || graphsDirty())) return graphMem.data;
  if (!r) {
    const legacy = await remoteReadLegacyGraph();
    const data = legacy && Object.keys(legacy.nodes).length
      ? normGraphs({ current: '默认', snapshots: { '默认': legacy } })
      : graphsLocal();
    const sha = await remoteWriteGraphs(data, null);
    if (graphMem && (graphPending.length || graphsDirty())) return graphMem.data;
    cacheGraphs(data, sha);
    return data;
  }
  cacheGraphs(r.data, r.sha);
  return r.data;
}
/* ===== 写回策略：本地立即生效 + 后台同步远端（write-behind）。
   直连 GitHub 一次来回 5-7s，同步等待会把每次切换/保存拖到 10s+；
   改为 mutation 先落到内存+本地缓存文件并立刻返回，后台队列串行推远端。
   冲突（409/422）时重读远端、把未同步的 mutation 依次重放（rebase）再写；
   未同步完时 graphs-dirty 标记存在，重启后优先把本地推上去，避免丢修改 ===== */
const GRAPHS_DIRTY_FILE = path.join(CONF_DIR, 'graphs-dirty.json');
const graphPending = [];
let graphSyncing = false;
let graphRevalidating = false;
function markGraphsDirty() { writeJson(GRAPHS_DIRTY_FILE, { dirty: true, t: Date.now() }); }
function clearGraphsDirty() { try { fs.unlinkSync(GRAPHS_DIRTY_FILE); } catch (e) { /* 不存在 */ } }
function graphsDirty() { try { return fs.existsSync(GRAPHS_DIRTY_FILE); } catch (e) { return false; } }

async function syncGraphsRemote() {
  if (graphSyncing) return;
  graphSyncing = true;
  try {
    while (graphPending.length && graphMem) {
      const count = graphPending.length;
      let done = false;
      for (let attempt = 0; attempt < 3 && !done; attempt++) {
        try {
          const newSha = await remoteWriteGraphs(graphMem.data, graphMem.sha);
          graphMem.sha = newSha;
          graphMem.t = Date.now();
          graphPending.splice(0, count);
          if (!graphPending.length) clearGraphsDirty();
          setSync('ok');
          done = true;
        } catch (e) {
          if ((e.status === 409 || e.status === 422) && attempt < 2) {
            /* 冲突：重读远端，重放未同步 mutation 再写 */
            try {
              const fresh = await remoteReadGraphs();
              if (fresh) {
                const data = fresh.data;
                for (const m of graphPending) { try { m(data); } catch (e2) { /* 单条重放失败跳过 */ } }
                graphMem.data = normGraphs(data);
                graphMem.sha = fresh.sha;
                writeJson(GRAPHS_FILE, graphMem.data);
              }
            } catch (e2) { /* 重读失败下一轮再试 */ }
            continue;
          }
          setSync('error');
          break; /* 网络类错误：mutation 留在队列，等下次触发或重试 */
        }
      }
      if (!done) break;
    }
  } finally { graphSyncing = false; }
}

/* 后台重验：远端有更新且本地无未同步修改时，采用远端；有脏数据则改为上行同步 */
async function revalidateGraphs() {
  if (graphRevalidating) return;
  graphRevalidating = true;
  try {
    if (graphPending.length || graphsDirty()) { syncGraphsRemote(); return; }
    const fresh = await remoteReadGraphs();
    if (fresh && graphMem && !graphPending.length && !graphsDirty()) {
      if (fresh.sha !== graphMem.sha) {
        graphMem.data = fresh.data;
        writeJson(GRAPHS_FILE, fresh.data);
      }
      graphMem.sha = fresh.sha;
    }
    if (graphMem) graphMem.t = Date.now();
    setSync('ok');
  } catch (e) { /* 离线：保留本地缓存 */ }
  finally { graphRevalidating = false; }
}

async function ensureGraphsLoaded() {
  if (!graphMem) {
    if (graphLoading) return graphLoading;
    /* 本地有缓存：立即返回本地，后台拉远端真相（前端靠 stale 标记自动补拉）；
       本地完全没有缓存（新设备）：首次必须等远端，这是一次性成本 */
    const hasLocal = fs.existsSync(GRAPHS_FILE) || fs.existsSync(GRAPH_FILE);
    if (hasLocal) {
      const local = graphsLocal();
      graphMem = { data: local, sha: null, t: 0 };
      if (graphsDirty()) syncGraphsRemote();
      else loadGraphsRemote().catch(() => {});
      return local;
    }
    graphLoading = (async () => {
      try {
        const local = graphsLocal();
        graphMem = { data: local, sha: null, t: 0 };
        if (graphsDirty()) { syncGraphsRemote(); return local; }
        try {
          const r = await loadGraphsRemote();
          return r;
        } catch (e) { return local; }
      } finally { graphLoading = null; }
    })();
    return graphLoading;
  }
  if (Date.now() - graphMem.t > 60000) revalidateGraphs(); /* 不等待，陈旧数据先给 */
  return graphMem.data;
}


/* ===== 想法→流程快照：管线出稿后后台自动生成图库快照，格式对齐甘特图数据结构 ===== */
async function spawnIdeaGraph(env, ideaText) {
  const t0 = Date.now();
  try {
    const { llmCall } = await labPipeline();
    const chat = llmCall(env);
    const sys = [
      '你是敏捷开发流程规划师。把一个产品想法拆解为可执行的流程快照，输出严格 JSON（不要 markdown 代码块、不要任何额外文字）。',
      '格式：{"title":"快照名(10字内)","lanes":[{"name":"泳道名","steps":[{"title":"节点名","time":"D0-D3","mode":"human|ai|semi|research","needs":"","sop":"执行要点一句话","output":"交付物"}]}],"links":[["上游节点title","下游节点title"]]}',
      '硬性规则：',
      '- mode 标注「谁才能推动这个节点」：human=必须用户本人出面（买设备、实名注册账号、买云服务器/域名/邮箱、拍板决策）；ai=技术与美术实现（写代码、搭架构、做界面、出图出视频）；semi=运营/内容（用户出创意与提示词，AI 出稿，用户确认发布）；research=市场/竞品/供需/痛点调研（先拿到真实证据才有资格动手）',
      '- human 节点必须填 needs：一句话列出用户要亲手准备什么原材料，比如「安卓机、iPhone、云服务器、业务邮箱」',
      '- time 必须用 D 轴记法：D0、D0 上午、D0-D3、D5 起持续、每周、每月、达标后',
      '- 单兵敏捷开发：总周期控制在 D0-D20 内，节点总数 8-14 个，砍一切非必要装饰',
      '- 泳道 2-4 条（按工作性质分，如 MVP冲刺/内容管线/分发阵地/变现）',
      '- 条件触发、滚动持续类节点用非 D 前缀时间（如 达标后、每周），它们不进排期轴',
      '- 每个节点的 sop 必须是傻瓜式操作手册，格式：【目标】一句话 【步骤】1.具体动作(含工具/平台/在哪里操作) 2.... 【验收】怎么算完成 【坑】已知坑。禁止空泛口号——要具体到照着做就能出结果',
    ].join('\n');
    const raw = await chat([
      { role: 'system', content: sys },
      { role: 'user', content: '想法：' + ideaText },
    ]);
    const m = String(raw).replace(/^\s*```(?:json)?\s*|\s*```\s*$/g, '').match(/\{[\s\S]*\}/);
    if (!m) throw new Error('模型输出无JSON');
    const plan = JSON.parse(m[0]);
    if (!plan.title || !Array.isArray(plan.lanes) || !plan.lanes.length) throw new Error('快照结构缺lanes');
    /* 中间格式→图库存储格式：key/坐标机械生成，不让模型操心 */
    const nodes = {}, edges = [];
    let yi = 0; const keyOf = {};
    for (const lane of plan.lanes.slice(0, 5)) {
      for (const st of (lane.steps || []).slice(0, 8)) {
        if (!st.title || !st.time) continue;
        const key = 'step:idea-' + (++yi);
        keyOf[st.title] = key;
        const mode = EXEC_MODES.includes(st.mode) ? st.mode : 'semi';
        nodes[key] = { x: 40, y: 60 + yi * 80, note: '', kind: 'step', title: String(st.title).slice(0, 40),
          phase: lane.name, lane: lane.name, time: String(st.time).slice(0, 20), status: 'todo',
          mode, needs: mode === 'human' ? String(st.needs || '').slice(0, 80) : '',
          owner: mode === 'ai' ? 'AI' : mode === 'human' ? '你' : mode === 'research' ? 'AI调研+你判断' : '你+AI',
          output: String(st.output || '').slice(0, 60), sop: String(st.sop || '').slice(0, 300) };
      }
    }
    if (Object.keys(nodes).length < 3) throw new Error('有效节点不足3个');
    for (const lk of (plan.links || [])) {
      const a = keyOf[lk[0]], b = keyOf[lk[1]];
      if (a && b && a !== b) edges.push({ from: a, to: b, dir: 'fwd', label: '' });
    }
    const today = new Date().toISOString().slice(0, 10);
    const name = '想法·' + String(plan.title).replace(/[\\/:*?"<>|]/g, '').slice(0, 20);
    const snap = { meta: { type: 'process', title: plan.title, product: name, schema: 2, start: today }, nodes, edges };
    await mutateGraphs(data => {
      /* 同名覆盖（想法迭代重跑时更新而非堆积） */
      data.snapshots[name] = snap;
    });
    fs.appendFileSync(path.join(__dirname, 'server.log'), '\n[ideagraph] ' + new Date().toISOString() + ' ok name=' + name + ' nodes=' + Object.keys(nodes).length + ' ' + (Date.now() - t0) + 'ms');
  } catch (e) {
    try { fs.appendFileSync(path.join(__dirname, 'server.log'), '\n[ideagraph] ' + new Date().toISOString() + ' fail: ' + e.message); } catch {}
  }
}

async function mutateGraphs(fn) {
  await ensureGraphsLoaded();
  if (!graphMem) graphMem = { data: graphsLocal(), sha: null, t: Date.now() };
  fn(graphMem.data);
  const clean = normGraphs(graphMem.data);
  graphMem.data = clean;
  writeJson(GRAPHS_FILE, clean);
  graphPending.push(fn);
  markGraphsDirty();
  syncGraphsRemote(); /* 后台推送，不阻塞返回 */
  return clean;
}
/* 当前快照读写（界面与工具共用） */
function curSnap(data) {
  if (!data.snapshots[data.current]) data.snapshots[data.current] = { nodes: {}, edges: [] };
  return data.snapshots[data.current];
}
function graphPayload(d) {
  const cur = curSnap(d);
  const stale = !graphMem || graphMem.t === 0 || graphRevalidating;
  return { nodes: cur.nodes, edges: cur.edges, meta: cur.meta || {}, current: d.current, snapshots: Object.keys(d.snapshots), sync: syncState, stale };
}
async function writeCurGraph(input) {
  const clean = normGraph(input);
  return mutateGraphs(data => { data.snapshots[data.current] = clean; });
}

/* ===== 多模型网关：默认不花钱，只有勾了「只用免费额度」的供应商才会被调用 ===== */
const QUOTA_RE = /余额|额度|欠费|insufficient|quota|billing|payment|credit/i;
function usageToday() {
  const day = new Date().toISOString().slice(0, 10);
  return readJson(USAGE_FILE, {})[day] || {};
}
function bumpUsage(id) {
  const day = new Date().toISOString().slice(0, 10);
  const u = readJson(USAGE_FILE, {});
  u[day] = u[day] || {};
  u[day][id] = (u[day][id] || 0) + 1;
  for (const k of Object.keys(u)) if (k !== day) delete u[k];
  writeJson(USAGE_FILE, u);
}
function disableProvider(id, reason) {
  const m = models();
  const e = m.providers.find(x => x.id === id);
  if (!e) return;
  e.enabled = false;
  e.autoOff = '额度/余额异常，已自动停用：' + String(reason).slice(0, 80);
  writeJson(MODELS_FILE, m);
}
function allowedModels(p) { return Array.isArray(p.freeModels) ? p.freeModels.filter(Boolean) : []; }
function pickModel(p, requested) {
  const allowed = allowedModels(p);
  if (!allowed.length) return null;
  if (requested && allowed.includes(requested)) return requested;
  if (allowed.includes(p.defaultModel)) return p.defaultModel;
  return allowed[0];
}
function noProviderReason() {
  const used = usageToday();
  const why = [];
  for (const p of models().providers) {
    if (!p.apiKey) why.push(p.name + '：没填 API Key');
    else if (p.enabled === false) why.push(p.name + '：已停用' + (p.autoOff ? '（' + p.autoOff + '）' : ''));
    else if (p.free !== true) why.push(p.name + '：未勾选「只用免费额度」');
    else if (!allowedModels(p).length) why.push(p.name + '：没填「允许调用的免费模型」');
    else if ((used[p.id] || 0) >= (p.dailyLimit ?? 100)) why.push(p.name + '：今日调用已达上限 ' + (p.dailyLimit ?? 100));
  }
  return why.join('；') || '请在右侧「模型」里配置';
}

function buildHttpMessages(messages, opts = {}) {
  if (!Array.isArray(opts.visionImages) || !opts.visionImages.length) return messages;
  const out = messages.map(m => ({ ...m }));
  let li = -1;
  out.forEach((m, i) => { if (m.role === 'user') li = i; });
  if (li >= 0) {
    const txt = typeof out[li].content === 'string' ? out[li].content : String(out[li].content || '');
    out[li] = { role: 'user', content: [{ type: 'text', text: txt }, ...opts.visionImages.map(v => ({ type: 'image_url', image_url: { url: v.dataUrl } }))] };
  }
  return out;
}

async function chatOnce(provider, model, messages, opts = {}) {
  if (opts.boundedQA) return require('./vt-qa-protocol').chat(provider,model,messages,opts);
  if (provider.cli) return cliChat(provider.cli, model, messages, opts);
  const res = await fetch(provider.baseUrl.replace(/\/+$/, '') + '/chat/completions', {
    method: 'POST', redirect:'error',
    signal: AbortSignal.timeout(opts.timeout || 180000),
    headers: { Authorization: 'Bearer ' + provider.apiKey, 'Content-Type': 'application/json' },
    body: JSON.stringify({ model, messages: buildHttpMessages(messages, opts), ...(opts.reasoningEffort ? {reasoning_effort:opts.reasoningEffort} : {}), ...(opts.noThinking ? {thinking:{type:'disabled'}} : {}), ...(opts.modelscope?{enable_thinking:false}:{}), max_tokens: opts.maxTokens || 2048, temperature: opts.temperature == null ? 0.3 : opts.temperature }),
  });
  const text = await res.text();
  let d = null;
  try { d = JSON.parse(text); } catch {}
  if (!res.ok) throw Object.assign(new Error(redact((d && d.error && (d.error.message || d.error)) || text.slice(0, 200) || ('HTTP ' + res.status))),{upstream:res.status,retryAfter:res.headers.get('retry-after')});
  opts.account?.(d);
  const msg = d && d.choices && d.choices[0] && d.choices[0].message;
  if (!msg) throw new Error('模型没有返回内容');
  const content = (msg.content || '').trim();
  if (!content) throw new Error(msg.reasoning_content ? '模型只输出了思考过程就被截断，请重试或换模型' : '模型返回内容为空');
  return content;
}
function pickProviders(preferredId) {
  const used = usageToday();
  const cli = cliProviders().filter(p => p.free&&p.freeModels.length&&(used[p.id] || 0) < (p.dailyLimit || 9999));
  const apis = models().providers.filter(p => p.apiKey && p.enabled !== false && p.free === true && (p.dailyLimit ?? 100) > 0 && (used[p.id] || 0) < (p.dailyLimit ?? 100));
  const all = [...cli, ...apis];
  const pref = all.find(p => p.id === preferredId);
  return pref ? [pref, ...all.filter(p => p !== pref)] : all;
}
async function chatWithFallback(messages, opts = {}) {
  const fullChain = pickProviders(opts.providerId);
  const chain = opts.strictProvider && opts.providerId ? fullChain.slice(0, 1) : fullChain;
  if (!chain.length) throw bad('没有可调用的模型 → ' + noProviderReason());
  if (opts.providerId && !chain.some(p => p.id === opts.providerId)) throw bad('指定的供应商不可调用 → ' + noProviderReason());
  const errors = [];
  for (const p of chain) {
    const model = pickModel(p, p.id === opts.providerId ? opts.model : undefined);
    if (!model) continue;
    bumpUsage(p.id);
    if (typeof opts.onEvent === 'function') opts.onEvent({ type: 'try', provider: p.name, model });
    try {
      const text = await chatOnce(p, model, messages, opts);
      if (typeof opts.onEvent === 'function') opts.onEvent({ type: 'ok', provider: p.name, model });
      return { text, provider: p.id, model };
    }
    catch (e) {
      if (typeof opts.onEvent === 'function') opts.onEvent({ type: 'fail', provider: p.name, model, error: e.message });
      errors.push(p.name + '：' + e.message);
      if (e.upstream===429&&readBinding()&&!opts.strictProvider&&!opts.visionImages?.length)
        return routeText(messages,{...opts,external429:true});
      if (QUOTA_RE.test(e.message)) disableProvider(p.id, e.message);
    }
  }
  throw new Error(errors.length ? '所有模型都失败了 → ' + errors.join(' | ') : '没有可调用的模型 → ' + noProviderReason());
}
function parseJsonLoose(s) {
  let t = String(s || '').trim().replace(/^```[a-z]*\s*/i, '').replace(/```\s*$/, '').trim();
  const i = t.indexOf('{'), j = t.lastIndexOf('}');
  if (i < 0 || j <= i) return null;
  try { return JSON.parse(t.slice(i, j + 1)); } catch { return null; }
}

/* ===== AI 对话：只能调用白名单操作，不给模型任意 shell ===== */
const TOOL_DOC = [
  'list_circles: 列出所有圈子及仓库数。无参数。',
  'list_repos: 列出仓库（含描述、标签、语言、最近 push），可用 query 按关键词过滤。args: {limit?:number, query?:string}',
  'repo_info: 读取某个仓库的详情，含描述、标签、语言、star 数和 README 全文。回答“这个项目是干嘛的”用它。args: {repo:"owner/name"}',
  'list_files: 列出仓库某个目录下的文件。args: {repo, path?}',
  'read_file: 读取仓库里某个文件的完整内容。args: {repo, path, ref?}',
  'create_circle: 新建圈子（仅本地标记）。args: {name, note?}',
  'delete_circle: 删除圈子（仅本地标记）。args: {name, confirm:true} —— 只有用户明确说"确认删除"才可执行',
  'add_to_circle: 把仓库加入圈子。args: {circle, repos:["owner/name",...]}',
  'remove_from_circle: 把仓库移出圈子。args: {circle, repos:[...]}',
  'clone_circle: 把整个圈子的仓库克隆到本地目录。args: {circle, dir?, update?}',
  'clone_repos: 克隆指定仓库。args: {repos:[...], dir?, update?}',
  'pull_circle: 把圈子里已克隆的仓库更新到最新。args: {circle, dir?}',
  'local_status: 查看圈子仓库在本地的工作区状态。args: {circle, dir?}',
  'read_graph: 读取当前快照的图库（节点+连线+任务备注）。无参数。',
  'graph_apply: 往当前快照批量放节点/连线（merge 增量，或 replace 整图重排）。args: {nodes:[{repo,note?}],edges:[{from,to,dir?,label?}],mode?}',
  'list_snapshots: 列出全部图库快照（一个快照=一条赛道）。无参数。',
  'switch_snapshot: 切换/新建当前快照。args: {name}',
  'dispatch_requirement: 把需求下发到某个仓库（开 GitHub issue，标题自动带 [赛道] 前缀，正文自动附专家指令）。args: {repo,requirement,track?,title?}',
].join('\n');

/* ===== 需求下发：在目标仓库开 issue，标题带赛道前缀——通用仓库跨赛道服务时靠前缀区分 ===== */
const EXPERT_SUFFIX = '你是这个领域的顶尖人物，用最顶尖的思维做事：先看同行和社区里最好的做法，再动手。';
async function dispatchRequirement(args) {
  const repo = String(args.repo || '');
  if (!REPO_RE.test(repo)) throw bad('仓库名非法');
  guardSyncRepo(repo);
  const req = String(args.requirement || args.body || '').trim();
  if (!req) throw bad('需求内容不能为空');
  if (req.length > 8000) throw bad('需求内容太长（8000 字以内）');
  let track = String(args.track || '').trim();
  if (!track) { const d = await ensureGraphsLoaded(); track = d.current; }
  track = track.slice(0, 40);
  const sum = String(args.title || '').trim() || req.split('\n')[0].slice(0, 50);
  const title = ('[' + track + '] ' + sum).slice(0, 120);
  const body = req + '\n\n---\n' + EXPERT_SUFFIX + '\n\n<sub>本需求由 repo-board 图库下发，归属赛道「' + track + '」。同名通用仓库可能服务多条赛道，动手前先确认这条 issue 的前缀。</sub>';
  const d = await gh('POST', `/repos/${repo}/issues`, { body: { title, body } });
  return { ok: true, issue: d.html_url, number: d.number, title, repo, track };
}
/* 图操作：merge 语义——节点 upsert（缺坐标自动级联摆位），边去重后追加 */
async function graphApply(args) {
  const inNodes = Array.isArray(args.nodes) ? args.nodes : [];
  const inEdges = Array.isArray(args.edges) ? args.edges : [];
  const mode = args.mode === 'replace' ? 'replace' : 'merge';
  const all = await listRepos();
  const known = new Set(all.map(r => r.full_name));
  const skipped = [];
  return mutateGraphs(data => {
    const cur = curSnap(data);
    if (mode === 'replace') { cur.nodes = {}; cur.edges = []; }
    let cx = 80, cy = 60;
    const keys = Object.keys(cur.nodes);
    if (keys.length) { cx = Math.max(...keys.map(k => cur.nodes[k].x)) + 240; cy = 60; }
    let placed = 0;
    for (const n of inNodes.slice(0, 60)) {
      const repo = String(n && n.repo || '');
      if (!REPO_RE.test(repo)) { skipped.push(repo || '(空)'); continue; }
      if (!known.has(repo)) { skipped.push(repo + '(仓库不存在)'); continue; }
      if (!cur.nodes[repo]) {
        cur.nodes[repo] = {
          x: Number.isFinite(Number(n.x)) ? Number(n.x) : cx + (placed % 4) * 240,
          y: Number.isFinite(Number(n.y)) ? Number(n.y) : cy + Math.floor(placed / 4) * 140,
          note: ''
        };
        placed++;
      }
      if (n.note != null) cur.nodes[repo].note = String(n.note).slice(0, 500);
    }
    let added = 0;
    for (const e of inEdges.slice(0, 120)) {
      if (!e || !cur.nodes[e.from] || !cur.nodes[e.to] || e.from === e.to) continue;
      const dup = cur.edges.some(x => (x.from === e.from && x.to === e.to) || (x.from === e.to && x.to === e.from));
      if (dup) continue;
      cur.edges.push({ from: e.from, to: e.to, dir: e.dir === 'both' ? 'both' : 'fwd', label: String(e.label || '').slice(0, 120) });
      added++;
    }
    data._report = { ok: true, snapshot: data.current, nodes: Object.keys(cur.nodes).length, edgesAdded: added, skipped };
  });
}

async function runTool(name, args = {}) {
  const s = settings();
  const list = names => (Array.isArray(names) ? names : []).filter(r => REPO_RE.test(r));
  const circleRepos = c => { if (!c) throw new Error('圈子不存在：' + args.circle); return c.repos; };
  const findCircle = async n => findCircleAsync(n);
  const summary = results => ({ ok: results.every(r => r.ok), total: results.length, failed: results.filter(r => !r.ok).length, results });
  switch (name) {
    case 'list_circles':
      return (await ensureCirclesLoaded()).circles.map(c => ({ name: c.name, note: c.note || '', repos: c.repos.length }));
    case 'list_repos': {
      const all = await listRepos();
      const q = String(args.query || '').trim().toLowerCase();
      const hit = q ? all.filter(r => r.full_name.toLowerCase().includes(q) || (r.description || '').toLowerCase().includes(q) || (r.topics || []).join(' ').toLowerCase().includes(q)) : all;
      return {
        total: hit.length,
        repos: hit.slice(0, Math.min(Number(args.limit) || 50, 200)).map(r => ({
          name: r.full_name, description: r.description || '', topics: r.topics || [], language: r.language || '',
          private: r.private, archived: r.archived, pushed_at: (r.pushed_at || '').slice(0, 10),
        })),
      };
    }
    case 'repo_info': return repoInfo(String(args.repo || ''));
    case 'list_files': return listRepoFiles(String(args.repo || ''), args.path);
    case 'read_file': return readRepoFile(String(args.repo || ''), args.path, args.ref);
    case 'create_circle': return saveCircleRemote(normCircle(args.name), args.note);
    case 'delete_circle': {
      if (args.confirm !== true) return { ok: false, msg: '需要用户明确确认后才能删除圈子' };
      await deleteCircleRemote(normCircle(args.name));
      return { ok: true, circles: (await ensureCirclesLoaded()).circles.map(x => x.name) };
    }
    case 'add_to_circle': return editCircleReposRemote(normCircle(args.circle), list(args.repos), 'add');
    case 'remove_from_circle': return editCircleReposRemote(normCircle(args.circle), list(args.repos), 'remove');
    case 'clone_circle':
    case 'pull_circle': {
      const repos = circleRepos(await findCircle(normCircle(args.circle)));
      if (!repos.length) return { ok: false, msg: '这个圈子还没有仓库' };
      const dir = resolveDir(args.dir, s.cloneDir);
      fs.mkdirSync(dir, { recursive: true });
      return Object.assign({ dir }, summary(await cloneAll(repos, dir, name === 'pull_circle' || !!args.update)));
    }
    case 'clone_repos': {
      const repos = list(args.repos);
      if (!repos.length) return { ok: false, msg: '没有合法的仓库名（需要 owner/name）' };
      const dir = resolveDir(args.dir, s.cloneDir);
      fs.mkdirSync(dir, { recursive: true });
      return Object.assign({ dir }, summary(await cloneAll(repos, dir, !!args.update)));
    }
    case 'local_status': {
      const repos = circleRepos(await findCircle(normCircle(args.circle)));
      const dir = resolveDir(args.dir, s.cloneDir);
      return { dir, repos: await localStatus(dir, repos) };
    }
    case 'read_graph': {
      const d = await ensureGraphsLoaded();
      const cur = curSnap(d);
      return {
        snapshot: d.current,
        snapshots: Object.keys(d.snapshots),
        meta: cur.meta || {},
        nodes: Object.entries(cur.nodes).map(([key, n]) => Object.assign({ key, repo: key, note: n.note || '' }, n)),
        edges: cur.edges.map(e => ({ from: e.from, to: e.to, dir: e.dir, label: e.label || '' })),
      };
    }
    case 'graph_apply': {
      const r = await graphApply(args);
      return r._report || { ok: true };
    }
    case 'list_snapshots': {
      const d = await ensureGraphsLoaded();
      return { current: d.current, snapshots: Object.keys(d.snapshots).map(n => ({ name: n, nodes: Object.keys(d.snapshots[n].nodes).length })) };
    }
    case 'switch_snapshot': {
      const nm = normSnapName(args.name);
      const d = await mutateGraphs(data => {
        if (!data.snapshots[nm]) data.snapshots[nm] = { nodes: {}, edges: [] };
        data.current = nm;
      });
      return { ok: true, current: d.current, created: true };
    }
    case 'dispatch_requirement': return dispatchRequirement(args);
    default: return { ok: false, msg: '不允许的操作：' + name };
  }
}

/* ===== 对话内可操作按钮：模型只能「提议」，执行走 /api/chat/action 白名单，删除永远要用户亲手点 ===== */
const ACTION_TYPES = { delete_repo: 1, archive_repo: 1 };
function cleanActions(arr) {
  if (!Array.isArray(arr)) return [];
  const out = [];
  for (const a of arr.slice(0, 4)) {
    if (!a || typeof a !== 'object' || !ACTION_TYPES[a.type]) continue;
    if (!REPO_RE.test(a.repo || '')) continue;
    out.push({ type: a.type, repo: a.repo, label: String(a.label || '').slice(0, 80) || (a.type === 'delete_repo' ? '永久删除 ' + a.repo : '归档 ' + a.repo) });
  }
  return out;
}
async function runAction(type, repo) {
  if (!REPO_RE.test(repo || '')) throw bad('仓库名非法');
  guardSyncRepo(repo);
  if (type === 'delete_repo') {
    try { await gh('DELETE', `/repos/${repo}`); }
    catch (e) {
      if (e.status === 404 || e.status === 403) throw bad('删除被拒：token 没有 delete_repo 权限（或仓库已不存在）。需要退出登录、勾选「删除仓库」权限后重新登录。', e.status);
      throw e;
    }
    dropRepoCache(repo);
    return { ok: true, msg: '已永久删除 ' + repo };
  }
  if (type === 'archive_repo') {
    await gh('PATCH', `/repos/${repo}`, { body: { archived: true } });
    patchRepoCache(repo, { archived: true });
    return { ok: true, msg: '已归档 ' + repo + '（随时可在 GitHub 恢复）' };
  }
  throw bad('不支持的操作：' + type);
}

async function agentChat(history, opts = {}) {
  const s = settings();
  const cs = (await ensureCirclesLoaded()).circles;
  const sys = [
    '你是 repo-board 的本机助手，帮用户管理 GitHub 仓库、「圈子」和「图库」。用户要的是简单快捷：少解释、多做事、说人话。',
    '图库的核心概念：节点=项目仓库，连线=项目间关系（依赖/数据流）。「快照」= 一条副业赛道（比如「体育产品」「超级简历」）：每条赛道一张图谱，通用仓库（如痛点寻找）可以同时出现在多条赛道里当共享基础设施。',
    '可用工具：', TOOL_DOC, '',
    '输出必须是单个 JSON 对象，不要 markdown、不要多余文字：',
    '{"reply":"给用户的中文回复"}',
    '或 {"reply":"...","tool":{"name":"工具名","args":{...}}}',
    '或 {"reply":"...","actions":[{"type":"delete_repo或archive_repo","repo":"owner/name","label":"按钮文字"}]}',
    '规则：',
    '- 一次只调一个工具；绝不编造仓库名和圈子名',
    '- 用户说话很随意，仓库名/圈子名经常说不全：要模糊匹配（忽略大小写、空格、横线下划线），最像的那个直接用；有多个候选实在无法判断时，列出候选让用户挑',
    '- 找某个主题/方向的项目（比如「创业自媒体相关的项目」）：先用 list_repos 拿全量列表（含描述和标签，limit 可以拉到 200），自己按语义判断哪些相关，不要只靠 query 关键词死板匹配；描述看不清的再用 repo_info 读 README',
    '- 查询、加圈子、移出圈子、克隆这类非破坏性操作：直接做，不要反问确认，做完一句话汇报结果',
    '- 删除仓库不可恢复，你没有直接删除的工具：先用 list_repos/repo_info 确认是哪个仓库，然后在 actions 里放 delete_repo 按钮（label 写「永久删除 xxx」），同时给一个 archive_repo 归档按钮作为更安全的替代，reply 里一句话说清后果',
    '- 用户让「生成/规划/整理图库」或描述一条赛道结构时：先 list_repos 了解有哪些仓库（含描述），按语义判断哪些属于这条赛道、谁是核心谁是通用基建、它们之间什么依赖关系，然后一次 graph_apply 放进去（节点写清 note 任务说明，edges 标清方向和 label）；用户没说清赛道名就用当前快照',
    '- 用户下发需求到某个项目时：用 dispatch_requirement 开 issue，track 默认当前快照名，不用手动加前缀（工具自动加）。通用仓库服务多条赛道，全靠标题前缀区分，所以绝不自己手写前缀',
    '- reply 简短说人话，别堆砌技术细节，别复述工具 JSON',
    '默认克隆目录是 ' + s.cloneDir + '。',
    '当前圈子：' + (cs.length ? cs.map(c => `${c.name}(${c.repos.length}个)`).join('、') : '（还没有圈子）'),
    '当前图库快照：' + (await ensureGraphsLoaded().catch(()=>({current:'未知'}))).current,
  ].join('\n');
  const sysExtra = history.filter(m => m.role === 'system').map(m => String(m.content || '').slice(0, 6000));
  const convo = history.filter(m => m.role !== 'system').slice(-12);
  const msgs = [{ role: 'system', content: sys }, ...sysExtra.map(c => ({ role: 'system', content: c }))].concat(
    convo.map(m => ({ role: m.role === 'assistant' ? 'assistant' : 'user', content: String(m.content || '').slice(0, 4000) }))
  );
  const steps = [];
  let used = { provider: null, model: null };
  for (let i = 0; i < 4; i++) {
    const r = await chatWithFallback(msgs, { ...opts, maxTokens: 3000, temperature: 0.2 });
    used = { provider: r.provider, model: r.model };
    const j = parseJsonLoose(r.text);
    if (!j) return { reply: r.text, steps, ...used };
    if (!j.tool || !j.tool.name) return { reply: String(j.reply || r.text), actions: cleanActions(j.actions), steps, ...used };
    let result;
    try { result = await runTool(j.tool.name, j.tool.args || {}); }
    catch (e) { result = { ok: false, msg: redact(e.message) }; }
    steps.push({ tool: j.tool.name, args: j.tool.args || {}, result });
    msgs.push({ role: 'assistant', content: r.text });
    msgs.push({ role: 'user', content: '工具 ' + j.tool.name + ' 的结果（JSON）：' + JSON.stringify(result).slice(0, 12000) + '\n请据此用 JSON 格式回复用户（{"reply":"..."}，需要按钮就带 actions），除非信息不足否则不要再调工具。' });
  }
  return { reply: '操作已执行，详情见步骤。', steps, ...used };
}

/* ===== AI 建项目：模型只产出文件内容，落盘 + git init，推送前必须人工确认 ===== */
const GEN_SYS = [
  '你是一个项目生成器。根据用户需求输出一个可直接运行的小型项目。',
  '只输出一个 JSON 对象，不要 markdown 代码块、不要任何解释：',
  '{"name":"kebab-case-项目名","description":"一句话说明","files":[{"path":"相对路径","content":"文件完整内容"}]}',
  '要求：files 是项目全部文件，必须包含 README.md 和 .gitignore；',
  '路径必须是相对路径，不能以 / 开头，不能包含 .. 或 .git；',
  '文件数不超过 ' + MAX_FILES + '，总大小不超过 2MB，纯文本、不含二进制；',
  '内容完整可运行，不要写"省略"或"..."之类的占位。',
].join('\n');

function safeRel(p) {
  const s = String(p || '').replace(/\\/g, '/');
  if (!s || s.startsWith('/') || s.includes('\0')) return null;
  const parts = s.split('/');
  if (parts.some(x => !x || x === '.' || x === '..')) return null;
  if (parts.some(x => x.toLowerCase() === '.git')) return null;
  return parts.join('/');
}

async function generateProject(prompt, name, opts = {}) {
  const emit = typeof opts.emit === 'function' ? opts.emit : () => {};
  const onEvent = ev => {
    if (ev.type === 'try') emit('call', 'run', '调用 ' + ev.provider + ' · ' + ev.model + ' 生成项目文件（最慢的一步，通常 20-90 秒）…');
    else if (ev.type === 'ok') emit('call', 'ok', ev.provider + ' · ' + ev.model + ' 返回成功');
    else if (ev.type === 'fail') emit('call', 'fail', ev.provider + ' 失败：' + String(ev.error || '').slice(0, 150));
  };
  const s = settings();
  const msgs = [{ role: 'system', content: GEN_SYS }, { role: 'user', content: prompt + (name ? '\n项目名必须是：' + name : '') }];
  let j = null, used = null;
  for (let attempt = 0; attempt < 2 && !j; attempt++) {
    const r = await chatWithFallback(msgs, { ...opts, maxTokens: 8000, temperature: 0.2, onEvent });
    used = { provider: r.provider, model: r.model };
    j = parseJsonLoose(r.text);
    if (!j) {
      emit('parse', 'fail', '第 ' + (attempt + 1) + ' 次输出不是合法 JSON' + (attempt === 0 ? '，自动让模型重出一次…' : ''));
      msgs.push({ role: 'assistant', content: r.text.slice(0, 2000) }, { role: 'user', content: '上面的输出不是合法 JSON。请重新输出一个完整的 JSON 对象，注意字符串里的换行和引号必须正确转义。' });
    }
  }
  if (!j || !Array.isArray(j.files) || !j.files.length) throw new Error('模型连续返回无法解析的内容，生成失败（建议换个模型再试）');
  const projName = String(name || j.name || '').trim();
  if (!NAME_RE.test(projName)) throw bad('项目名非法（只能用字母数字 . _ -）：' + projName);
  emit('parse', 'ok', '解析出 ' + j.files.length + ' 个文件 · 项目名 ' + projName);
  const base = resolveDir(s.projectsDir, s.projectsDir);
  fs.mkdirSync(base, { recursive: true });
  const dir = path.join(base, projName);
  try { fs.mkdirSync(dir); }
  catch (e) {
    if (e.code === 'EEXIST') throw bad('目录已存在：' + dir + '（换个项目名，或先删掉旧的本地项目）');
    throw e;
  }
  let total = 0;
  const written = [];
  try {
    if (j.files.length > MAX_FILES) emit('write', 'fail', '模型给了 ' + j.files.length + ' 个文件，超过 ' + MAX_FILES + ' 上限，多余文件被截断丢弃');
    for (const f of j.files.slice(0, MAX_FILES)) {
      const rel = safeRel(f && f.path);
      if (!rel) continue;
      const content = String(f.content == null ? '' : f.content);
      const size = Buffer.byteLength(content);
      total += size;
      if (total > MAX_PROJECT_BYTES) throw new Error('生成内容超过 2MB 上限');
      const fp = path.join(dir, rel);
      fs.mkdirSync(path.dirname(fp), { recursive: true });
      fs.writeFileSync(fp, content);
      written.push({ path: rel, size });
    }
    if (!written.length) throw new Error('模型返回的文件路径全部非法');
  } catch (e) {
    fs.rmSync(dir, { recursive: true, force: true });
    throw e;
  }
  emit('write', 'ok', '已写入 ' + written.length + ' 个文件（共 ' + Math.max(1, Math.round(total / 1024)) + ' KB）到 ' + dir);
  const gi = await runGit(['init', '-b', 'main'], { cwd: dir });
  emit('git', gi.ok ? 'ok' : 'fail', gi.ok ? 'git init 完成，项目已就绪' : 'git init 失败（文件已写入，可手动补）：' + gi.err.slice(0, 120));
  const entry = {
    name: projName, dir, description: String(j.description || '').slice(0, 200), files: written,
    provider: used.provider, model: used.model, prompt: String(prompt).slice(0, 500), created_at: new Date().toISOString(),
  };
  const st = staged();
  st.projects = st.projects.filter(p => p.name !== projName);
  st.projects.unshift(entry);
  writeJson(STAGED_FILE, st);
  return entry;
}

/* ===== 任务工厂：长操作统一任务化。每步记事件、前端轮询、失败原因不吞。UI 只汇报任务真实状态，不存在"假超时" ===== */
function makeJobs() {
  const store = new Map();
  return {
    start(work, firstMsg) {
      const id = Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
      const job = { id, events: [], finished: false, error: null, result: null, startedAt: Date.now() };
      store.set(id, job);
      const emit = (step, status, msg) => job.events.push({ step, status, msg: String(msg || '').slice(0, 300), at: Date.now() });
      if (firstMsg) emit('start', 'ok', firstMsg);
      Promise.resolve()
        .then(() => work(emit))
        .then(r => { job.result = r; })
        .catch(e => { job.error = redact(e.message); emit('error', 'fail', '失败：' + redact(e.message)); })
        .finally(() => { job.finished = true; setTimeout(() => store.delete(id), 10 * 60 * 1000); });
      return job;
    },
    get(id) { return store.get(id); },
    state(job) { return { finished: job.finished, error: job.error || '', events: job.events, result: job.result, elapsed: Date.now() - job.startedAt }; },
  };
}
const genJobs = makeJobs();
const pushJobs = makeJobs();
function startGenJob(prompt, name, opts) {
  return genJobs.start(async emit => {
    const entry = await generateProject(prompt, name, { ...opts, emit });
    return { name: entry.name, files: entry.files.length, model: entry.model, description: entry.description };
  }, '需求已接收' + (name ? ' · 指定项目名 ' + name : '，正在挑选模型…'));
}

async function pushProjectWork(name, o, emit) {
  const st = staged();
  const p = st.projects.find(x => x.name === name);
  if (!p) throw bad('没有这个待推送项目：' + name, 404);
  if (!fs.existsSync(p.dir)) throw bad('项目目录不存在：' + p.dir);
  const repoName = String(o.repoName || p.name).trim();
  if (!NAME_RE.test(repoName)) throw bad('仓库名非法：' + repoName);
  const owner = String(o.owner || '').trim();
  if (owner && !NAME_RE.test(owner)) throw bad('账号/组织名非法：' + owner);
  const login = await currentLogin();
  const ownerLogin = owner || login;
  if (!ownerLogin) throw bad('无法确定仓库归属账号；请填写账号/组织');
  const fullName = ownerLogin + '/' + repoName;
  const createPath = owner && owner !== login
    ? '/orgs/' + encodeURIComponent(owner) + '/repos'
    : '/user/repos';
  emit('repo', 'run', '在 GitHub 创建仓库 ' + fullName + '…');
  let repo;
  try {
    repo = await gh('POST', createPath, { body: { name: repoName, description: p.description || undefined, private: o.private !== false, auto_init: false } });
    emit('repo', 'ok', '仓库已创建：' + repo.full_name);
  } catch (e) {
    if (e.status !== 422) throw e;
    let existing = null;
    try { existing = await gh('GET', `/repos/${ownerLogin}/${repoName}`); } catch {}
    if (existing && existing.size === 0) {
      repo = existing;
      emit('repo', 'ok', '同名仓库已存在但为空（上次推送中断的残留），直接复用');
    } else {
      throw bad('GitHub 上已有同名仓库「' + fullName + '」且里面有内容。换个仓库名，或先去 GitHub 处理它');
    }
  }
  emit('commit', 'run', '本地 git add / commit…');
  const msg = String(o.commitMessage || 'chore: initial commit (repo-board AI)').slice(0, 200);
  const add = await runGit(['add', '-A'], { cwd: p.dir });
  if (!add.ok) throw new Error('git add 失败：' + add.err);
  const commit = await runGit(['-c', 'user.name=' + (login || 'repo-board'), '-c', 'user.email=' + (login || 'repo-board') + '@users.noreply.github.com', 'commit', '-m', msg], { cwd: p.dir });
  if (!commit.ok && !/nothing to commit/i.test(commit.err)) throw new Error('git commit 失败：' + commit.err);
  const remote = await runGit(['remote', 'add', 'origin', repo.clone_url], { cwd: p.dir });
  if (!remote.ok) await runGit(['remote', 'set-url', 'origin', repo.clone_url], { cwd: p.dir });
  emit('commit', 'ok', 'commit 完成');
  emit('push', 'run', '推送到 github.com（这步取决于到 GitHub 的网络，可能 10-60 秒）…');
  const push = await runGit([...CRED, 'push', '-u', 'origin', 'main'], { cwd: p.dir });
  if (!push.ok) throw new Error('仓库 ' + repo.full_name + ' 已建好，但 push 失败（通常是到 github.com 的网络问题，可重试）：' + push.err.slice(0, 300));
  emit('push', 'ok', '推送完成');
  repoCacheData = null;
  st.projects = st.projects.filter(x => x.name !== name);
  writeJson(STAGED_FILE, st);
  return { ok: true, repo: repo.full_name, url: repo.html_url };
}

/* ===== 本地仓库扫描：后台无感遍历常见目录找出所有 .git 仓库，按 remote 对照 GitHub 账号分类。
   剪枝 node_modules/隐藏目录/系统目录，扫到仓库即停不深入；扫盘结果落盘缓存，重开秒出 ===== */
const SCAN_FILE = path.join(CONF_DIR, 'local-scan.json');
const SCAN_PRUNE = new Set(['node_modules', 'Library', 'Applications', 'Pictures', 'Music', 'Movies', '.Trash', '.cache', '.npm', '.cargo', '.rustup', 'venv', '.venv', 'dist', 'build']);
const SCAN_MAX_DEPTH = 7;
let scanMem = readJson(SCAN_FILE, null);
let scanInflight = null;

function scanRoots() {
  const home = os.homedir();
  const s = settings();
  const candidates = ['Desktop', 'Documents', 'Downloads', 'Developer', 'github', 'code', 'projects', 'repos', 'dev', 'work', 'src', 'Sites', 'repo-board-projects']
    .map(d => path.join(home, d));
  for (const d of [s.cloneDir, s.projectsDir]) if (d) candidates.push(resolveDir(d, d));
  const seen = new Set(); const out = [];
  for (const c of candidates) {
    try {
      const real = fs.realpathSync(c);
      if (!seen.has(real) && fs.statSync(real).isDirectory()) { seen.add(real); out.push(real); }
    } catch {}
  }
  /* 根互为包含关系时只留最外层，避免重复扫 */
  return out.filter(r => !out.some(o => o !== r && r.startsWith(o + path.sep)));
}

async function walkForRepos(root, depth, acc, budget) {
  if (depth > SCAN_MAX_DEPTH || acc.count > budget) return;
  let entries;
  try { entries = await fs.promises.readdir(root, { withFileTypes: true }); } catch { return; }
  if (entries.some(e => e.name === '.git')) {
    acc.repos.push(root);
    return; /* 仓库内部不再深入（嵌套仓库极少见，省下大量 IO） */
  }
  const subs = [];
  for (const e of entries) {
    if (!e.isDirectory()) continue;
    if (e.name.startsWith('.') || SCAN_PRUNE.has(e.name)) continue;
    subs.push(e.name);
    acc.count++;
  }
  /* 分批并发，避免文件描述符风暴 */
  for (let i = 0; i < subs.length; i += 8) {
    await Promise.all(subs.slice(i, i + 8).map(n => walkForRepos(path.join(root, n), depth + 1, acc, budget)));
  }
}

function parseGitRemote(repoPath) {
  try {
    const cfg = fs.readFileSync(path.join(repoPath, '.git', 'config'), 'utf8');
    const m = cfg.match(/\[remote "origin"\][^\[]*?url\s*=\s*(\S+)/) || cfg.match(/\[remote "[^"]+"\][^\[]*?url\s*=\s*(\S+)/);
    if (!m) return null;
    const u = m[1].trim();
    const gh = u.match(/github\.com[:/]([^/:\s]+)\/([^/\s]+?)(?:\.git)?$/);
    if (gh) return gh[1] + '/' + gh[2];
    return null;
  } catch { return null; }
}

async function runCmd(cmd, args, timeoutMs) {
  return new Promise(resolve => {
    const { execFile } = require('child_process');
    execFile(cmd, args, { timeout: timeoutMs || 10000, maxBuffer: 1024 * 1024 }, (err, stdout, stderr) => {
      const out = String(stdout || '') + String(stderr || '');
      resolve(err && !out.trim() ? null : out);
    });
  });
}

async function enrichRepo(p) {
  const rec = { path: p, name: path.basename(p), remote: parseGitRemote(p), sizeKB: 0, lastCommit: 0, dirty: 0, cls: 'local' };
  const [log, st, du] = await Promise.all([
    runCmd('git', ['-C', p, 'log', '-1', '--format=%ct']),
    runCmd('git', ['-C', p, 'status', '--porcelain']),
    runCmd('du', ['-sk', p], 20000),
  ]);
  if (log && log.trim()) rec.lastCommit = parseInt(log.trim(), 10) || 0;
  if (st != null) rec.dirty = st.trim() ? st.trim().split('\n').length : 0;
  if (du) { const m = du.trim().match(/^(\d+)/); if (m) rec.sizeKB = parseInt(m[1], 10); }
  return rec;
}

function classifyLocal(rec, ghRepos, login) {
  if (!rec.remote) return 'local';
  const owner = rec.remote.split('/')[0].toLowerCase();
  const myOwners = new Set([String(login || '').toLowerCase()]);
  for (const r of ghRepos || []) if (r.owner) myOwners.add(String(r.owner).toLowerCase());
  if (!myOwners.has(owner)) return 'others';
  const hit = (ghRepos || []).find(r => String(r.full_name).toLowerCase() === rec.remote.toLowerCase());
  if (hit && hit.fork) return 'fork';
  return 'mine';
}

async function runLocalScan() {
  const acc = { repos: [], count: 0 };
  const roots = scanRoots();
  await Promise.all(roots.map(r => walkForRepos(r, 0, acc, 200000)));
  /* 并发 enrich，8 路 */
  const out = [];
  const paths = [...new Set(acc.repos)];
  for (let i = 0; i < paths.length; i += 8) {
    out.push(...await Promise.all(paths.slice(i, i + 8).map(enrichRepo)));
  }
  let ghRepos = [], login = '';
  try { const d = await listRepos(); ghRepos = d.repos || d || []; const a = auth(); login = a ? a.login : ''; } catch {}
  for (const rec of out) rec.cls = classifyLocal(rec, ghRepos, login);
  out.sort((a, b) => (b.lastCommit || 0) - (a.lastCommit || 0));
  scanMem = { at: Date.now(), repos: out };
  writeJson(SCAN_FILE, scanMem);
  return scanMem;
}

function ensureLocalScan(force) {
  if (scanInflight) return scanInflight;
  if (!force && scanMem) return Promise.resolve(scanMem);
  scanInflight = (async () => {
    try { return await runLocalScan(); }
    finally { scanInflight = null; }
  })();
  return scanInflight;
}

/* 移到废纸篓：重重校验，绝不让路径逃出 home */
async function trashRepo(repoPath) {
  const home = os.homedir();
  if (!repoPath || typeof repoPath !== 'string') throw bad('路径为空');
  let real;
  try { real = fs.realpathSync(repoPath); } catch { throw bad('路径不存在：' + repoPath); }
  if (real !== home && !real.startsWith(home + path.sep)) throw bad('只允许清理 home 目录下的仓库');
  if (real === home || real.split(path.sep).length < home.split(path.sep).length + 2) throw bad('路径层级太浅，拒绝操作');
  for (const root of scanRoots()) if (real === root) throw bad('不允许整个端掉扫描根目录，请挑选里面的具体仓库');
  if (!fs.existsSync(path.join(real, '.git'))) throw bad('该目录不是 git 仓库');
  const trash = path.join(home, '.Trash');
  let target = path.join(trash, path.basename(real) + '-' + Date.now());
  await fs.promises.rename(real, target);
  return target;
}


/* ===== 本地项目发布：任选 home 下项目目录，必要时 git init，统一 main，缺远程仓则建仓后推送。
   安全边界：只允许 home 内目录；不 force push；检测到疑似密钥/超大文件默认中止；origin 指向冲突必须显式允许改写。 */
const localPublishJobs = makeJobs();

function resolveUserProjectPath(input) {
  let d = String(input || '').trim();
  if (!d) throw bad('请先选择本地项目目录');
  if (d === '~') d = os.homedir();
  else if (d.startsWith('~/')) d = path.join(os.homedir(), d.slice(2));
  if (d.includes('\0') || !path.isAbsolute(d)) throw bad('目录必须是绝对路径或以 ~/ 开头');
  const resolved = path.resolve(d);
  let real;
  try { real = fs.realpathSync(resolved); } catch { throw bad('目录不存在：' + resolved); }
  const home = os.homedir();
  if (real !== home && !real.startsWith(home + path.sep)) throw bad('只允许操作 home 目录下的项目');
  if (real === home || real === path.parse(real).root) throw bad('不能把 home/根目录当项目推送');
  for (const broad of ['Desktop', 'Documents', 'Downloads'].map(x => path.join(home, x))) {
    if (real === broad) throw bad('不能把整个桌面/文稿/下载目录当项目推送，请选择里面的具体项目文件夹');
  }
  if (!fs.statSync(real).isDirectory()) throw bad('不是目录：' + real);
  return real;
}
function validRepoName(n) { return NAME_RE.test(n) && !n.startsWith('.') && !n.startsWith('-'); }
function strictRepoName(n, label = '仓库名') {
  const s = String(n || '').trim();
  if (!validRepoName(s)) throw bad(label + '非法（只能用字母数字 . _ -，不能以 . 或 - 开头）');
  return s;
}
function suggestRepoName(base) {
  let s = String(base || '').trim().replace(/\s+/g, '-').replace(/[^A-Za-z0-9._-]/g, '').replace(/-+/g, '-').replace(/^[._-]+/, '').replace(/[._-]+$/, '').slice(0, 100);
  return validRepoName(s) ? s : '';
}
function validOwnerName(n) { return NAME_RE.test(n) && !n.startsWith('.') && !n.startsWith('-'); }
function parseGhRemoteUrl(u0) {
  const u = String(u0 || '').trim().replace(/\/+$/, '');
  const m = u.match(/github\.com[:/]([^/:\s]+)\/([^/\s]+)$/i);
  if (!m) return null;
  const name = m[2].replace(/\.git$/i, '');
  return { owner: m[1], name, full: m[1] + '/' + name };
}
function isRiskyPath(rel) {
  const base = String(rel || '').split('/').pop().toLowerCase();
  if (/^\.env(\..+)?$/.test(base) && !/^\.env\.(example|sample|template)(\.|$)/.test(base)) return true;
  if (/^(id_rsa|id_ed25519|id_ecdsa)(\.|$)/.test(base)) return true;
  if (/\.(pem|key|p12|pfx)$/.test(base)) return true;
  return ['.netrc', '.npmrc', '.pypirc', 'credentials', 'credentials.json', 'secrets', 'secrets.json'].includes(base);
}
function scanRiskyFiles(root) {
  const out = [];
  const prune = new Set(['node_modules', '.git', 'dist', 'build', '.next', 'venv', '.venv', 'coverage']);
  const stack = [{ dir: root, depth: 0 }];
  let visited = 0;
  while (stack.length && out.length < 20 && visited < 4000) {
    const cur = stack.pop();
    let entries;
    try { entries = fs.readdirSync(cur.dir, { withFileTypes: true }); } catch { continue; }
    visited += entries.length;
    for (const e of entries) {
      const fp = path.join(cur.dir, e.name);
      const rel = path.relative(root, fp).split(path.sep).join('/');
      if (e.isDirectory()) {
        if (cur.depth < 5 && !prune.has(e.name)) stack.push({ dir: fp, depth: cur.depth + 1 });
      } else if (e.isFile() && isRiskyPath(rel)) {
        out.push(rel);
        if (out.length >= 20) break;
      }
    }
  }
  return out;
}
function parseNameList(v, label, max = 12) {
  const raw = Array.isArray(v) ? v : String(v || '').split(/[,\n]/);
  const out = [];
  const seen = new Set();
  for (const x of raw) {
    const n = String(x || '').trim();
    if (!n || seen.has(n)) continue;
    seen.add(n);
    out.push(n);
  }
  if (out.length > max) throw bad(label + '最多一次创建 ' + max + ' 个');
  return out;
}
async function validateRefNames(kind, names) {
  for (const name of names) {
    if (name.length > 120 || /\s/.test(name)) throw bad((kind === 'branch' ? '分支名' : 'tag 名') + '非法：' + name);
    const args = kind === 'branch' ? ['check-ref-format', '--branch', name] : ['check-ref-format', 'refs/tags/' + name];
    const r = await runGit(args);
    if (!r.ok) throw bad((kind === 'branch' ? '分支名' : 'tag 名') + '非法：' + name);
  }
}
async function inspectLocalProject(input) {
  const dir = resolveUserProjectPath(input);
  const entries = fs.readdirSync(dir).filter(n => n !== '.git' && n !== '.DS_Store');
  const top = await runGit(['rev-parse', '--show-toplevel'], { cwd: dir });
  let isGit = false;
  if (top.ok && top.out) {
    try { isGit = fs.realpathSync(top.out) === dir; } catch { isGit = path.resolve(top.out) === dir; }
  }
  const [head, branch, st, remote] = isGit ? await Promise.all([
    runGit(['rev-parse', '--verify', 'HEAD'], { cwd: dir }),
    runGit(['symbolic-ref', '--short', 'HEAD'], { cwd: dir }),
    runGit(['status', '--porcelain'], { cwd: dir }),
    runGit(['remote', 'get-url', 'origin'], { cwd: dir }),
  ]) : [{ ok: false, out: '' }, { ok: false, out: '' }, { ok: true, out: '' }, { ok: false, out: '' }];
  let login = '';
  try { login = await currentLogin(); } catch {}
  const remoteRepo = remote.ok ? parseGhRemoteUrl(remote.out) : null;
  return {
    path: dir,
    name: path.basename(dir),
    isGit,
    branch: branch.ok ? branch.out : '',
    hasCommits: !!(head && head.ok),
    dirty: st && st.ok ? st.out.split('\n').filter(Boolean).length : 0,
    remote: remote.ok ? remote.out : '',
    remoteRepo,
    suggestedName: (remoteRepo && remoteRepo.name) || suggestRepoName(path.basename(dir)),
    suggestedOwner: (remoteRepo && remoteRepo.owner) || login,
    login,
    empty: entries.length === 0,
    fileCount: entries.length,
    hasGitignore: fs.existsSync(path.join(dir, '.gitignore')),
    risky: scanRiskyFiles(dir),
  };
}
async function ensureBaseGitignore(dir, emit) {
  const fp = path.join(dir, '.gitignore');
  if (fs.existsSync(fp)) return false;
  fs.writeFileSync(fp, ['node_modules/', 'dist/', 'build/', '.DS_Store', '.env', '.env.*', '!.env.example', ''].join('\n'));
  emit('git', 'ok', '已补基础 .gitignore（默认忽略依赖目录、构建产物和 .env）');
  return true;
}
async function normalizeMainBranch(dir, emit) {
  const head = await runGit(['rev-parse', '--verify', 'HEAD'], { cwd: dir });
  if (!head.ok) {
    const r = await runGit(['symbolic-ref', 'HEAD', 'refs/heads/main'], { cwd: dir });
    if (!r.ok) throw new Error('设置默认分支 main 失败：' + r.err);
    return;
  }
  const br = await runGit(['symbolic-ref', '--short', 'HEAD'], { cwd: dir });
  if (!br.ok || !br.out) throw bad('当前处于 detached HEAD；请先手动切到一个本地分支，再发布');
  if (br.out === 'main') return;
  const mainRef = await runGit(['show-ref', '--verify', 'refs/heads/main'], { cwd: dir });
  if (mainRef.ok) throw bad('当前分支是「' + br.out + '」，但仓库里已有 main 分支；为避免覆盖历史，请手动整理分支后再发布');
  const mv = await runGit(['branch', '-M', 'main'], { cwd: dir });
  if (!mv.ok) throw new Error('把当前分支规范为 main 失败：' + mv.err);
  emit('git', 'ok', '已把当前分支「' + br.out + '」规范为 main');
}
async function checkTrackedSafety(dir, allowRisky) {
  const ls = await runGit(['ls-files'], { cwd: dir });
  const files = ls.ok ? ls.out.split('\n').filter(Boolean) : [];
  /* 历史也扫一遍文件名：当前工作区删掉 .env 不代表旧提交里没有。限最近 300 个提交做实用主义折中 */
  const hist = await runGit(['log', '--all', '--name-only', '--format=', '--max-count=300'], { cwd: dir, timeout: 20000 });
  const histFiles = hist.ok ? hist.out.split('\n').map(x => x.trim()).filter(Boolean) : [];
  const risky = [...new Set([...files, ...histFiles].filter(isRiskyPath))];
  if (risky.length && !allowRisky) {
    throw bad('检测到可能含密钥的文件会被推送：' + risky.slice(0, 6).join('、') + '。若确认没有敏感内容，请勾选「我已检查」后重试；若密钥曾进入历史，请先清理 git 历史');
  }
  const large = [];
  for (const f of files) {
    try {
      const st = fs.statSync(path.join(dir, f));
      if (st.size > 99 * 1024 * 1024) large.push(f + '（' + Math.round(st.size / 1024 / 1024) + 'MB）');
    } catch {}
    if (large.length >= 5) break;
  }
  if (large.length) throw bad('存在超过 GitHub 100MB 限制的大文件：' + large.join('、'));
  return { files: files.length, risky, large };
}
async function ensureGithubRepo(owner, repoName, input, login, emit) {
  const fullName = owner + '/' + repoName;
  try {
    const repo = await gh('GET', `/repos/${owner}/${repoName}`);
    emit('repo', 'ok', 'GitHub 仓库已存在，直接复用：' + fullName);
    return { repo, created: false };
  } catch (e) {
    if (e.status !== 404) throw e;
  }
  emit('repo', 'run', 'GitHub 上没有 ' + fullName + '，正在创建…');
  const createPath = owner.toLowerCase() !== String(login || '').toLowerCase()
    ? '/orgs/' + encodeURIComponent(owner) + '/repos'
    : '/user/repos';
  const repo = await gh('POST', createPath, {
    body: {
      name: repoName,
      description: String(input.description || '').slice(0, 350) || undefined,
      private: input.private !== false,
      auto_init: false,
    },
  });
  emit('repo', 'ok', '仓库已创建：' + repo.full_name);
  return { repo, created: true };
}
async function pushExtraBranches(dir, branches, emit) {
  const results = [];
  for (const name of branches) {
    const item = { name, ok: false, msg: '' };
    const exists = await runGit(['show-ref', '--verify', 'refs/heads/' + name], { cwd: dir });
    if (!exists.ok) {
      const cr = await runGit(['branch', name, 'main'], { cwd: dir });
      if (!cr.ok) {
        item.msg = '创建本地分支失败：' + cr.err.slice(0, 120);
        results.push(item);
        continue;
      }
    }
    const ps = await runGit([...CRED, 'push', '-u', 'origin', name], { cwd: dir, timeout: 240000 });
    item.ok = ps.ok;
    item.msg = ps.ok ? '已推送' : (ps.err || ps.out || 'push 失败').slice(0, 160);
    results.push(item);
  }
  return results;
}
async function pushExtraTags(dir, tags, login) {
  const results = [];
  for (const name of tags) {
    const item = { name, ok: false, msg: '' };
    const exists = await runGit(['rev-parse', '--verify', 'refs/tags/' + name], { cwd: dir });
    if (!exists.ok) {
      const cr = await runGit(['-c', 'user.name=' + login, '-c', 'user.email=' + login + '@users.noreply.github.com', 'tag', '-a', name, '-m', 'repo-board publish', 'main'], { cwd: dir });
      if (!cr.ok) {
        item.msg = '创建本地 tag 失败：' + cr.err.slice(0, 120);
        results.push(item);
        continue;
      }
    }
    const ps = await runGit([...CRED, 'push', 'origin', 'refs/tags/' + name], { cwd: dir, timeout: 240000 });
    item.ok = ps.ok;
    item.msg = ps.ok ? '已推送' : (ps.err || ps.out || 'push 失败').slice(0, 160);
    results.push(item);
  }
  return results;
}
async function publishLocalProjectWork(input, emit) {
  const dir = resolveUserProjectPath(input.path);
  emit('check', 'run', '检查本地目录与 Git 状态…');
  const insp = await inspectLocalProject(dir);
  if (insp.empty) throw bad('目录里没有可发布的文件：' + dir);
  emit('check', 'ok', '目录检查通过：' + insp.name + (insp.isGit ? '（已有 Git 仓库）' : '（尚未初始化 Git）'));

  const branches = parseNameList(input.branches, '分支').filter(x => x !== 'main');
  const tags = parseNameList(input.tags, 'tag');
  await validateRefNames('branch', branches);
  await validateRefNames('tag', tags);

  const login = await currentLogin();
  if (!login) throw bad('无法确定 GitHub 登录名，请重新登录');
  const ownerInput = String(input.owner || '').trim();
  if (ownerInput && !validOwnerName(ownerInput)) throw bad('账号/组织名非法：' + ownerInput);

  /* 目标与 origin 冲突在动手前预检：校验失败不得留下改名后的分支、额外 commit 或空远程仓 */
  const remoteCur = await runGit(['remote', 'get-url', 'origin'], { cwd: dir });
  const existing = remoteCur.ok ? parseGhRemoteUrl(remoteCur.out) : null;
  const explicitRepo = String(input.repoName || '').trim();
  let repoName = '';
  if (explicitRepo) repoName = strictRepoName(explicitRepo);
  else if (existing) repoName = strictRepoName(existing.name);
  else {
    repoName = suggestRepoName(path.basename(dir));
    if (!repoName) throw bad('目录名无法自动转成合法仓库名，请手动填写英文仓库名');
  }
  const owner = ownerInput || (!explicitRepo && existing ? existing.owner : login);
  const fullName = owner + '/' + repoName;
  if (remoteCur.ok) {
    const cur = parseGhRemoteUrl(remoteCur.out);
    if (!(cur && cur.full.toLowerCase() === fullName.toLowerCase()) && !input.allowRemoteRewrite) {
      throw bad('本地 origin 已指向「' + remoteCur.out + '」，与目标仓库 ' + fullName + ' 不同；为避免误推，请确认后勾选「允许改写 origin」再试');
    }
  }

  if (!insp.isGit) {
    emit('git', 'run', '初始化 Git 仓库（默认分支 main）…');
    const gi = await runGit(['init', '-b', 'main'], { cwd: dir });
    if (!gi.ok) throw new Error('git init 失败：' + gi.err);
    emit('git', 'ok', 'git init 完成');
  } else {
    emit('git', 'ok', '已有 Git 仓库，沿用现有历史');
  }
  if (input.ensureGitignore !== false) await ensureBaseGitignore(dir, emit);
  await normalizeMainBranch(dir, emit);

  emit('commit', 'run', '整理本地提交（当前未提交文件会一起进入 main）…');
  const before = await runGit(['status', '--porcelain'], { cwd: dir });
  const headBefore = await runGit(['rev-parse', '--verify', 'HEAD'], { cwd: dir });
  if ((before.ok && before.out.trim()) || !headBefore.ok) {
    const add = await runGit(['add', '-A'], { cwd: dir });
    if (!add.ok) throw new Error('git add 失败：' + add.err);
    await checkTrackedSafety(dir, !!input.allowRisky);
    const msg = String(input.commitMessage || 'chore: initial commit (repo-board)').slice(0, 200);
    const commit = await runGit(['-c', 'user.name=' + login, '-c', 'user.email=' + login + '@users.noreply.github.com', 'commit', '-m', msg], { cwd: dir });
    if (!commit.ok) {
      if (/nothing to commit/i.test(commit.err) && !headBefore.ok) throw bad('目录里没有可提交的文件');
      if (!/nothing to commit/i.test(commit.err)) throw new Error('git commit 失败：' + commit.err);
    }
    emit('commit', 'ok', '本地提交完成');
  } else {
    await checkTrackedSafety(dir, !!input.allowRisky);
    emit('commit', 'ok', '工作区干净，沿用现有最新提交');
  }

  const { repo, created } = await ensureGithubRepo(owner, repoName, input, login, emit);
  const desired = repo.clone_url;
  if (remoteCur.ok) {
    const cur = parseGhRemoteUrl(remoteCur.out);
    if (cur && cur.full.toLowerCase() === fullName.toLowerCase()) {
      if (String(remoteCur.out).trim() !== String(desired).trim()) {
        const norm = await runGit(['remote', 'set-url', 'origin', desired], { cwd: dir });
        if (!norm.ok) throw new Error('把 origin 规范为 HTTPS 失败：' + norm.err);
        emit('remote', 'ok', 'origin 已规范为 HTTPS token 推送地址');
      } else {
        emit('remote', 'ok', 'origin 已指向目标仓库');
      }
    } else {
      const set = await runGit(['remote', 'set-url', 'origin', desired], { cwd: dir });
      if (!set.ok) throw new Error('改写 origin 失败：' + set.err);
      emit('remote', 'ok', '已把 origin 指向 ' + fullName);
    }
  } else {
    const addRemote = await runGit(['remote', 'add', 'origin', desired], { cwd: dir });
    if (!addRemote.ok) throw new Error('添加 origin 失败：' + addRemote.err);
    emit('remote', 'ok', '已绑定 origin：' + fullName);
  }

  emit('push', 'run', '推送 main 到 GitHub（不 force，远端已有不同历史会中止）…');
  const push = await runGit([...CRED, 'push', '-u', 'origin', 'main'], { cwd: dir, timeout: 900000 });
  if (!push.ok) {
    const msg = push.err || push.out || '未知 git 错误';
    if (/non-fast-forward|fetch first|stale info|rejected/i.test(msg)) {
      throw bad('远端 main 已有不同历史，已停止；为避免覆盖代码，本工具不会 force push。请先手动同步/整理，或换一个仓库名');
    }
    throw new Error('push 失败（通常是网络或权限问题）：' + msg.slice(0, 300));
  }
  emit('push', 'ok', 'main 推送完成');

  let branchResults = [], tagResults = [];
  if (branches.length) {
    emit('branch', 'run', '创建并推送指定分支：' + branches.join('、') + '…');
    branchResults = await pushExtraBranches(dir, branches, emit);
    const badOnes = branchResults.filter(x => !x.ok);
    emit('branch', badOnes.length ? 'fail' : 'ok', badOnes.length ? '分支部分失败：' + badOnes.map(x => x.name).join('、') : '指定分支已创建并推送');
  }
  if (tags.length) {
    emit('tag', 'run', '创建并推送 tag：' + tags.join('、') + '…');
    tagResults = await pushExtraTags(dir, tags, login);
    const badOnes = tagResults.filter(x => !x.ok);
    emit('tag', badOnes.length ? 'fail' : 'ok', badOnes.length ? 'tag 部分失败：' + badOnes.map(x => x.name).join('、') : 'tag 已创建并推送');
  }

  repoCacheData = null;
  scanMem = null;
  try { fs.rmSync(SCAN_FILE, { force: true }); } catch {}
  void ensureLocalScan(true);
  return { ok: true, path: dir, repo: repo.full_name, url: repo.html_url, createdRepo: created, branches: branchResults, tags: tagResults };
}

/* ===== HTTP ===== */
// Only compress read-only snapshots. Keep authenticated responses out of HTTP caches.
function snapshotJson(req, res, data) {
  if (!/(?:^|,)\s*gzip\s*(?:,|$)/i.test(req.headers['accept-encoding'] || '')) return json(res, data);
  const text = JSON.stringify(data);
  require('node:zlib').gzip(text, { level: 4 }, (err, bytes) => {
    if (res.destroyed) return;
    if (err) return json(res, data);
    res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8',
      'Content-Encoding': 'gzip', 'Cache-Control': 'private, no-store', Vary: 'Accept-Encoding' });
    res.end(bytes);
  });
}
function json(res, data, code = 200) {
  res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(data));
}
async function readBody(req) {
  let size = 0;
  const chunks = [];
  for await (const c of req) {
    size += c.length;
    if (size > MAX_BODY) { const e = new Error('请求体过大'); e.status = 413; throw e; }
    chunks.push(c);
  }
  const t = Buffer.concat(chunks).toString('utf8');
  if (!t) return {};
  try { return JSON.parse(t); } catch { const e = new Error('请求体不是合法 JSON'); e.status = 400; throw e; }
}
function needAuth(res) {
  if (!token()) { json(res, { error: '尚未登录 GitHub', needAuth: true }, 401); return true; }
  return false;
}




/* ===== 社区技能商店：爬开源社区的 SKILL.md，内存+磁盘双缓存（1h） ===== */
const COMMUNITY_SEEDS = [
  { repo: 'anthropics/skills', official: true },
  { repo: 'coreyhaines31/marketingskills' },
  { repo: 'Imbad0202/academic-research-skills' },
  { repo: 'Nutlope/hallmark' },
];
const COMMUNITY_CACHE = path.join(os.homedir(), '.repo-board', 'community-skills.json');
let commMem = null, commAt = 0, commFetching = null;

function yamlScalar(lines, key) {
  const m = lines.match(new RegExp('^' + key + ':\\s*(.*)$', 'm'));
  if (!m) return '';
  let v = m[1].trim();
  if (/^[>|]-?$/.test(v)) {
    /* 块标量：跟随后续缩进行 */
    const rest = lines.slice(lines.indexOf(m[0]) + m[0].length).split('\n').slice(1);
    const collected = [];
    for (const l of rest) {
      if (/^\s+\S/.test(l)) collected.push(l.trim());
      else if (l.trim() === '') { if (collected.length) break; }
      else break;
    }
    v = collected.join(' ');
  }
  return v.replace(/^["']|["']$/g, '').trim();
}
function parseSkillMd(text, fallbackName) {
  const out = { name: fallbackName, desc: '' };
  const fm = String(text).match(/^---\s*\n([\s\S]*?)\n---/);
  if (fm) {
    const nm = yamlScalar(fm[1], 'name');
    const ds = yamlScalar(fm[1], 'description');
    if (nm) out.name = nm;
    if (ds) out.desc = ds;
  }
  if (!out.desc) {
    const body = String(text).replace(/^---[\s\S]*?---/, '');
    const para = body.split('\n').find(l => l.trim() && !l.trim().startsWith('#'));
    out.desc = (para || '').trim().slice(0, 100);
  }
  return out;
}

async function crawlSkillRepo(seed) {
  try {
    const info = await gh('GET', '/repos/' + seed.repo);
    const branch = info.default_branch || 'main';
    const tree = await gh('GET', `/repos/${seed.repo}/git/trees/${branch}?recursive=1`);
    const paths = (tree.tree || []).filter(x => x.type === 'blob' && /(^|\/)SKILL\.md$/i.test(x.path)).slice(0, 25);
    const skills = await Promise.all(paths.map(async x => {
      try {
        const r = await fetch(`https://raw.githubusercontent.com/${seed.repo}/${branch}/${x.path}`, { signal: AbortSignal.timeout(12000) });
        if (!r.ok) return null;
        const content = await r.text();
        const dirName = x.path.split('/').slice(-2, -1)[0] || x.path;
        const meta = parseSkillMd(content, dirName);
        return {
          repo: seed.repo, path: x.path, official: !!seed.official,
          name: String(meta.name || dirName).slice(0, 40), desc: String(meta.desc || '').slice(0, 120),
          content: content.slice(0, 8000),
        };
      } catch { return null; }
    }));
    return skills.filter(Boolean);
  } catch { return []; }
}

async function communitySkills(force) {
  if (!force && commMem && Date.now() - commAt < 3600e3) return commMem;
  if (!force && !commMem) {
    try {
      const disk = JSON.parse(fs.readFileSync(COMMUNITY_CACHE, 'utf8'));
      if (Date.now() - disk.at < 3600e3 && Array.isArray(disk.skills)) { commMem = disk.skills; commAt = disk.at; return commMem; }
    } catch {}
  }
  if (commFetching) return commFetching;
  commFetching = (async () => {
    try {
      const results = await Promise.all(COMMUNITY_SEEDS.map(crawlSkillRepo));
      const all = results.flat().slice(0, 80);
      if (all.length) {
        commMem = all; commAt = Date.now();
        try { writeJson(COMMUNITY_CACHE, { at: commAt, skills: all }); } catch {}
      }
      return commMem || [];
    } finally { commFetching = null; }
  })();
  return commFetching;
}

/* ===== 本地 CLI 推理后端：pi / doubao / claude，订阅制白嫖，本地优先 =====
   CLI 被抽象成与 HTTP 供应商同形的 pseudo-provider（cli 字段标记），
   自动混入 pickProviders 链首位；chatOnce 按 cli 字段分派到 spawn 实现。 */
function cliComposePrompt(messages, opts = {}) {
  const sys = messages.filter(m => m.role === 'system').map(m => m.content).join('\n\n');
  const convo = messages.filter(m => m.role !== 'system')
    .map(m => (m.role === 'user' ? '用户' : '助手') + '：' + m.content).join('\n\n');
  const tail = opts.allowImageRead
    ? '（只允许使用只读文件工具查看上面明确列出的本地图片文件，严禁创建、修改或删除任何文件，不要执行无关命令；读完图片后直接输出要求的 JSON，不要解释过程）'
    : '（直接输出最终回答，不要解释过程，不要使用任何工具）';
  return (sys ? sys + '\n\n---\n\n' : '') + convo + '\n\n' + tail;
}
function cliArgs(cli, model, prompt, opts = {}) {
  if (cli === 'pi') {
    const a = ['-p', '--no-tools', '--no-session', '--no-extensions', '--no-mcp', '--no-skills', '--no-context-files', '--no-prompt-templates'];
    if (model && model !== 'default') a.push('--model', model);
    a.push(prompt);
    return a;
  }
  if (cli === 'doubao') {
    const a = ['-p', prompt];
    if (opts.metered) a.push('--json');
    if (model && model !== 'default') a.push('--model', model);
    if (opts.imageWorkDir && String(opts.imageWorkDir).startsWith('/')) a.push('-C', String(opts.imageWorkDir));
    return a;
  }
  if (cli === 'claude') {
    const a = ['-p', prompt, '--output-format', 'text'];
    if (model && model !== 'default') a.push('--model', model);
    return a;
  }
  return null;
}
function cliChat(cli, model, messages, opts = {}) {
  return new Promise((resolve, reject) => {
    const prompt = cliComposePrompt(messages);
    const args = cliArgs(cli, model, prompt, opts);
    if (!args) return reject(new Error('未知 CLI：' + cli));
    const bin = cliBin[cli];
    if (!bin) return reject(new Error('CLI 未安装：' + cli));
    /* doubao 等 CLI 要求 stdin 必须是 tty/pipe/常规文件（execFile 的 socketpair 不认），
       统一走 bash 重定向 /dev/null 形态；prompt 用 printf %s 管道喂给变量替换易注入，
       改用位置参数传参最安全。args 数组逐个作为 bash 的位置参数 $1..$n */
    const script = 'exec "$0" "$@" < /dev/null';
    const child = execFile('bash', ['-c', script, bin, ...args], {
      timeout: opts.timeout || 150000,
      maxBuffer: 4 * 1024 * 1024,
      env: { ...process.env, NO_COLOR: '1', TERM: 'dumb' },
    }, (err, stdout, stderr) => {
      if (cli==='doubao'&&err&&/(?:HTTP\s*429|rate.limit|too many requests|请求过于频繁|已限流)/i.test(String(stderr)+' '+String(stdout)))
        return reject(Object.assign(Error('豆包 CLI 限流'),{upstream:429}));
      if (err) {
        /* stderr 常被 Node 实验警告（UNDICI 代理等）刷屏，真正的报错在后面——先剥噪音再截断 */
        const noise = /UNDICI|trace-warnings|ExperimentalWarning/;
        const lines = String(stderr || '').split('\n').map(l => l.trim()).filter(l => l && !noise.test(l));
        const detail = lines.join(' ').slice(0, 200) || String(err.message || '').slice(0, 200);
        return reject(new Error(cli + ' 调用失败：' + (err.killed ? '超时' : redact(detail))));
      }
      /* CLI 输出常带 spinner/ANSI/横幅，剥掉控制序列取正文 */
      const clean = String(stdout).replace(/\x1b\[[0-9;?]*[a-zA-Z]/g, '').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '').trim();
      if (!clean) return reject(new Error(cli + ' 返回内容为空'));
      resolve(clean);
    });
    /* 请求中止（浏览器关页/断网）时杀掉 CLI 子进程，防止僵尸 pi 白烧模型额度。
       bash 用了 exec 自替换，child 就是 CLI 本体，直杀即可 */
    if (opts.signal) {
      const kill = () => { try { child.kill('SIGKILL'); } catch {} };
      if (opts.signal.aborted) kill();
      else opts.signal.addEventListener('abort', kill, { once: true });
    }
  });
}
/* CLI 探测：which + 模型清单，缓存 10 分钟，后台刷新 */
const cliBin = {};
let cliProvCache = [], cliProbeAt = 0, cliProbing = false;
function whichSync(bin) {
  try {
    const r = require('child_process').execFileSync('which', [bin], { encoding: 'utf8', timeout: 3000 }).trim();
    return r || null;
  } catch { return null; }
}
function cliExecSync(bin, args, timeoutMs = 15000) {
  try {
    return require('child_process').execFileSync('bash', ['-c', 'exec "$0" "$@" < /dev/null', bin, ...args], { encoding: 'utf8', timeout: timeoutMs, env: { ...process.env, NO_COLOR: '1', TERM: 'dumb' }, stdio: ['pipe', 'pipe', 'pipe'] });
  } catch { return null; }
}
async function probeClis() {
  if (cliProbing) return;
  cliProbing = true;
  try {
    const out = [];
    const piBin = whichSync('pi'), dbBin = whichSync('doubao'), clBin = whichSync('claude');
    if (piBin) cliBin.pi = piBin; else delete cliBin.pi;
    if (dbBin) cliBin.doubao = dbBin; else delete cliBin.doubao;
    if (clBin) cliBin.claude = clBin; else delete cliBin.claude;
    if (dbBin) {
      let rows=[];
      try{ rows=JSON.parse(cliExecSync(dbBin,['model','list','--json'])).result.models; }catch{}
      const dmodels=rows.map(m=>m.id).filter(Boolean);
      const dft=rows.find(m=>m.is_default)?.id;
      out.push({
        id: 'cli-doubao', name: '豆包CLI·本地', cli: 'doubao', baseUrl: 'cli://doubao', apiKey: 'cli',
        free: false, enabled: true, dailyLimit: 9999,
        models: dmodels.slice(0, 30), defaultModel: dft || dmodels[0], freeModels: [],
      });
    }
    if (piBin) {
      out.push({
        id: 'cli-pi', name: 'pi CLI·本地', cli: 'pi', baseUrl: 'cli://pi', apiKey: 'cli',
        free: true, enabled: true, dailyLimit: 9999,
        models: ['default'], defaultModel: 'default', freeModels: ['default'],
      });
    }
    if (clBin) {
      out.push({
        id: 'cli-claude', name: 'Claude CLI·本地', cli: 'claude', baseUrl: 'cli://claude', apiKey: 'cli',
        free: true, enabled: true, dailyLimit: 9999,
        models: ['default', 'opus', 'sonnet', 'haiku'], defaultModel: 'default', freeModels: ['default', 'opus', 'sonnet', 'haiku'],
      });
    }
    cliProvCache = out;
    cliProbeAt = Date.now();
  } finally { cliProbing = false; }
}
function cliProviders() {
  if (!cliProbeAt) void probeClis();
  else if (Date.now() - cliProbeAt > 600e3 && !cliProbing) void probeClis();
  return cliProvCache;
}

/* ===== 想法管线演练场（合并自 cloud/dev-server.mjs，同端口同服务） =====
   直接驱动 cloud/worker.js 真实管线逻辑；token/模型配置与看板同源。 */
let labWorker = null;
async function labPipeline() {
  if (!labWorker) labWorker = await import('./cloud/worker.js');
  return labWorker;
}
/* KV 落盘持久化：服务重启草稿不丢（内存版导致重启后卡片按钮全变死） */
const LABKV_FILE = path.join(CONF_DIR, 'labkv.json');
const labKvStore = new Map(Object.entries(readJson(LABKV_FILE, {}) || {}));
/* 启动清扫：2 小时前的 altjob/flowjob 残留（多为重启中断的死任务）直接删 */
try {
  const cut = Date.now() - 2 * 3600 * 1000;
  for (const [k, v] of [...labKvStore.entries()]) {
    if (!k.startsWith('altjob_') && !k.startsWith('flowjob_')) continue;
    try { const j = JSON.parse(v); const ts = j.ts || j.started; if (!ts || ts < cut) labKvStore.delete(k); } catch { labKvStore.delete(k); }
  }
} catch {}
let labKvTimer = null;
function labKvFlush() {
  clearTimeout(labKvTimer);
  labKvTimer = setTimeout(() => { try { writeJson(LABKV_FILE, Object.fromEntries(labKvStore)); } catch {} }, 300);
}
const labKv = {
  async get(k, type) { const v = labKvStore.get(k); if (v == null) return null; return type === 'json' ? JSON.parse(v) : v; },
  async put(k, v) { labKvStore.set(k, String(v)); labKvFlush(); },
  async delete(k) { labKvStore.delete(k); labKvFlush(); },
};
function labCatalog() {
  const cli = cliProviders().map(p => ({
    id: p.id, name: p.name, host: '本地CLI', cli: true,
    providerFree: p.free,
    models: p.models.map(m => ({ id: m, free: p.freeModels.includes(m), default: m === p.defaultModel })),
  }));
  const apis = models().providers.filter(p => p.enabled).map(p => ({
    id: p.id, name: p.name, host: String(p.baseUrl || '').replace(/https?:\/\//, '').split('/')[0],
    providerFree: !!p.free,
    models: (p.models || []).map(m => ({
      id: m,
      free: !!(p.freeModels || []).includes(m),
      default: m === p.defaultModel,
    })),
  }));
  /* HTTP直连已验证比本地CLI稳定(无spawn/无桥接),默认排前;pi等CLI降级为可选备胎 */
  return [...apis, ...cli];
}
function labEnv(body) {
  const cliProvs = cliProviders();
  const ms = models();
  const allProvs = [...cliProvs, ...ms.providers];
  /* 兜底顺序:用户选择 > 本地CLI > 配置清单里第一个「已启用且填了Key」的供应商。
     曾按 modelscope 硬编码优先,但其免费推理已下架,等于把未选型的访客全送进死供应商 */
  const prov = allProvs.find(p => p.id === body.providerId && p.enabled)
    || cliProvs[0]
    || ms.providers.find(p => p.enabled && p.apiKey && !(labProbe[p.id] && labProbe[p.id].state === 'dead'))
    || ms.providers.filter(p => p.enabled && p.apiKey)[0];
  if (!prov) throw new Error('没有可用的模型供应商，请先在设置里配置');
  if(prov.cli==='doubao')throw bad('豆包 CLI 请从额度与付费线路确认免费模型后使用');
  const picked = body.model && (prov.models || []).includes(body.model) ? body.model : prov.defaultModel;
  const freebies = (prov.freeModels || []).filter(m => m !== picked);
  const chain = body.freeFallback === false ? picked : [picked, ...freebies].join(',');
  const tok = token();
  if (!tok) { const e = new Error('GitHub 登录已失效，请重新登录'); e.status = 401; throw e; }
  const env = {
    GITHUB_TOKEN: tok,
    LLM_BASE_URL: prov.baseUrl,
    LLM_API_KEY: prov.apiKey,
    LLM_MODEL: chain,
    IDEA_KV: labKv,
    _provider: prov.name,
    _pickedFree: true,
  };
  if (prov.cli) {
    env._pickedFree = true;
    delete env.LLM_BASE_URL; delete env.LLM_API_KEY;
    env._llmImpl = async messages => {
      const t0 = Date.now();
      const attempts = [];
      let lastErr = null;
      for (const m of chain.split(',').map(s => s.trim()).filter(Boolean)) {
        if (env._signal && env._signal.aborted) throw new Error('请求已中止');
        try {
          const text = await cliChat(prov.cli, m, messages, { signal: env._signal });
          env._llm = { model: prov.cli + ':' + m, attempts, fallback: attempts.length > 0, latencyMs: Date.now() - t0, cli: true };
          return text;
        } catch (e) { attempts.push(m + '✗'); lastErr = e; }
      }
      throw lastErr || new Error('CLI 模型链全部失败');
    };
  } else {
    env._pickedFree = (prov.freeModels || []).includes(picked);
  }
  return env;
}
/* 供应商活性探测：只探免费模型，缓存 10 分钟，后台刷新 */
let labProbe = {}, labProbeAt = 0, labProbing = false;
async function probeLabProviders() {
  if (labProbing) return;
  labProbing = true;
  try {
    for (const p of models().providers.filter(x => x.enabled)) {
      const freebie = (p.freeModels || []).includes(p.defaultModel) ? p.defaultModel : (p.freeModels || [])[0];
      if (!freebie) { labProbe[p.id] = { state: 'unknown', note: '无免费模型可探' }; continue; }
      const t0 = Date.now();
      try {
        const r = await fetch(String(p.baseUrl).replace(/\/$/, '') + '/chat/completions', {
          method: 'POST',
          signal: AbortSignal.timeout(20000),
          headers: { Authorization: 'Bearer ' + p.apiKey, 'Content-Type': 'application/json' },
          body: JSON.stringify({ model: freebie, messages: [{ role: 'user', content: '好' }], max_tokens: 3 }),
        });
        const d = await r.json().catch(() => null);
        const txt = d && d.choices && d.choices[0] && d.choices[0].message;
        labProbe[p.id] = txt
          ? { state: 'ok', latencyMs: Date.now() - t0, probed: freebie }
          : { state: 'dead', note: JSON.stringify(d).slice(0, 80), probed: freebie };
      } catch (e) {
        labProbe[p.id] = { state: 'dead', note: e.message, probed: freebie };
      }
    }
    labProbeAt = Date.now();
  } finally { labProbing = false; }
}

/* ===== 蓝海工作流总控台：工具探测 + 赛道状态 + 白名单命令执行器 =====
   纪律：工具仓是独立项目，这里只探测路径、拼装固定命令模板；
   赛道状态只写 ~/.repo-board/tracks.json，不进任何仓库。 */
const FLOW_ROOT = path.resolve(__dirname, '..');
function flowHome(name) { const d = path.join(FLOW_ROOT, name); return fs.existsSync(d) ? d : null; }
function flowScanTools() {
  const pain = flowHome('pain-radar');
  const scan = flowHome('general-scan');
  const comp = flowHome('competitor-flow');
  const media = flowHome('self-media-plan');
  const lsDirs = (d, fn) => { try { return fs.readdirSync(d).filter(fn); } catch { return []; } };
  return {
    painRadar: pain ? {
      home: pain,
      projects: lsDirs(path.join(pain, 'projects'), x => fs.existsSync(path.join(pain, 'projects', x, 'project.json'))),
    } : null,
    generalScan: scan ? {
      home: scan,
      categories: lsDirs(path.join(scan, 'scan-projects'), x => fs.existsSync(path.join(scan, 'scan-projects', x, 'project.json'))),
      hasReport: fs.existsSync(path.join(scan, 'report', 'cross-category.md')),
    } : null,
    competitor: comp ? { home: comp, cases: lsDirs(path.join(comp, 'cases'), () => true) } : null,
    selfMedia: media ? { port: 8899 } : null,
  };
}
const TRACKS_FILE = path.join(CONF_DIR, 'tracks.json');
function tracksStore() { return readJson(TRACKS_FILE, { tracks: [] }); }
function saveTracks(st) { writeJson(TRACKS_FILE, st); }

/* 白名单命令模板：返回 null 即拒绝。项目名只允许 [a-z0-9-] 且 project.json 必须真实存在 */
function flowCommand(kind, q) {
  const pain = flowHome('pain-radar'), scan = flowHome('general-scan'), comp = flowHome('competitor-flow');
  const proj = typeof q.project === 'string' && /^[a-z0-9][a-z0-9-]{0,40}$/.test(q.project) ? q.project : null;
  const projOk = proj && pain && fs.existsSync(path.join(pain, 'projects', proj, 'project.json'));
  if (kind === 'pain.run' && projOk) return { cwd: pain, cmd: 'python3', args: ['-m', 'radar', 'run', 'projects/' + proj + '/project.json'], label: '痛点专扫描 ' + proj };
  if (kind === 'pain.verify' && projOk) return { cwd: pain, cmd: 'python3', args: ['-m', 'radar', 'verify', 'projects/' + proj + '/project.json'], label: '痛点离线回归 ' + proj };
  if (kind === 'scan.aggregate' && scan) return { cwd: scan, cmd: 'python3', args: ['-m', 'general_scan', 'aggregate'], label: '跨品类聚合报告' };
  if (kind === 'scan.collect' && scan) return { cwd: scan, cmd: 'python3', args: ['-m', 'general_scan', 'collect'], label: '泛扫描采集（慢）' };
  if (kind === 'comp.validate' && comp) return { cwd: comp, cmd: 'python3', args: ['scripts/validate_case.py', 'cases'], label: '竞品来源纪律校验' };
  return null;
}
function flowRun(kind, q) {
  const spec = flowCommand(kind, q);
  if (!spec) return { error: '命令不在白名单内，或项目/工具不存在' };
  const id = Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
  const job = { kind, label: spec.label, started: Date.now(), done: false, tail: '' };
  const persist = () => { try { labKvStore.set('flowjob_' + id, JSON.stringify(job)); labKvFlush(); } catch {} };
  persist();
  const child = spawn(spec.cmd, spec.args, { cwd: spec.cwd, env: { ...process.env, PYTHONUNBUFFERED: '1' } });
  const append = s => { job.tail = (job.tail + s).slice(-12000); persist(); };
  child.stdout.on('data', d => append(String(d)));
  child.stderr.on('data', d => append(String(d)));
  child.on('error', e => { job.done = true; job.code = -1; append('\n[spawn error] ' + e.message); });
  child.on('close', code => { job.done = true; job.code = code; job.ended = Date.now(); append(''); persist(); });
  return { pending: id, label: spec.label };
}

const draftReview = require('./draft-review');
const draftImages = require('./draft-cloud-image');
const draftDir = path.join(CONF_DIR, 'drafts');
const draftFeedback=require('./draft-feedback');
const draftConfig=()=>readJson(path.join(CONF_DIR,'daily-drafts.json'),{});
const syncOwner=draftConfig().syncOwner;
const draftSync=syncOwner?require('./draft-sync').create({
  dir:draftDir,gh,login:currentLogin,repo:ensureSyncRepo,owner:syncOwner,mark:SYNC_MARK
}):null;
function draftRemaining(){
  const writer=draftConfig().writer;
  // null means metered per request. Never turn a token balance into a request count.
  return writer?.free===true ? null : 0;
}
function writeQuickDraft(messages,accept){
  const task=writeDraft(draftConfig().writer,messages,accept,{temperature:0.3,maxTokens:1800});
  if(!task) throw Error('quota');
  return task;
}
function writeDraft(config,messages,accept,{temperature=0.55,maxTokens=4200,onModel,video=false}={}) {
  const id=video?'video-magpie':'daily-magpie';
  if(config?.free!==true)return;
  return routeText(messages,{purpose:video?'videoDraft':'writing',temperature,maxTokens,freeOnly:true}).then(r=>{
    bumpUsage(id);
    onModel?.(r.model)?.(r.usage||{});
    const result=parseJsonLoose(r.text);
    if(accept(result?.texts))return {model:r.model,texts:result.texts};
  });
}
const probeFile=owner=>{
  if(!/^[\w-]+$/.test(owner))throw bad('账号无效');
  return path.join(CONF_DIR,'video-probes-'+owner+'.json');
};
const videoProbes=require('./provider-probe').createProbe({
  providers:()=>models().providers,
  load:owner=>readJson(probeFile(owner),{}),
  save:(owner,rows)=>writeJson(probeFile(owner),rows),
});
const videoHistory = require('./video-history').createHistory(CONF_DIR);
const videoLedger=require('./video-ledger');
const videoSync = new Map();
async function videoRepo(owner){
  if(!owner||owner!==await currentLogin())throw Error('账号已切换');
  const repo=await ensureSyncRepo();
  const base='/repos/'+owner+'/'+repo;
  const meta=await gh('GET',base);
  if(!meta.private||meta.owner.login!==owner||!meta.description?.includes(SYNC_MARK))throw Error('归档仓库不匹配');
  return base+'/contents/inspirations/videos';
}
async function importVideoNotes(owner){
  const last=videoSync.get(owner);
  if(last&&Date.now()-last.at<60000)return last.task;
  const task=(async()=>{
    const base=await videoRepo(owner);
    const files=await gh('GET',base).catch(e=>{if(e.status===404)return [];throw e;});
    const index=videoHistory.index(owner);
    const missing=files.filter(f=>f.name.endsWith('.md')&&require('./video-history').valid(f.name.slice(0,-3))&&!index.get(f.name.slice(0,-3))?.hasSummary);
    for(const file of missing.slice(0,10)){
      const d=await gh('GET',base+'/'+file.name);
      videoHistory.importNote(owner,file.name.slice(0,-3),Buffer.from(d.content,'base64').toString('utf8'),d.html_url);
    }
    return missing.length>10?'更多历史笔记将在下次同步时导入':'';
  })().catch(()=>'暂时无法同步私仓，已显示当前工作台保存的归档');
  videoSync.set(owner,{task,at:Date.now()});
  return task;
}
const videoPanel = require('./video').create({
  history:videoHistory,
  async summarize(title,text,previous,checkpoint,owner) {
    const config=draftConfig().writer;
    const router=require('./video-router'),ledger=require('./video-usage'),summary=require('./video-summary');
    const routes=router.candidates(config,models().providers,readJson(probeFile(owner),{}));
    const write=readBinding()?async(messages,accept,onModel)=>{
      const result=await routeText(messages,{purpose:'video',temperature:0.15,maxTokens:12000});
      bumpUsage('video-magpie');
      const finish=onModel(result.model);
      const value=parseJsonLoose(result.text);
      const texts=value?.texts??value;
      const ok=accept(texts);
      finish({...result.usage,at:Date.now(),ok});
      if(ok)return {model:result.model,texts};
    }:router.writer({routes,active:videoProbes.active,
      async workbuddy(force){
        const file=path.join(os.homedir(),'.config','magpie','quotas.json');
        const balance=await ledger.currentQuota(()=>summary.quota(config,0,readJson(file,{})),force);
        return {balance:balance.credits?.remaining,tokens:balance.tokens?.remaining,
          creditLimit:balance.credits?.limit,tokenLimit:balance.tokens?.limit};
      },
      async chat({id,model,p},messages,account){
        if(!p)return writeDraft({...config,freeModels:[model]},messages,()=>true,
          {temperature:0.15,maxTokens:12000,onModel:()=>account,video:true});
        bumpUsage(id);
        const start=Date.now();
        const result=await chatOnce({baseUrl:p.baseUrl,apiKey:p.apiKey},model,messages,{
          noThinking:id==='zhipu',modelscope:id==='modelscope',timeout:messages.some(m=>m.content?.length>4000)?90000:45000,maxTokens:4096,temperature:0.15,
          account:d=>account(ledger.meter(d,model,start,[])),
        });
        return parseJsonLoose(result);
      }
    });
    try{return await summary.summarize(title,text,write,previous,checkpoint);}
    finally{videoLedger.schedule();}
  },
  async archive(job,owner){
    const file=(await videoRepo(owner))+'/'+job.item.id+(job.legacy?'.reading':'')+'.md';
    const info=job.summaryInfo;
    const link=job.item.url?'[查看原作]('+job.item.url+')':'飞书附件';
    const origin=job.item.origin==='feishu'?'飞书群聊 · 灵感收件箱':'项目面板';
    const note='# '+job.item.title+'\n\n'+link+'\n\n'+job.summary+'\n\n来源：'+origin+'\n'+
      (info?'\n精读模型 '+info.models.join('、')+' · '+info.sections+' 段 · '+info.quotes+' 处原文引用\n':'');
    return require('./video-history').uploadNote(gh,file,note,job.item.id);
  }
});
let lastRenderContact=0,renderDirections=[];
const renderKey = path.join(CONF_DIR, 'draft-worker.key');
function imageSettings() {
  return {
    config:readJson(path.join(CONF_DIR,'daily-drafts.json'),{})?.images,
    provider:models().providers.find(p=>p.id==='zhipu'),used:usageToday()['draft-images']||0
  };
}
const magpie=require('./magpie-gateway');
const bindingFile=path.join(CONF_DIR,'magpie-distill-'+process.platform+'.json');
function readBinding(){
  const policy=readJson(bindingFile,null);
  if(!policy?.paused&&usageJournal.pending())return {paused:true,incident:{kind:'pending'}};
  return policy;
}
const magpieConfig=file=>readJson(path.join(os.homedir(),'.config','magpie',file),null);
const workbuddyAudit=require('./workbuddy-audit');
const usageJournal=workbuddyAudit.journal();
const distillGateway=magpie.create({
  audit:usageJournal,
  checkpoint:(verifyReadable=false)=>workbuddyAudit.checkpoint(videoLedger.settings().accountId,undefined,{verifyReadable}),
  groups:()=>magpieConfig('providers.json')?.groups||[],
  connection(){
    const config=magpieConfig('providers.json');
    const plugin=magpieConfig('plugin-providers.json')?.find(p=>p.id==='workbuddy-ai');
    const fallback=!!plugin?.fallback?.length||!!config?.providers?.some(p=>p.id==='workbuddy-ai'&&p.fallback?.length);
    return {signedIn:plugin?.signedIn===true,safe:!!config&&!fallback};
  },
  catalog:magpie.catalog,run:magpie.run,read:readBinding,write:value=>writeJson(bindingFile,value),
  writer:()=>draftConfig().writer,
  bump:()=>bumpUsage('distill-magpie'),chat:chatOnce,fallback:chatWithFallback,
  async measure(model){
    const q=await routeQuota(true);
    const row=q?.models.find(m=>m.model===model);
    if(!q?.ledger.synced||q.ledger.partial||!row)throw bad('共享账本不可用，请检查同步');
    return {window:q.credits.resetsAt,at:q.asOf,limit:row.limit,left:row.remaining,calls:row.calls,used:row.used,
      unavailable:!!row.until||!!row.missing,until:row.until,balance:q.credits.remaining,
      credits:q.credits.limit,unit:'tokens',missing:row.missing,estimate:true};
  }
});
async function routeQuota(force=false){
  const owner=await currentLogin();
  await require('./video-usage').refreshQuota(force);
  return videoLedger.distillView(owner,videoHistory.index(owner));
}
const routing=require('./model-router');
const modelRouter=routing.create({
  home:CONF_DIR,free:distillGateway.chat,qaAvailability:distillGateway.qaAvailability,chat:chatOnce,hasCli:()=>!!cliBin.doubao,
  async cli(messages,opts){
    const model='person-deepseek-v4-1-flash-261017';
    if(!cliProviders().find(p=>p.cli==='doubao')?.models.includes(model))throw bad('豆包未列出 DeepSeek Flash');
    const raw=await cliChat('doubao',model,messages,{metered:true,timeout:opts.timeout});
    const r=JSON.parse(raw);
    if(r.is_error){
      if(/429|rate.limit|限流/.test(raw))throw Object.assign(Error('豆包限流'),{upstream:429});
      throw bad('豆包调用失败');
    }
    if(typeof r.result!=='string'||!r.result.trim())throw bad('豆包输出不可用');
    const u=r.usage||{};
    return {text:r.result,provider:'doubao',group:'cli/doubao',model,usage:{input:u.input_tokens,output:u.output_tokens,total:u.total_tokens}};
  }
});
const resourceState=path.join(CONF_DIR,'cloud-resource-alerts.json');
const deliverOwner=(message,key)=>require('./pool-notify').sendOwner(CONF_DIR,message,key,
  path.join(os.homedir(),'.local/feishu-cloud/lark-cli'));
const briefingFile=path.join(os.homedir(),'.local/share/gpm-briefing/latest.json');
const xWatch=require('./x-watch');
function briefingSnapshot(){
  const base=readJson(briefingFile,null);
  return xWatch.merge(base,readJson(path.join(path.dirname(briefingFile),'x-watch.json'),null),Math.floor(Date.now()/1000));
}
const codexAlerts=path.join(CONF_DIR,'codex-reset-alerts.json');
const cloudResources=require('./cloud-resources').create({
  load:()=>readJson(resourceState,{}),
  save:state=>writeJson(resourceState,state),
  deliver:deliverOwner
});
const quotaOverview=require('./quota-overview').create(async force=>{
  const q=await routeQuota(force).catch(()=>null);
  let trends;
  try{trends=videoLedger.trends(await currentLogin(),await modelRouter.cliHistory());}catch{}
  return {trends,limit:null,used:usageToday()['distill-magpie']||0,
    quota:q?{models:q.models,credits:q.credits,asOf:q.asOf,synced:q.ledger.synced&&!q.ledger.partial}:null};
});
function routeText(messages,opts={}){
  if(opts.visionImages?.length)return chatWithFallback(messages,opts);
  return modelRouter.route('gpm',messages,opts);
}
const taskPools=require('./task-pool').create({
  gh,home:CONF_DIR,read:readJson,write:writeJson,login:currentLogin,
  providers:()=>models().providers,writer:()=>draftConfig().writer,
  gateway:{baseUrl:'http://127.0.0.1:3425/v1',apiKey:'magpie'},
  async quota(owner){
    await require('./video-usage').refreshQuota(true);
    return videoLedger.view(owner,videoHistory.index(owner));
  },
  bump:bumpUsage,chat:chatOnce,routeText:(messages,opts)=>routeText(messages,opts),bound:()=>readBinding()?.free===true
});
const ideaRelay=require('./idea-relay').create({
  panel:videoPanel,pool:taskPools,history:videoHistory,
  feedback:(request,record)=>require('./core-api/video-feedback').complete(
    getCoreApi().pool,request,record,require('./video-inbox-summary').summarize),
  read:owner=>readJson(path.join(CONF_DIR,'idea-relay-'+owner+'.json'),{}),
  save:(owner,data)=>writeJson(path.join(CONF_DIR,'idea-relay-'+owner+'.json'),data)
});
const ideaTags=require('./idea-tags');
const ideaVerify=require('./idea-verify');
async function relayTick(){
  if(process.platform!=='linux')return;
  try{
    const c=videoLedger.settings();
    if(c.device==='cloud'&&await currentLogin()===c.owner&&(await require('./core-api/inbox-processing').read(getCoreApi().pool)).mode!=='off')
      await ideaRelay.tick(c.owner,videoLedger.inboxStatus(c.owner,false),getCoreApi().inboxDbPath);
  }catch{console.warn('灵感接管暂不可用，保留原队列');}
}
const siteGate = require('./site-gate');
let coreApiShared = null;
function getCoreApi() {
  if (!coreApiShared) {
    coreApiShared = require('./core-api').getShared({
      // Same owner-bound, read-only history getter as the existing video panel.
      // Only a server-selected receipt ID reaches this callback (no arbitrary
      // archive route for a Bearer token); content hashes are verified in core.
      loadDistillArchive: async id => {const owner=await currentLogin();return owner?videoHistory.get(owner,id):null;}
    });
    // AI 灵感整理复用主站免费模型网关（仅免费额度 + 每日限额）
    coreApiShared.setAI?.({ inboxBlocked:distillGateway.inboxBlocked, readHistory:modelRouter.readHistory, chatWithFallback, parseJsonLoose, pauseReason:()=>magpie.pauseReason(readBinding()) || (readBinding()?.free===true?'':'尚未绑定免费模型组'), distillChat:routeText });
  }
  return coreApiShared;
}
const cleanJobs = require('./core-api/clean-jobs').create(CONF_DIR,fetch,CONF_DIR+'-jobs');
const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://x');
  const p = url.pathname;
  const isV2 = p === '/api/v2' || p.startsWith('/api/v2/');
  const hasBearer = isV2 && /^Bearer\s+/i.test(req.headers.authorization || '');
  try {
    // /api/v2 统一由 core-api 返回标准 401/403/429；外部 Bearer 免 Cookie 门禁，网页会话走同一套 siteGate 会话校验
    if (!isV2) {
      const file = path.join(CONF_DIR, 'site-sessions.json');
      if (!await siteGate(req, res, settings(), () => readJson(file, []), rows => writeJson(file, rows))) return;
    }
  } catch {
    return json(res, { error: '工作台访问验证暂不可用' }, 503);
  }
  const POST = req.method === 'POST';
  const DEL = req.method === 'DELETE';
  try {
    if (isV2) {
      let ownerSession = false;
      if (!hasBearer) {
        const file = path.join(CONF_DIR, 'site-sessions.json');
        const hasCredentialedRequest = req.headers['x-repo-board'] === '1' || !!req.headers.cookie || /^Basic /i.test(req.headers.authorization || '');
        ownerSession = hasCredentialedRequest && siteGate.verifySession(req, settings(), () => readJson(file, []));
      }
      const core = getCoreApi();
      await core.start().catch(e => { throw bad('核心任务服务初始化失败: ' + (e && e.message || e), 503); });
      return await core.handle(req, res, url, { ownerSession, actor: 'owner', briefing: briefingSnapshot,
        trustedBoard: ownerSession && (siteGate.localBypass(req) || !!settings().accessPass) });
    }
    if (req.method === 'GET' && p.startsWith('/inbox-attachment/')) {
      try {
        const name=decodeURIComponent(p.slice('/inbox-attachment/'.length));
        if(require('./core-api/inbox-processing').local(req)){
          const exists=await getCoreApi().pool.query("SELECT 1 FROM inspirations WHERE attachments ? $1 LIMIT 1",[name]);
          if(!exists.rows.length)return json(res,{error:'附件不存在'},404);
          const image=await require('./video-cloud').inboxImage(name);
          const ext=path.extname(name).slice(1).toLowerCase();
          res.writeHead(200,{'Content-Type':'image/'+(ext==='jpg'?'jpeg':ext),'Cache-Control':'private, max-age=60','X-Content-Type-Options':'nosniff'});
          return res.end(image);
        }
        const att = getCoreApi().resolveAttachment(name);
        if (!att) return json(res, { error: '附件不存在' }, 404);
        res.writeHead(200, { 'Content-Type': att.mime, 'Cache-Control': 'private, max-age=60', 'X-Content-Type-Options': 'nosniff' });
        return fs.createReadStream(att.file).pipe(res);
      } catch { return json(res, { error: '附件服务不可用' }, 404); }
    }
    const editionFile=/^\/drafts\/editions\/([^/]+)\/([^/]+)$/.exec(p);
    if(editionFile && ['GET','HEAD'].includes(req.method))
      return await require('./draft-editions').asset(getCoreApi().pool,req,res,editionFile[1],editionFile[2]);
    if (p.startsWith('/drafts/images/') || p === '/api/drafts') {
      return require('./drafts').serve(req, res, url, draftDir, draftSync?.status(),draftRemaining());
    }
    if (req.method==='GET' && /^\/video-preview\/[a-f0-9-]{36}$/.test(p)) {
      if(needAuth(res))return;
      return require('./video-preview').serve(await currentLogin(),p.split('/').pop(),req,res);
    }
    if (p === '/api/blue/local/read-pdf' || p === '/api/blue/local/transcribe') {
      return require('./blue-media').serve(req, res, p, json);
    }
    if (p.startsWith('/api/')) {
      if (req.headers['x-repo-board'] !== '1') return json(res, { error: '缺少 x-repo-board 请求头（拒绝跨站调用）' }, 403);
      if (p === '/api/travel/runs') {
        const {handleTravelRuns} = await import('./core-api/travel-runs.mjs');
        return await handleTravelRuns(req, res, CONF_DIR+'-travel', !!settings().accessPass || siteGate.localBypass(req), json);
      }
      if (p === '/api/rental/runs') {
        const {handleRuns} = await import('./core-api/rental-runs.mjs');
        return await handleRuns(req, res, CONF_DIR, !!settings().accessPass || siteGate.localBypass(req), json);
      }
      if (p === '/api/shop/search') {
        if (/^Bearer\s/i.test(req.headers.authorization || '') || req.headers['sec-fetch-site'] === 'cross-site' ||
            (!settings().accessPass && !siteGate.localBypass(req))) throw bad('请先登录工作台', 403);
        if (!['GET','POST'].includes(req.method)) throw bad('仅支持 GET 和 POST', 405);
        if (url.search) throw bad('搜索词请放在请求体中');
        const {searchConfig,searchShop,readSearchBody} = await import('./web/src/components/shop/search.mjs');
        const env = {...process.env,...readJson(path.join(CONF_DIR,'shop-search.json'),{})};
        const gpm = env.SHOP_MODEL==='gpm' && draftRemaining()!==0 ? async messages=>{
          const r = await routeText(messages,{purpose:'shop',temperature:0,maxTokens:110,freeOnly:true,auditFree:true,external429:true});
          bumpUsage('daily-magpie');
          return r;
        } : undefined;
        if (req.method === 'GET') return json(res,searchConfig(env,gpm));
        const input = await readSearchBody(req,req.headers['content-type'],req.headers['content-length']);
        const hash = s=>require('node:crypto').createHash('md5').update(s,'utf8').digest('hex');
        return json(res,await searchShop(input,{env,gpm,hash}));
      }
      if (p === '/api/admin/shop-channels') {
        if (/^Bearer\s/i.test(req.headers.authorization || '') || req.headers['sec-fetch-site'] === 'cross-site' ||
            (!settings().accessPass && !siteGate.localBypass(req))) return json(res, { error: '仅限工作台管理员' }, 403);
        if (!['GET', 'POST'].includes(req.method)) return json(res, { error: '仅支持 GET 和 POST' }, 405);
        const {channelStatuses, saveChannel, testChannel} = await import('./web/src/components/shop/channel-admin.mjs');
        const mergedEnv = () => ({...process.env, ...readJson(path.join(CONF_DIR, 'shop-search.json'), {})});
        if (req.method === 'GET') return json(res, { channels: channelStatuses(mergedEnv()) });
        const input = await readBody(req);
        if (input && input.action === 'test') {
          if (Object.keys(input).some(k => !['action', 'platform', 'query'].includes(k))) throw bad('请求字段有误');
          const hash = s => require('node:crypto').createHash('md5').update(s, 'utf8').digest('hex');
          return json(res, await testChannel({platform: input.platform, query: input.query}, {env: mergedEnv(), hash}));
        }
        return json(res, saveChannel(input, {confDir: CONF_DIR, env: {...process.env}}));
      }
      if (p === '/api/shop/listings' || p === '/api/shop/supply' || p === '/api/shop/exact') {
        if (/^Bearer\s/i.test(req.headers.authorization || '') || req.headers['sec-fetch-site'] === 'cross-site' ||
            (!settings().accessPass && !siteGate.localBypass(req))) throw bad('请先登录工作台', 403);
        if (req.method !== 'GET') throw bad('只支持读取', 405);
        if (url.search) throw bad('只核对预设的硬盘盒商品');
        res.setHeader('Cache-Control', 'private, no-store');
        if (p === '/api/shop/exact') {
          const {fetchExact} = await import('./web/src/components/shop/exact-feed.mjs');
          return json(res, await fetchExact());
        }
        if (p === '/api/shop/supply') {
          const {fetchSupply} = await import('./web/src/components/shop/public-supply.mjs');
          return json(res, await fetchSupply());
        }
        const {fetchListings} = await import('./web/src/components/shop/listing-feed.mjs');
        return json(res, await fetchListings());
      }
      if (p === '/api/shop/market') {
        if (/^Bearer\s/i.test(req.headers.authorization || '') || req.headers['sec-fetch-site'] === 'cross-site' ||
            (!settings().accessPass && !siteGate.localBypass(req))) throw bad('请先登录工作台', 403);
        if (req.method !== 'GET') throw bad('只支持读取', 405);
        const {fetchMarket} = await import('./web/src/components/shop/market-feed.mjs');
        try { return json(res, await fetchMarket(url.searchParams.get('id'))); }
        catch (e) {
          if (e.status === 400) throw bad(e.message);
          throw bad('未能更新渠道行情，请查看带日期的已有快照', 503);
        }
      }
      if (p === '/api/shop/offers') {
        if (/^Bearer\s/i.test(req.headers.authorization || '') || req.headers['sec-fetch-site'] === 'cross-site' ||
            (!settings().accessPass && !siteGate.localBypass(req))) throw bad('请登录工作台后管理报价', 403);
        if (req.method !== 'GET' && !POST) throw bad('只支持读取和提交', 405);
        if (POST && !/^application\/json(?:;|$)/i.test(req.headers['content-type'] || '')) throw bad('请提交 JSON', 415);
        const {applyChange} = await import('./web/src/components/shop/ledger.mjs');
        const change = POST ? await readBody(req) : null;
        const file = path.join(CONF_DIR, 'shop-offers.json');
        // Keep the version check and atomic replacement in the same event-loop turn.
        const state = fs.existsSync(file) ? readJson(file, null) : {version: 0, offers: []};
        if (!state || !Number.isSafeInteger(state.version) || !Array.isArray(state.offers))
          throw bad('报价库暂时不能读取，原文件已保留', 503);
        if (!POST) return json(res, state);
        const next = applyChange(state, change);
        try { writeJson(file, next); } catch { throw bad('报价保存失败，请重试', 503); }
        return json(res, next);
      }
      if (p === '/api/drafts/quick' || p === '/api/drafts/quick/media') {
        if (/^Bearer\s/i.test(req.headers.authorization || '') ||
            (!settings().accessPass && !siteGate.localBypass(req))) throw bad('需要工作台登录',403);
        if (req.method!=='GET' && !POST) throw bad('只支持读取和提交',405);
        try {
          const media=p.endsWith('/media');
          let item;
          if (POST && !media) {
            item=await readBody(req);
            if (!item || typeof item!=='object' || Array.isArray(item)) throw bad('稿件格式不正确');
            // Preserve the date-based contract and its original storage for old clients.
            if (!Object.hasOwn(item,'action')) {
              const quick=require('./quick-drafts');
              if (draftRemaining()===0)
                throw bad('免费备稿未开启',409);
              const {date,batch}=quick.start({topic:item.topic,platforms:item.platforms,retry:item.retry,date:item.date,
                home:CONF_DIR,write:writeQuickDraft});
              return json(res,{ok:true,date,batch},202);
            }
          }
          const core = getCoreApi();
          await core.ensureReady();
          if (media) {
            const assets = require('./quick-assets');
            if (POST) return json(res,await assets.upload(core.pool,req,url));
            return await assets.download(core.pool,url.searchParams.get('id'),draftDir,res);
          }
          const work = require('./quick-workspace');
          if (!POST) return json(res,await work.read(core.pool,url,draftDir,draftRemaining));
          const result=await work.change(core.pool,item,{dir:draftDir,remaining:draftRemaining,write:writeQuickDraft});
          return json(res,result,result.started?202:200);
        } catch (e) {
          if (Number.isInteger(e.status) && e.status<500) throw e;
          throw bad('共享稿件暂时不可用，请稍后重试',503);
        }
      }
      const body = (POST || req.method === 'PUT' || req.method === 'PATCH') ? await readBody(req) : {};

      if (p === '/api/clean-jobs' && (POST || req.method === 'GET')) {
        if (!settings().accessPass && !siteGate.localBypass(req)) return json(res,{error:'需要工作台登录'},403);
        const result = await cleanJobs.handle(POST ? body : null);
        if (POST && ['cities','openCities','refreshCities'].includes(body?.op)) return snapshotJson(req,res,result);
        return json(res, result);
      }
      if ((p === '/api/briefing' && req.method === 'GET') || (p === '/api/briefing/search' && POST)) {
        if (!settings().accessPass && !siteGate.localBypass(req)) return json(res, {error:'需要工作台登录'}, 403);
        const supplemental=['releases.json','community.json'].map(file=>readJson(path.join(path.dirname(briefingFile),file),null));
        const {supplement,withWeekly,subscriptionCard} = require('./briefing-specials');
        const now = Math.floor(Date.now()/1000);
        const snapshot = withWeekly(supplement(briefingSnapshot(),supplemental,now),
          readJson(path.join(path.dirname(briefingFile),'weekly.json'),null),now);
        if (!snapshot) return json(res, {error:'快讯尚未同步'}, 503);
        const insights = require('./briefing-insights');
        const feed = insights.enrich(snapshot);
        if (!POST) {
          const file = path.join(path.dirname(briefingFile),'subscription.json');
          const override = fs.existsSync(file) ? readJson(file,null) : undefined;
          return snapshotJson(req,res,{...feed, subscription:subscriptionCard(feed.quota,override)});
        }
        if (typeof body?.q !== 'string' || !body.q.trim() || body.q.length>240)
          return json(res, {error:'请输入 1 至 240 字的问题'}, 400);
        return json(res, {rows:insights.search(feed, body.q)});
      }
      if (p === '/api/drafts/sync') {
        if(!draftSync) return json(res,{state:'disabled'});
        return json(res,POST?await draftSync.run():draftSync.status());
      }
      if(p==='/api/drafts/comments' && (POST||req.method==='GET')){
        return json(res,await require('./draft-comments').inbox(getCoreApi().pool,POST?body:null,url.searchParams));
      }
      if(p==='/api/drafts/editions' && (POST||req.method==='GET')){
        return json(res,{edition:await require('./draft-editions').desk(getCoreApi().pool,url.searchParams.get('date'),POST?body:null)});
      }
      if (p === '/api/drafts/feedback' && POST) {
        const event=await draftFeedback.change(draftDir,body,(messages,accept)=>
          writeDraft(draftConfig().writer,messages,accept));
        draftSync?.schedule();
        return json(res,{event});
      }
      if (p === '/api/drafts/publish' && POST) {
        if (!settings().accessPass && !siteGate.localBypass(req)) throw bad('需要工作台登录',403);
        try { return json(res,await require('./draft-publish').api(body)); }
        catch(e) { throw e.status===409?e:bad('发布队列暂不可用',503); }
      }
      if (p === '/api/drafts/review' && POST) {
        const {config,provider,used}=imageSettings();
        const cloud=draftImages.allowed(config,provider)&&used<config.dailyLimit;
        const wantsCloud=(body.action==='verify'&&Array.isArray(body.slots)&&body.slots.some(s=>s?.kind==='cloud'))||
          (body.action==='redo'&&body.plan?.kind==='cloud');
        if(wantsCloud&&!cloud)
          throw bad('未开启免费生图或额度不足，可选本地生图');
        const archiveText=['verify','approve'].includes(body.action);
        if(archiveText&&draftFeedback.sensitive(body.text))throw bad('疑似包含密钥或密码，请移除');
        const result=draftReview.review(draftDir,body,renderDirections);
        if(archiveText){
          draftFeedback.add(draftDir,{...body,line:'video-transcriber',edition:'daily'},
            body.action==='verify'?'verified':'approved',body.text);
          draftSync?.schedule();
        }
        return json(res,{...result,cloud,directions:renderDirections,online:Date.now()-lastRenderContact<180000});
      }
      if (p === '/api/drafts/worker' && POST) {
        if(!['127.0.0.1','::1','::ffff:127.0.0.1'].includes(req.socket.remoteAddress) ||
           req.headers['x-forwarded-for'] || req.headers['x-real-ip'] || req.headers['x-forwarded-proto'] ||
           !req.headers['x-worker'] || req.headers['x-worker']!==fs.readFileSync(renderKey,'utf8').trim())
          throw bad('仅限已授权的本机生图桥接程序',403);
        lastRenderContact=Date.now();
        if(Array.isArray(body.directions))renderDirections=draftReview.studioDirections(body.directions);
        if(body.action==='claim') return json(res,{job:draftReview.claim(draftDir,'local')});
        if(body.action==='finish'){
          try {draftReview.finish(draftDir,'local',body);}
          catch(e) {
            if(e.status===409||e.status===404) return json(res,{expired:true});
            if(e.status!==400) throw e;
            draftReview.finish(draftDir,'local',{...body,data:null});
          }
        } else if(body.action!=='ping') throw bad('未知配图动作');
        return json(res,{ok:true});
      }
      if (POST && p === '/api/people-dot') {
        if (needAuth(res)) return;
        try { return json(res,await require('./people-dot').readPilot(gh)); }
        catch { return json(res,{error:'未能读取 Dot 回传，请检查 GitHub 权限和报告格式'},502); }
      }
      if (POST && p === '/api/task-pools') {
        if (needAuth(res)) return;
        if (body.reason || body.item_id) console.log('[radar-handoff]', new Date().toISOString(), 'cloud', 'item=' + (body.item_id || ''), 'reason=' + String(body.reason || '').slice(0, 200));
        return json(res,await taskPools.handle(await currentLogin(),body));
      }
      if (POST && p === '/api/video') {
        if (needAuth(res)) return;
        const owner=await currentLogin();
        if(!owner)return json(res,{error:'请先登录 GitHub'},401);
        if(body.action==='preview'){
          try{return json(res,await require('./video-preview').issue(owner,body.url));}
          catch{return json(res,{error:'暂时无法获取公开媒体流，请打开原作。'},422);}
        }
        if(body.action==='ideaVerify'){
          if(!ideaVerify.setState(owner,body.key,body.state,body.note))return json(res,{error:'无效的验证状态'},400);
          const status=videoLedger.inboxStatus(owner,false);
          return json(res,{...ideaVerify.attach(ideaTags.attach(ideaRelay.view(owner,status)),owner),tracks:ideaTags.TAGS});
        }
        if(body.action==='inboxStatus'||body.action==='inboxCheck'){
          if(body.action==='inboxCheck'&&(body.reason||body.item_id))console.log('[radar-handoff]',new Date().toISOString(),'local','item='+(body.item_id||''),'reason='+String(body.reason||'').slice(0,200));
          let status=videoLedger.inboxStatus(owner,body.action==='inboxCheck');
          try{
            const core=getCoreApi();
            if(process.platform==='linux'&&core.inboxDbPath&&fs.existsSync(core.inboxDbPath)){
              await core.start().catch(()=>{});
              if(body.action==='inboxCheck')await core.syncInbox({limit:200}).catch(()=>{});
              status=core.mergeInboxStatus(status);
              status=await core.enrichInboxStatus(status).catch(()=>status);
            }
          }catch{}
          if(body.action==='inboxCheck'&&status.offline)void relayTick();
          return json(res,{...ideaVerify.attach(ideaTags.attach(ideaRelay.view(owner,status)),owner),tracks:ideaTags.TAGS});
        }
        if(body.action==='inboxVideo'||body.action==='inboxProgress'){
          if(!['127.0.0.1','::1','::ffff:127.0.0.1'].includes(req.socket.remoteAddress)||
             req.headers['x-forwarded-for']||req.headers['x-real-ip']||req.headers['x-forwarded-proto'])
            return json(res,{error:'仅限已绑定收件箱'},403);
          const c=videoLedger.settings(owner);
          if(c.device==='cloud'&&body.tag!==c.tag)return json(res,{error:'未绑定'},403);
          if(body.action==='inboxVideo' && (await require('./core-api/inbox-processing').read(getCoreApi().pool)).mode==='off')
            return json(res,{error:'只收件，已暂停视频处理'},409);
          const localMedia=body.attachment||require('./public-video').identify(body.url)||
            /^(fs|yt|tt|vm|dm|x|ig|wb|xhs)-/.test(body.videoId||'');
          if(c.device==='desktop'&&!localMedia)
            return json(res,await require('./video-cloud').remote({...body,tag:c.tag}));
          return json(res,await videoPanel(owner,body.action,body));
        }
        if(body.action==='usage'){
          const shared=videoLedger.view(owner,videoHistory.index(owner));
          const usage=videoHistory.activity(owner,body,shared?.calls);
          if(shared){
            const {credits,tokens,ledger}=shared;
            usage.account={credits,tokens,ledger};
          }
          return json(res,{...usage,feishu:ideaRelay.activity(owner)});
        }
        if(body.action==='balances')return json(res,await videoProbes.list(owner));
        if(body.action==='probe')return json(res,await videoProbes.run(owner,body.provider,body.model));
        if(body.action==='quota'){
          const ids=Array.isArray(body.ids)?[...new Set(body.ids)].slice(0,10):[];
          const records=ids.filter(id=>typeof id==='string'&&require('./video-history').valid(id))
            .map(id=>videoHistory.get(owner,id));
          const ledger=require('./video-usage');
          const cache=path.join(os.homedir(),'.config','magpie','quotas.json');
          const index=videoHistory.index(owner);
          const config=draftConfig().writer,used=usageToday()['video-magpie']||0;
          const result=await ledger.currentQuota(()=>require('./video-summary').quota(config,used,
            readJson(cache,{}),records,body.refine===true));
          const shared=videoLedger.view(owner,index);
          if(!shared)return json(res,{...result,tokens:undefined,tracked:ledger.rollup(index)});
          const {calls,credits,tokens,asOf,ledger:stats}=shared;
          const budget=stats.synced&&!stats.partial?tokens?.remaining:undefined;
          return json(res,{...result,credits,tokens,asOf,ledger:stats,
            tracked:{videos:new Set(calls.map(c=>c.item.id)).size,...ledger.totals(calls)},
            forecast:ledger.forecast(calls,budget)});
        }
        if(body.action==='history'){
          const warning=await Promise.race([importVideoNotes(owner), sleep(300).then(()=>null)]);
          return json(res,{...videoPanel(owner,body.action,{...body,inboxEntries:videoLedger.inboxEntries(owner)}),
            feishu:ideaRelay.activity(owner),warning,syncing:warning===null});
        }
        return json(res,videoPanel(owner,body.action,body));
      }
      if (p === '/api/version') return json(res, { v: BOOT_VERSION });
      if (p === '/api/auth/status') {
        const a = auth(), s = settings();
        if(a && a.expires_in>0 && Date.parse(a.obtained_at)+1000*a.expires_in<=Date.now()){
          await renewal.renew();
          const current=auth();
          if(current?.access_token===a.access_token)
            return json(res,{authenticated:false,login:'',clientId:s.clientId,renewal:renewal.issue(current)||'expired'});
        }
        if (a && auth()) return json(res, { authenticated: true, login: await completeLogin(auth()), clientId: s.clientId, cloneDir: s.cloneDir, projectsDir: s.projectsDir });
        if (patToken()) {
          /* PAT 兜底登录态：没有 refresh 链，login 向 GitHub 问一次然后缓存进内存 */
          if (!patLoginCache) {
            try { const u = await gh('GET', '/user'); patLoginCache = u && u.login ? u.login : ''; } catch { patLoginCache = ''; }
          }
          return json(res, { authenticated: !!patLoginCache, login: patLoginCache, clientId: s.clientId, cloneDir: s.cloneDir, projectsDir: s.projectsDir, via: 'pat' });
        }
        return json(res, { authenticated: false, login: '', clientId: s.clientId, cloneDir: s.cloneDir, projectsDir: s.projectsDir });
      }
      if (p === '/api/auth/client' && POST) {
        const s = settings();
        const id = String(body.clientId || '').trim();
        if (!/^[A-Za-z0-9._-]{6,64}$/.test(id)) return json(res, { error: 'Client ID 格式不对' }, 400);
        s.clientId = id;
        writeJson(SETTINGS_FILE, s);
        return json(res, { ok: true });
      }
      if (p === '/api/auth/start' && POST) {
        // Respect the application's expiration policy without forcing the optional eight-hour rollout.
        const scopes = ['repo', 'read:org'];
        if (body.deleteScope) scopes.push('delete_repo');
        return json(res, await deviceStart(scopes));
      }
      if (p === '/api/auth/poll' && POST) return json(res, await devicePoll(String(body.device_code || '')));
      if (p === '/api/auth/logout' && POST) { fs.rmSync(AUTH_FILE, { force: true }); try { fs.rmSync(PAT_FILE, { force: true }); } catch {}; syncMem = null; syncRepoName = null; syncRepoOwner = ''; patLoginCache = null; return json(res, { ok: true }); }

      if (needAuth(res)) return;

      if (p === '/api/repos') return json(res, await listRepos(url.searchParams.get('refresh') === '1'));
      if (p === '/api/todo') return json(res, await fetchTodo());
      if (p === '/api/todo/detail') {
        const repo = String(url.searchParams.get('repo') || ''), n = Number(url.searchParams.get('number') || 0);
        if (!REPO_RE.test(repo) || !n) return json(res, { error: '参数不全' }, 400);
        return json(res, await todoDetail(repo, n, url.searchParams.get('pr') === '1'));
      }
      if (p === '/api/todo/comment' && POST) {
        const repo = String(body.repo || ''), n = Number(body.number || 0), text = String(body.body || '').trim();
        if (!REPO_RE.test(repo) || !n || !text) return json(res, { error: '参数不全' }, 400);
        const d = await gh('POST', `/repos/${repo}/issues/${n}/comments`, { body: { body: text } });
        todoCache = null;
        return json(res, { ok: true, url: d && d.html_url });
      }
      if (p === '/api/todo/state' && POST) {
        const repo = String(body.repo || ''), n = Number(body.number || 0), pr = !!body.pr;
        const state = body.state === 'open' ? 'open' : 'closed';
        if (!REPO_RE.test(repo) || !n) return json(res, { error: '参数不全' }, 400);
        await gh('PATCH', pr ? `/repos/${repo}/pulls/${n}` : `/repos/${repo}/issues/${n}`, { body: { state } });
        todoCache = null;
        return json(res, { ok: true });
      }
      /* issue 转移:目标仓重建(带溯源脚注) → 原 issue 删除,删不掉则关闭+留言指路 */
      if (p === '/api/todo/transfer' && POST) {
        const repo = String(body.repo || ''), n = Number(body.number || 0), target = String(body.target || '');
        if (!REPO_RE.test(repo) || !REPO_RE.test(target) || !n) return json(res, { error: '参数不全' }, 400);
        if (target === repo) return json(res, { error: '目标和原仓库相同' }, 400);
        const orig = await gh('GET', `/repos/${repo}/issues/${n}`);
        if (!orig || orig.pull_request) return json(res, { error: '只能转移 issue，PR 不支持' }, 400);
        const trail = `\n\n---\n> 🔀 转移自 ${repo}#${n}`;
        const created = await gh('POST', `/repos/${target}/issues`, { body: { title: orig.title, body: (orig.body || '') + trail } });
        if (!created || !created.number) return json(res, { error: '目标仓建 issue 失败（检查权限/仓库是否存在）' }, 502);
        let removal = 'deleted';
        try {
          await gh('DELETE', `/repos/${repo}/issues/${n}`);
        } catch (e) {
          removal = 'closed';
          try {
            await gh('POST', `/repos/${repo}/issues/${n}/comments`, { body: { body: `🔀 已转移到 ${target}#${created.number}` } });
            await gh('PATCH', `/repos/${repo}/issues/${n}`, { body: { state: 'closed' } });
          } catch {}
        }
        todoCache = null;
        return json(res, { ok: true, newNumber: created.number, newUrl: created.html_url, removal });
      }

      if (p === '/api/local/repos') {
        const stale = url.searchParams.get('refresh') === '1';
        if (!scanMem || stale) void ensureLocalScan(stale);
        return json(res, { scanning: !!scanInflight || !scanMem, at: scanMem ? scanMem.at : 0, repos: scanMem ? scanMem.repos : [] });
      }
      if (p === '/api/local/reveal' && POST) {
        const rp = String(body.path || '');
        const home = os.homedir();
        let real = '';
        try { real = fs.realpathSync(rp); } catch { return json(res, { error: '路径不存在' }, 400); }
        if (real !== home && !real.startsWith(home + path.sep)) return json(res, { error: '越界路径' }, 400);
        require('child_process').execFile('open', ['-R', real], () => {});
        return json(res, { ok: true });
      }
      if (p === '/api/local/pull' && POST) {
        const home = os.homedir();
        const targets = [];
        for (const rp of body.paths || []) {
          try {
            const real = fs.realpathSync(String(rp || ''));
            if (real !== home && !real.startsWith(home + path.sep)) { targets.push({ path: rp, ok: false, status: 'failed', msg: '越界路径' }); continue; }
            if (!fs.existsSync(path.join(real, '.git'))) { targets.push({ path: rp, ok: false, status: 'failed', msg: '不是 git 仓库' }); continue; }
            targets.push({ path: real, ok: null, status: '', msg: '' });
          } catch { targets.push({ path: rp, ok: false, status: 'failed', msg: '路径不存在' }); }
        }
        const todo = targets.filter(t => t.ok === null);
        /* 4 路并发 git pull --ff-only：快进得了就更新，快进了不了明报，绝不制造合并提交 */
        for (let i = 0; i < todo.length; i += 4) {
          await Promise.all(todo.slice(i, i + 4).map(async t => {
            const g = await runGit([...CRED, '-C', t.path, 'pull', '--ff-only'], { timeout: 90000 });
            const out = (g.out || '') + '\n' + (g.err || '');
            if (!out.trim()) { t.ok = false; t.status = 'failed'; t.msg = '网络或 git 执行失败（可能远端不可达/凭证过期）'; return; }
            if (/Already up[ -]to[ -]date/i.test(out)) { t.ok = true; t.status = 'uptodate'; t.msg = '已是最新'; return; }
            if (/Updating|Fast-forward/i.test(out)) { t.ok = true; t.status = 'updated'; t.msg = '已更新'; return; }
            if (/not possible to fast-forward|Not possible to fast-forward|divergent|fatal|error/i.test(out)) {
              t.ok = false; t.status = 'failed';
              t.msg = /local changes|would be overwritten/i.test(out) ? '本地有未提交改动挡住更新' : '无法快进（本地与远端已分叉），需要手动处理';
              return;
            }
            t.ok = true; t.status = 'updated'; t.msg = '已更新';
          }));
        }
        for (const t of targets) if (t.ok === null) { t.ok = false; t.status = 'failed'; t.msg = t.msg || '未知失败'; }
        scanMem = null; try { fs.rmSync(SCAN_FILE, { force: true }); } catch {}
        void ensureLocalScan(true);
        return json(res, { results: targets });
      }
      if (p === '/api/local/trash' && POST) {
        const results = [];
        for (const rp of body.paths || []) {
          try { await trashRepo(rp); results.push({ path: rp, ok: true }); }
          catch (e) { results.push({ path: rp, ok: false, error: e.message }); }
        }
        scanMem = null; try { fs.rmSync(SCAN_FILE, { force: true }); } catch {}
        void ensureLocalScan(true);
        return json(res, { results });
      }
      if (p === '/api/local/project/inspect' && POST) {
        return json(res, await inspectLocalProject(body.path));
      }
      if (p === '/api/local/project/publish' && POST) {
        if (!String(body.path || '').trim()) return json(res, { error: '请先选择本地项目目录' }, 400);
        const job = localPublishJobs.start(emit => publishLocalProjectWork(body, emit), '本地项目发布任务已创建');
        return json(res, { job: job.id });
      }
      if (p === '/api/local/project/publish') {
        const job = localPublishJobs.get(url.searchParams.get('job'));
        if (!job) return json(res, { error: '任务不存在或已过期' }, 404);
        return json(res, localPublishJobs.state(job));
      }
      if (p === '/api/branches') {
        const many = url.searchParams.get('repos');
        if (many) return json(res, { repos: await listBranchesBatch(String(many).split(',')) });
        const one = String(url.searchParams.get('repo') || '');
        const r = await listBranchesBatch([one]);
        const nodes = r[one];
        if (nodes && nodes.error) return json(res, { error: nodes.error }, 500);
        return json(res, nodes || []);
      }
      if (p === '/api/description' && POST) {
        if (!REPO_RE.test(body.repo || '')) return json(res, { error: '仓库名非法' }, 400);
        const desc = String(body.description || '').slice(0, 350);
        await gh('PATCH', `/repos/${body.repo}`, { body: { description: desc } });
        patchRepoCache(body.repo, { description: desc });
        return json(res, { ok: true });
      }
      if (p === '/api/topics' && POST) {
        if (!REPO_RE.test(body.repo || '')) return json(res, { error: '仓库名非法' }, 400);
        const names = (Array.isArray(body.topics) ? body.topics : []).map(t => String(t).toLowerCase()).filter(t => /^[a-z0-9][a-z0-9-]{0,49}$/.test(t));
        await gh('PUT', `/repos/${body.repo}/topics`, { body: { names } });
        patchRepoCache(body.repo, { topics: names });
        return json(res, { ok: true, topics: names });
      }
      if (p === '/api/archive' && POST) {
        if (!REPO_RE.test(body.repo || '')) return json(res, { error: '仓库名非法' }, 400);
        const arch = !!body.archived;
        guardSyncRepo(body.repo);
        await gh('PATCH', `/repos/${body.repo}`, { body: { archived: arch } });
        patchRepoCache(body.repo, { archived: arch });
        return json(res, { ok: true });
      }
      if (p === '/api/visibility' && POST) {
        if (!REPO_RE.test(body.repo || '')) return json(res, { error: '仓库名非法' }, 400);
        guardSyncRepo(body.repo);
        const priv = !!body.private;
        await gh('PATCH', `/repos/${body.repo}`, { body: { private: priv } });
        patchRepoCache(body.repo, { private: priv });
        return json(res, { ok: true });
      }
      if (p === '/api/rename' && POST) {
        if (!REPO_RE.test(body.repo || '')) return json(res, { error: '仓库名非法' }, 400);
        guardSyncRepo(body.repo);
        const nn = String(body.name || '').trim();
        if (!/^[A-Za-z0-9._-]{1,100}$/.test(nn) || nn.startsWith('.') || nn.startsWith('-')) return json(res, { error: '新名字非法：仅限字母/数字/.-_，不能以 . 或 - 开头' }, 400);
        const owner = body.repo.split('/')[0];
        const d = await gh('PATCH', `/repos/${body.repo}`, { body: { name: nn } });
        const newFull = owner + '/' + nn;
        dropRepoCache(body.repo);
        if (repoCacheData && d && d.full_name) repoCacheData.data.unshift(slim(d));
        /* 圈子引用跟着搬，否则圈子里悬空一个死名字 */
        try {
          await mutateCircles(data => {
            for (const c of data.circles) {
              const i = c.repos.indexOf(body.repo);
              if (i >= 0) c.repos[i] = newFull;
            }
          });
        } catch {}
        return json(res, { ok: true, full_name: (d && d.full_name) || newFull });
      }
      if (p === '/api/delete' && POST) {
        if (!REPO_RE.test(body.repo || '')) return json(res, { error: '仓库名非法' }, 400);
        guardSyncRepo(body.repo);
        await gh('DELETE', `/repos/${body.repo}`);
        dropRepoCache(body.repo);
        return json(res, { ok: true });
      }

      if (p === '/api/pick-dir' && POST) return json(res, await pickDirNative());

      if (p === '/api/clone' && POST) {
        const dir = resolveDir(body.dir, settings().cloneDir);
        const repos = (Array.isArray(body.repos) ? body.repos : []).filter(r => REPO_RE.test(r));
        if (!repos.length) return json(res, { error: '没有可克隆的仓库' }, 400);
        fs.mkdirSync(dir, { recursive: true });
        const s = settings();
        if (s.cloneDir !== dir) { s.cloneDir = dir; writeJson(SETTINGS_FILE, s); }
        const job = startCloneJob(repos, dir, !!body.update);
        return json(res, { job: job.id, dir, total: job.total });
      }
      if (p === '/api/clone') {
        const job = jobs.get(url.searchParams.get('job'));
        if (!job) return json(res, { error: '任务不存在或已过期' }, 404);
        return json(res, { finished: job.finished, total: job.total, done: job.done, results: job.results, dir: job.dir, error: job.error });
      }

      if (p === '/api/circles' && !POST && !DEL) { const d = await ensureCirclesLoaded(); return json(res, { ...d, sync: syncState }); }
      if (p === '/api/circles/sync' && POST) { syncMem = null; const d = await ensureCirclesLoaded(true); return json(res, { ...d, sync: syncState }); }
      if (p === '/api/circles' && POST) { const d = await saveCircleRemote(normCircle(body.name), body.note); return json(res, { ...d, sync: syncState }); }
      if (p === '/api/circles' && DEL) { const d = await deleteCircleRemote(normCircle(url.searchParams.get('name'))); return json(res, { ...d, sync: syncState }); }
      if (p === '/api/circles/repos' && POST) { const d = await editCircleReposRemote(normCircle(body.name), body.repos || [], body.op === 'remove' ? 'remove' : 'add'); return json(res, { ...d, sync: syncState }); }
      if (p === '/api/graph/plan' && (req.method === 'GET' || req.method === 'PATCH')) {
        try {
          let data = await ensureGraphsLoaded();
          if (req.method === 'PATCH') {
            const { snapshot, key, changes } = body;
            if (!changes || typeof changes !== 'object' || !Object.keys(changes).length) throw bad('缺少修改内容');
            const valid = planFields(changes);
            if (changes.status === normStepStatus(changes.status)) valid.status = changes.status;
            for (const field of ['planDate', 'track', 'minutes', 'status']) {
              if (changes[field] === null) valid[field] = undefined;
            }
            if (Object.keys(changes).some(k => !Object.hasOwn(valid, k))) throw bad('日期、分钟数、赛道或状态无效');
            data = await mutateGraphs(d => {
              const graph = Object.hasOwn(d.snapshots, snapshot) && d.snapshots[snapshot];
              const node = graph && Object.hasOwn(graph.nodes, key) && graph.nodes[key];
              if (!node || node.kind !== 'step') throw bad('任务已移除，请刷新');
              Object.assign(node, valid);
            });
          }
          return json(res, { snapshots: data.snapshots, current: data.current,
            stale: graphMem.t === 0 || graphRevalidating, pending: graphsDirty() });
        } catch (e) { return json(res, { error: e.message }, 400); }
      }
      if (p === '/api/graph' && !POST) {
        const d = await ensureGraphsLoaded();
        const cur = curSnap(d);
        return json(res, graphPayload(d));
      }
      if (p === '/api/graph' && POST) {
        try {
          const d = await writeCurGraph(body);
          const cur = curSnap(d);
          return json(res, graphPayload(d));
        } catch (e) { return json(res, { error: '图库写入云端失败：' + e.message }, 502); }
      }
      if (p === '/api/graph/switch' && POST) {
        try {
          const name = normSnapName(body.name);
          const d = await mutateGraphs(data => {
            if (!data.snapshots[name]) data.snapshots[name] = { nodes: {}, edges: [] };
            data.current = name;
          });
          const cur = curSnap(d);
          return json(res, graphPayload(d));
        } catch (e) { return json(res, { error: e.message }, 400); }
      }
      if (p === '/api/graph/seed-opflows' && POST) {
        try {
          const d = await mutateGraphs(data => {
            const seeds = opflowSeeds();
            for (const name of Object.keys(seeds)) {
              const old = data.snapshots[name];
              if (!old || !Object.keys(old.nodes || {}).length) data.snapshots[name] = seeds[name];
            }
            if (!data.snapshots[data.current] || !Object.keys(curSnap(data).nodes || {}).length) data.current = 'SOP·全生命周期总图';
          });
          return json(res, graphPayload(d));
        } catch (e) { return json(res, { error: 'SOP 快照写入云端失败：' + e.message }, 502); }
      }
      if (p === '/api/graph/drop' && POST) {
        try {
          const name = normSnapName(body.name);
          const d = await mutateGraphs(data => {
            if (Object.keys(data.snapshots).length <= 1) throw bad('至少保留一个快照');
            delete data.snapshots[name];
            if (data.current === name) data.current = Object.keys(data.snapshots)[0];
          });
          const cur = curSnap(d);
          return json(res, graphPayload(d));
        } catch (e) { return json(res, { error: e.message }, 400); }
      }
      if (p === '/api/dispatch' && POST) {
        try { return json(res, await dispatchRequirement(body)); }
        catch (e) { return json(res, { error: e.message }, e.status || 500); }
      }

      if (p === '/api/models/resources' && req.method==='GET') {
        if(req.headers.authorization?.startsWith('Bearer ') || (!settings().accessPass&&!siteGate.localBypass(req)))
          return json(res,{error:'仅限工作台管理员'},403);
        const resources=cloudResources.current();
        return resources?json(res,resources):json(res,{error:'暂无云服务器采样'},503);
      }
      if (p === '/api/models/routes' && (POST || req.method==='GET')) {
        if (hasBearer || req.headers.authorization?.startsWith('Bearer ') || (!settings().accessPass&&!siteGate.localBypass(req)))
          return json(res,{error:'仅限工作台管理员'},403);
        const app=url.searchParams.get('app');
        if(!POST && url.searchParams.has('overview') && ['gpm','vt'].includes(app)){
          try{return json(res,await quotaOverview.get(url.searchParams.get('overview')==='refresh'));}
          catch{return json(res,{error:'额度快照暂不可用'},503);}
        }
        if(app==='gpm'&&POST&&body.action==='free-text'){
          if(!siteGate.localBypass(req))return json(res,{error:'仅限服务器本机'},403);
          try{return json(res,await routing.freeText(modelRouter.route,body.prompt));}
          catch(e){return json(res,{error:'免费文字请求未完成'},e.exhausted?429:e.status===400?400:503);}
        }
        if(app==='gpm'&&POST&&body.action==='arm'){
          if(!siteGate.localBypass(req))return json(res,{error:'仅限服务器本机'},403);
          return json(res,getCoreApi().probe.arm(body.id));
        }
        try{
          const data=await modelRouter.admin(app,POST?body:null);
          const q=await routeQuota().catch(()=>null);
          const policy=readBinding();
          let trends;
          try{trends=videoLedger.trends(await currentLogin(),await modelRouter.cliHistory());}catch{}
          return json(res,{...data,trends,pauseReason:magpie.pauseReason(policy),diagnostic:app==='gpm'?getCoreApi().probe.status():undefined,policy,limit:null,used:usageToday()['distill-magpie']||0,
            quota:q?{models:q.models,credits:q.credits,asOf:q.asOf,synced:q.ledger.synced&&!q.ledger.partial}:null});
        }catch(e){return json(res,{error:e.status===400?e.message:'线路管理暂不可用'},e.status||503);}
      }
      if (p === '/api/models/magpie' && (POST || req.method==='GET')) {
        if (!settings().accessPass && !siteGate.localBypass(req)) return json(res,{error:'需要工作台登录'},403);
        try { return json(res,await distillGateway.handle(POST?body:null)); }
        catch(e){ return json(res,{error:e.status===400?e.message:'Magpie 操作失败，请检查本机网关和 WorkBuddy 插件'},e.status||503); }
      }
      if (p === '/api/models' && !POST) {
        const used = usageToday();
        const cliPub = cliProviders().map(pr => ({ id: pr.id, name: pr.name, baseUrl: pr.baseUrl, models: pr.models || [], freeModels: pr.freeModels || [], defaultModel: pr.defaultModel || '', enabled: true, free: pr.free, dailyLimit: pr.dailyLimit, usedToday: used[pr.id] || 0, autoOff: '', hasKey: true, keyHint: 'cli', cli: true }));
        return json(res, { providers: [...cliPub, ...models().providers.map(pr => ({ id: pr.id, name: pr.name, baseUrl: pr.baseUrl, models: pr.models || [], freeModels: allowedModels(pr), defaultModel: pr.defaultModel || '', enabled: pr.enabled !== false, free: pr.free === true, dailyLimit: pr.dailyLimit ?? 100, usedToday: used[pr.id] || 0, autoOff: pr.autoOff || '', hasKey: !!pr.apiKey, keyHint: pr.apiKey ? pr.apiKey.slice(-4) : '' }))] });
      }
      if (p === '/api/models' && POST) {
        const m = models();
        const e = m.providers.find(x => x.id === body.id);
        if (!e) return json(res, { error: '未知 provider：' + body.id }, 404);
        if (body.name) e.name = String(body.name).slice(0, 40);
        if (body.baseUrl) {
          if (!/^https:\/\//.test(String(body.baseUrl))) return json(res, { error: 'baseUrl 必须是 https' }, 400);
          e.baseUrl = String(body.baseUrl).trim();
        }
        if (body.apiKey) e.apiKey = String(body.apiKey).trim();
        if (Array.isArray(body.models)) e.models = body.models.map(String).map(s => s.trim()).filter(Boolean).slice(0, 50);
        if (body.defaultModel) e.defaultModel = String(body.defaultModel).trim();
        if (body.enabled != null) { e.enabled = !!body.enabled; if (e.enabled) delete e.autoOff; }
        if (body.free != null) e.free = !!body.free;
        if (Array.isArray(body.freeModels)) e.freeModels = body.freeModels.map(String).map(s => s.trim()).filter(Boolean).slice(0, 50);
        if (body.dailyLimit != null) e.dailyLimit = Math.max(0, Math.min(100000, Math.floor(Number(body.dailyLimit) || 0)));
        writeJson(MODELS_FILE, m);
        return json(res, { ok: true });
      }
      /* 一键测活：全部供应商×全部模型并行 ping（3 token 成本可忽略），25s 超时。
         不设免费门——用户要的就是知道哪些能用，付费模型一次 ping 成本远低于一分钱 */
      if (p === '/api/models/testall' && POST) {
        const jobs = [];
        for (const e of models().providers.filter(x => x.enabled && !x.cli)) {
          if (!e.apiKey) { jobs.push(Promise.resolve({ pid: e.id, mid: '(未填Key)', ok: false, ms: 0, error: '未配置 API Key' })); continue; }
          for (const mid of (e.models || []).slice(0, 8)) {
            jobs.push((async () => {
              const t0 = Date.now();
              try {
                const r = await fetch(String(e.baseUrl).replace(/\/$/, '') + '/chat/completions', {
                  method: 'POST',
                  signal: AbortSignal.timeout(25000),
                  headers: { Authorization: 'Bearer ' + e.apiKey, 'Content-Type': 'application/json' },
                  body: JSON.stringify({ model: mid, messages: [{ role: 'user', content: '好' }], max_tokens: 3 }),
                });
                const d = await r.json().catch(() => null);
                const msg = d && d.choices && d.choices[0] && d.choices[0].message;
                const err = d && d.error;
                if (msg) return { pid: e.id, mid, ok: true, ms: Date.now() - t0 };
                return { pid: e.id, mid, ok: false, ms: Date.now() - t0, error: String((err && (err.message || err.code)) || JSON.stringify(d)).slice(0, 120) };
              } catch (ex) { return { pid: e.id, mid, ok: false, ms: Date.now() - t0, error: String(ex.message).slice(0, 120) }; }
            })());
          }
        }
        const results = await Promise.all(jobs);
        const out = {};
        for (const r of results) {
          out[r.pid] = out[r.pid] || {};
          out[r.pid][r.mid] = { ok: r.ok, ms: r.ms, error: r.error || '' };
        }
        return json(res, { results: out, at: Date.now() });
      }

      if (p === '/api/models/test' && POST) {
        const e = models().providers.find(x => x.id === body.id);
        if (!e) return json(res, { error: '未知 provider' }, 404);
        if (!e.apiKey) return json(res, { error: '这个 provider 还没填 API Key' }, 400);
        if (e.free !== true) return json(res, { error: '先勾选「只用免费额度」再测试（测试调用同样可能计费）' }, 400);
        const model = String(body.model || e.defaultModel || '');
        if (!allowedModels(e).includes(model)) return json(res, { error: '只能测试「允许调用的免费模型」里的模型' }, 400);
        bumpUsage(e.id);
        const t0 = Date.now();
        try {
          const out = await chatOnce(e, model, [{ role: 'user', content: '只回复 OK' }], { maxTokens: 300 });
          return json(res, { ok: true, ms: Date.now() - t0, sample: out.slice(0, 60) });
        } catch (err) { return json(res, { ok: false, ms: Date.now() - t0, error: err.message }); }
      }

      if (p === '/api/skills' && !POST) {
        return json(res, await ensureSkillsLoaded());
      }
      if (p === '/api/skills' && (POST || req.method === 'PUT')) {
        return json(res, await saveSkills(body));
      }
      if (p === '/api/skills/community') {
        const force = url.searchParams.get('refresh') === '1';
        return json(res, { skills: await communitySkills(force), at: commAt });
      }
      if (p === '/api/chat' && POST) {
        const history = Array.isArray(body.messages) ? body.messages : [];
        if (!history.length) return json(res, { error: '没有对话内容' }, 400);
        return json(res, await agentChat(history, { providerId: body.providerId, model: body.model }));
      }
      if (p === '/api/search' && POST) {
        const core = getCoreApi();
        await core.ensureReady();
        const owner = await currentLogin();
        const search = require('./core-api/search').createSearch({
          pool: core.pool, listRepos,
          videoIndex: () => videoHistory.index(owner),
          chatWithFallback, parseJsonLoose,
        });
        return json(res, await search.search(body));
      }
      if (p === '/api/chat/action' && POST) {
        return json(res, await runAction(String(body.type || ''), String(body.repo || '')));
      }

      if (p === '/api/generate' && POST) {
        const prompt = String(body.prompt || '').trim();
        if (!prompt) return json(res, { error: '请先描述需求' }, 400);
        const nm = body.name ? String(body.name).trim() : '';
        if (nm) {
          if (!NAME_RE.test(nm)) return json(res, { error: '项目名非法（只能用字母数字 . _ -）' }, 400);
          const dir = path.join(resolveDir(settings().projectsDir, settings().projectsDir), nm);
          if (fs.existsSync(dir)) return json(res, { error: '「' + nm + '」已经存在：' + dir + '。换个名字，或先删掉旧的本地项目' }, 400);
        }
        const job = startGenJob(prompt.slice(0, 4000), nm, { providerId: body.providerId, model: body.model });
        return json(res, { job: job.id });
      }
      if (p === '/api/generate') {
        const job = genJobs.get(url.searchParams.get('job'));
        if (!job) return json(res, { error: '任务不存在或已过期' }, 404);
        return json(res, genJobs.state(job));
      }
      if (p === '/api/projects' && !POST && !DEL) return json(res, staged());
      if (p === '/api/projects/file') {
        const pr = staged().projects.find(x => x.name === url.searchParams.get('name'));
        if (!pr) return json(res, { error: '项目不存在' }, 404);
        const rel = safeRel(url.searchParams.get('path'));
        if (!rel) return json(res, { error: '路径非法' }, 400);
        const fp = path.join(pr.dir, rel);
        if (!fp.startsWith(pr.dir + path.sep)) return json(res, { error: '路径非法' }, 400);
        return json(res, { path: rel, content: fs.readFileSync(fp, 'utf8').slice(0, 200000) });
      }
      if (p === '/api/projects/push' && POST) {
        const nm = String(body.name || '');
        if (!staged().projects.find(x => x.name === nm)) return json(res, { error: '没有这个待推送项目：' + nm }, 404);
        const job = pushJobs.start(emit => pushProjectWork(nm, body, emit), '推送任务已创建');
        return json(res, { job: job.id });
      }
      if (p === '/api/projects/push') {
        const job = pushJobs.get(url.searchParams.get('job'));
        if (!job) return json(res, { error: '任务不存在或已过期' }, 404);
        return json(res, pushJobs.state(job));
      }
      if (p === '/api/projects' && DEL) {
        const name = String(url.searchParams.get('name') || '');
        const st = staged();
        const pr = st.projects.find(x => x.name === name);
        if (!pr) return json(res, { error: '项目不存在' }, 404);
        const base = path.resolve(settings().projectsDir);
        if (!pr.dir.startsWith(base + path.sep)) return json(res, { error: '目录不在项目根目录内，拒绝删除' }, 400);
        fs.rmSync(pr.dir, { recursive: true, force: true });
        st.projects = st.projects.filter(x => x.name !== name);
        writeJson(STAGED_FILE, st);
        return json(res, { ok: true });
      }

      if (p === '/api/settings' && POST) {
        const s = settings();
        if (body.cloneDir) s.cloneDir = resolveDir(body.cloneDir, s.cloneDir);
        if (body.projectsDir) s.projectsDir = resolveDir(body.projectsDir, s.projectsDir);
        writeJson(SETTINGS_FILE, s);
        return json(res, s);
      }

      /* ---- 蓝海工作流总控台 ----
         一条链：找赛道→挖痛点→竞品背调→立项评审→规格开发→上架→运营。
         工具调用走白名单命令模板（项目名正则校验+文件存在性校验），拒绝任意 shell。 */
      if (p === '/api/flow/state') {
        return json(res, { tools: flowScanTools(), tracks: tracksStore().tracks });
      }
      if (p === '/api/flow/track' && POST) {
        const st = tracksStore();
        if (body.op === 'create') {
          const name = String(body.name || '').trim().slice(0, 40);
          if (!name) return json(res, { error: '赛道名不能为空' });
          if (st.tracks.some(t => t.name === name)) return json(res, { error: '同名赛道已存在' });
          const t = { id: crypto.randomUUID().slice(0, 8), name, stage: 0, note: '', created: Date.now(), updated: Date.now() };
          st.tracks.push(t);
          saveTracks(st);
          return json(res, { ok: true, track: t, tracks: st.tracks });
        }
        if (body.op === 'update') {
          const t = st.tracks.find(x => x.id === String(body.id || ''));
          if (!t) return json(res, { error: '赛道不存在' });
          if (typeof body.stage === 'number' && body.stage >= 0 && body.stage <= 6) t.stage = body.stage;
          if (typeof body.note === 'string') t.note = body.note.slice(0, 500);
          t.updated = Date.now();
          saveTracks(st);
          return json(res, { ok: true, track: t, tracks: st.tracks });
        }
        if (body.op === 'delete') {
          st.tracks = st.tracks.filter(x => x.id !== String(body.id || ''));
          saveTracks(st);
          return json(res, { ok: true, tracks: st.tracks });
        }
        return json(res, { error: '未知操作' }, 400);
      }
      if (p === '/api/flow/run' && POST) {
        return json(res, flowRun(String(body.kind || ''), body));
      }
      if (p === '/api/flow/jobresult' && POST) {
        const job = await labKv.get('flowjob_' + String(body.job || ''), 'json');
        if (!job) return json(res, { done: true, missing: true, tail: '' });
        return json(res, job);
      }

      /* ---- 想法管线演练场 ---- */
      if (p === '/api/lab/config') {
        if (Date.now() - labProbeAt > 600e3) void probeLabProviders();
        const cat = labCatalog().map(pr => ({ ...pr, probe: labProbe[pr.id] || { state: 'probing' } }));
        const login = await currentLogin();
        return json(res, { token: { ok: !!login, user: login }, catalog: cat });
      }
      if (p === '/api/lab/say' && POST) {
        const { processIdea, processReview } = await labPipeline();
        const runPipe = (env, text, sk, replyFn) => reviewMode ? processReview(env, text, replyFn) : processIdea(env, text, sk, replyFn);
        const env = labEnv(body);
        const sayCtl = new AbortController();
        env._signal = sayCtl.signal;
        /* socket 级监听:连接真断且响应未完结 → 中止管线杀 pi;落日志取证 */
        req.socket.on('close', () => {
          if (!res.writableFinished) {
            try { fs.appendFileSync(require('path').join(__dirname, 'server.log'), '\n[abort] ' + new Date().toISOString() + ' 连接中断,中止管线'); } catch {}
            sayCtl.abort();
          }
        });
        const t0 = Date.now();
        /* 技能注入：skillIds 手动指定 → 角色设定作为独立上下文传给管线；
           未指定 → 自动模式：把全部角色技能目录交给模型，由它按想法意图自选至少一名顶级角色 */
        let skillCtx = '';
        try {
          const sk = await ensureSkillsLoaded();
          if (Array.isArray(body.skillIds) && body.skillIds.length) {
            const picked = sk.skills.filter(x => body.skillIds.includes(x.id));
            if (picked.length) skillCtx = picked.map(x => '【' + x.name + '】' + x.content).join('\n\n');
          } else {
            const roles = sk.skills.filter(x => String(x.id || '').startsWith('role-'));
            if (roles.length) {
              skillCtx = '【角色选择指令】用户没有手动指定角色。你必须先判断这条想法属于什么意图领域，再从以下顶级角色中选出最对口的 1 名（最多 2 名），以该角色的专业视角、方法论和口吻起草 issue_body，并在 issue_body 末尾的「## 执行者须知」小节原文注入所选角色的完整设定。reason 字段里注明你选了哪个角色。\n\n可选角色：\n'
                + roles.map(x => '【' + x.name + '】' + x.content).join('\n\n');
            }
          }
        } catch {}
        const ideaText = String(body.text || '');
        const reviewMode = body.mode === 'review';
        const attachDraft = async rep => {
          if (rep.kind !== 'card') return;
          const act = (rep.payload.elements || []).find(e => e.tag === 'action');
          const id = act && act.actions[0] && act.actions[0].value && act.actions[0].value.id;
          if (!id) return;
          rep.draft = (await labKv.get('draft_' + id, 'json')) || (await labKv.get('review_' + id, 'json'));
        };
        /* 流式模式：SSE 把模型 token 增量和最终回复实时推给页面 */
        if (body.stream) {
          res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-store', 'Connection': 'keep-alive' });
          const send = o => { try { res.write('data: ' + JSON.stringify(o) + '\n\n'); } catch {} };
          env._onDelta = t => send({ t: 'delta', text: t });
          try {
            await runPipe(env, ideaText, skillCtx, async (kind, payload) => {
              const rep = { kind, payload };
              await attachDraft(rep);
              send({ t: kind, payload: rep.payload, draft: rep.draft });
            });
            spawnIdeaGraph(env, ideaText).catch(() => {});
            send({ t: 'meta', meta: { llm: env._llm || null, provider: env._provider, pickedFree: env._pickedFree, latencyMs: Date.now() - t0 } });
            send({ t: 'done' });
          } catch (e) { send({ t: 'error', error: e.message }); }
          return res.end();
        }
        const replies = [];
        await runPipe(env, ideaText, skillCtx, async (kind, payload) => { replies.push({ kind, payload }); });
        for (const rep of replies) await attachDraft(rep);
        spawnIdeaGraph(env, ideaText).catch(() => {});
        return json(res, {
          replies, dry: false,
          meta: { llm: env._llm || null, provider: env._provider, pickedFree: env._pickedFree, latencyMs: Date.now() - t0 },
        });
      }
      if (p === '/api/lab/action' && POST) {
        const actT0 = Date.now();
        const actName = body.value && body.value.a;
        res.on('finish', () => { try { fs.appendFileSync(require('path').join(__dirname, 'server.log'), '\n[action] ' + new Date().toISOString() + ' ' + actName + ' status=' + res.statusCode + ' ' + (Date.now() - actT0) + 'ms'); } catch {} });
        const { handleCardAction, reclassify, reviewPass, reviewNarrow } = await labPipeline();
        const env = labEnv(body);
        const t0 = Date.now();
        const ret = await handleCardAction(env, { value: body.value }, '你（看板）', {});
        if (ret.toast && ret.toast.reviewJob) {
          /* 评审异步任务：通过转规格/缩范围重评都是慢 LLM 调用，立即返回 pending 后台跑 */
          const rj = ret.toast.reviewJob;
          const jobId = rj.id + '_' + Date.now();
          (async () => {
            try {
              const card = rj.kind === 'rv_pass' ? await reviewPass(env, rj.id) : await reviewNarrow(env, rj.id, rj.note);
              let draft = null;
              if (card) {
                const act = (card.elements || []).find(e => e.tag === 'action');
                const did = act && act.actions[0] && act.actions[0].value && act.actions[0].value.id;
                if (did) draft = (await labKv.get('draft_' + did, 'json')) || (await labKv.get('review_' + did, 'json'));
              }
              await labKv.put('altjob_' + jobId, JSON.stringify({ done: true, card, draft, ts: Date.now() }));
            } catch (e) {
              try { await labKv.put('altjob_' + jobId, JSON.stringify({ done: true, error: String(e && e.message || e), ts: Date.now() })); } catch {}
            }
          })();
          return json(res, { pending: jobId, reviewKind: rj.kind });
        }
        if (ret.toast && ret.toast.reclassify) {
          /* 改派异步化:pi重起草要30-95秒,同步等待必然超时假死。
             立即返回pending,后台跑完存KV,前端轮询取结果 */
          const rc = ret.toast.reclassify;
          const jobId = rc.id + '_' + Date.now();
          (async () => {
            try {
              const card = await reclassify(env, rc.id, rc.repo);
              let draft = null;
              if (card) {
                const act = (card.elements || []).find(e => e.tag === 'action');
                const id = act && act.actions[0] && act.actions[0].value && act.actions[0].value.id;
                draft = id ? await labKv.get('draft_' + id, 'json') : null;
              }
              await labKv.put('altjob_' + jobId, JSON.stringify({ done: true, card, draft, ts: Date.now() }));
            } catch (e) {
              try { await labKv.put('altjob_' + jobId, JSON.stringify({ done: true, error: String(e && e.message || e), ts: Date.now() })); } catch {}
            }
          })();
          return json(res, { pending: jobId, repo: rc.repo });
        }
        return json(res, ret);
      }

      if (p === '/api/lab/altresult' && POST) {
        const key = 'altjob_' + String(body.job || '');
        const job = await labKv.get(key, 'json');
        if (!job) return json(res, { done: false });
        if (job.done) await labKv.delete(key);
        return json(res, job);
      }

      return json(res, { error: 'not found' }, 404);
    }

    if (p === '/legacy/lab' || p === '/legacy/flow' || p === '/legacy/drafts-income') {
      const file = p === '/legacy/lab' ? path.join(__dirname, 'cloud', 'test-ui.html')
        : p === '/legacy/flow' ? path.join(__dirname, 'cloud', 'flow.html')
        : path.join(__dirname, 'docs', 'draft-income.html');
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
      return res.end(fs.readFileSync(file));
    }

        /* React 版（web/dist）为主，旧单文件版留 /legacy 对照回退 */
    if (p === '/briefing' || p === '/briefing/' || p === '/admin/models' || p === '/admin/vt' || p === '/admin/shop' || p === '/jobs' || p === '/jobs/' || p === '/jobs/practice' || p === '/jobs/practice/' || p === '/lab' || p === '/flow' || p === '/drafts/income' || p === '/' || p === '/index.html' || p === '/drafts' || p === '/drafts/' || p === '/drafts/tech' || p === '/blue' || p === '/blue/' || p === '/travel' || p === '/travel/' || p === '/video' || p === '/video/' || p === '/pools' || p === '/pools/' || p === '/quests' || p === '/quests/' || p === '/ideas' || p === '/ideas/' || p === '/radar' || p === '/radar/' || p === '/m' || p === '/m/') {
      const dist = path.join(__dirname, 'web', 'dist', 'index.html');
      const target = fs.existsSync(dist) ? dist : path.join(__dirname, 'index.html');
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
      return res.end(fs.readFileSync(target));
    }
    if (p === '/legacy' || p === '/legacy.html') {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
      return res.end(fs.readFileSync(path.join(__dirname, 'index.html')));
    }
    if (p === '/favicon.svg' || p.startsWith('/assets/')) {
      const fp = path.join(__dirname, 'web', 'dist', p);
      if (!fp.startsWith(path.join(__dirname, 'web', 'dist')) || !fs.existsSync(fp) || fs.statSync(fp).isDirectory()) {
        return json(res, { error: 'not found' }, 404);
      }
      const mime = { '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.woff2': 'font/woff2', '.html': 'text/html' }[path.extname(fp)] || 'application/octet-stream';
      res.writeHead(200, { 'Content-Type': mime, 'Cache-Control': 'public, max-age=31536000, immutable' });
      return res.end(fs.readFileSync(fp));
    }
    json(res, { error: 'not found' }, 404);
  } catch (e) {
    const out = { error: redact(e.message) };
    if (e.status === 401) out.needAuth = true;
    json(res, out, e.status || 500);
  }
});

/* 绑定地址可配：默认仅本机。公网绑定(BIND_HOST=0.0.0.0)必须配 accessPass，否则拒绝启动——
   看板持有GitHub写权限token，裸奔等于把仓库钥匙挂大街上 */
const BIND_HOST = process.env.BIND_HOST || '127.0.0.1';
if (!/^127\.|^::1$|^localhost$/.test(BIND_HOST) && !String(settings().accessPass || '')) {
  console.error('拒绝启动：公网绑定(' + BIND_HOST + ')但未配 accessPass。请在 ~/.repo-board/settings.json 配置访问口令后再启动。');
  process.exit(1);
}
server.listen(PORT, BIND_HOST, () => {
  if (settings().accessPass || fs.existsSync(path.join(CONF_DIR + '-jobs', 'clean-jobs-cities.json'))) {
    server.once('close', cleanJobs.scheduleCities());
  }
  console.log(`repo-board: http://127.0.0.1:${PORT}`);
  ensureConf();
  if(!fs.existsSync(renderKey)) fs.writeFileSync(renderKey,require('node:crypto').randomBytes(32).toString('hex'),{flag:'wx',mode:0o600});
  if(process.platform==='linux')routing.listenVT(CONF_DIR,modelRouter.route,{qaAvailability:modelRouter.qaAvailability})
    .catch(()=>console.warn('VT 本机模型接口未启动'));
  draftImages.start(draftDir,imageSettings,()=>bumpUsage('draft-images'));
  draftSync?.start();
  videoLedger.start();
  if(process.platform==='linux'){
    cloudResources.start();
    require('./codex-notify').start({
      load:()=>readJson(codexAlerts,null),
      save:state=>writeJson(codexAlerts,state),
      snapshot:briefingSnapshot,
      watch:xWatch,
      deliver:deliverOwner
    });
  }
  quotaOverview.start();
  taskPools.start();
  try { if (require('./core-api').shouldAutoStart() || require('./core-api').hasLocalMonitor()) void getCoreApi().start(); } catch (e) { console.warn('core-api 定时任务未启动:', e.message); }
  setInterval(relayTick,30000).unref();
  require('./daily-drafts').start({
    home: CONF_DIR,
    readCommits: repo => gh('GET', '/repos/' + repo + '/commits?per_page=30'),
    readChange: (repo,sha) => gh('GET', '/repos/' + repo + '/commits/' + sha),
    write:writeDraft,
    onSaved:()=>draftSync?.schedule(),
  });
  probeClis().then(() => console.log('CLI探测:', cliProvCache.map(p => p.id).join(' ') || '无本地CLI'));
});
