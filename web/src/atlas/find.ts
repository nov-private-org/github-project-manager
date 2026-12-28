import raw from './cities.json?raw';
import { evidence, places, type Entry } from './regions';
import { dataset, labels, money } from './products';
export type Spot = { key: string; title: string; country: string; point: number[]; city?: boolean; info: string };
export type Result = {
  key: string;
  title: string;
  kind: string;
  spots: Spot[];
  text: string;
  url?: string;
  score: number;
};
type Hit = {
  id: string;
  title: string;
  summary?: string;
  preview?: string;
  description?: string;
  module_id?: string;
};
export type Remote = {
  intent?: { keywords: string[]; note?: string; model?: string };
  results: Record<string, Hit[]>;
  aiError?: string;
};
const norm = (s: string) =>
  s
    .normalize('NFKD')
    .toLowerCase()
    .replace(/[\u0300-\u036f\s，。、,.!?？-]/g, '');
const countries: Spot[] = Object.entries(places).map(([country, p]) => ({
  key: country,
  country,
  title: p.name,
  point: p.center,
  info: p.en,
}));
const country = new Map(countries.map((p) => [p.key, p]));
const cities: Spot[] = (JSON.parse(raw) as [string, string, string, number, number, string][]).map(
  ([title, en, code, x, y, state], i) => ({
    key: 'c' + i,
    country: code,
    point: [x, y],
    title: title || en,
    info: [en, state, places[code]?.name || code].filter(Boolean).join(' · '),
    city: true,
  }),
);
const index = [...countries, ...cities].map((s) => ({
  s,
  terms: [s.title, s.info.split(' · ')[0], s.city ? '' : s.key].filter(Boolean).map(norm),
}));
const aliases = new Map<string, Spot>();
for (const p of cities) {
  if (p.title.length >= 2 && !aliases.has(p.title)) aliases.set(p.title, p);
  const en = p.info.split(' · ')[0].toLowerCase();
  if (en.length >= 4 && !aliases.has(en)) aliases.set(en, p);
}
const names = new Map<string, Spot[]>();
for (const word of aliases.keys()) {
  const head = word.slice(0, 2);
  const list = names.get(head) || [];
  list.push(aliases.get(word)!);
  names.set(head, list);
}
const locationCache = new Map<string, Spot[]>();
function locate(body: string) {
  const cached = locationCache.get(body);
  if (cached) return cached;
  const text = body
    .replace(/https?:\/\/\S+/g, ' ')
    .replace(/北京时间/g, '')
    .toLowerCase();
  const found = new Map<string, Spot>();
  for (let i = 0; i < text.length - 1; i++) {
    for (const s of names.get(text.slice(i, i + 2)) || []) {
      const en = s.info.split(' · ')[0].toLowerCase();
      if (
        text.startsWith(s.title, i) ||
        (!/[a-z]/.test(text[i - 1] || '') && text.startsWith(en, i) && !/[a-z]/.test(text[i + en.length] || ''))
      )
        found.set(s.key, s);
    }
  }
  const ids = new Set([...found.values()].map((s) => s.country));
  for (const code of Object.keys(evidence(body)))
    if (!ids.has(code) && country.has(code)) found.set(code, country.get(code)!);
  const result = [...found.values()];
  if (locationCache.size >= 1200) locationCache.clear();
  locationCache.set(body, result);
  return result;
}
function score(q: string, t: string) {
  if (!q || !t) return 0;
  if (q === t) return 100;
  if (t.startsWith(q)) return 85;
  if (t.includes(q)) return 70;
  if (q.length >= 2 && t.length >= 2 && q.includes(t)) return 55;
  if (q.length < 3) return 0;
  let i = 0;
  for (const c of t) if (q[i] === c && ++i === q.length) return 40;
  if (q.length >= 4 && Math.abs(q.length - t.length) <= 1) {
    for (let j = 0; j < Math.max(t.length, q.length); j++) {
      const a = t.slice(0, j) + t.slice(j + 1),
        b = q.slice(0, j) + q.slice(j + 1);
      if (a === q || b === t || a === b) return 32;
    }
  }
  return 0;
}
const kinds: Record<string, string> = { modules: '灵感', inspirations: '收件箱', videos: '视频', repos: '仓库' };
function record(key: string, title: string, kind: string, body: string, url: string, rank: number): Result {
  const spots = locate(body);
  const at = spots.length ? body.indexOf(spots[0].title) : -1;
  return {
    key,
    title,
    kind,
    spots,
    text: body.slice(Math.max(0, at - 16), Math.max(0, at - 16) + 85),
    url,
    score: rank,
  };
}
const examples = [
  '粮食 小麦 牛肉 大米 水果',
  '烟酒',
  '木材 棉花 矿石',
  '石油 天然气 煤炭 能源',
  '植物油',
  '化工 药品 化肥 塑料',
  '钢材 纸张 纺织',
  '芯片 电脑 汽车 电子 机械 半导体',
  '服装 家具 鞋类',
  '',
];
export function find(query: string, board: Entry[], remote?: Remote) {
  const q = norm(query);
  if (!q) return [];
  const extras = (remote?.intent?.keywords || [])
    .filter((k) => typeof k === 'string')
    .map(norm)
    .filter((k) => k.length > 1)
    .slice(0, 10);
  const results = new Map<string, Result>();
  const add = (r: Result) => {
    if (r.score > (results.get(r.key)?.score || 0)) results.set(r.key, r);
  };
  const original = q.replace(/市$/, '') || q;
  for (const { s, terms } of index) {
    const n = Math.max(...terms.map((t) => score(original, t)));
    if (
      n === 55 &&
      s.city &&
      original !== terms[0] &&
      original !== terms[1] &&
      !query.includes(s.title) &&
      !query.toLowerCase().includes(terms[1])
    )
      continue;
    if (n >= 32 && (!s.city || q.length > 1))
      add({
        key: s.key,
        title: s.title,
        kind: s.city ? '城市' : '国家或地区',
        spots: [s],
        text: s.info,
        score: n,
      });
  }
  for (const r of board) {
    const body = norm(r.body);
    const n = body.includes(q) ? 91 : extras.some((k) => body.includes(k)) ? 85 : score(q, norm(r.title));
    if (n) add(record((r.task ? 'tasks' : 'modules') + r.id, r.title, r.task ? '任务' : '灵感', r.body, r.url, n));
  }
  for (const [type, hits] of Object.entries(remote?.results || {})) {
    for (const r of hits) {
      const text = [r.title, r.summary, r.description, r.preview].filter(Boolean).join(' ');
      const module = type === 'modules' ? r.id : r.module_id;
      const url = module
        ? '/radar?module=' + encodeURIComponent(module) + '#radar'
        : type === 'repos'
          ? '/?view=table'
          : type === 'videos'
            ? '/video#archive/note/' + encodeURIComponent(r.id)
            : '/radar#inbox';
      add(
        record(
          type + r.id,
          r.title || kinds[type],
          kinds[type],
          text,
          url,
          remote?.intent ? 98 : norm(text).includes(q) ? 90 : 65,
        ),
      );
    }
  }
  const flow = /出口|卖给|卖什么/.test(query) ? 'X' : 'M';
  const category = labels.findIndex((label, i) =>
    [label, ...examples[i].split(' ')].some(
      (term) =>
        term.length > 1 && [q, ...extras].some((k) => k.length >= 2 && (k.includes(term) || term.includes(k))),
    ),
  );
  if (category >= 0) {
    const filtered = Object.keys(evidence(query)).filter((k) => places[k]);
    const rows = countries
      .filter((p) => (!filtered.length || filtered.includes(p.key)) && dataset[p.key]?.[flow]?.[category] != null)
      .sort((a, b) => dataset[b.key][flow]![category] - dataset[a.key][flow]![category]);
    rows.forEach((s, i) =>
      add({
        key: 'goods' + s.key,
        title: s.title,
        spots: [s],
        kind: '贸易',
        text:
          '2024 年 · ' +
          labels[category] +
          ' ' +
          (flow === 'M' ? '进口' : '出口') +
          ' ' +
          money(dataset[s.key][flow]![category]) +
          '美元（大类合计）',
        score: 82 - i * 0.08,
      }),
    );
  }
  return [...results.values()].sort((a, b) => b.score - a.score);
}
