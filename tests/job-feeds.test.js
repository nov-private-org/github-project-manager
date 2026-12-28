'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { publicFeeds, channels, parse } = require('../core-api/job-feeds');
const { recommend, visible } = require('../web/src/jobs/rules.ts');

const now = Date.parse('2026-12-28T03:15:00Z'),
  hour = 3600000;
const guid = 'https://himalayas.app/companies/example/jobs/engineer-4';
const h = {
  title: 'Backend Engineer',
  companyName: 'Example',
  guid,
  applicationLink: guid + '?utm_source=api',
  description: '<b>Java</b> must be based in Asia, work across time zones. Visa sponsorship. Hybrid.',
  locationRestrictions: ['China'],
  minSalary: 10,
  maxSalary: 12,
  currency: 'USD',
  salaryPeriod: 'hourly',
  pubDate: (now - hour) / 1000,
  expiryDate: (now + 24 * hour) / 1000,
};
const j = (id) => ({
  id,
  companyName: 'Example B',
  jobTitle: 'Backend Engineer',
  jobGeo: 'USA',
  url: 'https://jobicy.com/jobs/' + id + '-test',
  pubDate: new Date(now - hour).toISOString(),
  expiryDate: new Date(now + 24 * hour).toISOString(),
});
const skills = (text) => (text.includes('Java') ? ['Java'] : []);
const ok = (body) => ({ ok: true, status: 200, json: async () => body });
function harness() {
  let state = {};
  const x = { time: now, calls: [], response: null };
  const request = async (url, opts) => {
    assert.equal(opts.redirect, 'error');
    assert.equal(opts.headers, undefined);
    x.calls.push(url);
    if (x.response) {
      const r = x.response(url);
      if (r) return r;
    }
    if (url.includes('/status?'))
      return ok({
        jobs: [
          { id: 1, status: 'active' },
          { id: 2, status: 'closed' },
          { id: 3, status: 'unknown' },
        ],
      });
    if (url.includes('/api/companies/')) return ok({ job: h });
    if (url.includes('jobicy.com')) return ok({ jobs: [j(1), j(2), j(3), j(4)] });
    if (url.includes('country=CN')) return ok({ jobs: [h, h] });
    return ok({ jobs: [] });
  };
  x.api = publicFeeds({
    clock: () => x.time,
    read: () => structuredClone(state),
    save: (v) => {
      state = structuredClone(v);
    },
    request,
    skills,
  });
  return x;
}
test('two public feeds require matching job URLs, expiry and region. Apply link retains attribution', () => {
  const a = parse('cn', h, skills, now);
  assert.equal(a.url, h.applicationLink);
  assert.deepEqual(a.skills, ['Java']);
  assert.deepEqual(a.notices, ['居住地', '协作时段', '工作许可', '到岗安排']);
  assert.equal(a.description, undefined);
  assert.equal(a.pay, 'USD 10–12 / 小时');
  for (const patch of [
    { guid: 'https://other.invalid/' },
    { applicationLink: 'https://himalayas.app.bad.test/path' },
    { applicationLink: guid + '-2' },
    { expiryDate: now / 1000 },
    { pubDate: now / 1000 + 60 },
    { locationRestrictions: [] },
    { locationRestrictions: ['United States'] },
  ]) {
    assert.equal(parse('cn', { ...h, ...patch }, skills, now), undefined);
  }
  for (const patch of [
    { url: 'https://jobicy.com/jobs/99-other' },
    { url: 'https://other.invalid/jobs/1-test' },
    { jobGeo: '' },
    { expiryDate: '' },
    { id: '1,2' },
  ]) {
    assert.equal(parse('jobicy', { ...j(1), ...patch }, skills, now), undefined);
  }
});
test('country inclusion, multi-country roles and global searches remain distinct, never infer direct hiring', () => {
  const jobs = [
    parse('cn', h, skills, now),
    parse('cn', { ...h, locationRestrictions: ['United States', 'China'] }, skills, now),
    parse('world', { ...h, locationRestrictions: [] }, skills, now),
    parse('jobicy', j(1), skills, now),
  ];
  const search = (q) => recommend(jobs, q, '').rows.map((r) => r.job);
  assert.equal(search('国内远程后端').length, 2);
  assert.equal(search('仅限中国的后端').length, 1);
  assert.equal(search('美国远程后端').length, 2);
  assert.equal(search('国内或美国的远程后端').length, 3);
  assert.equal(search('全球远程').length, 1);
  assert.equal(search('海外远程').length, 1);
  assert.equal(search('有薪资的美国远程').length, 1);
  for (const q of ['直聘', '官网', '混合办公', 'HR 活跃']) assert.equal(search(q).length, 0, q);
  assert.equal(visible({ ...jobs[0], hideAt: now }, 'partner', '2026-12-28', now), false);
});
test('public feeds coalesce, deduplicate by source reference, suppress unknown and closed results and stale grants', async () => {
  const x = harness(),
    api = x.api;
  assert.equal(api.snapshot().due, true);
  await Promise.all([api.refresh(), api.refresh()]);
  const count = x.calls.length;
  assert.equal(count, Object.keys(channels).length + 2);
  const { rows, info } = api.snapshot();
  assert.equal(rows.length, 2);
  assert.equal(info.length, 2);
  assert.ok(info.every((v) => v.count === 1 && v.terms));
  assert.ok(rows.every((v) => v.commercial && v.sourceName && v.source === 'partner'));
  assert.equal(rows.find((v) => v.feed === 'jobicy').id, 'jobicy-1');
  assert.equal(api.snapshot().due, false);
  await api.refresh();
  assert.equal(x.calls.length, count);
  x.time += hour;
  assert.equal(api.snapshot().due, true);
  x.response = (url) => (url.startsWith('https://jobicy.com/') ? { ok: false, status: 503 } : null);
  await api.refresh();
  assert.equal(api.snapshot().rows.length, 2);
  assert.equal(api.snapshot().info.find((a) => a.name === 'Jobicy').failed, true);
  x.time = now + 6 * hour;
  assert.deepEqual(
    api.snapshot().rows.map((a) => a.feed),
    ['himalayas'],
  );
  x.time += hour;
  assert.equal(api.snapshot().rows.length, 0);
});
test('only server-known jobs can be rechecked, 404/410 disappear, temporary failures do not claim closure', async () => {
  for (const status of [404, 410]) {
    const x = harness(),
      api = x.api;
    await api.refresh();
    const id = api.snapshot().rows[0].id,
      initial = x.calls.length;
    await assert.rejects(api.verify('https://other.invalid/'));
    assert.equal(x.calls.length, initial);
    await Promise.all([api.verify(id), api.verify(id)]);
    assert.equal(x.calls.length, initial + 1);
    assert.equal(api.snapshot().rows[0].checkedAt, now);
    x.time += 15 * 60000;
    x.response = () => ({ status: 503, ok: false });
    await assert.rejects(api.verify(id));
    assert.equal(api.snapshot().rows.length, 2);
    x.response = () => ({ status, ok: false });
    await api.verify(id);
    assert.equal(api.snapshot().rows.length, 1);
    x.time += hour;
    await api.refresh();
    assert.equal(api.snapshot().rows.length, 1);
  }
});
test('429 stops subsequent calls to the same provider through its entire Retry-After window', async () => {
  const x = harness();
  x.response = (url) =>
    url.includes('himalayas.app') ? { ok: false, status: 429, headers: { get: () => '7200' } } : null;
  await x.api.refresh();
  x.time += hour;
  await x.api.refresh();
  assert.equal(x.calls.filter((url) => url.includes('himalayas.app')).length, 1);
  assert.equal(x.api.snapshot().rows[0].feed, 'jobicy');
  x.time += hour;
  x.response = null;
  await x.api.refresh();
  assert.equal(x.api.snapshot().rows.length, 2);
});
test('one closed status beats a stale sibling even if its refresh failed', async () => {
  const x = harness();
  await x.api.refresh();
  x.time += hour;
  x.response = (url) =>
    url.includes('tag=backend')
      ? { ok: false, status: 503 }
      : url.includes('/status?')
        ? ok({ jobs: [{ id: 1, status: 'closed' }] })
        : null;
  await x.api.refresh();
  assert.equal(
    x.api.snapshot().rows.some((j) => j.feed === 'jobicy'),
    false,
  );
});
test('a recheck can shorten the source deadline even on another cached page', async () => {
  const x = harness();
  await x.api.refresh();
  const id = x.api.snapshot().rows[0].id;
  x.response = () => ok({ job: { ...h, expiryDate: (now + 60000) / 1000 } });
  await x.api.verify(id);
  x.time += 60000;
  assert.ok(!x.api.snapshot().rows.some((j) => j.id === id));
});
test('a relevance result absent from recent pages is included once, without bumping its original date', async () => {
  const x = harness();
  x.response = (url) =>
    url === channels.usRelevant
      ? ok({
          jobs: [
            {
              ...h,
              locationRestrictions: ['United States'],
              pubDate: (now - 20 * 24 * hour) / 1000,
              guid: guid + '-old',
              applicationLink: guid + '-old',
            },
          ],
        })
      : null;
  await x.api.refresh();
  const p = x.api.snapshot().rows;
  assert.equal(recommend(p, '美国远程后端', '', now).rows.length, 2);
  for (const query of ['近7天美国远程后端', '过去两周美国远程后端', '今日更新 美国远程后端']) {
    const rows = recommend(p, query, '', now).rows;
    assert.deepEqual(
      rows.map((r) => r.job.id),
      ['jobicy-1'],
    );
  }
  assert.equal(recommend(p, '最近30天美国远程后端', '', now).rows.length, 2);
});
