'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');

test('cold cache retries asynchronously from epoch, then advances the cursor', async () => {
  const sql = [];
  let tick, sync = 0;
  const context = {
    require: name => name === 'fs' ? { ...fs } : require(name),
    module: {}, process: { env: { DBSTORE_QUIET: '1' } }, Buffer,
    console: { warn() {}, error: console.error },
    setInterval(fn) { tick = fn; return { unref() {} }; },
  };
  vm.runInNewContext(fs.readFileSync(require.resolve('../dbstore'), 'utf8') +
    '\npatch = () => {}; psql = (...args) => mock(...args);', context);
  context.mock = (query, asyncMode) => {
    if (!asyncMode) { sync++; throw new Error('timeout'); }
    sql.push(query);
    return query.includes('content') ? 'sample|YQ==' : 'sample';
  };
  const state = context.module.exports.attach('/tmp', 'unused');
  tick();
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(sync, 1);
  assert.equal(state.count(), 1);
  assert.match(sql[0], /1970-01-01/);
  await state.refresh();
  assert.doesNotMatch(sql[2], /1970-01-01/);
});

test('device ledgers and router socket stay local, and stale refresh cannot undo edits', async () => {
  const context = { require, module: {}, process: { env: { DBSTORE_QUIET: '1' } }, Buffer,
    console, setInterval: () => ({ unref() {} }) };
  vm.runInNewContext(fs.readFileSync(require.resolve('../dbstore'), 'utf8') +
    '\npatch = () => {}; psql = (...args) => mock(...args);', context);
  const reads = [];
  context.mock = sql => {
    if (!sql.startsWith('SELECT key')) return '';
    reads.push(sql);
    if (!sql.includes('content')) return 'gone';
    if (sql.includes('updated_at')) {
      context.putRaw('new', Buffer.from('value'));
      context.delRaw('gone');
    }
    return 'magpie/usage.jsonl|YQ==\ngone|YQ==';
  };
  const state = context.module.exports.attach('/tmp/board', 'unused');
  assert.equal(state.count(), 1);
  assert.equal(context.inDir('/tmp/board/private-router/vt.sock'), false);
  assert.equal(context.inDir('/tmp/board/magpie/plugin-auth.json'), false);
  assert.equal(context.inDir('/tmp/board/magpie-distill-linux.json'), true);
  assert.equal(context.getRaw('magpie/quotas.json'), null);
  await state.refresh();
  assert.deepEqual([...context.listKeys()], ['new']);
  assert.equal(reads.length, 3);
  for (const sql of reads) assert.match(sql, /key NOT LIKE 'magpie\/%'/);
});
