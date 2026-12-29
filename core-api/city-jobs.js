'use strict';
const { setTimeout: delay } = require('node:timers/promises');
const { createHash } = require('node:crypto');
const { feeds, detailStatus, ...parsers } = require('./city-sources');
const minute = 60_000,
  hour = 60 * minute,
  day = 24 * hour,
  schema = 3;
const dayStart = (date) => Date.parse(date + 'T00:00:00+08:00');
const digest = (values) => createHash('sha256').update(JSON.stringify(values)).digest('hex').slice(0, 24);
const sameRole = (j) => digest([j.company, j.city, j.title, j.team, j.focus, j.experience, j.skills]);

// Time of collection is never a substitute for employer publication or update time.
function eligibility(row, now, requireDetail = true) {
  const age = Math.min(row.since || now, dayStart(row.firstPosted) || now);
  if (row.stale) return '来源更新失败';
  if (requireDetail && row.check === 'unknown') return '详情待复核';
  if (!row.start) return '无更新日期';
  if (age <= now - 30 * day) return '长期挂出';
  if (dayStart(row.start) + 14 * day <= now) return '超过两周';
  if (row.checkedAt + 6 * hour <= now) return '列表待更新';
  if (requireDetail && (row.check !== 'matched' || !(row.detailAt > now - 6 * hour))) return '待核验';
  return '';
}

async function get(request, args, clock) {
  try {
    return await readResponse(request, args, clock);
  } catch (e) {
    if (e.name !== 'TimeoutError' && !['ECONNRESET', 'EPIPE', 'UND_ERR_SOCKET'].includes(e.cause?.code))
      throw e;
    if (request === fetch) await delay(500);
    return readResponse(request, args, clock);
  }
}
async function readResponse(request, [url, body], clock) {
  const opts = { redirect: 'error', signal: AbortSignal.timeout(20000) };
  if (body)
    Object.assign(opts, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    });
  const res = await request(url, opts);
  if (!res.ok) {
    const wait = res.headers?.get('retry-after');
    const until = Number(wait) > 0 ? clock() + Number(wait) * 1000 : Date.parse(wait);
    throw Object.assign(Error('Source HTTP ' + res.status), {
      http: res.status,
      notBefore: res.status === 429 ? Math.max(clock() + hour, until || 0) : 0,
    });
  }
  let bytes = 0;
  const chunks = [];
  for await (const chunk of res.body) {
    bytes += chunk.length;
    if (bytes > 1_500_000) throw Error('Oversize response');
    chunks.push(chunk);
  }
  return Buffer.concat(chunks).toString('utf8');
}

async function scan(feed, request, clock, progress) {
  const ids = new Set(),
    rows = new Map(),
    began = clock();
  let total = 0,
    pages = 0,
    received = 0;
  const result = () => ({
    rows: [...rows.values()],
    total,
    scanned: ids.size,
    pages,
    received,
    overlap: received - ids.size,
  });
  // One sequential sweep per employer. Never infer a removal from a truncated or repeating page.
  for (let page = 1; page <= (feed.maxPages || 60) && clock() - began < 240000; page++) {
    if (page > 1 && request === fetch) await delay(220);
    const text = await get(request, feed.list(page, feed.size), clock);
    if (feed.html) return { rows: feed.html(text), total: null, scanned: null, pages: 1 };
    const data = feed.page(JSON.parse(text), clock(), page);
    const count = Number(data.total);
    if (
      !Number.isSafeInteger(count) ||
      count < 0 ||
      data.total == null ||
      data.ids.length > feed.size ||
      (count === 0 && data.ids.length > 0) ||
      data.ids.some((id) => !/^\d{1,24}$/.test(String(id)))
    )
      throw Error('Unexpected paging data');
    if (page === 1) total = count;
    else if (total !== count) throw Error('Source changed during scan');
    const before = ids.size;
    received += data.ids.length;
    data.ids.forEach((id) => ids.add(String(id)));
    if (ids.size === before && total && received !== total) throw Error('Empty or repeated page');
    for (const row of data.jobs) {
      const prior = rows.get(row.id);
      if (!prior || prior.start < row.start) rows.set(row.id, row);
    }
    pages = page;
    progress(result());
    if (ids.size === total && received === total) return result();
    if (received >= total || data.ids.length < feed.size) break;
  }
  if (feed.alternateSize && pages === Math.ceil(total / feed.size) && ids.size < total) {
    // A stable count can still contain overlapping pages. Try one alternate split, never loop indefinitely.
    const alternate = await scan(
      { ...feed, size: feed.alternateSize, alternateSize: 0 },
      request,
      clock,
      () => {},
    );
    if (alternate.scanned === alternate.total) return alternate;
  }
  if (received === total && pages === Math.ceil(total / feed.size)) return result();
  throw Error('Incomplete scan');
}

