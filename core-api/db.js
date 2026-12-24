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
  return new Pool({
    connectionString: resolveConnectionString(connectionString),
    max: Number(process.env.GPM_PG_POOL_MAX || 10),
    idleTimeoutMillis: 30000,
    connectionTimeoutMillis: 5000,
  });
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
