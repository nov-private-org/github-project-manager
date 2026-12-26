#!/usr/bin/env node
// 把一个目录（如 ~/.repo-board）下的所有文件按相对路径导入云端 blobs 表。
// 只用 Node 内置模块 + psql，无需 npm 依赖。
// 用法: DATABASE_URL=postgres://... node docs/plan/postgres/migrate-to-db.js ~/.repo-board
'use strict';
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');
const {isPrivateKey}=require('../../../private-blob-policy');

const root = path.resolve(process.argv[2] || path.join(require('os').homedir(), '.repo-board'));
const url = process.env.DATABASE_URL;
if (isPrivateKey(root)) { console.error('拒绝导入本机私有路由目录'); process.exit(1); }
if (!url) { console.error('缺少 DATABASE_URL'); process.exit(1); }

function q(sql) {
  const env = Object.assign({}, process.env, { PGCLIENTENCODING: 'UTF8', LC_ALL: 'C' });
  const r = spawnSync('psql', ['-X', '-q', '-t', '-A', '-v', 'ON_ERROR_STOP=1', '-d', url], {
    input: sql, encoding: 'utf8', env, maxBuffer: 64 * 1024 * 1024, timeout: 60000,
  });
  if (r.status !== 0) throw new Error((r.stderr || r.error || '').toString().trim());
  return r.stdout;
}
const s = v => "'" + String(v).replace(/'/g, "''") + "'";

function walk(dir, base = '') {
  let out = [];
  for (const name of fs.readdirSync(dir)) {
    const full = path.join(dir, name);
    const key = base ? base + '/' + name : name;
    if (key === 'db-conn.json' || key === 'db.json' || isPrivateKey(key)) continue;
    const st = fs.lstatSync(full);
    if (st.isSymbolicLink() || (!st.isDirectory()&&!st.isFile())) continue;
    if (st.isDirectory()) out = out.concat(walk(full, key));
    else out.push({ key, full });
  }
  return out;
}

const files = walk(root);
let lines = ['BEGIN;'];
for (const f of files) {
  const b64 = fs.readFileSync(f.full).toString('base64');
  lines.push(`INSERT INTO blobs(key,content,encoding,size,updated_at) VALUES (${s(f.key)},${s(b64)},'base64',${fs.statSync(f.full).size},now())
    ON CONFLICT (key) DO UPDATE SET content=EXCLUDED.content, size=EXCLUDED.size, updated_at=now();`);
}
lines.push('COMMIT;');
q(lines.join('\n'));
console.log('导入完成:', files.length, '个文件,', files.reduce((n, f) => n + fs.statSync(f.full).size, 0), '字节');
console.log('图片/二进制文件:', files.filter(f => /\.(png|jpg|jpeg|webp|gif|mp3|mp4)$/i.test(f.key)).length);
