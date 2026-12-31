export type Job = {
  id: string;
  title: string;
  url: string;
  city: string;
  company?: string;
  description?: string;
  region?: string;
  location?: string;
  pay?: string;
  large?: boolean;
  referral?: boolean;
  agency?: boolean;
  closed?: boolean;
  feed?: string;
  commercial?: boolean;
  sourceName?: string;
  hideAt?: number;
  checkedAt?: number;
  notices?: string[];
  multiRegion?: boolean;
  band?: number;
  end: string;
  start: string;
  work: string;
  skills: string[];
  source: 'official' | 'direct' | 'headhunter' | 'internal' | 'community' | 'partner' | 'manual-import';
  activeAt?: string;
  verified?: boolean;
};
export const inRegion = (job: Job, region: string) =>
  job.region === region || (job.region === '多国' && (region === '国内' || region === '美国'));
export function visible(job: Job, channel: string, today: string, now: number) {
  if (job.hideAt && now >= job.hideAt) return false;
  if (job.closed || (job.end && job.end < today) || job.start > today) return false;
  if (job.source === 'official' || job.source === 'community' || job.source === 'partner')
    return channel === job.source;
  if (!job.verified && job.source !== 'internal') return false;
  const elapsed = now - Date.parse(job.activeAt || '');
  return channel === job.source && elapsed >= 0 && elapsed < 14 * 86400000;
}
export function matches(job: Job, query: string) {
  const text = [
    job.title,
    job.city,
    job.id,
    job.company,
    job.location,
    job.description,
    job.region,
    job.skills.includes('Risk') ? '风控 风险' : '',
    job.work,
    job.work.includes('Hybrid') ? '混合办公' : '',
    'Band' + job.band,
    ...job.skills,
  ]
    .join(' ')
    .toLowerCase();
  return query
    .trim()
    .toLowerCase()
    .split(/\s+/)
    .every((word) => text.includes(word));
}
export function matchingSkills(job: Job, resume: string) {
  const words = new Set(resume.toLowerCase().match(/[a-z0-9+#]+/g));
  return job.skills.filter((s) =>
    s
      .toLowerCase()
      .split(' ')
      .every((k) => words.has(k)),
  );
}

// Group synonyms into a single requirement. Only evidence on a job can satisfy it.
type Term = { label: string; pattern: RegExp; test: (j: Job) => boolean; kind?: 'city' | 'role' };
const cityNames = [
  '广州',
  '天津',
  '深圳',
  '上海',
  '北京',
  '杭州',
  '重庆',
  '成都',
  '武汉',
  '南京',
  '厦门',
  '长沙',
  '西安',
  '苏州',
  '珠海',
  '香港',
  '大连',
  '青岛',
  '东莞',
  '佛山',
  '郑州',
  '合肥',
  '济南',
  '福州',
  '无锡',
  '宁波',
  '南宁',
  '沈阳',
  '昆明',
  '贵阳',
  '哈尔滨',
  '长春',
  '南昌',
  '石家庄',
  '海口',
  '太原',
  '兰州',
  '乌鲁木齐',
  '银川',
  '呼和浩特',
  '西宁',
  '拉萨',
  '台北',
  '澳门',
];
const roles: [string, RegExp, RegExp][] = [
  ['后端', /后端|后台开发|服务端|back[ -]?end/i, /back[ -]?end|java engineer|server.side/i],
  ['前端', /前端|front[ -]?end/i, /front[ -]?end|react|angular|typescript/i],
  ['全栈', /全栈|full[ -]?stack/i, /full[ -]?stack/i],
  ['数据分析', /数据分析|data analyst/i, /data analyst|analytics|business intelligence/i],
  ['数据工程', /大数据|数据工程|data engineer/i, /data|spark/i],
  ['业务分析', /业务分析|商业分析|business analyst/i, /business analyst/i],
  ['产品', /产品经理|产品岗|产品负责人|product (manager|owner)/i, /product (manager|owner)|\bPO\b/i],
  ['设计', /设计师|交互设计|用户体验|UI设计|UX设计/i, /designer|UI.?UX|user experience/i],
  ['测试', /测试|\bQA\b/i, /test|\bQA\b/i],
  ['运维', /运维|\bSRE\b/i, /support|\bSRE\b|devops/i],
  ['软件开发', /软件工程师|软件开发|程序员|开发岗/i, /software|developer|backend|frontend|java|fullstack/i],
  ['风控', /风控|风险管理/i, /\brisk\b/i],
  ['人工智能', /人工智能|机器学习|大模型|\bAI\b/i, /\b(ai|ml|llm)\b/i],
  ['架构', /架构师|架构岗/i, /architect/i],
  ['运营', /运营岗|做运营|新媒体运营/i, /operations|marketing/i],
  ['销售', /销售/i, /sales/i],
  ['财务', /会计|财务/i, /accountant|finance/i],
];
function vocabulary(jobs: Job[]): Term[] {
  const skillSet = new Set([
    ...jobs.flatMap((j) => j.skills),
    'Go',
    'Golang',
    'PHP',
    'Rust',
    'Vue',
    'Redis',
    'MySQL',
    'Node.js',
  ]);
  return [
    { label: '内推', pattern: /内推/, test: (j) => !!j.referral },
    { label: '大厂', pattern: /大厂/, test: (j) => !!j.large },
    { label: '美国', pattern: /美国|美区/, test: (j) => inRegion(j, '美国') },
    { label: '国内', pattern: /国内|中国(?:大陆)?/, test: (j) => inRegion(j, '国内') },
    { label: '全球远程', pattern: /全球|不限地区|全球远程|不限国家|worldwide/i, test: (j) => j.region === '全球' },
    { label: '已获商用授权', pattern: /商用|授权来源/, test: (j) => !!j.commercial },
    {
      label: '仅限中国',
      pattern: /仅限中国|只限中国/,
      test: (j) => j.source === 'partner' && j.region === '国内' && !j.multiRegion,
    },
    { label: '有薪资', pattern: /有薪资|标明薪资|薪资透明|有工资|有薪酬|显示薪资/, test: (j) => !!j.pay },
    { label: '海外', pattern: /海外|国外/, test: (j) => ['美国', '其他'].includes(j.region || '') },
    { label: '站内', pattern: /站内/, test: (j) => j.source === 'internal' },
    { label: '官网', pattern: /官网/, test: (j) => j.source === 'official' },
    ...cityNames.map((label) => ({
      label,
      pattern: new RegExp(label),
      test: (j: Job) => j.city.split('/').includes(label),
      kind: 'city' as const,
    })),
    ...roles.map(([label, pattern, re]) => ({
      label,
      pattern,
      kind: 'role' as const,
      test: (j: Job) => re.test(j.title) || pattern.test(j.title),
    })),
    ...Array.from(skillSet)
      .filter((s) => s !== 'AI')
      .map((label) => ({
        label,
        pattern: new RegExp('(?<![a-z0-9])' + label.replace(/[+.]/g, '\\$&') + '(?![a-z0-9])', 'i'),
        test: (j: Job) => matchingSkills({ ...j, skills: [label] }, j.title + ' ' + j.skills.join(' ')).length > 0,
      })),
    {
      label: '远程',
      pattern: /全(?:职|程|部)?远程|纯远程|只(?:要|能)远程|完全远程|远程|\bremote\b/i,
      test: (j) => /^Remote/i.test(j.work),
    },
    { label: '混合办公', pattern: /混合|hybrid/i, test: (j) => /Hybrid/i.test(j.work) },
    { label: '可居家', pattern: /居家|在家办公/, test: (j) => /Hybrid|Remote/i.test(j.work) },
    { label: '坐班', pattern: /坐班|办公室办公|现场办公/, test: (j) => /Office/i.test(j.work) },
    { label: '猎头', pattern: /猎头/, test: (j) => j.source === 'headhunter' || !!j.agency },
    {
      label: '直聘',
      pattern: /直聘|直招/,
      test: (j) => ['official', 'direct', 'internal'].includes(j.source) && !j.agency,
    },
    { label: 'HR 近期活跃', pattern: /活跃|最近在线/i, test: (j) => j.source !== 'official' && !!j.verified },
    {
      label: '渣打',
      pattern: /渣打|standard chartered/i,
      test: (j) => j.url?.startsWith('https://jobs.standardchartered.com/') || false,
    },
    ...[4, 5, 6, 7, 8].map((n) => ({
      label: 'Band ' + n,
      pattern: new RegExp('band\\s*' + n, 'i'),
      test: (j: Job) => j.band === n,
    })),
  ];
}
export function recommend(jobs: Job[], query: string, resume: string, now = Date.now()) {
  const q = query.trim().normalize('NFKC');
  const rules = vocabulary(jobs);
  // Compare published/updated dates from the source, never the time of ingestion.
  const day = (ago: number) => new Date(now + 8 * 3600000 - ago * 86400000).toISOString().slice(0, 10);
  const age =
    /(?:近|过去|最近)\s*(7天|七天|一周|两周|14天|十四天|30天|三十天)(?:内)?(?:发布|更新)?|(?:今天|今日)(?:发布|更新)/;
  const period = q.match(age);
  if (period) {
    const days = !period[1] ? 1 : /两周|14|十四/.test(period[1]) ? 14 : /30|三十/.test(period[1]) ? 30 : 7;
    const since = day(days - 1),
      today = day(0);
    rules.push({
      label: days === 1 ? '今日发布或更新' : '近' + days + '天发布或更新',
      pattern: age,
      test: (j) => j.start >= since && j.start <= today,
    });
  }
  const companies = new Set(
    jobs
      .flatMap((j) =>
        j.source === 'partner' ? [j.company || '', j.sourceName || ''] : (j.company || '').split(/\s+/),
      )
      .filter((x) => x.length > 1 && !['社区招聘', 'Games', 'Standard', 'Chartered', '渣打银行'].includes(x)),
  );
  for (const label of companies) {
    if (!q.toLowerCase().includes(label.toLowerCase())) continue;
    const pattern = new RegExp(label.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
    if (
      rules.some((r) => r.label.toLowerCase() === label.toLowerCase()) ||
      (/^[a-z ]+$/i.test(label) && !new RegExp('(?<![a-z])' + label + '(?![a-z])', 'i').test(q))
    )
      continue;
    rules.push({ label, pattern, test: (j) => pattern.test(j.company || '') || j.sourceName === label });
  }
  const positive: Term[] = [],
    negative: Term[] = [],
    profile: Term[] = [];
  const missing: string[] = [];
  const cityList = new RegExp('(?:(?:' + cityNames.join('|') + ')(?:、|和|或|以及|跟))+$');
  for (const r of rules) {
    const m = r.pattern.exec(q);
    if (m) {
      const prefix = q.slice(Math.max(0, m.index - 40), m.index);
      const before = r.kind === 'city' ? prefix.replace(cityList, '') : prefix;
      const excluded =
        /(?:不要|排除|不想|不去|不考虑|不做|拒绝|不接受|不看|不含|不需要|非)(?:去|在|做|找|看|的是|做的|考虑|任何|的|\s){0,4}$/.test(
          before,
        );
      (excluded ? negative : positive).push(r);
    }
    if (
      resume &&
      (r.kind === 'role' || (!r.kind && /^[a-z]/i.test(r.label) && !r.label.startsWith('Band'))) &&
      r.pattern.test(resume) &&
      !/(不会|不熟悉|没有学过|未使用过)\s*$/.test(resume.slice(0, resume.search(r.pattern)))
    )
      profile.push(r);
  }
  for (const [name, re] of [
    ['薪资', /(?<!有|标明|显示)薪(?!资透明)|(?<!有)工资|待遇|\d+\s*[kKwW万]|[一二三四五六七八九十两]万|\d{4,}元/],
    ['经验要求', /经验|应届|校招|实习|[一二三四五六七八九十两\d]+年/],
    ['加班与休假', /双休|加班|995|996|大小周|朝九晚五/],
    ['学历', /学历|本科|大专|硕士|博士/],
    ['外包性质', /外包|派遣/],
    ['居家天数', /周.{0,6}[一二三四五两\d]天/],
    ['公司类型', /外企|国企|央企/],
  ] as const)
    if (re.test(q)) missing.push(name);
  // Never turn a recognized city alone into a match for an unrelated occupation.
  const unmatched = [...positive, ...negative]
    .reduce((text, r) => text.replace(r.pattern, ''), q)
    .replace(
      /(?:不想|想要|希望|想|要|能|可以|最好|在|只看|看看|居家|混合办公|远程办公|都行|或者|有|工作|职位|岗位|招聘|找个|找一份|一份|找|去|上班|的|做|一个|到|市|全职|兼职|哪里|什么|帮我|我|适合|附近|不限|都可以|不要|排除|需要|不考虑|不接受|不看|非|不去|不做|或|和|跟|以及|能否|不|要求|专业|求职|开发|方向|工程师|技术岗|办公|全国|\s|[，,。！？、!?])/g,
      '',
    );

  const city = positive.filter((r) => r.kind === 'city');
  const placeOnly =
    city.length > 0 && !positive.some((r) => r.kind === 'role' || /^[a-z]/i.test(r.label)) && !missing.length;
  const countries = positive.filter((r) => ['国内', '美国', '海外', '全球远程'].includes(r.label));
  const required = positive.filter((r) => r.kind !== 'city' && !countries.includes(r));
  const either = required.filter((t) => t.kind === 'role' || /^[a-z]/i.test(t.label));
  const any =
    either.length >= 2 &&
    /或|任选|都可以/.test(
      [...city, ...countries].reduce((text, t) => text.replace(t.pattern, '#'), q).replace(/#\s*或(者)?\s*#/g, ''),
    );
  const id = q.match(/^(?:#)?(\d{5,})$/)?.[1];
  const literal =
    q && !id && !positive.length && !negative.length && !missing.length && !/^(全国|所有岗位|全部|不限)$/.test(q);
  const rows = jobs
    .flatMap((j) => {
      if (
        (id && j.id !== id) ||
        (literal && !matches(j, q)) ||
        negative.some((t) => t.test(j)) ||
        (countries.length && !countries.some((t) => t.test(j))) ||
        (city.length && !city.some((t) => t.test(j)))
      )
        return [];
      if (!any && required.some((t) => !t.test(j))) return [];
      if (any && (!either.some((t) => t.test(j)) || required.some((t) => !either.includes(t) && !t.test(j))))
        return [];
      if (placeOnly && unmatched.length >= 2 && !matches(j, unmatched)) return [];
      if (missing.length && !positive.length && !negative.length && !resume.trim()) return [];
      const hits = profile.filter((t) => t.test(j)).map((t) => t.label);
      if (resume.trim() && !hits.length) return [];
      const reasons = positive.filter((t) => t.test(j)).map((t) => t.label);
      return [{ job: j, hits, reasons }];
    })
    .sort(
      (a, b) =>
        b.hits.length - a.hits.length ||
        b.reasons.length - a.reasons.length ||
        Number(b.job.source === 'internal') - Number(a.job.source === 'internal') ||
        b.job.start.localeCompare(a.job.start) ||
        (a.job.end || '9999').localeCompare(b.job.end || '9999'),
    );
  return {
    rows,
    missing,
    criteria: [...positive.map((r) => r.label), ...negative.map((r) => '排除' + r.label)],
    profile: profile.map((t) => t.label),
  };
}
