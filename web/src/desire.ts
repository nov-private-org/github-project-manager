export interface Observation {
  id: string; date: string; product: string; behavior: string;
  kind: '付费自述' | '旁证' | '反例'; compare: string;
  observation: string; alternative: string; limit: string; sources: [string, string][];
}

export interface DesireItem extends Observation {
  report_day: string;
  tasks: { id: string; title: string; status: string; origin: boolean }[];
}

export const behaviors = ['嫌贵仍续', '已有再买', '用少也收', '自己不买却送人', '为体验付费', '补充对照'];
export const scopes = ['全部', '付费自述', '本人对照', '反例', '旁证', '已关联'];
type Selection = { item: string; q: string; behavior: string; scope: string; task: string };

export function desireState(search: string): Selection {
  const p = new URLSearchParams(search);
  const behavior = p.get('behavior') || '';
  const scope = p.get('scope') || '';
  return { item: p.get('item') || '', q: p.get('q') || '', task: p.get('task') || '',
    behavior: behaviors.includes(behavior) ? behavior : '', scope: scopes.includes(scope) ? scope : '全部' };
}

export function desireHref(selection: Partial<Selection> = {}) {
  const p = new URLSearchParams({ view: 'desire' });
  for (const [key, value] of Object.entries(selection)) {
    if (value && !(key === 'scope' && value === '全部')) p.set(key, value);
  }
  return '/radar?' + p + '#radar';
}

export function questHref(id: string) {
  return '/radar?quest=' + encodeURIComponent(id) + '#quests';
}

export function matchesScope(e: DesireItem, scope: string) {
  if (scope === '本人对照') return e.kind === '付费自述' && ['本人提及免费', '本人试过低价', '本人已有工具'].includes(e.compare);
  if (scope === '已关联') return e.tasks.length > 0;
  return scope === '全部' || e.kind === scope;
}

export function matchDesire(items: DesireItem[], { behavior, q }: Selection) {
  const term = q.trim().toLowerCase();
  return items.filter(e => (!behavior || behavior === e.behavior) && (!term ||
    [e.product, e.observation, e.alternative, e.limit, e.compare, e.behavior, ...e.tasks.map(t => t.title)]
      .some(value => value.toLowerCase().includes(term))));
}

export function opposite(items: DesireItem[], row: DesireItem) {
  const kind = row.kind === '反例' ? '付费自述' : '反例';
  return items.filter(e => e.product === row.product && e.kind === kind);
}
