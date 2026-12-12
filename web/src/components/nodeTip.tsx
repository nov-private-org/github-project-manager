/* ===== 节点悬停富预览：鼠标放上 0.25s 弹出完整信息卡，零点击看全描述 =====
   用法：const tip = useNodeTip(); 行上 onMouseEnter={e=>tip.show(key,e.currentTarget)} onMouseLeave={tip.hide}；
   组件树里放 <tip.El graph={graph} />。 */
import { useRef, useState } from 'react';
import type { GraphData, GraphNode, GraphNodeStatus } from '../types';
import { modeMeta, modeOf, stepName } from './processUtils';

const ST_LABEL: Record<GraphNodeStatus, string> = { todo: '未开始', doing: '进行中', done: '已完成', blocked: '阻塞', skipped: '跳过' };
const ST_COLOR: Record<GraphNodeStatus, string> = { todo: '#8f959e', doing: '#f59e0b', done: '#34c759', blocked: '#f54a45', skipped: '#57606a' };

export interface TipState { key: string; x: number; y: number; flipY: boolean }

export function useNodeTip() {
  const [tip, setTip] = useState<TipState | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const hideTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const cancelHide = () => { if (hideTimer.current) { clearTimeout(hideTimer.current); hideTimer.current = null; } };

  const show = (key: string, el: HTMLElement) => {
    const rect = el.getBoundingClientRect();
    cancelHide();
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => {
      /* 优先放右侧；右侧不够宽（<360px）就贴左；垂直贴顶，超出底部则向上翻 */
      const vw = window.innerWidth, vh = window.innerHeight;
      const W = 340;
      let x = rect.right + 10;
      if (x + W > vw - 12) x = Math.max(10, rect.left - W - 10);
      const estH = 300;
      const flipY = rect.top + estH > vh - 10;
      const y = flipY ? Math.max(10, rect.bottom - estH) : rect.top;
      setTip({ key, x, y, flipY });
    }, 250);
  };
  /* 延迟隐藏：留 160ms 让鼠标能移动到卡片上（hover 桥），进卡片后取消 */
  const hide = () => {
    if (timer.current) { clearTimeout(timer.current); timer.current = null; }
    cancelHide();
    hideTimer.current = setTimeout(() => setTip(null), 160);
  };

  function Field({ label, value, color, mono }: { label: string; value?: string; color?: string; mono?: boolean }) {
    if (!value) return null;
    return (
      <div style={{ display: 'flex', gap: 7, fontSize: 11.5, lineHeight: 1.5 }}>
        <span style={{ flexShrink: 0, width: 52, color: '#8f959e', fontWeight: 600 }}>{label}</span>
        <span style={{ color: color || '#454b52', wordBreak: 'break-word', whiteSpace: 'pre-wrap', fontFamily: mono ? 'inherit' : undefined }}>{value}</span>
      </div>
    );
  }

  const El = ({ graph, onEdit }: { graph: GraphData; onEdit?: (key: string) => void }) => {
    if (!tip) return null;
    const n: GraphNode | undefined = graph.nodes[tip.key];
    if (!n) return null;
    const st = n.status || 'todo';
    const md = modeMeta(modeOf(n));
    return (
      <div
        onMouseEnter={() => { cancelHide(); if (timer.current) clearTimeout(timer.current); }}
        onMouseLeave={hide}
        style={{
          position: 'fixed', left: tip.x, top: tip.y, width: 340, zIndex: 9999,
          background: '#fff', border: '1px solid #dbe2ea', borderRadius: 10,
          boxShadow: '0 8px 30px rgba(15,23,42,.18), 0 2px 8px rgba(15,23,42,.1)',
          padding: '10px 12px', display: 'grid', gap: 6, maxHeight: '70vh', overflowY: 'auto',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 7 }}>
          <span style={{ fontWeight: 700, fontSize: 13, color: '#0f172a', flex: 1, lineHeight: 1.3 }}>{stepName(tip.key, n)}</span>
          <span style={{ fontSize: 10, fontWeight: 700, color: '#fff', background: ST_COLOR[st], borderRadius: 8, padding: '1px 7px', flexShrink: 0 }}>{ST_LABEL[st]}</span>
        </div>
        <div style={{ display: 'flex', gap: 5, flexWrap: 'wrap', fontSize: 10.5 }}>
          <span style={{ background: md.soft, color: md.deep, borderRadius: 8, padding: '1px 7px', fontWeight: 700 }}>{md.label}</span>
          {n.time && <span style={{ background: '#eff4ff', color: '#3370ff', borderRadius: 8, padding: '1px 7px' }}>{n.time}</span>}
          {n.phase && <span style={{ background: '#f2f3f5', color: '#454b52', borderRadius: 8, padding: '1px 7px' }}>{n.phase}</span>}
          {n.lane && <span style={{ background: '#fff7e6', color: '#9a6700', borderRadius: 8, padding: '1px 7px' }}>{n.lane}</span>}
        </div>
        <Field label="产出" value={n.output} />
        <Field label="需你提供" value={n.needs} color="#c2410c" />
        <Field label="负责" value={n.owner} />
        {n.sop && (
          <div style={{ display: 'grid', gap: 3 }}>
            <span style={{ fontSize: 10.5, color: '#8f959e', fontWeight: 700 }}>SOP / 这一步做什么</span>
            <div style={{ fontSize: 11.5, color: '#454b52', lineHeight: 1.55, whiteSpace: 'pre-wrap', wordBreak: 'break-word', background: '#f8fafc', borderRadius: 6, padding: '6px 8px', maxHeight: 220, overflowY: 'auto' }}>{n.sop}</div>
          </div>
        )}
        <Field label="备注卡点" value={n.note} color="#92400e" />
        {onEdit && (
          <button
            onClick={e => { e.stopPropagation(); hide(); onEdit(tip.key); }}
            style={{ marginTop: 2, border: '1px solid #3370ff', color: '#3370ff', background: '#fff', borderRadius: 6, padding: '3px 0', fontSize: 11.5, cursor: 'pointer', fontWeight: 600 }}
          >编辑这个节点</button>
        )}
      </div>
    );
  };

  return { show, hide, El };
}
