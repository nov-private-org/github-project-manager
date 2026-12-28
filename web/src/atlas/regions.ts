import world from './world.json';
import { v2Req, type Quest, type ModuleItem } from '../v2';
export type Place = { name: string; en: string; center: number[]; shape: unknown };
export const places: Record<string, Place> = world;
export const areas: Record<string, string[]> = {
  全球: ['全球', '全世界', '全球化', 'worldwide'],
  东南亚: ['东南亚', '东盟', 'Southeast Asia'],
  欧洲: ['欧洲', '欧盟', '欧洲市场', 'Europe'],
  北美: ['北美', 'North America'],
  欧美: ['欧美'],
  亚洲: ['亚洲'],
  亚太: ['亚太'],
  非洲: ['非洲'],
  中东: ['中东'],
  南美: ['南美'],
  拉美: ['拉美', '拉丁美洲'],
  南亚: ['南亚'],
  国内外: ['国内外'],
  海外: ['海外', '出海', '境外'],
  国内: ['国内', '内地'],
};
const synonyms: Record<string, string[]> = {
  CHN: ['中国大陆', '中国内地', '北京', '深圳', '上海', '广州', '杭州'],
  TWN: ['台湾', '台北'],
  HKG: ['香港'],
  MAC: ['澳门'],
  USA: ['美国', '美国市场', '美区', '美国本土', 'USA', 'United States', '硅谷', '纽约'],
  GBR: ['英国', '伦敦', 'United Kingdom', 'UK'],
  ARE: ['阿联酋', '迪拜', '阿拉伯联合酋长国'],
  JPN: ['东京', '大阪', '日区'],
  KOR: ['首尔', '大韩民国'],
  IND: ['印度'],
  IDN: ['印尼'],
  AUS: ['澳洲'],
  SAU: ['沙特'],
  VNM: ['越南'],
  DEU: ['德国'],
};
const terms = new Map<string, string>();
for (const [id, p] of Object.entries(places))
  for (const word of [p.name, p.en, ...(synonyms[id] || [])]) terms.set(word.toLowerCase(), id);
for (const [id, words] of Object.entries(areas)) for (const word of words) terms.set(word.toLowerCase(), id);
const pattern = new RegExp(
  [...terms.keys()]
    .sort((a, b) => b.length - a.length)
    .map((t) => {
      const safe = t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      return /^[a-z]/.test(t) ? '\\b' + safe + '\\b' : safe;
    })
    .join('|'),
  'gi',
);
export type Entry = {
  body: string;
  id: string;
  title: string;
  url: string;
  hits: Record<string, string>;
  task: boolean;
  content?: string;
  primary?: Record<string, string>;
};
export function evidence(text: string) {
  const found: Record<string, string> = {};
  for (const match of text.replace(/https?:\/\/\S+/g, '').matchAll(pattern)) {
    const id = terms.get(match[0].toLowerCase())!;
    const i = match.index!;
    if (match[0] === '北京' && match.input!.startsWith('北京时间', i)) continue;
    if (match[0] === '印度' && match.input!.startsWith('印度尼西亚', i)) continue;
    found[id] ??= match.input!.slice(Math.max(0, i - 16), i + match[0].length + 20);
  }
  return found;
}
export async function readBoard(signal: AbortSignal, task: boolean) {
  const records = new Map<string, Entry>();
  let cursor = '';
  do {
    const before = records.size;
    if (task) {
      const page = await v2Req<{ quests: Quest[]; total: number }>('/api/v2/quests?limit=200&offset=' + before, {
        signal,
      });
      for (const q of page.quests) {
        const primary = evidence(
          [q.title, q.project, q.instruction, q.acceptance, q.deliverable_desc, q.economics?.product].join(' '),
        );
        const references = evidence(
          [q.economics?.evidence?.headline, q.economics?.evidence?.fact, q.result_summary].join(' '),
        );
        records.set(q.id, {
          id: q.id,
          body: [q.title, q.project, q.instruction, q.acceptance, q.deliverable_desc, q.economics?.product].join(
            ' ',
          ),
          title: q.title || q.economics?.product || "未命名任务",
          content: [q.title, q.instruction, q.acceptance, q.deliverable_desc, q.economics?.product]
            .filter(Boolean)
            .join('。'),
          task,
          url: '/radar?quest=' + encodeURIComponent(q.id) + '#quests',
          primary,
          hits: { ...references, ...primary },
        });
      }
      if (records.size >= page.total) break;
    } else {
      const page = await v2Req<{ items: ModuleItem[]; next_cursor?: string }>(
        '/api/v2/modules?limit=100&cursor=' + encodeURIComponent(cursor),
        { signal },
      );
      for (const m of page.items)
        records.set(m.id, {
          id: m.id,
          title: m.title,
          content: [m.title, m.summary].filter(Boolean).join('。'),
          body: [m.title, m.summary, ...(m.keywords || [])].join(' '),
          task,
          url: '/radar?module=' + encodeURIComponent(m.id) + '#radar',
          hits: evidence([m.title, m.summary, ...(m.keywords || [])].join(' ')),
        });
      cursor = page.next_cursor || '';
      if (!cursor) break;
    }
    if (before === records.size) throw Error('分页异常');
  } while (!signal.aborted);
  return [...records.values()];
}
