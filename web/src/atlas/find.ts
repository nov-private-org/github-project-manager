import type { Entry } from './regions';
export type Spot = { key: string; title: string; country: string; point: number[]; city?: boolean; info: string };
export type Result = {
  key: string;
  title: string;
  kind: string;
  contexts: string[];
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
// Only the record itself can supply a location. Keep the physical action and place in the same clause.
function physicalContexts(content: string) {
  const found = new Set<string>();
  for (const part of content
    .replace(/https?:\/\/\S+/g, ' ')
    .replace(/北京时间|纽约时报|中国日报/g, '')
    .split(/[。！？；;\n]/)) {
    for (const m of part.matchAll(
      /选址|开店|门店|实体店|线下活动|线下展会|到店|实地考察|拜访客户|看房|租房|厂址|建厂|工厂|仓储|仓库|物流园|港口|码头|发货到|运往|出口到|进口自|配送至|\b(?:warehouse|factory|store location|ship to)\b/gi,
    )) {
      const context = part.slice(Math.max(0, m.index! - 18), m.index! + m[0].length + 18);
      if (
        /代码仓库|软件仓库|数据仓库|仓库管理系统|工厂模式|虚拟工厂|开店教程|线上开店|网店|模拟经营|游戏开发/i.test(
          context,
        )
      )
        continue;
      found.add(context);
    }
  }
  return [...found.values()];
}
function score(q: string, t: string) {
  if (!q || !t) return 0;
  if (q === t) return 100;
  if (t.startsWith(q)) return 85;
  if (t.includes(q)) return 70;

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
const kinds: Record<string, string> = {
  modules: '创业雷达',
  inspirations: '灵感收件箱',
  videos: '视频',
  repos: '仓库',
};
function record(
  key: string,
  title: string,
  kind: string,
  body: string,
  url: string,
  rank: number,
  query: string,
  content = body,
): Result {
  const contexts = kind === '仓库' ? [] : physicalContexts(content);
  body = body.startsWith(title) ? body.slice(title.length).trim() : body;
  const at = body.toLowerCase().indexOf(query.toLowerCase());
  return {
    key,
    title,
    kind,
    contexts,
    text: (at > 35 ? '…' : '') + body.slice(Math.max(0, at - 35), Math.max(0, at - 35) + 145),
    url,
    score: rank,
  };
}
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
  for (const r of board) {
    const body = norm(r.body);
    const n = Math.max(
      score(q, norm(r.title)),
      body.includes(q) ? 76 : extras.some((k) => body.includes(k)) ? 65 : 0,
    );
    if (n)
      add(
        record(
          (r.task ? 'tasks' : 'modules') + r.id,
          r.title,
          r.task ? '任务看板' : '创业雷达',
          r.body,
          r.url,
          n,
          query,
          r.content,
        ),
      );
  }
  for (const [type, hits] of Object.entries(remote?.results || {})) {
    for (const r of hits) {
      if (results.has(type + r.id)) continue;
      const text = [r.title, r.summary, r.description, r.preview].filter(Boolean).join(' ');
      const module = type === 'modules' ? r.id : undefined;
      const url = module
        ? '/radar?module=' + encodeURIComponent(module) + '#radar'
        : type === 'repos'
          ? /^[\w.-]+\/[\w.-]+$/.test(r.id)
            ? 'https://github.com/' + r.id
            : '/?view=table'
          : type === 'videos'
            ? '/video#archive/note/' + encodeURIComponent(r.id)
            : '/radar?inspiration=' + encodeURIComponent(r.id) + '#inbox';
      add(
        record(
          type + r.id,
          r.title || kinds[type],
          kinds[type],
          text,
          url,
          remote?.intent ? 82 : norm(text).includes(q) ? 76 : 42,
          query,
        ),
      );
    }
  }
  return [...results.values()].sort((a, b) => b.score - a.score);
}
