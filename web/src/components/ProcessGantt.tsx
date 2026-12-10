/* ===== 流程快照的甘特视图：左侧级联两栏（赛道 → 阶段/节点树），右侧按 D 轴排期；行高统一、工期从 time 字段解析 ===== */
import { useMemo, useRef, useState } from 'react';
import type { GraphData, GraphNode, GraphNodeStatus } from '../types';

const STATUS_COLOR: Record<GraphNodeStatus, string> = { todo: '#8f959e', doing: '#f59e0b', done: '#34c759', blocked: '#f54a45', skipped: '#57606a' };
const STATUS_LABEL: Record<GraphNodeStatus, string> = { todo: '未开始', doing: '进行中', done: '已完成', blocked: '阻塞', skipped: '跳过' };
const DAY_W = 26;
const ROW_H = 30;
const BAR_H = 20;

export interface ParsedRange { start: number; end: number; ongoing: boolean }

/* 解析 "D0 上午" / "D2-D3" / "D6-D19" / "D28 起持续"；无法解析（每周/达标后/规模化后）返回 null */
export function parseTimeRange(time?: string): ParsedRange | null {
  if (!time) return null;
  const m = time.match(/D(\d+)(?:\s*[-–~]\s*D?(\d+))?/);
  if (!m) return null;
  const start = parseInt(m[1], 10);
  const end = m[2] ? parseInt(m[2], 10) : start;
  return { start, end, ongoing: /起|滚动|持续/.test(time) };
}

function laneSortKey(lane: string) {
  const m = lane.match(/^([A-Z])/);
  return m ? m[1].charCodeAt(0) - 64 : 99;
}
function stepName(key: string, n: GraphNode) { return n.title || key.replace(/^step:/, '') || key; }

interface Props {
  graph: GraphData;
  snapshots: string[];
  current: string;
  onSwitchSnap: (name: string) => void;
  onEditNode: (key: string) => void;
  onCycleStatus: (key: string) => void;
}

interface Row { key: string; node: GraphNode; range: ParsedRange | null }

