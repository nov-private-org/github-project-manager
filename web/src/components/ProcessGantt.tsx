/* ===== 流程快照的甘特主区：D 轴排期；行高统一、工期从 time 解析；侧栏在 GraphView 常驻 ===== */
import { useEffect, useMemo, useRef } from 'react';
import type { GraphData, GraphNodeStatus } from '../types';
import { groupLanes, stepName, type LaneRow } from './processUtils';

const STATUS_COLOR: Record<GraphNodeStatus, string> = { todo: '#8f959e', doing: '#f59e0b', done: '#34c759', blocked: '#f54a45', skipped: '#57606a' };
const STATUS_LABEL: Record<GraphNodeStatus, string> = { todo: '未开始', doing: '进行中', done: '已完成', blocked: '阻塞', skipped: '跳过' };
const DAY_W = 26;
const ROW_H = 30;
const BAR_H = 20;

interface Props {
  graph: GraphData;
  current: string;
  selected: string;
  onSelect: (key: string) => void;
  onEditNode: (key: string) => void;
}

export default function ProcessGantt({ graph, current, selected, onSelect, onEditNode }: Props) {
  const rowRefs = useRef<Record<string, HTMLDivElement | null>>({});
  const scrollRef = useRef<HTMLDivElement>(null);

  const lanes = useMemo(() => groupLanes(graph), [graph]);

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

  /* ---- 外部（阶段树）选中时滚动定位 ---- */
  useEffect(() => {
    if (!selected) return;
    const el = rowRefs.current[selected];
    if (el && scrollRef.current) {
      const top = el.offsetTop - scrollRef.current.clientHeight / 2;
      scrollRef.current.scrollTo({ top: Math.max(0, top), behavior: 'smooth' });
    }
  }, [selected]);

  const renderBar = (r: LaneRow) => {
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
        onClick={() => onSelect(r.key)}
        onDoubleClick={() => onEditNode(r.key)}
        title={`${title}\n${r.node.time || ''} · ${STATUS_LABEL[st]} · 双击编辑`}
      >
        {inside && <span style={{ fontSize: 11, color: st === 'todo' ? '#454b52' : '#fff', fontWeight: 600, overflow: 'hidden', textOverflow: 'ellipsis' }}>{title}{dur > 1 ? ` · ${dur}天` : ''}</span>}
        {!inside && <span style={{ position: 'absolute', left: width + 6, fontSize: 11, color: '#454b52' }}>{title}<span style={{ color: '#8f959e', fontSize: 10 }}> · {r.range.ongoing ? `D${r.range.start} 起` : dur <= 1 ? '1天内' : `约${dur}天`}</span></span>}
        {r.range.ongoing && <span style={{ position: 'absolute', right: -14, fontSize: 11, color }}>→</span>}
      </div>
    );
  };

  const renderRow = (r: LaneRow) => (
    <div
      key={r.key}
      ref={el => { rowRefs.current[r.key] = el; }}
      style={{ position: 'relative', height: ROW_H, borderBottom: '1px solid #f0f2f5', background: selected === r.key ? '#eaf2ff' : 'transparent' }}
    >
      {renderBar(r)}
    </div>
  );

  const gridW = (axis.max + 1) * DAY_W;

  return (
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
                      onClick={() => onSelect(r.key)}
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
  );
}
