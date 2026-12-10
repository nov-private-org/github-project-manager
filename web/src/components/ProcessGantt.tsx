/* ===== 流程快照的甘特主区：双轨时间轴(周带+日刻度)、行内状态圆标点击完成/重做、今日线 =====
   颜色口径：条的颜色 = 执行类别（谁才能推动它）——橙=你必须出面、蓝=AI 全自动、紫=半自动协同。
   状态不再抢颜色：完成=淡出+勾、进行中=外发光、阻塞=白色斜纹+红框、跳过=虚线淡出。 */
import { useEffect, useMemo, useRef, useState } from 'react';
import type { CSSProperties } from 'react';
import type { ExecMode, GraphData, GraphNode, GraphNodeStatus } from '../types';
import { groupLanes, modeMeta, modeOf, stepName, MODE_LIST, type LaneRow } from './processUtils';

const ST: Record<GraphNodeStatus, string> = {
  todo: '未完成', doing: '进行中', done: '已完成', blocked: '阻塞', skipped: '跳过',
};
const DAY_W = 34;
const ROW_H = 46;
const BAR_H = 26;
const AXIS_H = 52;

interface Props {
  graph: GraphData;
  current: string;
  selected: string;
  onSelect: (key: string) => void;
  onEditNode: (key: string) => void;
  onToggleDone: (key: string) => void;
}

const fmt = (d: Date) => `${d.getMonth() + 1}/${d.getDate()}`;

const HOVER_CSS = `
.pg-dot { transition: transform .12s, box-shadow .12s; }
.pg-dot:hover { transform: scale(1.35); box-shadow: 0 0 0 3px rgba(59,130,246,.35); }
.pg-bar { transition: box-shadow .12s, filter .12s, opacity .12s; }
.pg-bar:hover { filter: brightness(1.08); box-shadow: 0 2px 10px rgba(15,23,42,.32) !important; }
.pg-legend:hover { filter: brightness(.96); }
`;

/* 条的外观：类别色打底，状态用叠加层表达 */
function barVisual(n: GraphNode, focus: ExecMode | null) {
  const m = modeMeta(modeOf(n));
  const st = n.status || 'todo';
  const dim = focus && m.id !== focus;
  const style: CSSProperties = { background: m.color, border: `1.5px solid ${m.deep}` };
  if (st === 'done') style.opacity = 0.5;
  if (st === 'skipped') { style.opacity = 0.32; style.borderStyle = 'dashed'; }
  if (st === 'doing') style.boxShadow = `0 0 0 2.5px ${m.soft}, 0 2px 8px rgba(15,23,42,.2)`;
  if (st === 'blocked') {
    style.backgroundImage = 'repeating-linear-gradient(45deg, rgba(255,255,255,.6) 0 6px, rgba(255,255,255,0) 6px 12px)';
    style.border = '2px solid #e11d48';
  }
  if (dim) style.opacity = 0.15;
  return { m, st, style };
}

