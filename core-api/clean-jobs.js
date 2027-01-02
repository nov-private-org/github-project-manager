'use strict';
const fs = require('node:fs'),
  path = require('node:path'),
  { randomUUID } = require('node:crypto');
const { publicFeeds } = require('./job-feeds');
const day = 86400000;
const dateCN = (ms) => new Date(ms + 8 * 3600000).toISOString().slice(0, 10);
const sources = {
  v2ex: 'V2EX 酷工作',
  riotgames: '拳头游戏 Riot Games',
  duolingo: '多邻国 Duolingo',
  mongodb: 'MongoDB',
  agoda: 'Agoda',
  airbnb: 'Airbnb',
  stripe: 'Stripe',
  reddit: 'Reddit',
};
const cities = {
  Guangzhou: '广州',
  Shanghai: '上海',
  Beijing: '北京',
  Shenzhen: '深圳',
  Hangzhou: '杭州',
  Chengdu: '成都',
  Tianjin: '天津',
  Suzhou: '苏州',
  Nanjing: '南京',
  Wuhan: '武汉',
  Xiamen: '厦门',
  'Hong Kong': '香港',
};
const tags = [
  'Java',
  'Python',
  'SQL',
  'AWS',
  'Kubernetes',
  'Spring',
  'Kafka',
  'React',
  'Vue',
  'Angular',
  'Linux',
  'C++',
  'Scala',
  'JavaScript',
  'TypeScript',
  'Docker',
  'Go',
  'Golang',
  'Spark',
  'AI',
  'ML',
  'LLM',
  'DevOps',
  'Rust',
  'PHP',
  'Redis',
  'Node.js',
];
const skills = (text) =>
  tags.filter((k) => new RegExp('(?<![a-z0-9])' + k.replace(/[+.]/g, '\\$&') + '(?![a-z0-9])', 'i').test(text));
