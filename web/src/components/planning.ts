import type { GraphNode, PlanData, PlanTrack } from '../types';
import { parseTimeRange, stepName } from './processUtils.ts';

export function localDay(now = new Date()) {
  return [now.getFullYear(), String(now.getMonth()+1).padStart(2,'0'), String(now.getDate()).padStart(2,'0')].join('-');
}
export function shift(day: string, n: number) {
  const d = new Date(day + 'T12:00:00Z');
  d.setUTCDate(d.getUTCDate() + n);
  return Number.isFinite(d.getTime()) ? d.toISOString().slice(0,10) : '';
}
export const closed = (n: GraphNode) => n.status === 'done' || n.status === 'skipped';

function dates(node: GraphNode, start?: string) {
  // Empty means explicitly unscheduled. Missing means follow the original SOP.
  if (node.planDate !== undefined) return [node.planDate, node.planDate];
  const time = node.time || '';
  const iso = time.match(/^\d{4}-\d\d-\d\d/)?.[0];
  if (iso && shift(iso,0) === iso) return [iso, iso];
  const range = parseTimeRange(time);
  if (!range || !start || shift(start,0) !== start) return ['', ''];
  return [shift(start,range.start), range.ongoing ? '9999-12-31' : shift(start,range.end)];
}

export function tasksFor(data: PlanData) {
  return Object.entries(data.snapshots).flatMap(([snapshot, g]) =>
    Object.entries(g.nodes).filter(([,n]) => n.kind === 'step').map(([key,n]) => {
      const [day,end] = dates(n,g.meta?.start);
      const needs = g.edges.filter(e => e.to === key && e.dir !== 'both')
        .filter(e => g.nodes[e.from]?.kind === 'step' && !closed(g.nodes[e.from]))
        .map(e => stepName(e.from,g.nodes[e.from]));
      const track: PlanTrack = n.track || (/财经|八仙/.test(snapshot) ? 'finance' : /AI\s*博主/i.test(snapshot) ? 'ai' : 'other');
      return { key, snapshot, n, day, end, needs, track, title: stepName(key,n),
        blocked: n.status === 'blocked' || needs.length > 0 };
    }));
}
export type Task = ReturnType<typeof tasksFor>[number];

export function daily(tasks: Task[], today: string) {
  return tasks.filter(t => !closed(t.n) && !t.blocked && (t.day ? t.day <= today : t.n.status === 'doing'))
    .sort((a,b) => Number(b.n.status === 'doing')-Number(a.n.status === 'doing')
      || Number(b.day === today)-Number(a.day === today) || a.end.localeCompare(b.end)
      || (a.n.order ?? 0)-(b.n.order ?? 0));
}

export function budget(tasks: Task[], first: string, last: string) {
  const result = { ai: 0, finance: 0, other: 0, missing: 0 };
  for (const t of tasks) {
    if (!t.day || t.day < first || t.day > last || t.n.status === 'skipped') continue;
    if (t.n.minutes == null) result.missing++;
    else result[t.track] += t.n.minutes;
  }
  return result;
}
