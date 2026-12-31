'use strict';

const assert = require('node:assert/strict');
const { test } = require('node:test');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const net = require('node:net');
const { execFileSync } = require('node:child_process');
const { normalizeProfile, getProfile, putProfile, history, projectProfile } = require('../core-api/owner-profile');

// All fixture values are synthetic. No real owner's biography, provenance, or
// finances may be loaded from the user's private profile file by these tests.
function fixture(value = 1234) {
  return { version: 1, profile: { statements: [
    { id: 'maxStartupCny', category: 'constraints', statement: 'Synthetic prior budget', kind: 'explicit', confidence: 1, source: 'synthetic declaration', asOf: '2025-01-01', value },
    { id: 'skills', category: 'skills', statement: 'Synthetic observation', kind: 'observation', confidence: 0.7, source: 'synthetic observation', asOf: null, value: ['frontend_engineering'] },
    { id: 'targetValidationDays', category: 'preferences', statement: 'Synthetic inference', kind: 'inference', confidence: 0.2, source: 'synthetic inference', asOf: null, value: 11 },
    { id: 'availableHoursPerWeek', category: 'resources', statement: 'Unknown synthetic availability', kind: 'unknown', confidence: null, source: null, asOf: null, value: null },
    { id: 'privateNarrative', category: 'private', statement: 'Not for projection', kind: 'explicit', confidence: 1, source: 'synthetic private source', asOf: null, value: 'not for projection' },
  ] } };
}

// Small transaction test double for boundary tests. The optional integration
// test below executes the same exported API and the actual migration on PG.
function testPool({ failInsert = false } = {}) {
  const committed = [];
  let lockQueue = Promise.resolve();
  let queries = 0, released = 0;
  const clone = row => JSON.parse(JSON.stringify(row));
  function select(sql) {
    const rows = [...committed].reverse().map(clone);
    if (sql.endsWith('LIMIT 1')) return { rows: rows.slice(0, 1) };
    if (/^SELECT revision/.test(sql)) return { rows };
    throw new Error('Unexpected pool query in test: ' + sql);
  }
  return {
    get queries() { return queries; }, get released() { return released; },
    async query(sql) { ++queries; return select(sql); },
    async connect() {
      let unlock, local, began = false;
      return {
        async query(sql, params) {
          ++queries;
          if (sql === 'BEGIN') { assert.equal(began, false); began = true; return { rows: [] }; }
          if (/pg_advisory_xact_lock/.test(sql)) {
            assert.ok(began);
            const previous = lockQueue;
            lockQueue = new Promise(resolve => { unlock = resolve; });
            await previous;
            return { rows: [] };
          }
          if (/^SELECT revision/.test(sql)) { assert.ok(unlock); return select(sql); }
          if (/^INSERT INTO owner_profile_revisions/.test(sql)) {
            assert.ok(unlock);
            if (failInsert) throw new Error('synthetic insert failure');
            const [revision, version, profile, digest, actor] = params;
            assert.equal(revision, (committed.at(-1)?.revision || 0) + 1);
            local = { revision, version, profile: JSON.parse(profile), digest, actor, created_at: '2025-01-01T00:00:00.000Z' };
            return { rows: [clone(local)] };
          }
          if (sql === 'COMMIT' || sql === 'ROLLBACK') {
            if (sql === 'COMMIT' && local) committed.push(local);
            local = null;
            began = false;
            if (unlock) { unlock(); unlock = null; }
            return { rows: [] };
          }
          throw new Error('Unexpected client query in test: ' + sql);
        },
        release() { assert.equal(began, false); ++released; },
      };
    },
  };
}

test('normalize: stable digest independent of object key order; confidence and explicit unknown are retained', () => {
  const a = normalizeProfile(fixture());
  const b = normalizeProfile({ profile: { statements: fixture().profile.statements.map(x => Object.fromEntries(Object.entries(x).reverse())) }, version: 1 });
  assert.equal(a.digest, b.digest);
  assert.match(a.digest, /^[a-f0-9]{64}$/);
  assert.equal(a.profile.statements[2].kind, 'inference');
  assert.equal(a.profile.statements[3].value, null);
  assert.equal(a.profile.statements[3].confidence, null);
  assert.notEqual(a.digest, normalizeProfile(fixture(2000)).digest);
});

