'use strict';
// Owner-only search. Sources are fixed here, never derived from a search, resume or link supplied by the browser.
const cities = ['北京', '上海', '广州', '深圳', '杭州'];
const otherCities = [
  '成都',
  '武汉',
  '南京',
  '苏州',
  '重庆',
  '长沙',
  '西安',
  '天津',
  '合肥',
  '厦门',
  '香港',
  '新加坡',
  '东京',
  '伦敦',
  '曼谷',
];
const technologies = [
  'TypeScript',
  'JavaScript',
  'React',
  'Vue',
  'Next.js',
  'Node.js',
  'CSS',
  'HTML',
  'WebGL',
  'Python',
  'Java',
  'Go',
  'Golang',
  'Rust',
  'C++',
  'PHP',
  'Spring',
  'MySQL',
  'Redis',
  'Kafka',
  'PostgreSQL',
  'Kubernetes',
  'Docker',
  'Linux',
  'PyTorch',
  'LangChain',
  'RAG',
  'MCP',
  'LLM',
  'Agent',
  '大模型',
  '智能体',
  '微服务',
  '分布式',
  '高并发',
  '向量检索',
  '工作流',
];
const skills = technologies.map((t) => [
  t,
  new RegExp('(?<![a-z0-9])' + t.replace(/[.+]/g, '\\$&') + '(?![a-z0-9])', 'i'),
]);
const unique = (items) => [...new Set(items)];
const plain = (s) =>
  s
    .replace(/<[^>]*>/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&(?:nbsp|#160);/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
const agent = /智能体|(?<![a-z])agent(?:s|ic|runtime|hosting)?(?![a-z])/i;
const aiNative = /AI[\s-]*(?:native|原生)|原生\s*AI/i;
const ai = /(?<![a-z])ai(?![a-z])|大模型|智能体|LLM|AIGC|机器学习|生成式|agent|人工智能|模型推理/i;
function directions(title, duty = '') {
  if (
    !title ||
    /猎头|外包|派遣|驻场|人力外协|已关闭|暂停招聘|停止招聘|已招满|兼职|产品经理|项目经理|项目管理工程师|质量保障|质量管理|前端部署|产品策划|设计师|销售|售前|运营经理|解决方案|商务|运维|SRE|测试开发|测试工程师|安全审核|实习|校招|应届|研究员|数据标注|市场营销|招聘经理/i.test(
      title,
    )
  )
    return [];
  if (!/工程师|研发|开发|程序员|前端|后端|全栈|服务端|架构师|engineer|developer|full[\s-]*stack/i.test(title))
    return [];
  const build = duty.slice(0, 380);
  const product = /全栈|网站|[Ww]eb|研发|开发|工程师|[Aa]gent|[Aa][Ii]|全端/.test(title);
  const ownsFront =
    /(?:负责|设计|参与|主导|完成|覆盖|承担|开展|独立|推进|实现|从事)[^。；]{0,32}(?:前端|[Ww]eb|H5)(?:架构|开发|研发|渲染|交互|应用|工程|组件|页面|[（(])/.test(
      build,
    );
  const front =
    /前端|front[\s-]?end|(?:[Ww]eb|H5|小程序)(?:高级)?(?:研发|开发|工程师|工程化)/i.test(title) ||
    (product && ownsFront && !/协同前端|配合前端|与前端.{0,8}(协作|配合|对接|联调)/.test(build));
  const full =
    /全栈|full[\s-]*stack/i.test(title) ||
    (product && /(?:负责|承担|参与|岗位|完成)[^。；]{0,26}全栈(?:开发|研发|工程)/.test(build));
  const backend =
    /后端|后台|服务端|后臺|back[\s-]?end|服务器开发|(?:Java(?!Script)|Golang|Go语言|Python)\s*(?:高级)?(?:研发|开发|工程师)|(?:服务|中台|网关|微服务)研发/i.test(
      title,
    ) ||
    (product &&
      /(?:负责|主导|承担|独立|参与|覆盖|完成|设计)[^。；]{0,27}(?:后端|服务端|后台)(?:开发|研发|服务|系统|设计|架构|工程|平台)/.test(
        build,
      ));
  const isAgent =
    agent.test(title) ||
    build
      .split(/[。；]/)
      .some(
        (line) =>
          !/借助|善用|日常使用|辅助编程|AI 编程工具|编码工具|使用.{0,12}提升.*效率/i.test(line) &&
          /(?:研发|开发|建设|构建|设计|实现|搭建|打造|负责).{0,26}(?:智能体|agent)(?:s|ic)?(?:[^a-z]|$)|(?:智能体|agent).{0,16}(?:开发|建设|研发|构建|平台|架构|框架|系统|编排)/i.test(
            line,
          ),
      );
  const native = aiNative.test(title) || aiNative.test(build);
  const aiFront =
    front &&
    (ai.test(title) ||
      isAgent ||
      native ||
      /(?:AI|大模型|LLM|智能体|AIGC).{0,18}(?:前端|交互|产品|应用|平台)/i.test(build));
  const aiApp =
    /AI\s*[-+·]?\s*(应用|产品|系统|平台|应用开发)|大模型应用|模型应用开发|LLM\s*(应用|Application)|生成式AI开发/i.test(
      title,
    );
  return [
    isAgent && 'AI Agent',
    aiFront && 'AI 前端',
    native && 'AI Native',
    front && '前端',
    backend && '后端',
    full && '全栈',
    aiApp && 'AI 应用',
  ].filter(Boolean);
}

function job({
  id,
  title,
  company,
  city,
  url,
  duty,
  team = '',
  experience = '',
  start = '',
  direct = false,
  work = '',
}) {
  if (/职位已下线|停止招聘|暂停招聘|岗位已关闭|岗位已招满|该岗位已过期/.test(duty)) return;
  if (
    !city ||
    !city.split(' / ').every((c) => cities.includes(c)) ||
    !title ||
    title.length > 160 ||
    !id ||
    !url
  )
    return;
  const named = [...cities, ...otherCities].filter((x) => title.includes(x));
  if (named.length && !named.some((c) => city.includes(c))) return;
  const roles = directions(title, duty);
  if (!roles.length) return;
  const stack = skills.filter(([, regex]) => regex.test(title + ' ' + duty)).map(([key]) => key);
  const focus = duty
    .split(/(?:\d[、.．]\s*|[；。]|岗位职责|工作职责|你要做的事[：:]?|任职要求)/)
    .map((t) => t.trim().replace(/^[-、：:\s]+/, ''))
    .find(
      (t) =>
        t.length >= 12 &&
        t.length <= 125 &&
        !/@|https?:|[0-9]{7}|简历|投递|薪资|招聘|岗位目标|企业文化|欢迎|优先|年以上/.test(t) &&
        /^(?:负责|研发|参与|搭建|主导|独立|开发|设计|构建|协助|优化|维护|探索|把|基于|建设|面向|承担|推动|完成|打造|深度参与)/.test(
          t,
        ),
    );
  const topics = [
    '智能体编排',
    '智能体平台',
    '模型评测',
    '评测',
    '推理',
    '多模态',
    '对话',
    '搜索',
    '推荐',
    '知识库',
    '数据平台',
    '可视化',
    '音视频',
    '小程序',
    '性能优化',
    '工程化',
    '跨端',
    '中后台',
    '云原生',
    '客户端',
    '实时通信',
    '交易',
    '支付',
    '金融',
    '广告',
    '游戏',
    '电商',
    '企业微信',
    '微信小程序',
    '微信支付',
  ].filter((t) => duty.includes(t) || title.includes(t));
  return {
    id,
    title,
    company,
    city,
    url,
    roles,
    skills: stack,
    topics,
    focus: focus || '',
    experience,
    team,
    start,
    direct,
    work,
    source: 'official',
    sourceName: company + '官网',
    end: '',
  };
}
function tencent(payload, now) {
  if (
    payload?.Code !== 200 ||
    !Array.isArray(payload.Data?.Posts) ||
    (payload.Data.Count && !payload.Data.Posts.length)
  )
    throw Error('Invalid board');
  return payload.Data.Posts.flatMap((p) => {
    if (
      p?.IsValid !== true ||
      p.CountryName !== '中国' ||
      p.CategoryName !== '技术' ||
      typeof p.PostId !== 'string' ||
      !/^\d{12,24}$/.test(p.PostId) ||
      typeof p.RecruitPostName !== 'string'
    )
      return [];
    const date = /^(\d{4})年(\d{1,2})月(\d{1,2})日$/.exec(p.LastUpdateTime);
    const start = date ? date[1] + '-' + date[2].padStart(2, '0') + '-' + date[3].padStart(2, '0') : '';
    const published = Date.parse(start + 'T00:00:00+08:00');
    if (!Number.isFinite(published) || published > now || dayCN(published) !== start) return [];
    const key = Number.isSafeInteger(p.RecruitPostId) && p.RecruitPostId > 0 ? p.RecruitPostId : p.PostId;
    const team = unique([p.ProductName, p.BGName].filter((s) => typeof s === 'string' && s))
      .join(' · ')
      .slice(0, 86);
    return [
      job({
        id: 'tx-' + key + '-' + p.LocationName,
        company: '腾讯',
        city: p.LocationName,
        direct: true,
        team,
        title: plain(p.RecruitPostName),
        duty: plain(String(p.Responsibility || '')).slice(0, 3500),
        experience: String(p.RequireWorkYearsName || '').slice(0, 48),
        start,
        url: 'https://careers.tencent.com/jobdesc.html?postId=' + p.PostId,
      }),
    ]
      .filter(Boolean)
      .map((row) => ({ ...row, postId: p.PostId }));
  });
}

// Read the visible role block, not a site's footer, navigation, scripts or generic company description.
const companies = [
  ['younavi', 'YouNavi', 'https://younavi.me/careers'],
  ['soke', '授客 AI', 'https://www.soke.cn/careers'],
  ['memory', 'MemoryLake', 'https://www.memorylake.ai/zh/careers'],
  ['lumi', '光启无界', 'https://lumicross.ai/zh/careers'],
  ['flypai', '飞派科技', 'https://www.flypai.com/jobs.html'],
  ['jienor', '杰诺科技', 'https://jienor.com/join/'],
  ['dtns', 'DTNS.OS', 'https://www.dtns.top/join.html'],
  ['evermind', 'EverMind', 'https://evermind.ai/zh/careers'],
  ['liblib', 'LiblibAI', 'https://www.liblib.art/us/joinus'],
  ['wbell', '风铃 AI', 'https://wbellai.com/careers'],
  ['joining', '具影智能', 'https://www.joiningsim.com/pages/careers/frontend-engineer.html'],
  ['uma', '优码云', 'https://www.umayun.com/careers'],
];
function companyPage([key, company, base], html) {
  const body = html
    .replace(/<(script|style|svg)\b[\s\S]*?<\/\1>/gi, '')
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/\s+/g, ' ');
  const rows = [];
  let recognized = 0;
  function add(title, place, block, link = base) {
    if (!title || !place) return;
    recognized++;
    const city = cities.filter((c) => place.includes(c)).join(' / ');
    const duty = plain(block.replace(/<li(?:\s[^>]*)?>/gi, '。')).slice(0, 2400);
    if (/校招|实习/.test(place) && !/全职|社招/.test(place)) return;
    if (/已招满|已关闭|停止招聘|暂停招聘|职位已下线/.test(duty)) return;
    const id = key + '-' + (link === base ? title : link.slice(base.length));
    const row = job({
      id,
      title,
      city,
      company,
      duty,
      url: link,
      direct: link !== base || key === 'joining',
      experience: duty.match(/(?:\d+[-~至]?)?\d+\s*年(?:以上|及以上)?[^，。；,\s]{0,12}经验/)?.[0] || '',
      work: place.includes('远程')
        ? '可远程'
        : place.includes('混合')
        ? '混合办公'
        : place.includes('全职')
        ? place.includes('实习')
          ? '全职 / 实习'
          : '全职'
        : '',
    });
    if (row) rows.push(row);
  }
  if (key === 'younavi' || key === 'soke' || key === 'flypai') {
    for (const [block] of body.matchAll(/<details\b[^>]*>[\s\S]*?<\/details>/gi)) {
      const summary = block.match(/<summary\b[^>]*>(.*?)<\/summary>/i)?.[1];
      const title = summary?.match(/(?:<h3\b[^>]*>|<span class="job-title">)([^<]+)</)?.[1];
      const anchor = block.match(/^<details\b[^>]*\bid="([a-z0-9-]+)"/i)?.[1];
      if (summary && title) add(plain(title), plain(summary), block, anchor ? base + '#' + anchor : base);
    }
  } else if (key === 'memory') {
    for (const [block, path] of body.matchAll(
      /<a\b[^>]*href="(\/zh\/careers\/[a-z0-9-]+)"[^>]*>.*?<\/a>/gi,
    )) {
      const title = block.match(/<h3\b[^>]*>([^<]+)</)?.[1];
      if (title) add(plain(title), plain(block.split('<h3')[0]), block, new URL(path, base).href);
    }
  } else if (key === 'lumi') {
    for (const block of body.split(/<h2\b[^>]*>/i).slice(1)) {
      const title = block.match(/^([^<]{2,90})<\/h2>/)?.[1];
      const location = plain(block)
        .slice(0, 110)
        .match(/(?:全职|实习|兼职)\s*[\u4e00-\u9fa5]{2}/)?.[0];
      if (title) add(title, location, block);
    }
  } else if (key === 'liblib') {
    for (const entry of body.split(/<div class="[^"]*jobItemTitle__[^"]*">/).slice(1)) {
      const title = entry.match(/^\s*\d+[.、]\s*([^<]+)</)?.[1]?.trim();
      const place = entry.match(/<span[^>]*>([^<]+)<\/span>/)?.[1];
      add(title, place, entry);
    }
  } else if (key === 'joining') {
    const title = body.match(/<h1 id="career-title">([^<]+)<\/h1>/)?.[1];
    const place = plain(body).match(/工作地点\s*(\S+)\s*职位类型\s*(\S+)/);
    if (place)
      add(
        title,
        place[1] + place[2],
        body
          .split(/工作地点/)[0]
          .split(/岗位职责|工作职责|<h1/)
          .at(-1),
      );
  } else if (key === 'evermind' || key === 'jienor' || key === 'wbell') {
    const heading = key !== 'jienor' ? /<h3\b[^>]*>/i : /<h4\b[^>]*>/i;
    for (const block of body.split(heading).slice(1)) {
      const title = block.match(/^([^<]{2,90})<\/h[34]>/)?.[1];
      const place = plain(block.slice(block.indexOf('</h')))
        .split(/申请|投递/)[0]
        .slice(0, 24);
      if (title && cities.some((c) => place.includes(c)))
        add(title, place, key === 'evermind' ? title : block);
    }
  } else if (key === 'dtns') {
    for (const item of body.split('<div class="job-card">').slice(1)) {
      const title = item.match(/<span class="lang-zh">([^<]+)<\/span>/)?.[1];
      const place = [...item.matchAll(/<span class="job-tag lang-zh">([^<]+)<\/span>/g)]
        .map((x) => x[1])
        .join(' ');
      add(title, place, item.split('</a>')[0]);
    }
  } else if (key === 'uma' && /深圳\s*\/\s*远程混合/.test(plain(body))) {
    for (const block of body.split(/<div class="[^"]*roleTitle__[^"]*">/).slice(1)) {
      add(block.split('</div>')[0].trim(), '深圳 混合', block.split('</article>')[0].slice(0, 1800));
    }
  }
  if (!recognized && !/暂无(在招|开放)?(职位|岗位)/.test(plain(body)))
    throw Error('Unrecognized careers page');
  return rows;
}

const dayCN = (ms) => new Date(ms + 8 * 3600000).toISOString().slice(0, 10);
const datestamp = (time, now) => (Number.isSafeInteger(time) && time > 0 && time <= now ? dayCN(time) : '');
function locations(raw) {
  if (!Array.isArray(raw)) return '';
  return cities.filter((c) => raw.some((name) => name === c || name === c + '市')).join(' / ');
}

function domestic(key, p, now) {
  const mt = key === 'mt';
  if (!p || typeof p.name !== 'string') return;
  const id = String(mt ? p.jobUnionId : p.id);
  if (!/^\d{1,22}$/.test(id)) return;
  if (mt) {
    if (
      p.jobType !== '3' ||
      p.jobFamily !== '技术类' ||
      p.jobStatus !== '000' ||
      (p.expiredTime != null && (!Number.isSafeInteger(p.expiredTime) || p.expiredTime <= now))
    )
      return;
  } else if (
    p.workType !== '0' ||
    !(p.recruitNum > 0) ||
    !['技术', '游戏程序', '人工智能'].includes(p.firstPostTypeName)
  )
    return;
  const date = mt ? p.refreshTime : p.updateTime;
  if (date > now || p.firstPostTime > now) return;
  const city = locations(mt ? p.cityList?.map((x) => x?.name) : p.workPlaceNameList);
  const duty = plain(String((mt ? p.jobDuty : p.description) || '')).slice(0, 3500);
  const row = job({
    id: key + '-' + id,
    title: plain(p.name),
    company: mt ? '美团' : '网易',
    city,
    direct: true,
    duty,
    url: mt
      ? 'https://zhaopin.meituan.com/web/position/detail?highlightType=social&jobUnionId=' + id
      : 'https://hr.163.com/job-detail.html?id=' + id,
    start: datestamp(date, now),
    team: String((mt ? p.department?.[0]?.name : p.firstDepName) || '').slice(0, 80),
    experience: String((mt ? p.workYear : p.reqWorkYearsName) || '').slice(0, 48),
  });
  if (!row) return;
  const requirement = String((mt ? p.jobRequirement : p.requirement) || '').slice(0, 3500);
  row.skills = unique([...row.skills, ...skills.filter(([, r]) => r.test(requirement)).map(([t]) => t)]);
  return {
    ...row,
    postId: id,
    firstPosted: datestamp(p.firstPostTime, now),
    expiresAt: mt ? p.expiredTime || 0 : 0,
  };
}

const txBase = 'https://careers.tencent.com/tencentcareer/api/post/';
const mtBase = 'https://zhaopin.meituan.com/api/official/job/';
const neBase = 'https://hr.163.com/api/hr163/position/';

const antAPI = 'https://hrcareersweb.antgroup.com/api/';
const tripAPI = 'https://job.ctrip.com/api/hrrecruit/getJobAd';
const redAPI = 'https://job.xiaohongshu.com/websiterecruit/position/pageQueryPosition';
const localCities = {
  Beijing: '北京',
  Shanghai: '上海',
  Guangzhou: '广州',
  Shenzhen: '深圳',
  Hangzhou: '杭州',
};
function tripRequest(index, size, fromId = []) {
  return [
    tripAPI,
    {
      condition: {
        fromId,
        keyword: '',
        kind: ['Regular'],
        country: [],
        city: [],
        bucode: [],
        jobFamilyCode: [],
        jobFamilyGroupCode: [],
        category: 1,
      },
      pager: { index: String(index), size: String(size) },
    },
  ];
}
const redRequest = (pageNum, pageSize, positionName = '') => [
  redAPI,
  { recruitType: 'social', positionName, pageNum, pageSize },
];

function publicPost(key, p, now) {
  if (!p) return;
  const ant = key === 'ant',
    red = key === 'red';
  const id = String(red ? p.positionId : p.id);
  const title = ant ? p.name : red ? p.positionName : p.jobTitle;
  if (!/^\d{1,18}$/.test(id) || typeof title !== 'string' || !Number.isSafeInteger(Number(id))) return;
  if (red && p.recruitStatus !== 'in_recruitment') return;
  if (!ant && !red && (p.kind !== '1' || p.category !== '1' || !/^[A-Za-z0-9_-]{2,40}$/.test(p.fromId || '')))
    return;
  const rawLocation = ant
    ? p.workLocations
    : String(red ? p.workplace : p.cityName)
        .split(/[,，、/]/)
        .map((x) => localCities[x.trim()] || x.trim());
  const city = locations(rawLocation);
  const rawTime = ant || red ? p.publishTime : p.publishDate;
  const published = Date.parse(/^\d{4}-\d\d-\d\d$/.test(rawTime) ? rawTime + 'T00:00:00+08:00' : rawTime);
  if (published > now) return;
  const start = datestamp(published, now);
  const duty = plain(String((ant ? p.description : red ? p.duty : p.requirements) || '')).slice(0, 3500);
  const url = ant
    ? 'https://talent.antgroup.com/off-campus-position?positionId=' + id + '&lang=zh'
    : red
    ? 'https://job.xiaohongshu.com/social/position?positionId=' + id
    : 'https://job.ctrip.com/#/experienced/jobList?fromId=' + p.fromId;
  const row = job({
    id: key + '-' + id,
    title: plain(title),
    company: ant ? '蚂蚁集团' : red ? '小红书' : '携程',
    city,
    direct: true,
    duty,
    url,
    start,
    team: String((ant ? p.department : red ? p.jobType : p.buName) || '').slice(0, 80),
  });
  if (!row) return;
  const requirements = String((ant ? p.requirement : red ? p.qualification : '') || '').slice(0, 3500);
  row.skills = unique([...row.skills, ...skills.filter(([, r]) => r.test(requirements)).map(([t]) => t)]);
  return {
    ...row,
    postId: id,
    fromId: key === 'trip' ? p.fromId : undefined,
    dateType: 'published',
    proof: red ? 'status' : key === 'trip' ? 'id' : 'detail',
  };
}
function catalogue(key, raw, total, now) {
  if (!Array.isArray(raw)) throw Error('Invalid jobs list');
  return {
    jobs: raw.map((p) => publicPost(key, p, now)).filter(Boolean),
    total,
    ids: raw.map((p) => (key === 'red' ? p?.positionId : p?.id)),
  };
}
const additionalFeeds = [
  {
    key: 'ant',
    name: '蚂蚁集团',
    size: 20,
    maxPages: 80,
    list: (pageIndex, pageSize) => [
      antAPI + 'social/position/search',
      {
        key: '',
        regions: '',
        categories: '',
        subCategories: '',
        bgCode: '',
        socialQrCode: '',
        pageIndex,
        pageSize,
        channel: 'group_official_site',
        language: 'zh',
      },
    ],
    page: (r, now, n) => {
      if (r?.success !== true || r.currentPage !== n) throw Error('Unrecognized Ant page');
      return catalogue('ant', r.content, r.totalCount, now);
    },
    detail: (id) => [
      antAPI + 'position/getDetail',
      { id: Number(id), language: 'zh', channel: 'group_official_site' },
    ],
  },
  {
    key: 'red',
    name: '小红书',
    size: 50,
    list: redRequest,
    page: (r, now, n) => {
      if (r?.success !== true || r.data?.pageNum !== n) throw Error('Unrecognized Xiaohongshu page');
      return catalogue('red', r.data.list, r.data.total, now);
    },
    detail: (_id, row) => redRequest(1, 50, row.title),
  },
  {
    key: 'trip',
    name: '携程',
    size: 50,
    list: tripRequest,
    page: (r, now) => {
      if (r?.retCode !== '201') throw Error('Unrecognized Ctrip page');
      return catalogue('trip', r.retValue?.recruitJobAdList, r.retValue?.total, now);
    },
    detail: (_id, row) => tripRequest(1, 1, [row.fromId]),
  },
];
function publicCheck(key, row, r, now) {
  const unknown = { state: 'unknown' };
  const raw =
    key === 'ant'
      ? r?.success && r.content
      : key === 'red'
      ? r?.success && r.data?.list?.find((x) => String(x.positionId) === row.postId)
      : r?.retCode === '201' && r.retValue?.recruitJobAdList?.find((x) => x.fromId === row.fromId);
  if (!raw) return unknown;
  if (key === 'red' && ['closed', 'offline', 'stopped', 'expired'].includes(raw.recruitStatus))
    return { state: 'closed' };
  const other = publicPost(key, raw, now);
  if (
    !other ||
    other.postId !== row.postId ||
    other.title !== row.title ||
    other.city !== row.city ||
    other.start !== row.start
  )
    return unknown;
  return { state: 'matched' };
}

const feeds = [
  {
    key: 'tx',
    name: '腾讯',
    size: 200,
    list: (index, pageSize) => [
      txBase + 'Query?' + new URLSearchParams({ keyword: '', pageIndex: index, pageSize, language: 'zh-cn' }),
    ],
    page: (r, now) => {
      const jobs = tencent(r, now);
      return { jobs, total: r.Data.Count, ids: r.Data.Posts.map((x) => x?.PostId) };
    },
    detail: (id) => [txBase + 'ByPostId?' + new URLSearchParams({ postId: id, language: 'zh-cn' })],
  },
  {
    key: 'ne',
    name: '网易',
    size: 100,
    alternateSize: 200,
    list: (currentPage, pageSize) => [
      neBase + 'queryPage',
      { currentPage, pageSize, workType: '0', keyword: '' },
    ],
    page: (r, now) => {
      if (r?.code !== 200 || !Array.isArray(r.data?.list)) throw Error('Invalid NetEase listing');
      return {
        jobs: r.data.list.map((p) => domestic('ne', p, now)).filter(Boolean),
        total: r.data.total,
        ids: r.data.list.map((x) => x?.id),
      };
    },
    detail: (id) => [neBase + 'query?id=' + id],
  },
  {
    key: 'mt',
    name: '美团',
    size: 100,
    list: (pageNo, pageSize) => [
      mtBase + 'getJobList',
      { page: { pageNo, pageSize }, keywords: '', cityList: [], jobType: [{ code: '3', subCode: [] }] },
    ],
    page: (r, now, n) => {
      if (r?.status !== 1 || !Array.isArray(r.data?.list) || r.data.page?.pageNo !== n)
        throw Error('Invalid Meituan listing');
      return {
        jobs: r.data.list.map((p) => domestic('mt', p, now)).filter(Boolean),
        total: r.data.page.totalCount,
        ids: r.data.list.map((x) => x?.jobUnionId),
      };
    },
    detail: (id) => [mtBase + 'getJobDetail', { jobUnionId: id }],
  },
  ...additionalFeeds,
  ...companies.map((spec) => ({
    key: spec[0],
    name: spec[1],
    list: () => [spec[2]],
    html: (body) => companyPage(spec, body),
  })),
];

// A valid response must refer to this exact posting. A generic error, login page or redirect is inconclusive.
function detailStatus(key, row, json, now) {
  if (additionalFeeds.some((f) => f.key === key)) return publicCheck(key, row, json, now);
  const p = key === 'tx' ? json?.Data : json?.data;
  const message = String(json?.message || json?.msg || json?.Message || '');
  if (/职位已(下线|关闭|失效|结束|过期)|岗位已(撤销|招满|过期|下线)|停止招聘/.test(message))
    return { state: 'closed' };
  const ok = key === 'tx' ? json?.Code === 200 : key === 'mt' ? json?.status === 1 : json?.code === 200;
  if (!p || !ok) return { state: 'unknown' };
  const id = key === 'tx' ? p.PostId : key === 'mt' ? p.jobUnionId : p.id;
  if (String(id) !== row.postId) return { state: 'unknown' };
  if (
    p.IsValid === false ||
    p.isClosed === true ||
    p.isOnline === false ||
    (p.expiredTime > 0 && p.expiredTime <= now) ||
    (key === 'ne' && p.recruitNum === 0)
  )
    return { state: 'closed' };
  const title = key === 'tx' ? p.RecruitPostName : p.name;
  const place =
    key === 'tx'
      ? p.LocationName
      : locations(key === 'mt' ? p.cityList?.map((x) => x?.name) : p.workPlaceNameList);
  const description = String(
    (key === 'tx' ? p.Responsibility : key === 'mt' ? p.jobDuty : p.description) || '',
  );
  if (/职位已下线|停止招聘|暂停招聘|岗位已关闭|岗位已招满|该岗位已过期/.test(description))
    return { state: 'closed' };
  if (typeof title !== 'string' || plain(title) !== row.title || place !== row.city || !description.trim())
    return { state: 'unknown' };
  if (
    (key === 'mt' && (p.jobStatus !== '000' || p.jobType !== '3')) ||
    (key === 'ne' && (!(p.recruitNum > 0) || p.workType !== '0'))
  )
    return { state: 'unknown' };
  return {
    state: 'matched',
    firstPosted: datestamp(p.firstPostTime, now),
    expiresAt: Number.isSafeInteger(p.expiredTime) && p.expiredTime > now ? p.expiredTime : 0,
  };
}
module.exports = {
  feeds,
  publicPost,
  dayCN,
  detailStatus,
  tencent,
  domestic,
  directions,
  companies,
  companyPage,
};
