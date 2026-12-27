import type { Quest } from './v2';

export type Order = 'value' | 'net' | 'hours' | 'score';

export function hourly(q: Quest) {
  const e = q.economics;
  return e && e.hours > 0 ? e.net / e.hours : undefined;
}

export function rankQuests(rows: Quest[], order: Order) {
  const metric = (q: Quest) => {
    if (order === 'score') return q.priority_eval?.score || undefined;
    if (order === 'hours') return q.economics && -q.economics.hours;
    if (order === 'net') return q.economics?.net;
    return hourly(q);
  };
  return [...rows].sort((a, b) => {
    const x = metric(a), y = metric(b);
    if (x == null || y == null) return Number(x == null) - Number(y == null);
    if (order === 'value') {
      const excluded = (q: Quest) => Number(q.economics?.verdict === '偏好排除');
      if (excluded(a) !== excluded(b)) return excluded(a) - excluded(b);
    }
    return y - x;
  });
}

export async function allQuests(read: (url: string) => Promise<{ quests: Quest[]; total: number }>) {
  const rows: Quest[] = [];
  for (;;) {
    const page = await read('/api/v2/quests?limit=200&offset=' + rows.length);
    rows.push(...page.quests);
    if (!page.quests.length || rows.length >= page.total) break;
  }
  return [...new Map(rows.map(q => [q.id, q])).values()];
}
