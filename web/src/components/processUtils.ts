/* ===== 流程快照共用：time 解析 + 泳道分组 + 执行类别配色（甘特/阶段树/画布共用同一份逻辑） ===== */
import type { ExecMode, GraphData, GraphNode } from '../types';

export interface ParsedRange { start: number; end: number; ongoing: boolean }
export interface LaneRow { key: string; node: GraphNode; range: ParsedRange | null }
export interface LaneGroup { name: string; rows: LaneRow[]; minD: number; maxD: number; done: number }

/* ---- 执行类别（谁来推动）：四个颜色，全站唯一口径 ----
   human 橙 = 必须你本人：设备/手机卡/实名账号/云服务器/邮箱/最终拍板，你不给材料这条链就停
   ai    蓝 = 技术实现 + 美术实现，AI 可独立做到交付
   semi  紫 = 运营/内容，你出创意和提示词、AI 出稿、你确认发布
   research 灰 = 市场/竞品/供需/痛点调研，没证据不许动手（这条不做完，后面全是拍脑袋） */
export interface ModeMeta { id: ExecMode; label: string; short: string; color: string; deep: string; soft: string; desc: string }
export const MODE_LIST: ModeMeta[] = [
  { id: 'human', label: '你硬性提供', short: '你', color: '#ea580c', deep: '#c2410c', soft: '#ffedd5',
    desc: '必须你本人出面：设备、手机卡、实名账号、云服务器、邮箱、最终拍板。你不提供，这个节点就推不动' },
  { id: 'ai', label: 'AI 全自动', short: 'AI', color: '#2563eb', deep: '#1d4ed8', soft: '#dbeafe',
    desc: '技术实现与美术实现：写代码、搭架构、做界面、出图出视频，AI 可独立推进到交付' },
  { id: 'semi', label: '半自动协同', short: '协同', color: '#7c3aed', deep: '#6d28d9', soft: '#ede9fe',
    desc: '运营/内容：你出创意、意向与提示词，AI 出稿出数据，你判断并亲手发布' },
  { id: 'research', label: '先调研', short: '调研', color: '#64748b', deep: '#475569', soft: '#e2e8f0',
    desc: '市场/竞品/供需/痛点调研：先拿到真实证据（原话、定价、需求量）才有资格动手；没证据的决策一律不算数' },
];
const MODE_MAP: Record<ExecMode, ModeMeta> = { human: MODE_LIST[0], ai: MODE_LIST[1], semi: MODE_LIST[2], research: MODE_LIST[3] };
export function modeMeta(id: ExecMode): ModeMeta { return MODE_MAP[id] || MODE_MAP.semi; }
/* 老数据没有 mode 字段：按负责人文本兜底推断，保证任何快照都能上色 */
export function modeOf(n: GraphNode): ExecMode {
  if (n.mode === 'human' || n.mode === 'ai' || n.mode === 'semi' || n.mode === 'research') return n.mode;
  const o = String(n.owner || '');
  if (/调研|research/i.test(o)) return 'research';
  if (/ai/i.test(o) && /你/.test(o)) return 'semi';
  if (/ai/i.test(o)) return 'ai';
  if (/你|人工|本人/.test(o)) return 'human';
  return 'semi';
}

/* 解析 "D0 上午" / "D2-D3" / "D6-D19" / "D28 起持续"；无法解析（每周/达标后/规模化后）返回 null */
export function parseTimeRange(time?: string): ParsedRange | null {
  if (!time) return null;
  const m = time.match(/D(\d+)(?:\s*(?:上午|下午|晚上)?\s*[-–~]\s*D?(\d+))?/);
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
