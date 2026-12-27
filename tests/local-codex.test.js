'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { allowed, launch, meter } = require('../core-api/local-codex');
const { authorize } = require('../core-api/access');

test('only same-origin loopback owners may launch', () => {
  const headers = { host: '127.0.0.1:8935', origin: 'http://127.0.0.1:8935', 'x-repo-board': '1' };
  const req = { headers, socket: { remoteAddress: '127.0.0.1' } };
  assert.ok(allowed(req));
  for (const change of [{ origin: 'http://elsewhere' }, { 'x-forwarded-for': 'localhost' }, { 'x-repo-board': '' }]) {
    assert.ok(!allowed({ ...req, headers: { ...headers, ...change } }));
  }
  for (const route of ['edit', 'codex']) {
    assert.equal(authorize({ type: 'token', scopes: ['quest:execute', 'quest:write'] }, 'POST', '/api/v2/quests/' + route).status, 403);
  }
});

test('unknown quota and exhausted reserve stop launch', async () => {
  for (const usedPercent of [undefined, 50, 99]) {
    await assert.rejects(meter({ call: async () => ({ rateLimits: { limitId: 'codex', primary: { usedPercent } } }) }), /保留线/);
  }
});

test('one named thread per reviewed task, serialized turns, final text returned to its task', async () => {
  const names = [], starts = [], results = [], finishes = [];
  function open() {
    const id = names.length;
    return {
      init: async () => {}, close: () => {},
      done: new Promise(resolve => finishes.push(resolve)),
      async call(method, args) {
        if (method === 'account/read') return { account: { type: 'chatgpt' } };
        if (method === 'account/rateLimits/read') return { rateLimits: { limitId: 'codex', primary: { usedPercent: 9, windowDurationMins: 10080 } } };
        if (method === 'thread/start') return { thread: { id } };
        if (method === 'thread/name/set') names.push(args.name);
        if (method === 'turn/start') starts.push(args.input[0].text);
      },
    };
  }
  const service = {
    async saveQuest(quest) { return { quest }; },
    async progress() {}, async localState() {},
    async submit(r) { results.push([r.quest_id, r.result_summary.split('\n').pop()]); },
  };
  for (const [id, prefix] of ['T2', '自定义'].entries()) {
    await launch(service, { id, title: '任务' + id, codex_prefix: prefix, instruction: '需求', acceptance: '验收' + id, deliverable_desc: '成果' }, open);
  }
  const flush = () => new Promise(resolve => setImmediate(resolve));
  await flush();
  assert.deepEqual(names, ['T2 任务0', '自定义 任务1']);
  assert.equal(starts.length, 1);
  assert.match(starts[0], /需求[\s\S]*成果[\s\S]*验收0/);
  finishes[0]('第一项');
  await flush();
  assert.equal(starts.length, 2);
  finishes[1]('第二项');
  await flush();
  assert.deepEqual(results, [[0, '第一项'], [1, '第二项']]);
});

test('failed startup pauses the claimed task and closes the session', async () => {
  let paused = false, closed = false;
  const service = {
    async saveQuest() { return { quest: { id: 'sample' } }; },
    async localState(lease, thread, failure) { paused = lease.quest_id === 'sample' && !!failure; },
  };
  await assert.rejects(launch(service, {}, () => ({
    init: async () => {}, close: () => { closed = true; },
    async call(method) {
      if (method === 'account/read') return { account: { type: 'chatgpt' } };
      if (method === 'account/rateLimits/read') return { rateLimits: { limitId: 'codex', primary: { usedPercent: 10 } } };
      throw new Error('startup failed');
    },
  })), /startup failed/);
  assert.ok(closed && paused);
});