test('reject malformed versions, duplicate claims, unsafe/mistyped values, invented unknown, bad date, and missing source', () => {
  const invalid = [
    { ...fixture(), version: 2 },
    { ...fixture(), uncontrolled: true },
    { version: 1, profile: { statements: [{ ...fixture().profile.statements[0], value: -1 }] } },
    { version: 1, profile: { statements: [{ ...fixture().profile.statements[0], value: 'not a number' }] } },
    { version: 1, profile: { statements: [{ ...fixture().profile.statements[0], confidence: NaN }] } },
    { version: 1, profile: { statements: [{ ...fixture().profile.statements[0], asOf: '2025-02-29' }] } },
    { version: 1, profile: { statements: [{ ...fixture().profile.statements[0], source: '' }] } },
    { version: 1, profile: { statements: [{ ...fixture().profile.statements[3], value: 12 }] } },
    { version: 1, profile: { statements: [fixture().profile.statements[0], fixture().profile.statements[0]] } },
    { version: 1, profile: { statements: [{ ...fixture().profile.statements[0], id: 'monthlyNetTarget', value: [100, 20] }] } },
  ];
  for (const raw of invalid) assert.throws(() => normalizeProfile(raw), e => e.status === 400);
});

test('projection contains structured allowed decisions only; no narrative, arbitrary custom claim, source or inference', () => {
  const raw = fixture();
  raw.profile.statements[1].value.push('synthetic_private_person');
  const normalized = normalizeProfile(raw);
  const result = projectProfile({ revision: 1, ...normalized });
  assert.equal(result.digest, normalized.digest);
  assert.equal(result.profile.statements.find(x => x.id === 'maxStartupCny').value, 1234);
  assert.equal(result.profile.statements.find(x => x.id === 'availableHoursPerWeek').value, null);
  assert.equal(result.profile.statements.find(x => x.id === 'privateNarrative'), undefined);
  assert.equal(result.profile.statements.find(x => x.id === 'targetValidationDays'), undefined);
  assert.deepEqual(result.profile.statements.find(x => x.id === 'skills').value, ['frontend_engineering']);
  const s = JSON.stringify(result);
  for (const secret of ['statement"', 'source"', 'asOf"', 'synthetic private source', 'Not for projection']) assert.ok(!s.includes(secret));
  assert.equal(projectProfile(null), null);
});

async function exerciseStorage(pool) {
  assert.equal(await getProfile(pool), null);
  assert.deepEqual(await history(pool), []);
  const first = await putProfile(pool, fixture(), { expectedRevision: 0, actor: 'synthetic owner' });
  assert.equal(first.revision, 1);
  assert.deepEqual(await getProfile(pool), first);
  await assert.rejects(putProfile(pool, fixture(999), { expectedRevision: 0, actor: 'synthetic owner' }), e => e.status === 409);
  await assert.rejects(putProfile(pool, fixture(), { actor: 'synthetic owner' }), e => e.status === 400);
  const settled = await Promise.allSettled([2000, 3000].map(value => putProfile(pool, fixture(value), { expectedRevision: 1, actor: 'synthetic correction' })));
  assert.equal(settled.filter(x => x.status === 'fulfilled').length, 1);
  const loser = settled.find(x => x.status === 'rejected');
  assert.equal(loser.reason.status, 409);
  const current = await getProfile(pool);
  assert.equal(current.revision, 2);
  assert.ok([2000, 3000].includes(current.profile.statements[0].value));
  const revisions = await history(pool);
  assert.deepEqual(revisions.map(r => r.revision), [2, 1]);
  assert.equal(revisions[1].profile.statements[0].value, 1234);
  assert.equal(revisions[1].actor, 'synthetic owner');
  assert.notEqual(revisions[1].digest, revisions[0].digest);
  assert.ok(revisions[0].createdAt);
}

