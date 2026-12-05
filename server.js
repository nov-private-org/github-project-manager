#!/usr/bin/env node
// 超轻量 GitHub 仓库看板服务端：零依赖，只做 gh CLI 的透传代理，本地不存任何数据
const http = require('http');
const { execFile } = require('child_process');
const fs = require('fs');
const path = require('path');

const PORT = process.env.PORT || 8935;

function ghInput(args, input, retries = 3) {
  return new Promise((resolve, reject) => {
    const p = execFile('gh', ['api', ...args], { maxBuffer: 64 * 1024 * 1024 }, (err, stdout, stderr) => {
      if (err) {
        if (retries > 1 && /EOF|ECONNRESET|ETIMEDOUT|socket hang up/i.test(stderr + err.message)) {
          setTimeout(() => ghInput(args, input, retries - 1).then(resolve, reject), 800);
        } else reject(new Error(stderr || err.message));
      } else resolve(stdout);
    });
    p.stdin.write(input);
    p.stdin.end();
  });
}


function gh(args, retries = 3) {
  return new Promise((resolve, reject) => {
    execFile('gh', ['api', ...args], { maxBuffer: 64 * 1024 * 1024 }, (err, stdout, stderr) => {
      if (err) {
        if (retries > 1 && /EOF|ECONNRESET|ETIMEDOUT|socket hang up/i.test(stderr + err.message)) {
          setTimeout(() => gh(args, retries - 1).then(resolve, reject), 800);
        } else reject(new Error(stderr || err.message));
      } else resolve(stdout);
    });
  });
}

function json(res, data, code = 200) {
  res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8', 'Access-Control-Allow-Origin': '*' });
  res.end(JSON.stringify(data));
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://x');
  try {
    // 仓库列表（实时从 GitHub 读）：个人仓库 + 所有组织仓库，本地不存任何数据
    if (url.pathname === '/api/repos') {
      const jq = '.[] | {name,full_name,private,fork,archived,description,topics,pushed_at,created_at,default_branch,language,size,open_issues_count,owner:.owner.login}';
      const out = await gh([
        'user/repos?affiliation=owner,collaborator,organization_member&per_page=100&sort=updated', '--paginate',
        '--jq', jq
      ]);
      const byName = new Map();
      for (const l of out.trim().split('\n').filter(Boolean)) {
        const r = JSON.parse(l);
        byName.set(r.full_name, r);
      }
      // 显式扫描每个组织（affiliation 会漏掉仅通过团队可见的组织仓库）
      const orgsOut = await gh(['user/orgs', '--jq', '.[].login']);
      const orgs = orgsOut.trim().split('\n').filter(Boolean);
      await Promise.all(orgs.map(async (org) => {
        try {
          const oout = await gh([`orgs/${org}/repos?per_page=100`, '--paginate', '--jq', jq]);
          for (const l of oout.trim().split('\n').filter(Boolean)) {
            const r = JSON.parse(l);
            if (!byName.has(r.full_name)) byName.set(r.full_name, r);
          }
        } catch (e) { /* 单个组织失败不阻塞整体 */ }
      }));
      return json(res, [...byName.values()]);
    }
    // 单个仓库的分支+每分支最近提交（GraphQL 一次拿全）
    if (url.pathname === '/api/branches') {
      const [owner, name] = (url.searchParams.get('repo') || '').split('/');
      const since = new Date(Date.now() - 90 * 864e5).toISOString();
      const query = `query{repository(owner:"${owner}",name:"${name}"){refs(refPrefix:"refs/heads/",first:100){nodes{name target{...on Commit{committedDate messageHeadline oid all:history(first:1){totalCount} recent:history(first:1,since:"${since}"){totalCount}}}}}}}`;
      const out = await gh(['graphql', '-f', `query=${query}`, '--jq', '.data.repository.refs.nodes']);
      return json(res, JSON.parse(out));
    }
    // 更新 description（写回 GitHub）
    if (url.pathname === '/api/description' && req.method === 'POST') {
      let body = '';
      for await (const c of req) body += c;
      const { repo, description } = JSON.parse(body);
      await gh(['-X', 'PATCH', `repos/${repo}`, '-f', `description=${description || ''}`]);
      return json(res, { ok: true });
    }
    // 更新 topics（写回 GitHub，整体替换）——用 --input 传 JSON body（老版 gh 不支持 names[]= 语法）
    if (url.pathname === '/api/topics' && req.method === 'POST') {
      let body = '';
      for await (const c of req) body += c;
      const { repo, topics } = JSON.parse(body);
      await ghInput(['-X', 'PUT', `repos/${repo}/topics`, '--input', '-'], JSON.stringify({ names: topics }));
      return json(res, { ok: true });
    }
    // 归档/取消归档（可逆）
    if (url.pathname === '/api/archive' && req.method === 'POST') {
      let body = '';
      for await (const c of req) body += c;
      const { repo, archived } = JSON.parse(body);
      await ghInput(['-X', 'PATCH', `repos/${repo}`, '--input', '-'], JSON.stringify({ archived: !!archived }));
      return json(res, { ok: true });
    }
    // 删除仓库（不可逆！）
    if (url.pathname === '/api/delete' && req.method === 'POST') {
      let body = '';
      for await (const c of req) body += c;
      const { repo } = JSON.parse(body);
      await gh(['-X', 'DELETE', `repos/${repo}`]);
      return json(res, { ok: true });
    }
    // 静态文件
    if (url.pathname === '/favicon.ico') { res.writeHead(204); return res.end(); }
    const fp = path.join(__dirname, url.pathname === '/' ? 'index.html' : url.pathname);
    if (fs.existsSync(fp) && fs.statSync(fp).isFile()) {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      return res.end(fs.readFileSync(fp));
    }
    json(res, { error: 'not found' }, 404);
  } catch (e) {
    json(res, { error: e.message }, 500);
  }
});
server.listen(PORT, '127.0.0.1', () => console.log(`repo-board: http://127.0.0.1:${PORT}`));
