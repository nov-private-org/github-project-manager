'use strict';

// Public job-board licensing is specific to these endpoints, not to other
// websites or to other employers using the same applicant tracking software.
const { createHash } = require('node:crypto');
const HOUR = 3600000;
const ttl = 6 * HOUR;
const partners = {
  himalayas: { name: 'Himalayas', terms: 'https://himalayas.app/terms' },
  jobicy: { name: 'Jobicy', terms: 'https://jobicy.com/jobs-rss-feed' },
};
const search = 'https://himalayas.app/jobs/api/search?';
const backend = (country, page) =>
  search +
  'q=backend&country=' +
  country +
  '&exclude_worldwide=true&sort=recent' +
  (page > 1 ? '&page=' + page : '');
const channels = {
  cn: search + 'country=CN&exclude_worldwide=true&sort=recent',
  cnTech: backend('CN', 1),
  usTech: backend('US', 1),
  world: search + 'worldwide=true&sort=recent',
  jobicy: 'https://jobicy.com/api/jobs?count=100',
  jobtech: 'https://jobicy.com/api/jobs?count=100&tag=backend&geo=usa',
  cn2: backend('CN', 2),
  us2: backend('US', 2),
  cn3: backend('CN', 3),
  us3: backend('US', 3),
  usRelevant: search + 'q=backend&country=US&exclude_worldwide=true&sort=relevant',
  cnFront: search + 'q=frontend&country=CN&exclude_worldwide=true&sort=relevant',
  cnFront2: search + 'q=frontend&country=CN&exclude_worldwide=true&sort=relevant&page=2',
};
const provider = (key) => (key.startsWith('job') ? 'jobicy' : 'himalayas');
const chinaDate = (ms) => new Date(ms + 8 * HOUR).toISOString().slice(0, 10);
function salary(min, max, code, period) {
  const units = { yearly: '年', annual: '年', monthly: '月', weekly: '周', fortnightly: '两周', hourly: '小时' };
  const unit = Object.hasOwn(units, period) ? units[period] : null;
  if (!unit || !/^[A-Z]{3}$/.test(code) || !(min > 0 || max > 0)) return '';
  const money = (n) => Number(n).toLocaleString('en-US', { maximumFractionDigits: 2 });
  const range =
    min > 0 && max > 0
      ? min === max
        ? money(min)
        : money(min) + '–' + money(max)
      : min > 0
        ? money(min) + ' 起'
        : '最高 ' + money(max);
  return code + ' ' + range + ' / ' + unit;
}
function location(list) {
  const china = list.includes('China');
  const usa = list.includes('United States') || list.includes('USA');
  if (!list.length || (list.length === 1 && /^(?:worldwide|anywhere|global)$/i.test(list[0])))
    return { city: '全球远程', region: '全球', location: '来源未限制国家，签约及工作许可请看原站' };
  const region = china && usa ? '多国' : china ? '国内' : usa ? '美国' : '其他';
  const main = [china ? '中国' : '', usa ? '美国' : ''].filter(Boolean);
  const other = list.filter((x) => !['China', 'United States', 'USA'].includes(x));
  const names = [...main, ...other];
  if (names.length > 2 && main.length)
    return { region, city: main.join('/') + '等 ' + names.length + ' 个地区', multiRegion: true };
  return {
    region,
    city: names.slice(0, 2).join('/') + (names.length > 2 ? ' 等 ' + names.length + ' 个地区' : ''),
    multiRegion: list.length > 1,
  };
}
function parse(key, j, skills, now) {
  const feed = provider(key),
    h = feed === 'himalayas';
  const url = h ? j.applicationLink : j.url;
  if (typeof url !== 'string' || url.length > 1024) return;
  // Keep the original application link (including attribution) intact.
  if (h) {
    if (
      !/^https:\/\/himalayas\.app\/companies\/[\w-]+\/jobs\/[\w-]+$/.test(j.guid) ||
      url.split('?')[0] !== j.guid ||
      !Array.isArray(j.locationRestrictions)
    )
      return;
  } else if (
    !/^[1-9]\d*$/.test(j.id) ||
    !/^https:\/\/jobicy\.com\/jobs\/[0-9]+-[\w-]+\/?$/.test(url) ||
    !url.startsWith('https://jobicy.com/jobs/' + j.id + '-') ||
    !j.jobGeo?.trim()
  )
    return;
  const name = j.companyName?.trim(),
    title = (h ? j.title : j.jobTitle)?.trim();
  const posted = h ? Number(j.pubDate) * 1000 : Date.parse(j.pubDate);
  const expiresAt = h ? Number(j.expiryDate) * 1000 : Date.parse(j.expiryDate);
  if (!name || !title || !(posted > 0 && posted <= now && now < expiresAt && expiresAt <= 8.64e15)) return;
  const areas = (h ? j.locationRestrictions : j.jobGeo.split(',')).map((a) => a.trim()).filter(Boolean);
  const geo = location(areas);
  if (
    h &&
    ((key === 'world' && geo.region !== '全球') ||
      (key.startsWith('us') && !areas.includes('United States')) ||
      (key.startsWith('cn') && !areas.includes('China')))
  )
    return;
  const id = feed + '-' + (h ? createHash('sha256').update(j.guid).digest('hex').slice(0, 24) : j.id);
  const text = ((h ? j.description : j.jobDescription) || '')
    .slice(0, 50000)
    .replace(/<[^>]*>/g, ' ')
    .replace(/\s+/g, ' ');
  const notices = [];
  if (
    /must (?:be (?:located|based)|reside|live)|only (?:hire|hiring) in|cannot (?:hire|employ) in|常驻|必须居住/i.test(
      text,
    )
  )
    notices.push('居住地');
  if (/time ?zones?|(?:central|pacific|eastern) time|hours? overlap|时区/i.test(text)) notices.push('协作时段');
  if (/visa sponsorship|sponsor.{0,16}visa|authorized to work|work authori[sz]ation|工作许可|签证/i.test(text))
    notices.push('工作许可');
  if (/\bhybrid\b|on[- ]site|in[- ]office|到岗|坐班|混合办公/i.test(text)) notices.push('到岗安排');
  return {
    id,
    source: 'partner',
    feed,
    sourceName: partners[feed].name,
    company: name.slice(0, 120),
    title: title.slice(0, 220),
    url,
    work: 'Remote',
    ...geo,
    notices,
    skills: skills(title + ' ' + text),
    start: chinaDate(posted),
    end: chinaDate(expiresAt),
    expiresAt,
    pay: h
      ? salary(j.minSalary, j.maxSalary, j.currency, j.salaryPeriod)
      : salary(j.salaryMin, j.salaryMax, j.salaryCurrency, j.salaryPeriod),
  };
}

