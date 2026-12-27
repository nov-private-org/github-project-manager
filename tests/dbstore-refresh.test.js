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
    '\npatch = syncMagpie = () => {}; psql = (...args) => mock(...args);', context);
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
