'use strict';
/* dbstore 服务端模式（DBSTORE_ASYNC_WRITE=1）单测：
   用延迟 250ms 的假 psql 验证写库/未命中读绝不阻塞事件循环，且后台队列最终真实落库。 */
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

test('服务端模式下写库与未命中读不阻塞进程，后台队列完成落库', async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'dbstore-async-'));
  const binDir = path.join(tmp, 'bin');
  fs.mkdirSync(binDir, { recursive: true });
  const sqlLog = path.join(tmp, 'sql.log');
  fs.writeFileSync(sqlLog, '');
  const psqlBin = path.join(binDir, 'psql');
  fs.writeFileSync(psqlBin, [
    '#!/bin/bash',
    'sql=$(cat)',
    `echo "$sql" >> ${JSON.stringify(sqlLog)}`,
    'sleep 0.25',
    'if echo "$sql" | grep -q "SELECT 1"; then echo "1"; fi',
    '',
  ].join('\n'), { mode: 0o755 });

  process.env.PATH = binDir + path.delimiter + process.env.PATH;
  process.env.DBSTORE_ASYNC_WRITE = '1';
  process.env.DBSTORE_QUIET = '1';
  const store = require('../dbstore');
  const home = path.join(tmp, 'home');
  store.attach(home, 'postgres://fake@127.0.0.1:1/fake');

  const tWrite = Date.now();
  fs.writeFileSync(path.join(home, 'demo.json'), '{"v":1}');
  fs.writeFileSync(path.join(home, 'demo.json'), '{"v":2}'); // 同键连续写应合并为最新值
  const writeMs = Date.now() - tWrite;
  assert.ok(writeMs < 100, `同步写耗时过长: ${writeMs}ms`);
  assert.equal(fs.readFileSync(path.join(home, 'demo.json'), 'utf8'), '{"v":2}');

  const tMiss = Date.now();
  assert.equal(fs.existsSync(path.join(home, 'missing.json')), false);
  assert.throws(() => fs.readFileSync(path.join(home, 'missing.json')), /ENOENT/);
  const missMs = Date.now() - tMiss;
  assert.ok(missMs < 50, `未命中读阻塞过长: ${missMs}ms`);

  // 给后台异步队列留出时间（2 次 upsert 合并后同键只应落最后一次值，加上可能的后台补拉查询）
  await new Promise(r => setTimeout(r, 1800));
  const logs = fs.readFileSync(sqlLog, 'utf8');
  const upserts = logs.split('\n').filter(l => l.startsWith('INSERT INTO blobs') && l.includes('demo.json'));
  assert.ok(upserts.length >= 1, '后台队列未执行 INSERT');
  const last = upserts[upserts.length - 1];
  assert.ok(last.includes(Buffer.from('{"v":2}').toString('base64')), '落库内容不是最新值');

  fs.rmSync(tmp, { recursive: true, force: true });
});