test('storage boundary: initial null, append, stale CAS, concurrency, history', async () => {
  const pool = testPool();
  await exerciseStorage(pool);
  assert.equal(pool.released, 4);
});

test('invalid input is rejected before opening a connection; failed write rolls back/releases', async () => {
  const pool = testPool({ failInsert: true });
  await assert.rejects(putProfile(pool, fixture(-1), { expectedRevision: 0, actor: 'synthetic owner' }), e => e.status === 400);
  assert.equal(pool.queries, 0);
  await assert.rejects(putProfile(pool, fixture(), { expectedRevision: 0, actor: 'synthetic owner' }), /synthetic insert failure/);
  assert.equal(pool.released, 1);
  assert.equal(await getProfile(pool), null);
  assert.deepEqual(await history(pool), []);
});

function postgresBin() {
  const candidates = [process.env.TEST_PG_BIN, ...[17, 16, 15, 14, 13].map(n => `/usr/lib/postgresql/${n}/bin`)].filter(Boolean);
  return candidates.find(dir => ['initdb', 'pg_ctl'].every(bin => fs.existsSync(path.join(dir, bin))));
}
const PG_BIN = postgresBin();
async function freePort() {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => { const port = server.address().port; server.close(() => resolve(port)); });
  });
}

test('isolated real PG: migration is repeatable and exported CRUD/CAS works transactionally', { skip: !PG_BIN && 'PostgreSQL binaries unavailable; no connection to existing/production DB attempted' }, async () => {
  const { Pool } = require('../core-api/node_modules/pg');
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'gpm-owner-profile-test-'));
  const dir = path.join(tmp, 'db');
  let pool, started = false;
  try {
    execFileSync(path.join(PG_BIN, 'initdb'), ['-D', dir, '-U', 'postgres', '--auth=trust', '--no-locale', '-E', 'UTF8'], { stdio: 'pipe' });
    const port = await freePort();
    execFileSync(path.join(PG_BIN, 'pg_ctl'), ['-D', dir, '-o', `-p ${port} -k ${tmp} -c listen_addresses=127.0.0.1`, '-l', path.join(tmp, 'pg.log'), 'start', '-w'], { stdio: 'pipe', timeout: 60000 });
    started = true;
    // Only connect to the ephemeral cluster we just started, never defaults.
    pool = new Pool({ connectionString: `postgres://postgres@127.0.0.1:${port}/postgres`, max: 5 });
    const sql = fs.readFileSync(path.join(__dirname, '../core-api/migrations.sql'), 'utf8');
    await pool.query(sql);
    await pool.query(sql);
    await exerciseStorage(pool);
  } finally {
    if (pool) await pool.end();
    if (started) execFileSync(path.join(PG_BIN, 'pg_ctl'), ['-D', dir, 'stop', '-m', 'fast', '-w'], { stdio: 'pipe', timeout: 30000 });
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

// Optional local test dependency; this is PostgreSQL's actual engine compiled
// to WASM, not a SQL-matching mock. No package is installed by this test and
// there is no network or external DB connection. A one-connection adapter
// serializes clients; concurrent PostgreSQL connections are covered by the
// native PG test above whenever initdb/pg_ctl are available.
const PGLITE_MODULE = process.env.TEST_OWNER_PROFILE_PGLITE;
test('isolated PGlite real SQL: migration, CAS, history and correction round-trip', { skip: !PGLITE_MODULE && 'Set TEST_OWNER_PROFILE_PGLITE to an existing local PGlite module' }, async () => {
  const { PGlite } = require(PGLITE_MODULE);
  const db = new PGlite();
  let queue = Promise.resolve();
  const pool = {
    query: db.query.bind(db),
    async connect() {
      let release;
      const previous = queue;
      queue = new Promise(resolve => { release = resolve; });
      await previous;
      return { query: db.query.bind(db), release };
    },
  };
  try {
    const sql = fs.readFileSync(path.join(__dirname, '../core-api/migrations.sql'), 'utf8');
    await db.exec(sql);
    await db.exec(sql);
    await exerciseStorage(pool);
  } finally {
    await db.close();
  }
});