function safeLink(url) {
  try {
    const u = new URL(url);
    return (
      u.protocol === 'https:' &&
      !u.username &&
      !u.password &&
      [
        'job-boards.greenhouse.io',
        'boards.greenhouse.io',
        'www.riotgames.com',
        'careers.duolingo.com',
        'www.mongodb.com',
        'careers.airbnb.com',
        'stripe.com',
      ].includes(u.hostname)
    );
  } catch {
    return false;
  }
}
function board(key, data) {
  if (!Array.isArray(data.jobs) || !data.jobs.length) throw Error('empty');
  const results = [];
  for (const j of data.jobs) {
    const loc = j.location?.name || '';
    const china = Object.keys(cities).filter((city) => new RegExp(city, 'i').test(loc));
    const us =
      /\b(United States|USA|US|San Francisco|New York|Seattle|Chicago|Los Angeles|Austin|Boston|San Diego|Denver|Mountain View|Washington DC)\b/i.test(
        loc,
      );
    if (!china.length && !us && !/\bChina\b/i.test(loc)) continue;
    if (!safeLink(j.absolute_url) || !j.id || !j.title) continue;
    results.push({
      id: key + '-' + j.id,
      title: j.title.trim().slice(0, 220),
      company: sources[key],
      city: china.map((k) => cities[k]).join('/') || (us ? '美国' : '中国'),
      region: china.length || !us ? '国内' : '美国',
      location: loc,
      work: /remote/i.test(loc) ? 'Remote' : /hybrid/i.test(loc) ? 'Hybrid' : '',
      start: (j.first_published || '').slice(0, 10),
      end: (j.application_deadline || '').slice(0, 10),
      skills: skills(j.title),
      source: 'official',
      url: j.absolute_url,
      large: true,
      feed: key,
    });
  }
  return results;
}
const brands = [
  'SHEIN',
  '阿里巴巴',
  '美团',
  '腾讯',
  '京东',
  '字节跳动',
  '小红书',
  '百度',
  '快手',
  '华为',
  '网易',
  '小米',
  '拼多多',
  '蚂蚁集团',
  '微软',
  '亚马逊',
  '滴滴',
  '携程',
];
function community(xml, now) {
  if (!xml.includes('<entry>')) throw Error('empty');
  const rows = [];
  for (const [, entry] of xml.matchAll(/<entry>([\s\S]*?)<\/entry>/g)) {
    const title = entry
      .match(/<title>([^<]+)<\/title>/)?.[1]
      .replace(/&amp;/g, '&')
      .replace(/\s+/g, ' ')
      .trim();
    const id = entry.match(/href="https:\/\/www\.v2ex\.com\/t\/(\d+)/)?.[1];
    const published = Date.parse(entry.match(/<published>([^<]+)/)?.[1]);
    if (
      !title ||
      !id ||
      !Number.isFinite(published) ||
      published > now ||
      now - published >= 14 * day ||
      /求职|找工作|求内推|停招|已招满|已关闭|渣打银行|@|1[3-9]\d{9}/i.test(title)
    )
      continue;
    const name = brands.find((n) => title.toLowerCase().includes(n.toLowerCase()));
    const city = [
      ...new Set(
        [...Object.values(cities), '济南', '西安', '长沙', '保定', '重庆', '合肥', '福州', '青岛'].filter((c) =>
          title.includes(c),
        ),
      ),
    ].join('/');
    rows.push({
      id: 'v2-' + id,
      title: title.slice(0, 200),
      company: name || '社区招聘',
      city: city || '地点见原帖',
      region: city ? '国内' : '',
      work: /远程/i.test(title) ? 'Remote' : '',
      start: dateCN(published),
      end: '',
      skills: skills(title),
      source: 'community',
      agency: /猎头/.test(title),
      url: 'https://www.v2ex.com/t/' + id,
      referral: /内推/.test(title),
      large: !!name,
      feed: 'v2ex',
    });
  }
  return rows;
}
function load(file, init) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch (e) {
    if (e.code === 'ENOENT') return init;
    throw e;
  }
}
function save(file, obj) {
  fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
  const tmp = file + '.' + randomUUID();
  fs.writeFileSync(tmp, JSON.stringify(obj), { mode: 0o600, flag: 'wx' });
  fs.renameSync(tmp, file);
}
function check(ok, message) {
  if (!ok) throw Object.assign(Error(message), { status: 400 });
}
function field(val, n, optional = false) {
  const text = typeof val === 'string' ? val.trim() : '';
  check((optional || text) && text.length <= n, '请检查必填内容和长度');
  return text;
}
function modify(data, b, now) {
  const ts = new Date(now).toISOString();
  const job = data.jobs.find((x) => x.id === b.id);
  if (b.op === 'company') {
    const name = field(b.name, 70);
    check(!data.companies.some((x) => x.name === name), '该企业已登记');
    data.companies.unshift({ name, id: randomUUID(), agency: b.agency === true });
  } else if (b.op === 'publish') {
    const c = data.companies.find((x) => x.id === b.companyId);
    check(c, '请选择企业');
    const title = field(b.title, 100),
      city = field(b.city, 32),
      description = field(b.description, 5000);
    check(
      !data.jobs.some((j) => !j.closed && j.companyId === c.id && j.title === title && j.city === city),
      '已有同名在招岗位',
    );
    const work = ['Office', 'Hybrid', 'Remote'].includes(b.work) ? b.work : '';
    data.jobs.unshift({
      id: randomUUID(),
      companyId: c.id,
      company: c.name,
      agency: c.agency,
      source: 'internal',
      region: b.region === '美国' ? '美国' : '国内',
      referral: !c.agency && b.referral === true,
      large: b.large === true,
      city,
      title,
      description,
      skills: skills(title + ' ' + description),
      work,
      pay: field(b.pay, 48, true),
      start: dateCN(now),
      end: '',
      activeAt: ts,
    });
  } else if (b.op === 'apply') {
    check(job && !job.closed && now - Date.parse(job.activeAt) < 14 * day, '职位已下架');
    check(!data.applications.some((a) => a.jobId === job.id), '已投递，请查看进度');
    data.applications.unshift({
      id: randomUUID(),
      jobId: job.id,
      name: field(b.name, 60),
      resume: field(b.resume, 80000),
      status: '已投递',
      at: ts,
    });
  } else if (b.op === 'review') {
    const a = data.applications.find((x) => x.id === b.id);
    check(a && ['已查看', '邀约面试', '不合适', '已录用'].includes(b.status), '申请不存在或状态无效');
    a.status = b.status;
    a.reply = field(b.reply, 500, true);
    a.updatedAt = ts;
  } else if (b.op === 'withdraw') {
    check(
      data.applications.some((a) => a.id === b.id),
      '找不到申请',
    );
    data.applications = data.applications.filter((a) => a.id !== b.id);
  } else {
    check(job && ['confirm', 'close'].includes(b.op), '无效操作');
    job.closed = b.op === 'close';
    if (!job.closed) job.activeAt = ts;
  }
}
// Only operator-reviewed, time-bounded records can confer a specific right.
// The client cannot submit grants through the recruitment API.
function allowed(grants, key, scope, now) {
  return (
    Array.isArray(grants) &&
    grants.some(
      (g) =>
        g &&
        g.subject === key &&
        g.scope === scope &&
        g.reviewed === true &&
        typeof g.holder === 'string' &&
        g.holder.trim() &&
        typeof g.evidence === 'string' &&
        g.evidence.trim() &&
        Date.parse(g.from) <= now &&
        now < Date.parse(g.until),
    )
  );
}
function create(dir, request = fetch, localDir = dir) {
  const proof = () => load(path.join(localDir, 'clean-jobs-grants.json'), []);
  const localFeed = path.join(localDir, 'clean-jobs-feeds.json');
  function combined() {
    const shared = load(cache, {});
    if (localFeed === cache) return shared;
    const local = load(localFeed, {});
    return { at: Math.max(local.at || 0, shared.at || 0), feeds: { ...shared.feeds, ...local.feeds } };
  }
  const cache = path.join(dir, 'clean-jobs-feeds.json'),
    file = path.join(dir, 'clean-jobs-private.json');
  const partnerFile = path.join(localDir, 'clean-jobs-public.json');
  const api = publicFeeds({
    read: () => load(partnerFile, {}),
    save: (data) => save(partnerFile, data),
    request,
    skills,
  });
  const cityFile = path.join(localDir, 'clean-jobs-cities.json');
  const city = require('./city-jobs').cityJobs({
    read: () => load(cityFile, {}),
    save: (data) => save(cityFile, data),
    request,
  });
  let refreshing;
  function refresh() {
    if (refreshing) return refreshing;
    const last = combined();
    const grants = proof();
    const keys = Object.keys(sources).filter((k) => allowed(grants, k, 'collect', Date.now()));
    if (!keys.length) return Promise.resolve();
    if (Date.now() - (last.at || 0) < 60000) return Promise.resolve();
    refreshing = (async () => {
      const at = Date.now(),
        feeds = { ...last.feeds };
      await Promise.all(
        keys.map(async (key) => {
          try {
            const url =
              key === 'v2ex'
                ? 'https://www.v2ex.com/feed/jobs.xml'
                : 'https://boards-api.greenhouse.io/v1/boards/' + key + '/jobs';
            const r = await request(url, { signal: AbortSignal.timeout(12000), redirect: 'error' });
            if (!r.ok) throw Error();
            const rows = key === 'v2ex' ? community(await r.text(), at) : board(key, await r.json());
            feeds[key] = { at, rows };
          } catch {
            feeds[key] = { ...feeds[key], failed: true };
          }
        }),
      );
      save(localFeed, { at, feeds });
    })().finally(() => {
      refreshing = null;
    });
    return refreshing;
  }
  function read() {
    const { at = 0, feeds = {} } = combined();
    const partner = api.snapshot();
    const grants = proof();
    const now = Date.now(),
      all = new Map(),
      info = [];
    for (const [key, name] of Object.entries(sources)) {
      const src = feeds[key],
        fresh = src && now - src.at < 3 * day;
      const rows = (fresh ? src.rows : []).filter((j) => key !== 'v2ex' || dateCN(now - 14 * day) < j.start);
      for (const j of rows) all.set(j.id, j);
      info.push({
        name,
        count: rows.length,
        at: src?.at,
        failed: !!src?.failed,
        collect: allowed(grants, key, 'collect', now),
      });
    }
    const bank = require('../web/src/jobs/snapshot.json').map((j) => ({
      ...j,
      source: 'official',
      company: '渣打银行',
      region: '国内',
      large: true,
      referral: true,
      feed: 'bank',
    }));
    info.push({ name: '渣打银行 · 历史快照', count: bank.length, collect: false });
    const data = load(file, { companies: [], jobs: [], applications: [] });
    const annotate = (j) => ({
      ...j,
      commercial: allowed(grants, (j.feed || 'internal') + ':' + j.id, 'commercial-display', now),
    });
    return {
      at: Math.max(at, ...partner.info.map((x) => x.at)),
      partnerDue: partner.due,
      info: [...partner.info, ...info],
      ...data,
      jobs: data.jobs.map(annotate),
      external: [...partner.rows, ...[...all.values(), ...bank].map(annotate)],
    };
  }
  async function handle(b) {
    if (b?.op === 'catalog') {
      const rows = load(path.join(localDir, 'job-catalog.json'), []);
      return { jobs: rows.filter(row => /^https:\/\/(www|m)\.(zhipin|liepin|zhaopin)\.com\//.test(row.url)) };
    }
    if (b?.op === 'targets') {
      return require('./job-targets').targets(load(path.join(localDir, 'job-targets.json'), { jobs: [] }));
    }
    if (b?.op === 'cities') return city.snapshot();
    if (b?.op === 'cityHighlights') return city.highlights();
    if (b?.op === 'openCities') return city.snapshot();
    if (b?.op === 'refreshCities') return b.wait === false ? city.start() : city.refresh();
    if (b?.op === 'checkCityJob') return city.verify(b.id);
    if (b?.op === 'partners') await api.refresh();
    else if (b?.op === 'verify') await api.verify(b.id);
    else if (b?.op === 'refresh') await Promise.all([refresh(), api.refresh()]);
    else if (b) {
      const data = load(file, { companies: [], jobs: [], applications: [] });
      modify(data, b, Date.now());
      save(file, data);
    }
    return read();
  }
  return { read, refresh, handle, scheduleCities: city.schedule };
}
module.exports = { create, modify, board, community, allowed };
