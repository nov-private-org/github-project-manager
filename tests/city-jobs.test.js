'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const {
  cityJobs,
  tencent,
  directions,
  companies,
  companyPage,
  domestic,
  publicPost,
  eligibility,
} = require('../core-api/city-jobs');
const {
  emptyBase,
  makeVersion,
  evidence,
  compare,
  importDoc,
  filterJobs,
  mixEmployers,
} = require('../web/src/jobs/hubModel.ts');
const { blank } = require('../web/src/blue/apps/resume/model.ts');

function extraEmpty(url) {
  if (url.hostname === 'hrcareersweb.antgroup.com')
    return Response.json({ success: true, currentPage: 1, totalCount: 0, content: [] });
  if (url.hostname === 'job.xiaohongshu.com')
    return Response.json({ success: true, data: { pageNum: 1, total: 0, list: [] } });
  if (url.hostname === 'job.ctrip.com')
    return Response.json({ retCode: '201', retValue: { total: 0, recruitJobAdList: [] } });
}
const at = Date.parse('2026-12-29T07:30:00+08:00');
const post = {
  PostId: '1234567890123456789',
  RecruitPostId: 505,
  IsValid: true,
  CategoryName: '技术',
  RecruitPostName: 'AI 前端研发工程师',
  LocationName: '北京',
  CountryName: '中国',
  PostURL: 'https://example.org/no',
  LastUpdateTime: '2026年12月28日',
  Responsibility: '1. 负责 React、TypeScript 开发大模型应用及交互。2. 使用 Agent 开发工作流。',
};
const payload = (...Posts) => ({ Code: 200, Data: { Count: Posts.length, Posts } });
const listing = tencent(payload(post), at)[0];
test('only explicitly valid five-city programmer posts survive, with canonical direct URL and real date', () => {
  assert.equal(listing.start, '2026-12-28');
  assert.equal(listing.url, 'https://careers.tencent.com/jobdesc.html?postId=' + post.PostId);
  assert.ok(listing.roles.includes('AI 前端'));
  assert.ok(listing.roles.includes('前端'));
  assert.ok(listing.skills.includes('React'));
  assert.ok(!listing.skills.includes('Java'));
  for (const patch of [
    { LocationName: '西安' },
    { CategoryName: '产品' },
    { CountryName: '美国' },
    { IsValid: false },
    { RecruitPostName: '广州前端工程师' },
    { RecruitPostName: '企业微信开发工程师（成都）' },
    { PostId: '../other' },
    { LastUpdateTime: '2027年01月02日' },
    { RecruitPostName: '外包后端工程师' },
  ])
    assert.equal(tencent(payload({ ...post, ...patch }), at).length, 0);
  assert.throws(() => tencent({ Code: 200, Data: {} }, at));
});
test('job roles follow hiring area, not just search keywords or tooling', () => {
  assert.deepEqual(directions('AI Agent 产品经理'), []);
  assert.deepEqual(directions('客服端运营经理', '招募前端工程师'), []);
  assert.deepEqual(directions('后端开发工程师', '日常使用 AI 工具辅助编码'), ['后端']);
  assert.deepEqual(directions('AI-Native 全栈研发工程师'), ['AI Native', '全栈']);
  assert.deepEqual(directions('智能体前端工程师'), ['AI Agent', 'AI 前端', '前端']);
  assert.deepEqual(directions('高级前端工程师', '负责 AI 原生平台前端架构'), [
    'AI 前端',
    'AI Native',
    '前端',
  ]);
});
test('source pages isolate listings from navigation, scripts and unverified locations', () => {
  const fixture =
    '<details><summary><h3>后端工程师</h3><span>杭州</span></summary>负责 Java 服务与微服务架构研发</details>';
  const spec = companies.find((x) => x[0] === 'soke');
  const rows = companyPage(
    spec,
    '<script>' +
      fixture +
      '</script>' +
      fixture +
      fixture.replace('杭州', '南京') +
      fixture.replace('后端工程师', '已关闭后端工程师'),
  );
  assert.equal(rows.length, 1);
  assert.equal(rows[0].city, '杭州');
  assert.equal(rows[0].url, spec[2]);
  assert.deepEqual(companyPage(spec, '<div>暂无在招岗位</div>'), []);
  assert.throws(() => companyPage(spec, '<div>please sign in</div>'));
  const multi = companyPage(
    companies.find((x) => x[0] === 'liblib'),
    '<div class="joinus_jobItemTitle__v2">1. 前端开发工程师<span> ｜ 北京/上海</span></div><li>参与 AI 文生图产品的设计和开发</li>',
  );
  assert.equal(multi.length, 1);
  for (const city of ['北京', '上海']) assert.equal(filterJobs(multi, city, 'AI 前端', '', '').length, 1);
  assert.equal(filterJobs(multi, '杭州', '', '', '').length, 0);
});
test('same source ID is deduplicated, repeated refresh coalesces, failed sources expire, no remote personal text', async () => {
  let cache = {},
    calls = 0,
    now = at,
    fail = false;
  const api = cityJobs({
    detailLimit: 0,
    read: () => structuredClone(cache),
    save: (x) => {
      cache = structuredClone(x);
    },
    clock: () => now,
    request: async (url, { redirect }) => {
      calls++;
      assert.equal(redirect, 'error');
      if (fail) throw Error('offline');
      if (url.startsWith('https://careers.tencent.com/')) {
        const u = new URL(url);
        assert.equal(u.searchParams.get('language'), 'zh-cn');
        return Response.json(payload(post));
      }
      if (url.startsWith('https://hr.163.com/'))
        return Response.json({ code: 200, data: { list: [], total: 0 } });
      if (url.startsWith('https://zhaopin.meituan.com/'))
        return Response.json({ status: 1, data: { list: [], page: { pageNo: 1, totalCount: 0 } } });
      const extra = extraEmpty(new URL(url));
      if (extra) return extra;
      assert.ok(companies.some((item) => item[2] === url));
      return new Response('<b>暂无在招岗位</b>');
    },
  });
  assert.equal(api.snapshot().due, true);
  const results = await Promise.all([api.refresh(), api.refresh()]);
  const first = calls;
  assert.equal(first, companies.length + 6);
  assert.equal(results[0].jobs.length, 1);
  assert.deepEqual(results[0].failed, []);
  await api.refresh();
  assert.equal(calls, first);
  now += 3599999;
  await api.refresh(true);
  assert.equal(calls, first);
  now += 1;
  assert.equal(api.snapshot().due, true);
  api.highlights(true);
  assert.equal(calls, first, 'opening the homepage cannot trigger a scan');
  fail = true;
  const stop = api.schedule();
  const fallback = await api.refresh(true);
  stop();
  assert.equal(calls, 2 * first, 'background and concurrent refresh share a pass');
  assert.equal(fallback.jobs[0].stale, true);
  assert.equal(fallback.jobs[0].checkedAt, at);
  assert.ok(fallback.failed.includes('腾讯'));
  now += 24 * 3600000;
  assert.equal(api.snapshot().jobs.length, 0);
  assert.equal(api.snapshot().due, true);
});
test('company diversity preserves per-company order and search constraints intersect', () => {
  const a = listing,
    b = { ...a, id: '2' },
    c = { ...a, id: '3', company: 'B', city: '上海' };
  assert.deepEqual(mixEmployers([a, b, c]), [a, c, b]);
  assert.deepEqual(filterJobs([a, c], '北京', 'AI 前端', '腾讯', 'react 北京'), [a]);
  assert.deepEqual(filterJobs([a, c], '上海', 'AI 前端', '腾讯', 'react'), []);
  assert.deepEqual(filterJobs([a, c], '', '后端', '', ''), []);
});
test('version ranking never adds missing experience or changes the base; intent is not evidence', () => {
  const base = emptyBase().doc;
  base.contact = { name: '测试', career: 'AI 前端工程师' };
  base.skills = [{ value: 'Solid' }, { value: 'React' }];
  base.workHistory = [{ company: '示例', bullets: [{ value: 'CSS' }, { value: 'React 页面开发' }] }];
  base.projectExperience = [{ name: 'A' }, { name: 'B', mainWork: [{ value: 'React' }] }];
  const original = structuredClone(base);
  const v = makeVersion(base, listing);
  assert.equal(v.doc.skills[0].value, 'React');
  assert.equal(v.doc.projectExperience[0].name, 'B');
  assert.equal(v.doc.workHistory[0].bullets[0].value, 'React 页面开发');
  assert.ok(compare(v.doc, listing).missing.includes('TypeScript'));
  assert.equal(evidence(v.doc).includes('TypeScript'), false);
  assert.equal(evidence(v.doc).includes('工程师'), false);
  v.doc.contact.name = '改动';
  assert.deepEqual(base, original);
  assert.equal(importDoc(JSON.stringify(v.doc))[0].contact.name, '改动');
});
test('local workshop imports skip demo and log fields, preserve legacy Simple Resume and reject malformed data', () => {
  const old = {
    ...blank(),
    name: '测试',
    work: '单位\n开发',
    projects: '应用\n前端',
    education: '学校',
    skills: 'HTML、React',
    jd: '不导出的岗位文本',
  };
  const [converted] = importDoc(JSON.stringify([{ ...old, sample: true }, old]));
  assert.ok(evidence(converted).includes('React'));
  assert.ok(!JSON.stringify(converted).includes(old.jd));
  assert.equal(
    importDoc(JSON.stringify({ contact: { name: '测试' }, skills: ['CSS'] }))[0].skills[0].value,
    'CSS',
  );
  assert.throws(() => importDoc('{"contact":{"name":42},"skills":[]}'));
  assert.throws(() => importDoc('{"name":"not a resume"}'));
  assert.throws(() => importDoc(JSON.stringify([{ ...old, sample: true }])));
});

