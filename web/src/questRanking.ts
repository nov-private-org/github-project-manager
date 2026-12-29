import type { Quest } from './v2';

export const orders = ['rank', 'title', 'value', 'net', 'hours', 'market', 'score', 'status'] as const;
export type Order = typeof orders[number];
export type Direction = 'ascend' | 'descend';

export function defaultDirection(order: Order): Direction {
  return ['value', 'net', 'score'].includes(order) ? 'descend' : 'ascend';
}

export function market(q: Quest) {
  const e = q.economics?.evidence;
  return e ? e.kind + ' · ' + e.headline : q.economics?.verdict || q.screening?.label;
}

export function matchesMarket(q: Quest, filter: string) {
  if (!filter) return true;
  if (filter === 'desire') return (q.desire_count || 0) > 0;
  return filter === 'products' ? !!q.economics : q.economics?.evidence?.kind === filter;
}
export const productTitle = (q: Quest) => q.economics?.product || q.title;
const collator = new Intl.Collator('zh-CN', { numeric: true });

export function hourly(q: Quest) {
  const e = q.economics;
  return e && e.hours > 0 ? e.net / e.hours : undefined;
}

export function rankQuests(rows: Quest[], order: Order, direction = defaultDirection(order)) {
  const metric = (q: Quest) => {
    switch (order) {
      case 'title': return productTitle(q);
      case 'status': return ['pending_approval', 'available', 'claimed', 'submitted', 'completed', 'paused', 'rejected', 'cancelled'].indexOf(q.status);
      case 'market': return market(q);
      case 'score': return q.priority_eval?.score || undefined;
      case 'hours': return q.economics?.hours;
      case 'net': return q.economics?.net;
      default: return hourly(q);
    }
  };
  const sorted = [...rows].sort((a, b) => {
    const x = metric(a), y = metric(b);
    if (x == null || y == null) return Number(x == null) - Number(y == null);
    if (order === 'rank') {
      const excluded = (q: Quest) => Number(q.economics?.verdict === '偏好排除');
      return excluded(a) - excluded(b) || Number(y) - Number(x);
    }
    const diff = typeof x === 'string' ? collator.compare(x, String(y)) : x - Number(y);
    return direction === 'ascend' ? diff : -diff;
  });
  if (order === 'rank' && direction === 'descend') {
    const measured = sorted.filter(q => hourly(q) != null);
    return measured.reverse().concat(sorted.slice(measured.length));
  }
  return sorted;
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

export type DailyQueue = { day: string; ids: string[]; seen: Record<string, string> };
export const needsDecision = (q: Quest) => q.status === 'submitted' || q.status === 'pending_approval';

export function dailyQueue(rows: Quest[], day: string, previous?: DailyQueue): DailyQueue {
  if (previous?.day === day) return previous;
  const candidates = rankQuests(rows.filter(q => needsDecision(q) &&
    (q.status === 'submitted' || q.economics?.verdict !== '偏好排除')), 'rank');
  const seen = Object.fromEntries(candidates.map(q => [q.id, previous?.seen[q.id] || '']));
  // Stable sort keeps the hourly ranking within each group. Rotate older picks behind unseen tasks.
  candidates.sort((a, b) => Number(b.status === 'submitted') - Number(a.status === 'submitted')
    || seen[a.id].localeCompare(seen[b.id]));
  const ids = candidates.slice(0, 3).map(q => q.id);
  for (const id of ids) seen[id] = day;
  return { day, ids, seen };
}