function publicFeeds({ read, save, request, skills, clock = Date.now }) {
  // Store filtered facts per query so a failed query never discards successful
  // sibling responses, or makes old data look freshly fetched.
  const inflight = new Map();
  function once(key, fn) {
    if (!inflight.has(key))
      inflight.set(
        key,
        fn().finally(() => inflight.delete(key)),
      );
    return inflight.get(key);
  }
  const fresh = (part, now) => part?.at > 0 && now < part.at + ttl;
  const partsFor = (feed) => Object.keys(channels).filter((k) => provider(k) === feed);
  const due = (state, key, now) => now >= Math.max(state[key]?.next || 0, state[provider(key) + 'Limit'] || 0);
  function snapshot() {
    const state = read(),
      now = clock(),
      info = [],
      rows = [],
      checks = state.checks || {};
    for (const [feed, meta] of Object.entries(partners)) {
      const unique = new Map();
      const parts = partsFor(feed).map((k) => state[k]);
      for (const part of parts) {
        if (!fresh(part, now)) continue;
        for (const j of part.rows) {
          const expiry = Math.min(j.expiresAt, checks[j.id]?.expiresAt || Infinity);
          if (now >= expiry || checks[j.id]?.hidden || j.feed !== feed) continue;
          const old = unique.get(j.id);
          if (old && old.readAt >= part.at) continue;
          unique.set(j.id, {
            ...j,
            commercial: true,
            readAt: part.at,
            end: chinaDate(expiry),
            hideAt: Math.min(expiry, part.at + ttl),
            checkedAt: checks[j.id]?.at || j.checkedAt,
          });
        }
      }
      const times = parts.map((x) => x?.at).filter(Boolean);
      info.push({
        ...meta,
        feed,
        collect: true,
        count: unique.size,
        at: times.length ? Math.min(...times) : 0,
        failed: parts.some((x) => x?.failed),
        next: Math.max(state[feed + 'Limit'] || 0, Math.min(...parts.map((x) => x?.next || 0))),
      });
      rows.push(...unique.values());
    }
    return { rows, info, due: info.some((x) => x.next <= now) };
  }
  async function get(url, feed, signal) {
    // Retry a dropped connection once. Never follow redirects, charge an API
    // wallet, forward search terms, or retry a throttled response.
    const opts = { signal, redirect: 'error' };
    let r;
    try {
      r = await request(url, opts);
    } catch (e) {
      if (signal.aborted || !['ECONNRESET', 'EPIPE'].includes(e.cause?.code)) throw e;
      r = await request(url, opts);
    }
    if (r.status === 429) {
      const after = r.headers?.get('retry-after');
      const limit = Number(after) > 0 ? clock() + Number(after) * 1000 : Date.parse(after);
      const state = read();
      state[feed + 'Limit'] = Math.max(state[feed + 'Limit'] || 0, clock() + HOUR, limit || 0);
      save(state);
    }
    return r;
  }
  async function fetchPart(key, signal) {
    const feed = provider(key),
      now = clock();
    if (!due(read(), key, now)) return;
    try {
      const r = await get(channels[key], feed, signal);
      if (!r.ok) throw Error('feed');
      const data = await r.json();
      if (!Array.isArray(data.jobs) || data.success === false || data.jobs.length > (feed === 'jobicy' ? 100 : 20))
        throw Error('schema');
      let rows = [];
      for (const item of data.jobs) {
        try {
          const job = parse(key, item, skills, now);
          if (job) rows.push(job);
        } catch {
          /* malformed entry, omit only this row */
        }
      }
      const statuses = {};
      if (feed === 'jobicy' && rows.length) {
        const ids = rows.map((j) => j.id.slice(7));
        const s = await get('https://jobicy.com/api/jobs/status?ids=' + ids.join(','), feed, signal);
        if (!s.ok) throw Error('status');
        const body = await s.json();
        if (!Array.isArray(body.jobs) || body.success === false) throw Error('status');
        const active = new Set(body.jobs.filter((x) => x.status === 'active').map((x) => String(x.id)));
        // A duplicate can survive in a sibling query's older cache.
        for (const j of rows) statuses[j.id] = { at: now, hidden: !active.has(j.id.slice(7)) };
        rows = rows.filter((j) => active.has(j.id.slice(7)));
      }
      const state = read();
      state.checks = { ...state.checks, ...statuses };
      state[key] = { rows, at: now, next: now + HOUR };
      save(state);
    } catch {
      const state = read();
      state[key] = { ...state[key], failed: true, next: clock() + 5 * 60000 };
      save(state);
    }
  }
  function refresh() {
    return once('refresh', async () => {
      const signal = AbortSignal.timeout(22000);
      await Promise.all(
        Object.keys(partners).map(async (feed) => {
          for (const key of partsFor(feed)) {
            await fetchPart(key, AbortSignal.any([signal, AbortSignal.timeout(8000)]));
          }
        }),
      );
      const state = read();
      if (state.checks) {
        const ids = new Set(Object.keys(channels).flatMap((k) => state[k]?.rows?.map((j) => j.id) || []));
        state.checks = Object.fromEntries(Object.entries(state.checks).filter(([id]) => ids.has(id)));
        save(state);
      }
    });
  }
  function verify(id) {
    return once('verify:' + id, async () => {
      const job = snapshot().rows.find((j) => j.id === id && j.feed === 'himalayas');
      if (!job) throw Object.assign(Error('岗位不在当前来源列表中'), { status: 400 });
      const now = clock();
      if (now - job.checkedAt < 15 * 60000) return;
      const unavailable = () => Object.assign(Error('暂时无法核验，请到原站查看'), { status: 503 });
      if (read().himalayasLimit > now) throw unavailable();
      const url = 'https://himalayas.app/jobs/api' + new URL(job.url).pathname;
      const r = await get(url, job.feed, AbortSignal.timeout(8500)).catch(() => {
        throw unavailable();
      });
      let expiresAt = job.expiresAt;
      let hidden = r.status === 404 || r.status === 410;
      if (!hidden) {
        if (!r.ok) throw unavailable();
        const data = await r.json();
        if (data.job?.guid !== job.url.split('?')[0] || !(data.job?.expiryDate > 0)) throw unavailable();
        expiresAt = Number(data.job.expiryDate) * 1000;
        hidden = expiresAt <= now;
      }
      const state = read();
      state.checks ||= {};
      state.checks[id] = { at: now, hidden, expiresAt };
      save(state);
    });
  }
  return { snapshot, refresh, verify };
}
module.exports = { publicFeeds, channels, parse };