const mt = {
  jobUnionId: '123456',
  jobFamily: '技术类',
  jobType: '3',
  jobStatus: '000',
  name: '全栈研发工程师',
  cityList: [{ name: '北京市' }, { name: '杭州市' }, { name: '西安市' }],
  refreshTime: at - 1000,
  jobDuty: '负责开发后台管理系统及前端工具',
  jobRequirement: 'Vue、TypeScript',
};
const ne = {
  id: 2345,
  name: 'Java 开发工程师',
  firstPostTypeName: '技术',
  workType: '0',
  recruitNum: 1,
  workPlaceNameList: ['广州市'],
  updateTime: at - 5000,
  description: '优化数据存储和后端服务',
  requirement: '熟悉 Redis',
};
const day = 86400000;
function trial(run, detailLimit = 0) {
  let cache = {},
    now = at;
  const calls = [];
  const api = cityJobs({
    detailLimit,
    clock: () => now,
    read: () => structuredClone(cache),
    save: (data) => {
      cache = structuredClone(data);
    },
    request: async (url, options) => {
      assert.equal(options.redirect, 'error');
      const u = new URL(url);
      calls.push(u);
      const result = await run(u, options.body ? JSON.parse(options.body) : null);
      if (result instanceof Response) return result;
      if (result) return Response.json(result);
      if (u.pathname.endsWith('/Query')) return Response.json(payload());
      if (u.pathname.endsWith('/queryPage'))
        return Response.json({ code: 200, data: { list: [], total: 0 } });
      if (u.pathname.endsWith('/getJobList'))
        return Response.json({ status: 1, data: { list: [], page: { pageNo: 1, totalCount: 0 } } });
      return extraEmpty(u) || new Response('<div>暂无开放职位</div>');
    },
  });
  return {
    api,
    calls,
    advance: (ms) => {
      now += ms;
    },
  };
}
test('NetEase and Meituan accept active social recruitment with explicit city, source dates and canonical links', () => {
  const a = domestic('ne', ne, at),
    b = domestic('mt', mt, at);
  assert.equal(a.url, 'https://hr.163.com/job-detail.html?id=2345');
  assert.equal(b.city, '北京 / 杭州');
  assert.ok(b.skills.includes('TypeScript') && a.skills.includes('Redis'));
  assert.ok(a.roles.includes('后端'));
  assert.equal(a.start, '2026-12-29');
  for (const change of [
    { recruitNum: 0 },
    { workType: '1' },
    { workPlaceNameList: ['南京市'] },
    { updateTime: at + 1 },
  ]) {
    assert.equal(domestic('ne', { ...ne, ...change }, at), undefined);
  }
  for (const change of [
    { jobStatus: '999' },
    { jobType: '2' },
    { jobFamily: '零售类' },
    { expiredTime: at },
    { jobUnionId: '/wrong' },
  ]) {
    assert.equal(domestic('mt', { ...mt, ...change }, at), undefined);
  }
});
test('complete catalog is counted before filtering and disappearance is respected only on full reads', async () => {
  let phase = 0;
  const all = Array.from({ length: 201 }, (_, i) => ({
    ...post,
    PostId: String(1000000000000 + i),
    RecruitPostId: i + 1,
    RecruitPostName: '前端工程师 ' + i,
  }));
  const { api, advance } = trial((u) => {
    if (!u.pathname.endsWith('/Query')) return;
    if (phase === 3) return payload();
    const n = Number(u.searchParams.get('pageIndex'));
    assert.equal(u.searchParams.get('keyword'), '');
    if (phase === 2 && n === 2) throw Error('timeout');
    return {
      Code: 200,
      Data: { Count: 201, Posts: n === 1 || phase === 1 ? all.slice(0, 200) : all.slice(200) },
    };
  });
  const pending = api.start();
  assert.equal(pending.refreshing, true);
  const data = await api.refresh();
  assert.equal(data.refreshing, false);
  assert.equal(data.coverage[0].pages, 2);
  assert.equal(data.coverage[0].scanned, 201);
  assert.equal(data.jobs.length, 201);
  for (phase of [1, 2]) {
    advance(3600000);
    const half = await api.refresh();
    assert.ok(half.failed.includes('腾讯'));
    assert.equal(half.jobs.length, 201);
    assert.equal(half.coverage[0].scanned, 200);
    assert.equal(half.jobs.filter((j) => j.stale).length, 1);
    assert.ok(half.jobs.find((j) => j.stale).review);
  }
  phase = 3;
  advance(3600000);
  assert.deepEqual((await api.refresh()).jobs, []);
});
test('new dates do not promote unchanging roles, unknown dates, failed details or stale feeds', async () => {
  let latest = at;
  const { api, advance } = trial((u) =>
    u.pathname.endsWith('/queryPage')
      ? { code: 200, data: { list: [{ ...ne, updateTime: latest }], total: 1 } }
      : undefined,
  );
  const j = (await api.refresh()).jobs[0];
  assert.equal(j.review, '待核验');
  assert.equal(eligibility({ ...j, check: 'matched', detailAt: at }, at), '');
  assert.ok(eligibility({ ...j, check: 'unknown' }, at));
  assert.ok(eligibility({ ...j, start: '' }, at));
  assert.ok(eligibility({ ...j, firstPosted: '2026-11-01' }, at));
  assert.ok(eligibility({ ...j, start: '2026-12-15' }, at));
  assert.ok(eligibility(j, at + 6 * 3600000));
  advance(31 * day);
  latest += 31 * day;
  const after = (await api.refresh()).jobs[0];
  assert.equal(after.review, '长期挂出');
  assert.equal(after.since, j.since);
});
test('freshly matching details require exact job number, title, location and source status. Closed stays out after a stale list refresh', async () => {
  let detail = { ...mt, firstPostTime: at - 91 * day };
  const { api, calls, advance } = trial((u, b) => {
    if (u.pathname.endsWith('getJobList'))
      return { status: 1, data: { list: [mt], page: { totalCount: 1, pageNo: b.page.pageNo } } };
    if (u.pathname.endsWith('getJobDetail')) {
      assert.deepEqual(b, { jobUnionId: mt.jobUnionId });
      return { status: 1, data: detail };
    }
  });
  const j = (await api.refresh()).jobs[0];
  const n = calls.length;
  assert.equal((await api.verify('https://example.com/')).state, 'absent');
  assert.equal(calls.length, n);
  const pair = await Promise.all([api.verify(j.id), api.verify(j.id)]);
  assert.equal(pair[0].state, 'matched');
  assert.equal(pair[0].job.review, '长期挂出');
  assert.equal(calls.length, n + 1);
  for (const change of [
    { jobUnionId: '2' },
    { name: '同名并非同岗' },
    { cityList: [{ name: '上海' }] },
    { jobStatus: '999' },
  ]) {
    advance(310000);
    detail = { ...mt, ...change };
    assert.equal((await api.verify(j.id)).state, 'unknown');
    assert.equal(api.snapshot().jobs[0].review, '详情待复核');
  }
  advance(310000);
  detail = { ...mt, expiredTime: at };
  assert.equal((await api.verify(j.id)).state, 'closed');
  advance(3600000);
  assert.equal((await api.refresh()).jobs.length, 0);
});
test('rate limits are respected across refreshes; connection errors never count as a closure', async () => {
  let throttle = true;
  const { api, advance, calls } = trial((u) => {
    if (u.pathname.endsWith('Query')) return payload(post);
    if (u.pathname.endsWith('ByPostId')) {
      if (throttle) return new Response('', { status: 429, headers: { 'retry-after': '7200' } });
      return { Code: 200, Data: post };
    }
  });
  const j = (await api.refresh()).jobs[0];
  assert.equal((await api.verify(j.id)).state, 'unknown');
  const before = calls.filter((x) => x.hostname === 'careers.tencent.com').length;
  advance(3600000);
  await api.refresh();
  await api.verify(j.id);
  assert.equal(calls.filter((x) => x.hostname === 'careers.tencent.com').length, before);
  advance(3700000);
  throttle = false;
  assert.equal((await api.verify(j.id)).state, 'matched');
});

