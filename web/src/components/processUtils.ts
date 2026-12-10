/* ===== 流程快照共用：time 解析 + 泳道分组（甘特与左侧阶段树共用同一份逻辑） ===== */
import type { GraphData, GraphNode } from '../types';

export interface ParsedRange { start: number; end: number; ongoing: boolean }
export interface LaneRow { key: string; node: GraphNode; range: ParsedRange | null }
export interface LaneGroup { name: string; rows: LaneRow[]; minD: number; maxD: number; done: number }

/* 解析 "D0 上午" / "D2-D3" / "D6-D19" / "D28 起持续"；无法解析（每周/达标后/规模化后）返回 null */
export function parseTimeRange(time?: string): ParsedRange | null {
  if (!time) return null;
  const m = time.match(/D(\d+)(?:\s*[-–~]\s*D?(\d+))?/);
  if (!m) return null;
  const start = parseInt(m[1], 10);
  const end = m[2] ? parseInt(m[2], 10) : start;
  return { start, end, ongoing: /起|滚动|持续/.test(time) };
}

export function laneSortKey(lane: string) {
  const m = lane.match(/^([A-Z])/);
  return m ? m[1].charCodeAt(0) - 64 : 99;
}
export function stepName(key: string, n: GraphNode) { return n.title || key.replace(/^step:/, '') || key; }

export function groupLanes(graph: GraphData): { arr: LaneGroup[]; untimed: LaneRow[] } {
  const map = new Map<string, LaneRow[]>();
  const untimed: LaneRow[] = [];
  for (const [key, n] of Object.entries(graph.nodes)) {
    if (n.kind !== 'step') continue;
    const range = parseTimeRange(n.time);
    const row = { key, node: n, range };
    if (!range) { untimed.push(row); continue; }
    const lane = n.lane || n.phase || '未分组';
    if (!map.has(lane)) map.set(lane, []);
    map.get(lane)!.push(row);
  }
  const arr = [...map.entries()]
    .sort((a, b) => laneSortKey(a[0]) - laneSortKey(b[0]) || a[0].localeCompare(b[0]))
    .map(([name, rows]) => {
      rows.sort((x, y) => ((x.range!.start - y.range!.start) || ((x.node.order || 9999) - (y.node.order || 9999))));
      const minD = Math.min(...rows.map(r => r.range!.start));
      const maxD = Math.max(...rows.map(r => r.range!.end));
      return { name, rows, minD, maxD, done: rows.filter(r => (r.node.status || 'todo') === 'done').length };
    });
  untimed.sort((a, b) => (a.node.order || 9999) - (b.node.order || 9999));
  return { arr, untimed };
}