export default function ProcessGantt({ graph, current, selected, onSelect, onEditNode, onToggleDone }: Props) {
  const rowRefs = useRef<Record<string, HTMLDivElement | null>>({});
  const scrollRef = useRef<HTMLDivElement>(null);
  const [focus, setFocus] = useState<ExecMode | null>(null);

  const lanes = useMemo(() => groupLanes(graph), [graph]);

  /* ---- 时间轴：范围、真实日期、周带、今日偏移 ---- */
  const axis = useMemo(() => {
    let max = 30;
    for (const l of lanes.arr) for (const r of l.rows) max = Math.max(max, r.range!.end);
    max = Math.max(max + 2, 14);
    let startDate: Date | null = null;
    if (graph.meta?.start) {
      const d = new Date(graph.meta.start + 'T00:00:00');
      if (!isNaN(d.getTime())) startDate = d;
    }
    const days: { d: number; date: Date | null }[] = [];
    for (let d = 0; d <= max; d++) {
      days.push({ d, date: startDate ? new Date(startDate.getTime() + d * 86400000) : null });
    }
    const weeks: { start: number; end: number; idx: number }[] = [];
    for (let w = 0; w * 7 <= max; w++) weeks.push({ start: w * 7, end: Math.min((w + 1) * 7 - 1, max), idx: w });
    let todayD: number | null = null;
    if (startDate) {
      const diff = Math.floor((Date.now() - startDate.getTime()) / 86400000);
      if (diff >= 0 && diff <= max) todayD = diff;
    }
    const endDate = startDate ? new Date(startDate.getTime() + max * 86400000) : null;
    return { max, days, weeks, startDate, endDate, todayD, totalDays: max + 1 };
  }, [lanes, graph.meta]);

  const stats = useMemo(() => {
    const all = Object.values(graph.nodes).filter(n => n.kind === 'step');
    const cnt = (s: GraphNodeStatus) => all.filter(n => (n.status || 'todo') === s).length;
    const byMode = { human: 0, ai: 0, semi: 0, research: 0 } as Record<ExecMode, number>;
    let humanOpen = 0;
    for (const n of all) {
      const m = modeOf(n);
      byMode[m] += 1;
      if (m === 'human' && (n.status || 'todo') !== 'done') humanOpen += 1;
    }
    return { total: all.length, done: cnt('done'), doing: cnt('doing'), blocked: cnt('blocked'), byMode, humanOpen };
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

  /* 状态圆标：done=实心带勾；其余空心。点击在完成/重做间切换 */
  const statusDot = (r: LaneRow) => {
    const st = r.node.status || 'todo';
    const done = st === 'done';
    return (
      <span
        className="pg-dot"
        onClick={e => { e.stopPropagation(); onToggleDone(r.key); }}
        title={done ? '已完成 — 点击重做' : '点击标记完成'}
        style={{
          flexShrink: 0, width: 17, height: 17, borderRadius: '50%', cursor: 'pointer',
          display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
          background: done ? '#059669' : 'rgba(255,255,255,.45)',
          border: done ? '1.5px solid #059669' : '1.5px solid rgba(255,255,255,.95)',
          fontSize: 11, color: '#fff', fontWeight: 800, lineHeight: 1,
        }}
      >{done ? '✓' : ''}</span>
    );
  };

  const renderBar = (r: LaneRow) => {
    if (!r.range) return null;
    const { m, st, style } = barVisual(r.node, focus);
    const dur = r.range.end - r.range.start + 1;
    const left = r.range.start * DAY_W + 3;
    let width = dur * DAY_W - 6;
    if (r.range.ongoing) width = (axis.max - r.range.start) * DAY_W - 8;
    const title = stepName(r.key, r.node);
    const inside = width >= title.length * 13 + 44;
    return (
      <div
        className="pg-bar"
        style={{
          position: 'absolute', left, top: (ROW_H - BAR_H) / 2, width, height: BAR_H, borderRadius: 7,
          ...style, cursor: 'pointer',
          display: 'flex', alignItems: 'center', gap: 6, paddingLeft: 5, overflow: 'visible', whiteSpace: 'nowrap',
        }}
        onClick={() => onSelect(r.key)}
        onDoubleClick={() => onEditNode(r.key)}
        title={`${title}\n${r.node.time || ''} · ${ST[st]} · ${m.label}\n${r.node.needs ? '需你提供：' + r.node.needs + '\n' : ''}单击选中 · 双击编辑`}
      >
        {statusDot(r)}
        {inside && <span style={{ fontSize: 12.5, color: '#fff', fontWeight: 600, overflow: 'hidden', textOverflow: 'ellipsis', letterSpacing: 0.1, textShadow: '0 1px 2px rgba(15,23,42,.25)' }}>{title}<span style={{ opacity: 0.8, fontWeight: 500, fontSize: 11.5 }}>{dur > 1 ? ` · ${dur}天` : ''}</span></span>}
        {!inside && <span style={{ position: 'absolute', left: width + 8, fontSize: 12.5, color: m.deep, fontWeight: 600 }}>{title}<span style={{ color: '#94a3b8', fontSize: 11.5, fontWeight: 500 }}> · {r.range.ongoing ? `D${r.range.start} 起` : dur <= 1 ? '1天内' : `约${dur}天`}</span></span>}
        {r.range.ongoing && <span style={{ position: 'absolute', right: -15, fontSize: 12, color: m.deep }}>→</span>}
      </div>
    );
  };

  const renderRow = (r: LaneRow) => (
    <div
      key={r.key}
      ref={el => { rowRefs.current[r.key] = el; }}
      style={{ position: 'relative', height: ROW_H, borderBottom: '1px solid #f1f5f9', background: selected === r.key ? '#eff6ff' : 'transparent' }}
    >
      {renderBar(r)}
    </div>
  );

  const gridW = (axis.max + 1) * DAY_W;

  return (
    <div style={{ flex: 1, display: 'flex', flexDirection: 'column', minWidth: 0 }}>
      <style>{HOVER_CSS}</style>
      {/* ---- 头部：标题 + 总时长 + 类别图例(可点聚焦) + 操作提示 ---- */}
      <div style={{ padding: '8px 14px', display: 'flex', gap: 10, alignItems: 'center', borderBottom: '1px solid #e2e8f0', background: '#fff', flexWrap: 'wrap', flexShrink: 0 }}>
        <span style={{ fontSize: 13.5, fontWeight: 700, color: '#0f172a' }}>{graph.meta?.title || current}</span>
        <span style={{ fontSize: 12.5, fontWeight: 700, color: '#1d4ed8', background: '#eff6ff', padding: '2px 9px', borderRadius: 5 }}>
          总时长 {axis.totalDays} 天{axis.startDate && axis.endDate ? `（${fmt(axis.startDate)} → ${fmt(axis.endDate)}）` : ''}
        </span>
        <span style={{ fontSize: 12, fontWeight: 600, color: '#059669' }}>✓ 完成 {stats.done}/{stats.total}</span>
        {stats.doing > 0 && <span style={{ fontSize: 12, fontWeight: 600, color: '#2563eb' }}>进行 {stats.doing}</span>}
        {stats.blocked > 0 && <span style={{ fontSize: 12, fontWeight: 600, color: '#e11d48' }}>阻塞 {stats.blocked}</span>}
        {stats.humanOpen > 0 && (
          <span style={{ fontSize: 12, fontWeight: 700, color: '#c2410c', background: '#ffedd5', padding: '2px 9px', borderRadius: 5 }}>
            等你出手 {stats.humanOpen} 项
          </span>
        )}
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, marginLeft: 'auto' }}>
          {MODE_LIST.map(m => {
            const on = focus === m.id;
            const n = stats.byMode[m.id];
            return (
              <span
                key={m.id}
                className="pg-legend"
                onClick={() => setFocus(on ? null : m.id)}
                title={m.desc + '（点击只看这一类，再点取消）'}
                style={{
                  display: 'inline-flex', alignItems: 'center', gap: 5, cursor: 'pointer', fontSize: 12, fontWeight: 600,
                  color: on ? '#fff' : m.deep, background: on ? m.color : m.soft,
                  border: `1px solid ${m.color}`, borderRadius: 20, padding: '2px 10px',
                }}
              >
                <span style={{ width: 9, height: 9, borderRadius: 5, background: on ? '#fff' : m.color }} />
                {m.label} <span style={{ opacity: 0.85 }}>{n}</span>
              </span>
            );
          })}
        </span>
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 12, fontSize: 12, color: '#64748b' }}>
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
            <span style={{ width: 14, height: 14, borderRadius: '50%', border: '1.5px solid #94a3b8', background: '#fff', display: 'inline-block' }} />
            点圆圈 = 完成
          </span>
          <span>单击条选中 · 双击编辑</span>
        </span>
      </div>
      <div ref={scrollRef} style={{ flex: 1, overflow: 'auto', position: 'relative' }}>
        <div style={{ minWidth: gridW + 120, position: 'relative' }}>
          {/* ---- 双轨轴头：上周带 + 下日刻度 ---- */}
          <div style={{ position: 'sticky', top: 0, zIndex: 5, height: AXIS_H, background: '#fff', borderBottom: '2px solid #e2e8f0' }}>
            {axis.weeks.map(w => (
              <div key={w.idx} style={{ position: 'absolute', left: w.start * DAY_W, top: 0, width: (w.end - w.start + 1) * DAY_W, height: 24, borderLeft: '1.5px solid #cbd5e1', borderBottom: '1px solid #e2e8f0', display: 'flex', alignItems: 'center', paddingLeft: 7, boxSizing: 'border-box' }}>
                <span style={{ fontSize: 11.5, fontWeight: 700, color: '#334155', whiteSpace: 'nowrap' }}>
                  第{w.idx + 1}周{axis.days[w.start]?.date && axis.days[w.end]?.date ? <span style={{ fontWeight: 500, color: '#64748b' }}>　{fmt(axis.days[w.start].date!)}–{fmt(axis.days[w.end].date!)}</span> : null}
                </span>
              </div>
            ))}
            {axis.days.map(({ d, date }) => {
              const major = d % 7 === 0;
              return (
                <div key={d} style={{ position: 'absolute', left: d * DAY_W, top: 24, width: DAY_W, height: AXIS_H - 24, borderLeft: major ? '1.5px solid #cbd5e1' : '1px solid #f1f5f9', textAlign: 'center', boxSizing: 'border-box', paddingTop: 3 }}>
                  <div style={{ fontSize: major ? 11 : 10, fontWeight: major ? 700 : 500, color: major ? '#334155' : '#94a3b8', lineHeight: 1.15 }}>D{d}</div>
                  {date && <div style={{ fontSize: 9.5, color: major ? '#64748b' : '#cbd5e1', lineHeight: 1.15 }}>{fmt(date)}</div>}
                </div>
              );
            })}
          </div>
          {/* ---- 泳道 + 行 ---- */}
          {lanes.arr.map(l => (
            <div key={l.name}>
              <div style={{ position: 'relative', height: 32, background: '#f8fafc', borderBottom: '1px solid #e2e8f0', display: 'flex', alignItems: 'center', paddingLeft: 10, gap: 10, zIndex: 2 }}>
                <span style={{ fontSize: 12.5, fontWeight: 700, color: '#0f172a', background: '#f8fafc', paddingRight: 8 }}>{l.name}</span>
                <span style={{ fontSize: 11, color: '#64748b' }}>D{l.minD}–D{l.maxD} · {l.rows.length} 节点 · 完成 {l.done}/{l.rows.length}</span>
                <div style={{ position: 'absolute', left: l.minD * DAY_W, top: 5, bottom: 5, width: (l.maxD - l.minD + 1) * DAY_W, background: 'rgba(59,130,246,.07)', borderRadius: 5, zIndex: -1 }} />
              </div>
              {l.rows.map(r => renderRow(r))}
            </div>
          ))}
          {/* ---- 持续/条件触发 ---- */}
          {lanes.untimed.length > 0 && (
            <div>
              <div style={{ height: 32, background: '#fffbeb', borderBottom: '1px solid #e2e8f0', display: 'flex', alignItems: 'center', paddingLeft: 10, fontSize: 12.5, fontWeight: 700, color: '#92400e' }}>
                持续 / 条件触发（不进排期轴，达成条件后启动）
              </div>
              {lanes.untimed.map(r => {
                const { m, style } = barVisual(r.node, focus);
                const title = stepName(r.key, r.node);
                return (
                  <div
                    key={r.key}
                    ref={el => { rowRefs.current[r.key] = el; }}
                    style={{ position: 'relative', height: ROW_H, borderBottom: '1px solid #f1f5f9', background: selected === r.key ? '#eff6ff' : 'transparent', display: 'flex', alignItems: 'center', paddingLeft: 10, gap: 9 }}
                  >
                    <span
                      onClick={() => onSelect(r.key)}
                      onDoubleClick={() => onEditNode(r.key)}
                      title={`${title}\n${r.node.time || ''} · ${m.label}\n${r.node.needs ? '需你提供：' + r.node.needs + '\n' : ''}双击编辑`}
                      style={{ display: 'inline-flex', alignItems: 'center', gap: 6, height: BAR_H, padding: '0 12px 0 6px', borderRadius: 7, borderStyle: 'dashed', ...style, fontSize: 12.5, fontWeight: 600, color: '#fff', cursor: 'pointer', textShadow: '0 1px 2px rgba(15,23,42,.25)' }}
                    >{statusDot(r)}{title}</span>
                    <span style={{ fontSize: 11, color: '#92400e' }}>{r.node.time}</span>
                    {r.node.needs && <span style={{ fontSize: 10.5, color: '#c2410c' }}>需你：{r.node.needs}</span>}
                  </div>
                );
              })}
            </div>
          )}
          {/* ---- 竖网格线：每周粗线 + 今日线 ---- */}
          <div style={{ position: 'absolute', top: AXIS_H, bottom: 0, left: 0, right: 0, pointerEvents: 'none', zIndex: 0 }}>
            {axis.weeks.map(w => (
              <div key={w.idx} style={{ position: 'absolute', left: w.start * DAY_W, top: 0, bottom: 0, borderLeft: '1px solid #e8edf3' }} />
            ))}
            {axis.todayD !== null && (
              <div style={{ position: 'absolute', left: axis.todayD * DAY_W + DAY_W / 2, top: 0, bottom: 0, borderLeft: '2px solid #ef4444', opacity: 0.65 }}>
                <span style={{ position: 'absolute', top: 2, left: 3, fontSize: 10, fontWeight: 700, color: '#ef4444', whiteSpace: 'nowrap' }}>今天</span>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
