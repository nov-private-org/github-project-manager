'use strict';
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { Pool } = require('pg');

function resolveConnectionString(explicit) {
  if (explicit || process.env.GPM_PG_URL) return explicit || process.env.GPM_PG_URL;
  const file = path.join(os.homedir(), '.repo-board', 'db-conn.json');
  try {
    const parsed = JSON.parse(fs.readFileSync(file, 'utf8'));
    if (parsed && typeof parsed.url === 'string' && parsed.url) return parsed.url;
  } catch {}
  return 'postgres://gpm@127.0.0.1:5432/gpm';
}

function createPool(connectionString) {
  const pool = new Pool({
    connectionString: resolveConnectionString(connectionString),
    max: Number(process.env.GPM_PG_POOL_MAX || 10),
    idleTimeoutMillis: 30000,
    connectionTimeoutMillis: 5000,
  });
  // 后端重启/管理员终止连接时，pg 会在 Client 上发 'error'；不监听会触发
  // unhandled 'error' 事件直接打死整个 Node 进程。查询自身的错误仍由 await 正常抛出。
  pool.on('connect', client => {
    client.on('error', err => {
      if (err && err.code === '57P01') return; // 管理员终止连接，连接池会自动重建
      console.warn('[core-api] PG 连接异常:', err && err.message ? err.message : String(err));
    });
  });
  pool.on('error', err => console.warn('[core-api] PG 连接池异常:', err && err.message ? err.message : String(err)));
  return pool;
}

let migrated = new WeakMap();
function migrate(pool) {
  const key = pool;
  if (!migrated.has(key)) {
    const sql = fs.readFileSync(path.join(__dirname, 'migrations.sql'), 'utf8');
    migrated.set(key, pool.query(sql).catch(err => {
      migrated.delete(key);
      throw err;
    }));
  }
  return migrated.get(key);
}

module.exports = { createPool, migrate, resolveConnectionString };