function cityJobs({ read, save, request, clock = Date.now, detailLimit = 60 }) {
  let busy;
  const progress = new Map(),
    checking = new Map(),
    verifying = new Map();
  const load = () => {
    const s = read();
    return s?.schema === schema ? s : { schema, parts: {}, checks: {}, history: {} };
  };
  const next = (p) => (!p ? 0 : Math.max(p.notBefore || 0, p.attempt + (p.failed ? 15 : 30) * minute));
  function snapshot() {
    const now = clock(),
      cache = load(),
      seen = new Map(),
      coverage = [];
    let due = false,
      at = 0,
      retryAt = Infinity;
    for (const { key, name } of feeds) {
      const p = cache.parts[key],
        scanning = progress.get(key);
      at = Math.max(at, p?.at || 0);
      retryAt = Math.min(retryAt, next(p));
      if (now >= next(p) && (!p || p.failed || now >= p.at + hour)) due = true;
      const stats = scanning || p;
      coverage.push({
        name,
        pages: stats?.pages || 0,
        scanned: stats?.scanned,
        total: stats?.total,
        received: stats?.received,
        overlap: stats?.overlap,
        pending: !!scanning,
        verifying: verifying.get(key),
        failed: !!p?.failed,
        at: p?.at || 0,
      });
      for (const row of p?.rows || []) {
        const check = cache.checks[row.id];
        const checked = check?.url === row.url ? check : null;
        const expiresAt = Math.min(checked?.expiresAt || Infinity, row.expiresAt || Infinity);

        if (
          checked?.state === 'closed' ||
          (expiresAt && expiresAt <= now) ||
          row.checkedAt > now ||
          now - row.checkedAt >= day
        )
          continue;
        const job = {
          ...row,
          expiresAt: Number.isFinite(expiresAt) ? expiresAt : undefined,
          firstPosted: checked?.firstPosted || row.firstPosted,
          check: checked?.state,
          detailAt: checked?.at,
          stale: !!(p.failed || p.overlap) && row.checkedAt < p.attempt,
        };
        job.review = eligibility(job, now);
        job.hideAt = Math.min(job.checkedAt + day, expiresAt || Infinity);
        if (!job.review)
          job.priorityUntil = Math.min(
            job.hideAt,
            job.checkedAt + 6 * hour,
            job.detailAt + 6 * hour,
            dayStart(job.start) + 14 * day,
            (dayStart(job.firstPosted) || Infinity) + 30 * day,
            job.since + 30 * day,
          );
        const prior = seen.get(row.id);
        if (!prior || prior.checkedAt < row.checkedAt) seen.set(row.id, job);
      }
    }
    const jobs = [...seen.values()].sort(
      (a, b) =>
        Number(!!a.review) - Number(!!b.review) ||
        Number(a.stale) - Number(b.stale) ||
        b.start.localeCompare(a.start) ||
        a.company.localeCompare(b.company, 'zh-CN'),
    );
    return {
      jobs,
      at,
      due,
      retryAt,
      refreshing: !!busy,
      coverage,
      companies: coverage.map((s) => s.name),
      failed: coverage.filter((s) => s.failed).map((s) => s.name),
    };
  }
  async function collect(feed) {
    const { key } = feed;
    let current,
      success = false,
      notBefore = 0;
    progress.set(key, {});
    try {
      current = await scan(feed, request, clock, (partial) => {
        current = partial;
        progress.set(key, partial);
      });
      success = true;
    } catch (e) {
      notBefore = e.notBefore || 0;
    } finally {
      progress.delete(key);
    }
    const db = load(),
      last = db.parts[key],
      now = clock();
    const rows = new Map();
    if (!success || current?.overlap)
      for (const row of last?.rows || []) {
        if (now - row.checkedAt < day) rows.set(row.id, row);
      }
    const previous = new Map((last?.rows || []).map((row) => [row.id, row]));
    for (const row of current?.rows || []) {
      const prev = previous.get(row.id);
      if (
        prev &&
        db.checks[row.id]?.state !== 'closed' &&
        (prev.title !== row.title ||
          prev.city !== row.city ||
          prev.start !== row.start ||
          prev.url !== row.url)
      ) {
        delete db.checks[row.id];
      }
      const fingerprint = sameRole(row);
      // Reposting the same role or just changing the refresh date does not reset its age.
      const since = Math.min(db.history[fingerprint]?.since || now, prev?.since || now);
      db.history[fingerprint] = { since, last: now };
      rows.set(row.id, { ...row, since, checkedAt: now });
    }
    db.parts[key] = {
      ...current,
      rows: [...rows.values()],
      at: current ? now : last?.at || 0,
      attempt: now,
      failed: !success,
      notBefore,
    };
    save(db);
    if (!feed.detail || !current || !detailLimit) return;
    // Only examine recent, in-scope results. Bound each user's refresh by time, count and source errors.
    const candidates = snapshot()
      .jobs.filter(
        (row) =>
          row.company === feed.name &&
          !eligibility(row, now, false) &&
          (!row.detailAt || row.detailAt + 5 * minute <= now),
      )
      .sort((a, b) =>
        a.start === b.start ? (a.detailAt || 0) - (b.detailAt || 0) : b.start.localeCompare(a.start),
      )
      .slice(0, detailLimit);
    let errors = 0;
    try {
      for (const [i, item] of candidates.entries()) {
        if (clock() - now > 180000 || errors >= 2) break;
        verifying.set(key, { checked: i, total: candidates.length });
        if (i && request === fetch) await delay(350);
        const reply = await verify(item.id);
        if (reply.state === 'busy') break;
        errors = reply.state === 'unknown' ? errors + 1 : 0;
      }
    } finally {
      verifying.delete(key);
    }
  }
  async function refresh(automatic = false) {
    if (busy) return busy;
    const db = load(),
      now = clock();
    const pending = feeds.filter(({ key }) => {
      const part = db.parts[key];
      return now >= next(part) && (!automatic || !part || part.failed || now >= part.at + hour);
    });
    if (!pending.length) return snapshot();
    busy = Promise.all(pending.map(collect))
      .then(() => {
        const db = load();
        for (const [key, h] of Object.entries(db.history))
          if (now - h.last > 45 * day) delete db.history[key];
        const keys = new Set(Object.values(db.parts).flatMap((p) => p.rows.map((x) => x.id)));
        for (const id of Object.keys(db.checks)) if (!keys.has(id)) delete db.checks[id];
        save(db);
      })
      .finally(() => {
        busy = null;
      })
      .then(snapshot);
    return busy;
  }
  function start(automatic = false) {
    // A user-initiated pass can outlast a reverse proxy request. Clients can read progress until this one pass ends.
    refresh(automatic).catch(() => {
      console.warn('岗位更新失败，请检查本机缓存。');
    });
    return snapshot();
  }
  async function verify(id) {
    if (typeof id !== 'string' || id.length > 235)
      throw Object.assign(Error('岗位编号无效'), { status: 400 });
    const job = snapshot().jobs.find((x) => x.id === id);
    if (!job) return { state: 'absent' };
    const feed = feeds.find((f) => f.name === job.company);
    if (!feed?.detail || !/^\d{1,24}$/.test(job.postId)) return { state: 'listing', job };
    if (checking.has(id)) return checking.get(id);
    const cached = job.detailAt && clock() - job.detailAt < 5 * minute;
    if (cached) return { state: job.check, job };
    if ((load().parts[feed.key]?.notBefore || 0) > clock() || checking.size >= 8)
      return { state: 'busy', job };
    const action = (async () => {
      let check,
        notBefore = 0;
      try {
        const text = await get(request, feed.detail(job.postId, job), clock);
        check = detailStatus(feed.key, job, JSON.parse(text), clock());
      } catch (e) {
        check = { state: 'unknown' };
        notBefore = e.notBefore || 0;
      }
      const db = load();
      const current = db.parts[feed.key]?.rows.find((x) => x.id === id);
      if (!current) return { state: 'absent' };
      if (
        current.url !== job.url ||
        current.city !== job.city ||
        current.title !== job.title ||
        current.start !== job.start
      )
        return { state: 'busy' };
      if (notBefore) db.parts[feed.key].notBefore = notBefore;
      db.checks[id] = {
        state: check.state,
        firstPosted: check.firstPosted || job.firstPosted,
        expiresAt: check.expiresAt || job.expiresAt,
        at: clock(),
        url: job.url,
      };
      save(db);
      return { state: check.state, job: snapshot().jobs.find((x) => x.id === id) };
    })().finally(() => checking.delete(id));
    checking.set(id, action);
    return action;
  }
  function highlights() {
    const current = snapshot();
    return { ids: current.jobs.filter((x) => !x.review).map((x) => x.id), refreshing: current.refreshing };
  }
  // One timer per server. Checking the local due times does not contact employers.
  function schedule() {
    const tick = () => refresh(true).catch(() => console.warn('岗位后台更新失败，下轮重试。'));
    const timer = setInterval(tick, 5 * minute);
    timer.unref();
    void tick();
    return () => clearInterval(timer);
  }
  return { snapshot, refresh, start, verify, highlights, schedule };
}
module.exports = { cityJobs, eligibility, ...parsers };