test('automatic sweep compares trusted details before showing priority IDs and never sends a browser-supplied title or URL', async () => {
  const ant = {
    id: 168001,
    name: '高级前端技术专家',
    categories: ['技术类-前端'],
    workLocations: ['杭州', '北京'],
    publishTime: '2026-12-26T16:00:00.000+00:00',
    description: '负责设计搭建团队的前端架构',
  };
  const red = {
    positionId: 190,
    positionName: '前端AI Agent 工程师',
    recruitStatus: 'in_recruitment',
    workplace: '北京市，上海市',
    publishTime: '2026-12-27',
    duty: '基于智能体打造交互平台',
  };
  const trip = {
    id: '5001',
    fromId: 'MJ005',
    jobTitle: '前端开发工程师',
    kind: '1',
    category: '1',
    cityName: 'Shanghai',
    publishDate: '2026-12-27',
    requirements: '参与开发搜索引擎的前端页面',
  };
  let wrong = false;
  const { api, advance, calls } = trial((u, b) => {
    if (u.hostname === 'job.ctrip.com') {
      assert.ok(!b.condition.fromId.length || b.condition.fromId[0] === 'MJ005');
      return { retCode: '201', retValue: { total: 1, recruitJobAdList: [trip] } };
    }
    if (u.hostname === 'job.xiaohongshu.com') {
      assert.ok(!b.positionName || b.positionName === red.positionName);
      return {
        success: true,
        data: { pageNum: 1, total: 1, list: [wrong ? { ...red, positionId: 191 } : red] },
      };
    }
    if (u.hostname === 'hrcareersweb.antgroup.com') {
      if (u.pathname.endsWith('getDetail')) {
        assert.equal(b.id, ant.id);
        return { success: true, content: ant };
      }
      return { success: true, currentPage: 1, totalCount: 1, content: [ant] };
    }
  }, 60);
  const first = await api.refresh();
  assert.deepEqual(first.failed, []);
  assert.equal(first.jobs.length, 3);
  assert.equal(first.jobs.filter((j) => !j.review).length, 3);
  assert.equal(api.highlights(false).ids.length, 3);
  assert.equal(first.jobs.find((j) => j.company === '蚂蚁集团').start, '2026-12-27');
  assert.equal(
    first.jobs.find((j) => j.company === '携程').url,
    'https://job.ctrip.com/#/experienced/jobList?fromId=MJ005',
  );
  const n = calls.length;
  advance(3600000);
  api.highlights(true);
  assert.equal(calls.length, n);
  wrong = true;
  assert.equal((await api.verify('red-190')).state, 'unknown');
  assert.equal(api.highlights(false).ids.length, 2);
  assert.equal(publicPost('red', { ...red, recruitStatus: 'expired' }, at), undefined);
  assert.equal(publicPost('trip', { ...trip, fromId: 'https://wrong.test' }, at), undefined);
});
test('one alternative split repairs an overlapping page, and unresolved duplicates remain visible in coverage', async () => {
  const posts = Array.from({ length: 101 }, (_, i) => ({ ...ne, id: 1100 + i, name: '前端开发工程师 ' + i }));
  let requests = 0;
  const { api } = trial((u, b) => {
    if (u.hostname === 'hr.163.com') {
      requests++;
      const rows = b.pageSize === 200 ? posts : b.currentPage === 1 ? posts.slice(0, 100) : [posts[99]];
      return { code: 200, data: { list: rows, total: 101 } };
    }
    if (u.hostname === 'hrcareersweb.antgroup.com') {
      const row = { id: 113, name: '前端工程师', workLocations: ['杭州'] };
      return { success: true, currentPage: 1, totalCount: 2, content: [row, row] };
    }
  });
  const b = await api.refresh();
  const net = b.coverage.find((c) => c.name === '网易'),
    ant = b.coverage.find((c) => c.name === '蚂蚁集团');
  assert.equal(requests, 3);
  assert.equal(net.scanned, 101);
  assert.equal(net.overlap, 0);
  assert.equal(ant.scanned, 1);
  assert.equal(ant.total, 2);
  assert.equal(ant.overlap, 1);
  assert.equal(b.jobs.filter((j) => j.company === '蚂蚁集团').length, 1);
});
test('job duties surface unlabelled web/stack opportunities but do not promote project management or deployment', () => {
  const roles = directions('APP终端研发工程师', '负责大众点评内容业务的大前端开发/全栈开发');
  assert.ok(roles.includes('前端') && roles.includes('全栈'));
  assert.deepEqual(directions('项目管理工程师', '负责智能体工程师招聘'), []);
  assert.deepEqual(directions('AI Agent 质量保障工程师'), []);
  assert.deepEqual(directions('FDE前端部署专家'), []);
  assert.ok(!directions('后端开发工程师', '配合前端工程师联调').includes('前端'));
});
test('new picks use actual verified entry IDs; the first visit never labels every role new', () => {
  const { newPicks } = require('../web/src/jobs/arrivals.ts');
  assert.deepEqual([...newPicks(['a', 'b'], null)], []);
  assert.deepEqual([...newPicks(['a', 'b', 'a'], new Set(['a']))], ['b']);
  const { rankReason, currentListing } = require('../web/src/jobs/hubModel.ts');
  const row = { ...listing, priorityUntil: at + 1200, hideAt: at + 1500, checkedAt: at };
  assert.ok(currentListing(row, at));
  assert.equal(rankReason(row, at), '');
  assert.ok(rankReason(row, at + 1200));
  assert.equal(currentListing(row, at + 1500), false);
  assert.equal(filterJobs([listing], '', '', '', 'AI前端').length, 1);
});