export default function ProcessGantt({ graph, snapshots, current, onSwitchSnap, onEditNode, onCycleStatus }: Props) {
  const [selected, setSelected] = useState('');
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({});
  const rowRefs = useRef<Record<string, HTMLDivElement | null>>({});
  const scrollRef = useRef<HTMLDivElement>(null);

  /* ---- 按泳道分组、组内按 start/order 排序 ---- */
  const lanes = useMemo(() => {
    const map = new Map<string, Row[]>();
    const untimed: Row[] = [];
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
        rows.sort((x, y) => (x.range!.start - y.range!.start) || ((x.node.order || 9999) - (y.node.order || 9999)));
        const minD = Math.min(...rows.map(r => r.range!.start));
        const maxD = Math.max(...rows.map(r => r.range!.end));
        return { name, rows, minD, maxD, done: rows.filter(r => (r.node.status || 'todo') === 'done').length };
      });
    untimed.sort((a, b) => (a.node.order || 9999) - (b.node.order || 9999));
    return { arr, untimed };
  }, [graph]);

  /* ---- 时间轴范围与真实日期 ---- */
  const axis = useMemo(() => {
    let max = 30;
    for (const l of lanes.arr) for (const r of l.rows) max = Math.max(max, r.range!.end);
    max = Math.max(max + 2, 14);
    let startDate: Date | null = null;
    if (graph.meta?.start) {
      const d = new Date(graph.meta.start + 'T00:00:00');
      if (!isNaN(d.getTime())) startDate = d;
    }
    const days: { d: number; label: string }[] = [];
    for (let d = 0; d <= max; d++) {
      let label = '';
      if (startDate) {
        const dd = new Date(startDate.getTime() + d * 86400000);
        label = `${dd.getMonth() + 1}/${dd.getDate()}`;
      }
      days.push({ d, label });
    }
    return { max, days, startDate };
  }, [lanes, graph.meta]);

  const stats = useMemo(() => {
    const all = Object.values(graph.nodes).filter(n => n.kind === 'step');
    const cnt = (s: GraphNodeStatus) => all.filter(n => (n.status || 'todo') === s).length;
    return { total: all.length, done: cnt('done'), doing: cnt('doing'), blocked: cnt('blocked') };
  }, [graph]);

  const jumpTo = (key: string) => {
    setSelected(key);
    const el = rowRefs.current[key];
    if (el && scrollRef.current) {
      const top = el.offsetTop - scrollRef.current.clientHeight / 2;
      scrollRef.current.scrollTo({ top: Math.max(0, top), behavior: 'smooth' });
    }
  };

  const laneShort = (name: string) => name.replace(/^[A-Z]/, '');

  const renderBar = (r: Row) => {
    if (!r.range) return null;
    const st = r.node.status || 'todo';
    const color = STATUS_COLOR[st];
    const dur = r.range.end - r.range.start + 1;
    const left = r.range.start * DAY_W + 2;
    let width = dur * DAY_W - 4;
    if (r.range.ongoing) width = (axis.max - r.range.start) * DAY_W - 6;
    const title = stepName(r.key, r.node);
    const inside = width >= title.length * 12 + 14;
    return (
      <div
        style={{ position: 'absolute', left, top: (ROW_H - BAR_H) / 2, width, height: BAR_H, borderRadius: 5, background: color + (st === 'todo' ? '40' : ''), border: `1.5px solid ${color}`, cursor: 'pointer', display: 'flex', alignItems: 'center', paddingLeft: 6, overflow: 'visible', whiteSpace: 'nowrap' }}
        onClick={() => setSelected(r.key)}
        onDoubleClick={() => onEditNode(r.key)}
        title={`${title}\n${r.node.time || ''} · ${STATUS_LABEL[st]} · 双击编辑`}
      >
        {inside && <span style={{ fontSize: 11, color: st === 'todo' ? '#454b52' : '#fff', fontWeight: 600, overflow: 'hidden', textOverflow: 'ellipsis' }}>{title}{dur > 1 ? ` · ${dur}天` : ''}</span>}
        {!inside && <span style={{ position: 'absolute', left: width + 6, fontSize: 11, color: '#454b52' }}>{title}<span style={{ color: '#8f959e', fontSize: 10 }}> · {r.range.ongoing ? `D${r.range.start} 起` : dur <= 1 ? '1天内' : `约${dur}天`}</span></span>}
        {r.range.ongoing && <span style={{ position: 'absolute', right: -14, fontSize: 11, color }}>→</span>}
      </div>
    );
  };

  const renderRow = (r: Row) => {
    return (
      <div
        key={r.key}
        ref={el => { rowRefs.current[r.key] = el; }}
        style={{ position: 'relative', height: ROW_H, borderBottom: '1px solid #f0f2f5', background: selected === r.key ? '#eaf2ff' : 'transparent' }}
      >
        {renderBar(r)}
      </div>
    );
  };

  /* ---- 树的节点行 ---- */
  const treeNode = (r: Row) => {
    const st = r.node.status || 'todo';
    return (
      <div
        key={r.key}
        onClick={() => jumpTo(r.key)}
        onDoubleClick={() => onEditNode(r.key)}
        style={{ display: 'flex', alignItems: 'center', gap: 5, padding: '3px 8px 3px 20px', cursor: 'pointer', fontSize: 11, background: selected === r.key ? '#eaf2ff' : 'transparent', color: '#454b52' }}
        title={`${stepName(r.key, r.node)} — ${r.node.time || '条件触发'}（双击编辑）`}
      >
        <span
          onClick={e => { e.stopPropagation(); onCycleStatus(r.key); }}
          title="点击推进状态"
          style={{ width: 8, height: 8, borderRadius: 4, background: STATUS_COLOR[st], flexShrink: 0, cursor: 'pointer' }}
        />
        <span style={{ flex: 1, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{stepName(r.key, r.node)}</span>
        <span style={{ fontSize: 10, color: '#8f959e', flexShrink: 0 }}>{r.node.time || ''}</span>
      </div>
    );
  };

  const gridW = (axis.max + 1) * DAY_W;

  return (
    <div style={{ flex: 1, display: 'flex', minHeight: 0, background: '#f7f9fc' }}>
      {/* ===== 左栏 1：赛道列表 ===== */}
      <div style={{ width: 104, flexShrink: 0, borderRight: '1px solid #e4e7ed', background: '#fff', overflowY: 'auto' }}>
        <div style={{ padding: '8px 8px 4px', fontSize: 10, color: '#8f959e', fontWeight: 700 }}>赛道</div>
        {snapshots.map(s => (
          <div
            key={s}
            onClick={() => onSwitchSnap(s)}
            title={s}
            style={{ padding: '7px 8px', fontSize: 11, cursor: 'pointer', lineHeight: 1.3, wordBreak: 'break-all', background: s === current ? '#eaf2ff' : 'transparent', color: s === current ? '#1456f0' : '#454b52', borderLeft: s === current ? '3px solid #3370ff' : '3px solid transparent', fontWeight: s === current ? 700 : 400 }}
          >{s.replace(/^SOP·/, '')}</div>
        ))}
      </div>

      {/* ===== 左栏 2：阶段 → 节点树 ===== */}
      <div style={{ width: 216, flexShrink: 0, borderRight: '1px solid #e4e7ed', background: '#fff', overflowY: 'auto' }}>
        <div style={{ padding: '8px 8px 4px', fontSize: 10, color: '#8f959e', fontWeight: 700 }}>阶段 / 节点（{stats.total}）</div>
        {lanes.arr.map(l => {
          const c = collapsed[l.name];
          return (
            <div key={l.name}>
              <div
                onClick={() => setCollapsed(p => ({ ...p, [l.name]: !p[l.name] }))}
                style={{ display: 'flex', alignItems: 'center', gap: 5, padding: '6px 8px', cursor: 'pointer', fontSize: 11, fontWeight: 700, color: '#1f2329', background: '#f7f9fc', borderTop: '1px solid #f0f2f5' }}
              >
                <span style={{ fontSize: 9, color: '#8f959e' }}>{c ? '▸' : '▾'}</span>
                <span style={{ flex: 1, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{laneShort(l.name)}</span>
                <span style={{ fontSize: 10, color: '#8f959e', fontWeight: 400 }}>D{l.minD}-D{l.maxD}</span>
                <span style={{ fontSize: 10, color: l.done === l.rows.length ? '#34c759' : '#8f959e', fontWeight: 400 }}>{l.done}/{l.rows.length}</span>
              </div>
              {!c && l.rows.map(treeNode)}
            </div>
          );
        })}
        {lanes.untimed.length > 0 && (
          <div>
            <div style={{ padding: '6px 8px', fontSize: 11, fontWeight: 700, color: '#1f2329', background: '#f7f9fc', borderTop: '1px solid #f0f2f5' }}>持续 / 条件触发</div>
            {lanes.untimed.map(treeNode)}
          </div>
        )}
      </div>

      {/* ===== 主区：甘特图 ===== */}
      <div style={{ flex: 1, display: 'flex', flexDirection: 'column', minWidth: 0 }}>
        <div style={{ padding: '6px 12px', display: 'flex', gap: 10, alignItems: 'center', borderBottom: '1px solid #e4e7ed', background: '#fff', flexWrap: 'wrap', flexShrink: 0 }}>
          <span style={{ fontSize: 12, fontWeight: 700 }}>{graph.meta?.title || current}</span>
          <span style={{ fontSize: 11, color: '#646a73' }}>总排期 D0–D{axis.max}{axis.startDate ? `（${graph.meta?.start} 起）` : ''}</span>
          <span style={{ fontSize: 11, color: '#34c759' }}>完成 {stats.done}</span>
          <span style={{ fontSize: 11, color: '#f59e0b' }}>进行 {stats.doing}</span>
          {stats.blocked > 0 && <span style={{ fontSize: 11, color: '#f54a45' }}>阻塞 {stats.blocked}</span>}
          <span style={{ fontSize: 10, color: '#8f959e' }}>单击选中 · 双击编辑 · 树里点圆点推进状态</span>
        </div>
        <div ref={scrollRef} style={{ flex: 1, overflow: 'auto', position: 'relative' }}>
          <div style={{ minWidth: gridW + 90, position: 'relative' }}>
            {/* 轴头 */}
            <div style={{ position: 'sticky', top: 0, zIndex: 5, height: 34, background: '#fff', borderBottom: '1px solid #e4e7ed' }}>
              {axis.days.map(({ d, label }) => (
                <div key={d} style={{ position: 'absolute', left: d * DAY_W, top: 0, width: DAY_W, height: '100%', borderLeft: '1px solid #f0f2f5', textAlign: 'center' }}>
                  {d % 5 === 0 && <div style={{ fontSize: 9, color: '#8f959e', lineHeight: 1.2, paddingTop: 3 }}>D{d}<br />{label}</div>}
                </div>
              ))}
            </div>
            {/* 泳道 + 行 */}
            {lanes.arr.map(l => (
              <div key={l.name}>
                <div style={{ position: 'relative', height: 26, background: '#eef1f6', borderBottom: '1px solid #e4e7ed', display: 'flex', alignItems: 'center', paddingLeft: 8, gap: 8, zIndex: 2 }}>
                  <span style={{ fontSize: 11, fontWeight: 700, color: '#1f2329', background: '#eef1f6', paddingRight: 6 }}>{l.name}</span>
                  <span style={{ fontSize: 10, color: '#646a73' }}>D{l.minD}–D{l.maxD} · {l.rows.length} 节点 · 完成 {l.done}</span>
                  {/* 泳道横跨条 */}
                  <div style={{ position: 'absolute', left: l.minD * DAY_W, top: 4, bottom: 4, width: (l.maxD - l.minD + 1) * DAY_W, background: 'rgba(51,112,255,.08)', borderRadius: 4, zIndex: -1 }} />
                </div>
                {l.rows.map(r => renderRow(r))}
              </div>
            ))}
            {/* 持续/条件触发 */}
            {lanes.untimed.length > 0 && (
              <div>
                <div style={{ height: 26, background: '#faf3e8', borderBottom: '1px solid #e4e7ed', display: 'flex', alignItems: 'center', paddingLeft: 8, fontSize: 11, fontWeight: 700, color: '#9a6700' }}>
                  持续 / 条件触发（不进排期轴，达成条件后启动）
                </div>
                {lanes.untimed.map(r => {
                  const st = r.node.status || 'todo';
                  const color = STATUS_COLOR[st];
                  const title = stepName(r.key, r.node);
                  return (
                    <div
                      key={r.key}
                      ref={el => { rowRefs.current[r.key] = el; }}
                      style={{ position: 'relative', height: ROW_H, borderBottom: '1px solid #f0f2f5', background: selected === r.key ? '#eaf2ff' : 'transparent', display: 'flex', alignItems: 'center', paddingLeft: 8, gap: 8 }}
                    >
                      <span
                        onClick={() => setSelected(r.key)}
                        onDoubleClick={() => onEditNode(r.key)}
                        title={`${title}\n${r.node.time || ''} · 双击编辑`}
                        style={{ display: 'inline-flex', alignItems: 'center', height: BAR_H, padding: '0 10px', borderRadius: 5, border: `1.5px dashed ${color}`, background: color + '22', fontSize: 11, fontWeight: 600, color: '#454b52', cursor: 'pointer' }}
                      >{title}</span>
                      <span style={{ fontSize: 10, color: '#9a6700' }}>{r.node.time}</span>
                    </div>
                  );
                })}
              </div>
            )}
            {/* 竖网格线 */}
            <div style={{ position: 'absolute', top: 34, bottom: 0, left: 0, right: 0, pointerEvents: 'none', zIndex: 0 }}>
              {axis.days.filter(({ d }) => d % 5 === 0).map(({ d }) => (
                <div key={d} style={{ position: 'absolute', left: d * DAY_W, top: 0, bottom: 0, borderLeft: '1px solid #eef1f6' }} />
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