test('a changed city or title cannot inherit details and an earlier list deadline wins', async () => {
  let row = { ...mt, expiredTime: at + 3 * 3600000 };
  const { api, advance } = trial((u, b) => {
    if (u.pathname.endsWith('getJobList'))
      return { status: 1, data: { page: { pageNo: b.page.pageNo, totalCount: 1 }, list: [row] } };
    if (u.pathname.endsWith('getJobDetail'))
      return { status: 1, data: { ...row, expiredTime: at + 6 * 3600000 } };
  });
  const pick = (await api.refresh()).jobs[0];
  assert.equal((await api.verify(pick.id)).job.review, '');
  advance(3600000);
  row = { ...row, name: '全栈开发工程师（新方向）' };
  assert.equal((await api.refresh()).jobs[0].review, '待核验');
  assert.equal((await api.verify(pick.id)).job.review, '');
  advance(2 * 3600000);
  assert.deepEqual(api.snapshot().jobs, []);
});

test('page snapshots stay within their view, age limit and explicit invalidation', () => {
  const { pageSnapshot } = require('../web/src/pageSnapshot.ts');
  const cache = pageSnapshot();
  const first = cache.save({ count: 3 }, 'jobs');
  assert.equal(cache.read('jobs'), first);
  assert.equal(cache.read('inbox'), undefined);
  assert.equal(cache.read('jobs', 0), undefined);
  cache.clear();
  assert.equal(cache.read('jobs'), undefined);
});
