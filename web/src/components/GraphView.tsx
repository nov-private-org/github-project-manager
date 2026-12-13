/* ===== 图库画布：节点拖拽/平移缩放/连线模式/双击写任务/边编辑，快照=赛道；流程快照支持状态、时间与 SOP ===== */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AutoComplete, Button, Empty, Input, Modal, Select, Spin, App } from 'antd';
import { splitSnapshots } from './eveningPlan';
import { api } from '../api';
import { useBoard } from '../store';
import ProcessGantt from './ProcessGantt';
import { groupLanes, modeMeta, modeOf, stepName, MODE_LIST } from './processUtils';
import { useNodeTip } from './nodeTip';
import type { ExecMode, GraphData, GraphNode, GraphNodeStatus } from '../types';

/* 侧栏行内 CRUD：悬停行才显示操作钮，平时不占视觉 */
const ROW_CSS = `
.gv-row .gv-acts { opacity: 0; transition: opacity .1s; }
.gv-row:hover .gv-acts { opacity: 1; }
.gv-acts button { border: none; background: transparent; cursor: pointer; font-size: 11px; padding: 0 3px; line-height: 1.4; border-radius: 4px; }
.gv-acts button:hover { background: #e4e7ed; }
.gv-snap .gv-acts { opacity: 0; transition: opacity .1s; }
.gv-snap:hover .gv-acts { opacity: 1; }
.gv-lane-add { opacity: 0; transition: opacity .1s; border: none; background: transparent; cursor: pointer; font-size: 11px; color: #3370ff; border-radius: 4px; padding: 0 5px; }
div:hover > .gv-lane-add, .gv-lane-add:hover { opacity: 1; }
`;

const REPO_NODE_W = 170;
const REPO_NODE_H = 78;
const STEP_NODE_W = 232;
const STEP_NODE_H = 132;
const MARK_COLOR: Record<string, string> = { core: '#1a7f37', watching: '#9a6700', parked: '#8b949e', done: '#0969da' };
const STATUS_COLOR: Record<GraphNodeStatus, string> = { todo: '#8f959e', doing: '#f59e0b', done: '#34c759', blocked: '#f54a45', skipped: '#57606a' };
const STATUS_LABEL: Record<GraphNodeStatus, string> = { todo: '未开始', doing: '进行中', done: '已完成', blocked: '阻塞', skipped: '跳过' };
const STATUS_ORDER: GraphNodeStatus[] = ['todo', 'doing', 'done', 'blocked', 'skipped'];

function nodeW(n: GraphNode) { return n.kind === 'step' ? STEP_NODE_W : REPO_NODE_W; }
function nodeH(n: GraphNode) { return n.kind === 'step' ? STEP_NODE_H : REPO_NODE_H; }
function clampText(s: string, len: number) { return s.length > len ? s.slice(0, len - 1) + '…' : s; }

export default function GraphView() {
  const { message, modal } = App.useApp();
  const { repos, markOf } = useBoard();
  const [graph, setGraph] = useState<GraphData>({ nodes: {}, edges: [], meta: {} });
  const [snapshots, setSnapshots] = useState<string[]>([]);
  const [current, setCurrent] = useState('');
  const [loaded, setLoaded] = useState(false);
  const [pan, setPan] = useState({ x: 60, y: 50 });
  const [zoom, setZoom] = useState(1);
  const [canvasMode, setCanvasMode] = useState(false);
  const [selected, setSelected] = useState('');
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({});
  const [loading, setLoading] = useState(false);
  const [linkSrc, setLinkSrc] = useState<string | null>(null);
  const [addVal, setAddVal] = useState('');
  const [seedBusy, setSeedBusy] = useState(false);
  const stageRef = useRef<HTMLDivElement>(null);
  const dirty = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pendingG = useRef<GraphData | null>(null);
  const tip = useNodeTip();

  const flushSave = useCallback(async () => {
    if (dirty.current) { clearTimeout(dirty.current); dirty.current = null; }
    if (pendingG.current) {
      const g = pendingG.current;
      pendingG.current = null;
      await api.saveGraph(g).catch(e => message.error('图库保存失败：' + (e as Error).message));
    }
  }, [message]);

  const persist = useCallback((g: GraphData) => {
    pendingG.current = g;
    if (dirty.current) clearTimeout(dirty.current);
    dirty.current = setTimeout(() => {
      dirty.current = null;
      const snap = pendingG.current;
      pendingG.current = null;
      if (snap) api.saveGraph(snap).catch(e => message.error('图库保存失败：' + (e as Error).message));
    }, 600);
  }, [message]);

  const update = useCallback((fn: (g: GraphData) => GraphData) => {
    setGraph(g => {
      const next = fn(JSON.parse(JSON.stringify(g)));
      persist(next);
      return next;
    });
  }, [persist]);

  const staleRetry = useRef(0);
  const load = useCallback(async () => {
    setLoading(true);
    try {
      const r = await api.graph();
      setGraph({ nodes: r.nodes || {}, edges: r.edges || [], meta: r.meta || {} });
      setSnapshots(r.snapshots || []);
      setCurrent(r.current || '');
      /* 服务端正在后台拉远端真相时，本地先渲染缓存，几秒后自动补拉一次新数据 */
      if (r.stale && staleRetry.current < 4) {
        staleRetry.current += 1;
        setTimeout(() => { loadRef.current(); }, 2000);
      } else {
        staleRetry.current = 0;
      }
    } catch { /* 保持旧数据 */ }
    setLoaded(true);
    setLoading(false);
  }, []);
  const loadRef = useRef(load);
  loadRef.current = load;

  useEffect(() => { load(); }, [load]);
  useEffect(() => () => { void flushSave(); }, [flushSave]);

  const names = Object.keys(graph.nodes);
  const processMode = useMemo(() => graph.meta?.type === 'process' || Object.values(graph.nodes).some(n => n.kind === 'step'), [graph]);
  const laneData = useMemo(() => processMode ? groupLanes(graph) : { arr: [], untimed: [] }, [graph, processMode]);
  const timeline = useMemo(() => Object.entries(graph.nodes)
    .filter(([, n]) => n.kind === 'step')
    .sort((a, b) => ((a[1].order || 9999) - (b[1].order || 9999)) || (a[1].x - b[1].x) || (a[1].y - b[1].y)), [graph]);
  const laneBands = useMemo(() => {
    if (!processMode) return [];
    const bands = new Map<string, { name: string; minX: number; minY: number; maxX: number; maxY: number }>();
    for (const [, n] of Object.entries(graph.nodes)) {
      if (n.kind !== 'step') continue;
      const name = n.lane || n.phase || '未分组';
      const w = nodeW(n), h = nodeH(n);
      const cur = bands.get(name) || { name, minX: n.x, minY: n.y, maxX: n.x + w, maxY: n.y + h };
      cur.minX = Math.min(cur.minX, n.x);
      cur.minY = Math.min(cur.minY, n.y);
      cur.maxX = Math.max(cur.maxX, n.x + w);
      cur.maxY = Math.max(cur.maxY, n.y + h);
      bands.set(name, cur);
    }
    return [...bands.values()].sort((a, b) => a.minY - b.minY || a.minX - b.minX);
  }, [graph, processMode]);

  /* ---- 平移/缩放 ---- */
  useEffect(() => {
    const el = stageRef.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const factor = e.deltaY < 0 ? 1.1 : 0.9;
      setZoom(z => Math.min(2.5, Math.max(0.3, z * factor)));
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, []);

  const panStart = (e: React.PointerEvent) => {
    if ((e.target as HTMLElement).closest('.gnode')) return;
    const sx = e.clientX, sy = e.clientY, ox = pan.x, oy = pan.y;
    const move = (ev: PointerEvent) => setPan({ x: ox + ev.clientX - sx, y: oy + ev.clientY - sy });
    const up = () => { window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  };

  /* ---- 节点拖拽 ---- */
  const nodeDrag = (e: React.PointerEvent, key: string) => {
    if ((e.target as HTMLElement).closest('.gn-x,.gn-l,.gn-status,a,button,input,textarea,select')) return;
    e.preventDefault();
    e.stopPropagation();
    const n = graph.nodes[key];
    if (!n) return;
    const sx = e.clientX, sy = e.clientY, ox = n.x, oy = n.y;
    let moved = false;
    let latest: GraphData | null = null;
    const move = (ev: PointerEvent) => {
      const dx = (ev.clientX - sx) / zoom, dy = (ev.clientY - sy) / zoom;
      if (Math.abs(dx) + Math.abs(dy) > 4) moved = true;
      if (!moved) return;
      setGraph(g => {
        if (!g.nodes[key]) return g;
        const next = { ...g, nodes: { ...g.nodes, [key]: { ...g.nodes[key], x: ox + dx, y: oy + dy } } };
        latest = next;
        return next;
      });
    };
    const up = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      if (moved && latest) persist(latest);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  };

  /* ---- 节点/边操作 ---- */
  const addNode = () => {
    const full = addVal.trim();
    if (!full) return;
    const hit = repos.find(r => r.full_name === full || r.full_name.endsWith('/' + full) || r.name === full);
    if (!hit) { message.warning('没找到这个仓库，输入完整 owner/name 或仓库名'); return; }
    if (graph.nodes[hit.full_name]) { message.info('已在图上'); return; }
    const off = Object.keys(graph.nodes).length * 30;
    update(g => { g.nodes[hit.full_name] = { x: 80 + off, y: 60 + off }; return g; });
    setAddVal('');
  };

  const addStepNode = (presetLane = '') => {
    let title = '';
    modal.confirm({
      title: presetLane ? `新建流程节点 — 进「${presetLane}」` : '新建流程节点',
      content: <Input placeholder="节点名，比如：生成第一条视频" onChange={e => { title = e.target.value; }} />,
      onOk: () => {
        if (!title.trim()) return Promise.reject();
        const key = 'step:' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 5);
        update(g => {
          const xs = Object.values(g.nodes).map(n => n.x);
          g.nodes[key] = {
            kind: 'step', x: xs.length ? Math.max(...xs) + 270 : 80, y: 80,
            title: title.trim(), phase: '', lane: presetLane, time: '待定', status: 'todo', mode: 'semi', needs: '', owner: '你+AI', output: '', sop: '', note: '',
          };
          return g;
        });
      },
    });
  };

  /* 侧栏删除节点：行内 × 触发，带确认，防误删 */
  const removeNodeConfirm = (key: string) => {
    modal.confirm({
      title: '删除节点',
      content: `确认把「${stepName(key, graph.nodes[key] || {})}」从这个快照里删掉？连线会一起清掉，不影响其他快照。`,
      okButtonProps: { danger: true },
      onOk: () => removeNode(key),
    });
  };

  /* 赛道快照删除：至少留一个由服务端兜底 */
  const dropSnap = (sn: string) => {
    modal.confirm({
      title: '删除快照',
      content: `确认删除整条赛道「${sn}」？里面的节点和连线会一起消失，不可恢复。`,
      okButtonProps: { danger: true },
      onOk: async () => {
        try {
          await flushSave();
          await api.graphDrop(sn);
          await load();
          message.success('已删除快照 ' + sn);
        } catch (e) { message.error((e as Error).message); return Promise.reject(); }
      },
    });
  };

  const removeNode = (key: string) => {
    update(g => {
      delete g.nodes[key];
      g.edges = g.edges.filter(e => e.from !== key && e.to !== key);
      return g;
    });
  };

  const nodeClick = (key: string) => {
    if (!linkSrc) return;
    if (linkSrc === key) { setLinkSrc(null); return; }
    update(g => {
      g.edges.push({ from: linkSrc, to: key });
      return g;
    });
    setLinkSrc(null);
  };

  /* 甘特圆标：完成↔重做 二态切换（其余状态进编辑弹窗改） */
  const toggleDone = (key: string) => {
    update(g => {
      const n = g.nodes[key];
      if (!n || n.kind !== 'step') return g;
      n.status = (n.status === 'done') ? 'todo' : 'done';
      return g;
    });
  };

  const cycleStatus = (key: string) => {
    update(g => {
      const n = g.nodes[key];
      if (!n || n.kind !== 'step') return g;
      const cur = n.status || 'todo';
      n.status = STATUS_ORDER[(STATUS_ORDER.indexOf(cur) + 1) % STATUS_ORDER.length];
      return g;
    });
  };

  const editRepoNote = (repo: string) => {
    const n = graph.nodes[repo];
    let val = n?.note || '';
    modal.confirm({
      title: '任务 / 说明 — ' + repo.split('/')[1],
      content: <Input.TextArea rows={3} defaultValue={val} onChange={e => { val = e.target.value; }} />,
      onOk: () => update(g => { g.nodes[repo].note = val; return g; }),
    });
  };

  const editStep = (key: string) => {
    const n = graph.nodes[key];
    if (!n) return;
    const vals = {
      title: n.title || '', phase: n.phase || '', lane: n.lane || '', time: n.time || '', status: (n.status || 'todo') as GraphNodeStatus,
      mode: modeOf(n) as ExecMode, needs: n.needs || '',
      owner: n.owner || '', output: n.output || '', sop: n.sop || '', note: n.note || '', order: String(n.order || ''),
    };
    modal.confirm({
      title: '流程节点 — ' + stepName(key, n),
      width: 620,
      content: (
        <div style={{ display: 'grid', gap: 8, marginTop: 8 }}>
          <Input addonBefore="标题" defaultValue={vals.title} onChange={e => { vals.title = e.target.value; }} />
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 8 }}>
            <Input addonBefore="阶段" defaultValue={vals.phase} placeholder="第1站 / 准备 / 发布" onChange={e => { vals.phase = e.target.value; }} />
            <Input addonBefore="泳道" defaultValue={vals.lane} placeholder="A资产 / B内容" onChange={e => { vals.lane = e.target.value; }} />
            <Input addonBefore="时间" defaultValue={vals.time} placeholder="D2 或 D2-D4" onChange={e => { vals.time = e.target.value; }} />
          </div>
          <Input addonBefore="顺序" defaultValue={vals.order} placeholder="数字，决定顶部时间顺序条排序" onChange={e => { vals.order = e.target.value; }} />
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
            <Select
              defaultValue={vals.status}
              onChange={v => { vals.status = v as GraphNodeStatus; }}
              options={STATUS_ORDER.map(s => ({ value: s, label: STATUS_LABEL[s] }))}
            />
            <Input addonBefore="负责" defaultValue={vals.owner} placeholder="你 / AI / 工具" onChange={e => { vals.owner = e.target.value; }} />
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: '1.1fr 2fr', gap: 8 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
              <span style={{ fontSize: 12, color: '#646a73', whiteSpace: 'nowrap' }}>类别</span>
              <Select
                style={{ flex: 1 }}
                defaultValue={vals.mode}
                onChange={v => { vals.mode = v as ExecMode; }}
                options={MODE_LIST.map(m => ({ value: m.id, label: `${m.short} · ${m.label}` }))}
              />
            </div>
            <Input addonBefore="需你提供" defaultValue={vals.needs} placeholder="橙类必填：安卓机/手机卡/云服务器/邮箱/实名/拍板" onChange={e => { vals.needs = e.target.value; }} />
          </div>
          <Input addonBefore="产出" defaultValue={vals.output} placeholder="这一步结束必须留下什么证据/文件/链接" onChange={e => { vals.output = e.target.value; }} />
          <Input.TextArea rows={5} defaultValue={vals.sop} placeholder="具体 SOP：这一步到底做什么、顺序、验收标准" onChange={e => { vals.sop = e.target.value; }} />
          <Input.TextArea rows={2} defaultValue={vals.note} placeholder="备注 / 当前卡点" onChange={e => { vals.note = e.target.value; }} />
        </div>
      ),
      onOk: () => update(g => {
        const cur = g.nodes[key];
        if (!cur) return g;
        cur.title = vals.title.trim() || cur.title;
        cur.phase = vals.phase.trim();
        cur.lane = vals.lane.trim();
        cur.time = vals.time.trim();
        cur.order = Number.isFinite(Number(vals.order)) ? Number(vals.order) : 0;
        cur.status = vals.status;
        cur.mode = vals.mode;
        cur.needs = vals.needs.trim();
        cur.owner = vals.owner.trim();
        cur.output = vals.output.trim();
        cur.sop = vals.sop.trim();
        cur.note = vals.note.trim();
        return g;
      }),
    });
  };

  const editNode = (key: string) => {
    if (graph.nodes[key]?.kind === 'step') editStep(key);
    else editRepoNote(key);
  };

  const editEdge = (ei: number) => {
    const e = graph.edges[ei];
    if (!e) return;
    let val = e.label || '';
    modal.confirm({
      title: '连线说明',
      content: (
        <div>
          <Input.TextArea rows={2} defaultValue={val} onChange={ev => { val = ev.target.value; }} placeholder="两个节点间的交付物/依赖关系…" />
          <Button danger size="small" style={{ marginTop: 8 }} onClick={() => {
            Modal.destroyAll();
            update(g => { g.edges.splice(ei, 1); return g; });
          }}>删除这条连线</Button>
        </div>
      ),
      onOk: () => update(g => { g.edges[ei].label = val; return g; }),
    });
  };

  const autoLayout = () => {
    update(g => {
      const keys = Object.keys(g.nodes);
      const cols = processMode ? 5 : Math.max(2, Math.ceil(Math.sqrt(keys.length)));
      keys.forEach((nm, i) => {
        const w = g.nodes[nm].kind === 'step' ? STEP_NODE_W + 38 : REPO_NODE_W + 60;
        const h = g.nodes[nm].kind === 'step' ? STEP_NODE_H + 72 : REPO_NODE_H + 70;
        g.nodes[nm].x = 60 + (i % cols) * w;
        g.nodes[nm].y = 60 + Math.floor(i / cols) * h;
      });
      return g;
    });
  };

  const newSnap = () => {
    let nm = '';
    modal.confirm({
      title: '新建快照（一条赛道一张图谱）',
      content: <Input placeholder="快照名，比如：副业A、健身赛道" onChange={e => { nm = e.target.value; }} />,
      onOk: async () => {
        if (!nm.trim()) return Promise.reject();
        try {
          await flushSave();
          await api.graphSwitch(nm.trim());
          await load();
        } catch (e) { message.error((e as Error).message); return Promise.reject(); }
      },
    });
  };

  const switchSnap = async (v: string) => {
    try {
      await flushSave();
      await api.graphSwitch(v);
      await load();
    } catch (e) { message.error((e as Error).message); }
  };

  const seedOpflows = async () => {
    setSeedBusy(true);
    try {
      await flushSave();
      const r = await api.graphSeedOpflows();
      setGraph({ nodes: r.nodes || {}, edges: r.edges || [], meta: r.meta || {} });
      setSnapshots(r.snapshots || []);
      setCurrent(r.current || '');
      message.success('SOP 示例快照已生成/补齐');
    } catch (e) { message.error((e as Error).message); }
    finally { setSeedBusy(false); }
  };

  const focusNode = (key: string) => {
    const n = graph.nodes[key];
    if (!n) return;
    setPan({ x: 110 - n.x * zoom, y: 110 - n.y * zoom });
  };

  const {main,rest}=splitSnapshots(snapshots);
  return (
    <div style={{ flex: 1, display: 'flex', flexDirection: 'column', minHeight: 0, background: '#f7f9fc' }}>
      <style>{ROW_CSS}</style>
      <tip.El graph={graph} onEdit={editNode} />
      <div style={{ padding: '6px 12px', display: 'flex', gap: 6, alignItems: 'center', borderBottom: '1px solid #e4e7ed', flexWrap: 'wrap', background: '#fff' }}>
        {(!processMode || canvasMode) && (
          <Select
            size="small"
            style={{ width: 190 }}
            value={current || undefined}
            onChange={switchSnap}
            options={snapshots.map(s => ({ value: s, label: s }))}
            placeholder="快照=赛道/SOP"
          />
        )}
        <Button size="small" onClick={newSnap}>+ 快照</Button>
        <Button size="small" loading={seedBusy} onClick={seedOpflows}>生成 SOP 示例</Button>
        <Button size="small" onClick={() => addStepNode()}>+ 流程节点</Button>
        {!processMode && (
          <>
            <AutoComplete
              size="small"
              style={{ width: 200 }}
              value={addVal}
              onChange={setAddVal}
              placeholder="输入仓库名添加节点…"
              options={repos.filter(r => !graph.nodes[r.full_name]).map(r => ({ value: r.full_name, label: `${r.full_name} — ${(r.description || '').slice(0, 30)}` }))}
              filterOption={(v, o) => (o?.value || '').toLowerCase().includes(v.toLowerCase())}
            />
            <Button size="small" onClick={addNode}>+ 添加</Button>
          </>
        )}
        {(!processMode || canvasMode) && <Button size="small" onClick={autoLayout}>自动整理</Button>}
        {processMode && (
          <Button size="small" type={canvasMode ? 'default' : 'primary'} onClick={() => setCanvasMode(v => !v)}>
            {canvasMode ? '返回甘特图' : '画布编辑'}
          </Button>
        )}
        <Button size="small" type="text" onClick={() => useBoard.getState().setView('table')}>返回表格</Button>
        <span style={{ fontSize: 11, color: '#8f959e' }}>
          {processMode
            ? (canvasMode ? '画布编辑：拖节点摆位，点 ⇄ 再点目标连线，双击改 SOP' : '')
            : '拖节点摆位 · 空白拖动平移 · 滚轮缩放 · 点节点 ⇄ 再点目标连线 · 双击写任务 · 点连线编辑/删除'}
        </span>
      </div>
      {processMode && canvasMode && (
        <div style={{ padding: '5px 12px', display: 'flex', gap: 6, alignItems: 'center', overflowX: 'auto', borderBottom: '1px solid #e4e7ed', background: '#fbfcfe', flexShrink: 0 }}>
          <span style={{ fontSize: 11, color: '#646a73', whiteSpace: 'nowrap' }}>时间顺序</span>
          {timeline.map(([key, n]) => {
            const st = n.status || 'todo';
            return (
              <button
                key={key}
                onClick={() => focusNode(key)}
                style={{ border: '1px solid #e4e7ed', background: '#fff', borderRadius: 12, padding: '3px 8px', fontSize: 11, cursor: 'pointer', whiteSpace: 'nowrap', color: '#454b52' }}
                title={n.sop || n.output || ''}
              >
                <span style={{ color: STATUS_COLOR[st], fontWeight: 700 }}>●</span> {n.time || '未定'} · {stepName(key, n)}
              </button>
            );
          })}
        </div>
      )}
      <div style={{ flex: 1, display: 'flex', minHeight: 0, position: 'relative' }}>
      {/* ===== 常驻左侧级联栏：赛道 + 阶段/节点树（不加快照类型切换而消失） ===== */}
      <div style={{ width: 320, flexShrink: 0, display: 'flex', minHeight: 0, borderRight: '1px solid #e4e7ed', background: '#fff' }}>
        <div style={{ width: 104, flexShrink: 0, borderRight: '1px solid #e4e7ed', overflowY: 'auto' }}>
          <div style={{ padding: '8px 8px 4px', fontSize: 10, color: '#8f959e', fontWeight: 700 }}>当前主线</div>
          {main.map(l=>(
            <button type="button" key={l.id} title={l.snapshot} disabled={loading}
              aria-pressed={l.snapshot===current} onClick={()=>{if(l.snapshot!==current) switchSnap(l.snapshot)}}
              style={{width:'100%',border:0,padding:'11px 6px',textAlign:'left',cursor:'pointer',
                color:l.snapshot===current?'#1456f0':'#233746',background:l.snapshot===current?'#eaf2ff':'white'}}>
              <b style={{fontSize:13}}>{l.name}</b>
              <div style={{fontSize:11,marginTop:4}}>{l.minutes} 分钟</div>
            </button>
          ))}
          <details>
            <summary style={{cursor:'pointer',padding:'10px 5px',fontSize:12,color:'#546575'}}>其他 ({rest.length})</summary>
          {rest.map(sn => (
            <div
              key={sn}
              className="gv-snap"
              onClick={() => { if (!loading && sn !== current) switchSnap(sn); }}
              title={sn}
              style={{ position: 'relative', padding: '7px 8px', fontSize: 11, cursor: loading ? 'wait' : 'pointer', lineHeight: 1.3, wordBreak: 'break-all', background: sn === current ? '#eaf2ff' : 'transparent', color: sn === current ? '#1456f0' : '#454b52', borderLeft: sn === current ? '3px solid #3370ff' : '3px solid transparent', fontWeight: sn === current ? 700 : 400 }}
            >
              {sn.replace(/^SOP·/, '')}
              <span className="gv-acts" style={{ position: 'absolute', top: 2, right: 2 }}>
                <button
                  title="删除这个快照"
                  onClick={e => { e.stopPropagation(); dropSnap(sn); }}
                  style={{ border: 'none', background: 'rgba(255,255,255,.9)', cursor: 'pointer', fontSize: 10, color: '#f54a45', borderRadius: 4, padding: '0 3px' }}
                >×</button>
              </span>
            </div>
          ))}
          </details>
          {rest.includes(current) && <div style={{fontSize:11,padding:8,overflowWrap:'anywhere'}}>正在查看<br/>{current}</div>}
        </div>
        <div style={{ flex: 1, minWidth: 0, overflowY: 'auto' }}>
          {processMode ? (
            <>
              <div style={{ padding: '8px 8px 4px', fontSize: 10, color: '#8f959e', fontWeight: 700 }}>阶段 / 节点（{Object.keys(graph.nodes).length}）</div>
              {laneData.arr.map(l => {
                const c = collapsed[l.name];
                return (
                  <div key={l.name}>
                    <div
                      onClick={() => setCollapsed(pv => ({ ...pv, [l.name]: !pv[l.name] }))}
                      style={{ display: 'flex', alignItems: 'center', gap: 5, padding: '6px 8px', cursor: 'pointer', fontSize: 11, fontWeight: 700, color: '#1f2329', background: '#f7f9fc', borderTop: '1px solid #f0f2f5' }}
                    >
                      <span style={{ fontSize: 9, color: '#8f959e' }}>{c ? '▸' : '▾'}</span>
                      <span style={{ flex: 1, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{l.name.replace(/^[A-Z]/, '')}</span>
                      <button
                        className="gv-lane-add"
                        title={`在「${l.name}」下新建节点`}
                        onClick={e => { e.stopPropagation(); addStepNode(l.name); }}
                      >+ 节点</button>
                      <span style={{ fontSize: 10, color: '#8f959e', fontWeight: 400 }}>D{l.minD}-D{l.maxD}</span>
                      <span style={{ fontSize: 10, color: l.done === l.rows.length ? '#34c759' : '#8f959e', fontWeight: 400 }}>{l.done}/{l.rows.length}</span>
                    </div>
                    {!c && l.rows.map(r => {
                      const st = r.node.status || 'todo';
                      const md = modeMeta(modeOf(r.node));
                      return (
                        <div
                          key={r.key}
                          className="gv-row"
                          onClick={() => setSelected(r.key)}
                          onDoubleClick={() => editNode(r.key)}
                          onMouseEnter={e => tip.show(r.key, e.currentTarget)}
                          onMouseLeave={tip.hide}
                          style={{ display: 'flex', alignItems: 'center', gap: 5, padding: '3px 8px 3px 14px', cursor: 'pointer', fontSize: 11, background: selected === r.key ? '#eaf2ff' : 'transparent', color: '#454b52', borderLeft: `3px solid ${md.color}` }}
                        >
                          <span
                            onClick={e => { e.stopPropagation(); cycleStatus(r.key); }}
                            title="点击推进状态"
                            style={{ width: 8, height: 8, borderRadius: 4, background: STATUS_COLOR[st], flexShrink: 0, cursor: 'pointer' }}
                          />
                          <span style={{ flex: 1, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{stepName(r.key, r.node)}</span>
                          <span className="gv-acts" style={{ flexShrink: 0, display: 'inline-flex' }}>
                            <button title="编辑" onClick={e => { e.stopPropagation(); tip.hide(); editNode(r.key); }}>✏️</button>
                            <button title="删除节点" onClick={e => { e.stopPropagation(); tip.hide(); removeNodeConfirm(r.key); }} style={{ color: '#f54a45' }}>×</button>
                          </span>
                          <span style={{ fontSize: 10, color: '#8f959e', flexShrink: 0 }}>{r.node.time || ''}</span>
                        </div>
                      );
                    })}
                  </div>
                );
              })}
              {laneData.untimed.length > 0 && (
                <div>
                  <div style={{ padding: '6px 8px', fontSize: 11, fontWeight: 700, color: '#1f2329', background: '#faf3e8', borderTop: '1px solid #f0f2f5' }}>持续 / 条件触发</div>
                  {laneData.untimed.map(r => {
                    const st = r.node.status || 'todo';
                    const md = modeMeta(modeOf(r.node));
                    return (
                      <div
                        key={r.key}
                        className="gv-row"
                        onClick={() => setSelected(r.key)}
                        onDoubleClick={() => editNode(r.key)}
                        onMouseEnter={e => tip.show(r.key, e.currentTarget)}
                        onMouseLeave={tip.hide}
                        style={{ display: 'flex', alignItems: 'center', gap: 5, padding: '3px 8px 3px 14px', cursor: 'pointer', fontSize: 11, background: selected === r.key ? '#eaf2ff' : 'transparent', color: '#454b52', borderLeft: `3px solid ${md.color}` }}
                      >
                        <span
                          onClick={e => { e.stopPropagation(); cycleStatus(r.key); }}
                          title="点击推进状态"
                          style={{ width: 8, height: 8, borderRadius: 4, background: STATUS_COLOR[st], flexShrink: 0, cursor: 'pointer' }}
                        />
                        <span style={{ flex: 1, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{stepName(r.key, r.node)}</span>
                        <span className="gv-acts" style={{ flexShrink: 0, display: 'inline-flex' }}>
                          <button title="编辑" onClick={e => { e.stopPropagation(); tip.hide(); editNode(r.key); }}>✏️</button>
                          <button title="删除节点" onClick={e => { e.stopPropagation(); tip.hide(); removeNodeConfirm(r.key); }} style={{ color: '#f54a45' }}>×</button>
                        </span>
                        <span style={{ fontSize: 10, color: '#8f959e', flexShrink: 0 }}>{r.node.time || ''}</span>
                      </div>
                    );
                  })}
                </div>
              )}
            </>
          ) : (
            <>
              <div style={{ padding: '8px 8px 4px', fontSize: 10, color: '#8f959e', fontWeight: 700 }}>节点（{Object.keys(graph.nodes).length}）</div>
              {Object.keys(graph.nodes).length === 0 && (
                <div style={{ padding: '8px', fontSize: 11, color: '#8f959e', lineHeight: 1.5 }}>这个快照还没有节点。<br />仓库关系图：在上方输入仓库名添加。</div>
              )}
              {Object.keys(graph.nodes).map(key => (
                <div
                  key={key}
                  onClick={() => { setSelected(key); focusNode(key); }}
                  onDoubleClick={() => editNode(key)}
                  style={{ padding: '4px 8px 4px 20px', cursor: 'pointer', fontSize: 11, color: '#454b52', background: selected === key ? '#eaf2ff' : 'transparent', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}
                  title={key}
                >{key.split('/')[1] || key}</div>
              ))}
            </>
          )}
        </div>
      </div>
      {loading && (
        <div style={{ position: 'absolute', inset: 0, left: 320, zIndex: 20, background: 'rgba(255,255,255,.72)', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 8 }}>
          <Spin size="large" />
          <span style={{ fontSize: 12, color: '#646a73' }}>正在从同步仓读取快照…</span>
        </div>
      )}
      {processMode && !canvasMode ? (
        <ProcessGantt
          graph={graph}
          current={current}
          selected={selected}
          onSelect={setSelected}
          onEditNode={editNode}
          onToggleDone={toggleDone}
        />
      ) : (
      <div
        ref={stageRef}
        style={{ flex: 1, position: 'relative', overflow: 'hidden', cursor: 'grab' }}
        onPointerDown={panStart}
      >
        {!loaded ? null : names.length === 0 ? (
          <Empty style={{ marginTop: 80 }} description={processMode ? <>流程快照还是空的<br />点「+ 流程节点」开始拆 SOP</> : <>图库还是空的<br />在上面输入仓库名，把项目一个个摆上来</>} />
        ) : (
          <div style={{ position: 'absolute', transform: `translate(${pan.x}px,${pan.y}px) scale(${zoom})`, transformOrigin: '0 0' }}>
            {laneBands.map(b => (
              <div key={b.name} style={{ position: 'absolute', left: b.minX - 18, top: b.minY - 34, width: b.maxX - b.minX + 36, minHeight: b.maxY - b.minY + 52, border: '1px dashed #d8dee4', borderRadius: 12, background: 'rgba(255,255,255,.42)', pointerEvents: 'none' }}>
                <span style={{ position: 'absolute', top: 6, left: 10, fontSize: 11, color: '#8f959e', fontWeight: 700 }}>{b.name}</span>
              </div>
            ))}
            <svg style={{ position: 'absolute', overflow: 'visible', pointerEvents: 'none' }} width="1" height="1">
              <defs>
                <marker id="arr" markerWidth="8" markerHeight="8" refX="7" refY="3" orient="auto">
                  <path d="M0,0 L7,3 L0,6" fill="none" stroke="#8b949e" strokeWidth="1.2" />
                </marker>
              </defs>
              {graph.edges.map((e, i) => {
                const a = graph.nodes[e.from], b = graph.nodes[e.to];
                if (!a || !b) return null;
                const x1 = a.x + nodeW(a) / 2, y1 = a.y + nodeH(a) / 2, x2 = b.x + nodeW(b) / 2, y2 = b.y + nodeH(b) / 2;
                return (
                  <g key={i} style={{ pointerEvents: 'auto' }}>
                    <line x1={x1} y1={y1} x2={x2} y2={y2} stroke="#8b949e" strokeWidth="1.5"
                      markerEnd="url(#arr)" markerStart={e.dir === 'both' ? 'url(#arr)' : undefined} />
                    <line x1={x1} y1={y1} x2={x2} y2={y2} stroke="rgba(0,0,0,0)" strokeWidth="14"
                      style={{ cursor: 'pointer' }} onClick={ev => { ev.stopPropagation(); editEdge(i); }}>
                      <title>点击编辑说明/删除</title>
                    </line>
                    {e.label && (
                      <text x={(x1 + x2) / 2} y={(y1 + y2) / 2 - 5} fontSize="10" fill="#57606a" textAnchor="middle" style={{ pointerEvents: 'none' }}>
                        {e.label}
                      </text>
                    )}
                  </g>
                );
              })}
            </svg>
            {names.map(key => {
              const n = graph.nodes[key];
              const isStep = n.kind === 'step';
              const r = isStep ? undefined : repos.find(x => x.full_name === key);
              const m = r ? markOf(r.full_name) : null;
              const md = isStep ? modeMeta(modeOf(n)) : null;
              const stColor = isStep ? STATUS_COLOR[n.status || 'todo'] : '';
              const color = isStep ? md!.color : ((m && MARK_COLOR[m]) || '#d0d7de');
              const nm = isStep ? stepName(key, n) : (key.split('/')[1] || key);
              return (
                <div
                  key={key}
                  className="gnode"
                  onPointerDown={e => nodeDrag(e, key)}
                  onClick={() => nodeClick(key)}
                  onDoubleClick={() => editNode(key)}
                  style={{
                    position: 'absolute', left: n.x, top: n.y, width: nodeW(n), minHeight: nodeH(n),
                    background: '#fff', border: linkSrc === key ? '2px solid #3370ff' : isStep ? '1px solid #d8dee4' : '1px solid #d0d7de',
                    borderLeft: isStep ? `4px solid ${color}` : undefined,
                    borderRadius: 10, padding: '8px 10px', cursor: 'move', userSelect: 'none',
                    boxShadow: '0 1px 4px rgba(0,0,0,.08)', fontSize: 12,
                  }}
                >
                  <span
                    className="gn-x"
                    title="从图库移除（不影响仓库/文件）"
                    onClick={e => { e.stopPropagation(); removeNode(key); }}
                    style={{ position: 'absolute', top: 4, right: 6, cursor: 'pointer', color: '#8f959e' }}
                  >×</span>
                  <span
                    className="gn-l"
                    title="连线：点我，再点目标节点"
                    onClick={e => { e.stopPropagation(); setLinkSrc(linkSrc === key ? null : key); }}
                    style={{ position: 'absolute', top: 4, left: 6, cursor: 'pointer', color: linkSrc === key ? '#3370ff' : '#8f959e', fontWeight: 700 }}
                  >⇄</span>
                  {isStep && (
                    <span
                      className="gn-status"
                      title="点击切换状态"
                      onClick={e => { e.stopPropagation(); cycleStatus(key); }}
                      style={{ position: 'absolute', top: 4, right: 20, cursor: 'pointer', fontSize: 10, color: stColor, border: `1px solid ${stColor}`, borderRadius: 9, padding: '0 6px', background: '#fff' }}
                    >{STATUS_LABEL[n.status || 'todo']}</span>
                  )}
                  <div style={{ display: 'flex', alignItems: 'center', gap: 5, marginLeft: 16, paddingRight: isStep ? 58 : 0 }}>
                    <span style={{ width: 7, height: 7, borderRadius: 4, background: color, flexShrink: 0 }} />
                    {isStep ? (
                      <span style={{ fontWeight: 700, fontSize: 12, lineHeight: 1.25 }}>{nm}</span>
                    ) : (
                      <a href={'https://github.com/' + key} target="_blank" rel="noreferrer" onClick={e => e.stopPropagation()} style={{ fontWeight: 600, fontSize: 12 }}>
                        {nm}
                      </a>
                    )}
                  </div>
                  {isStep ? (
                    <>
                      <div style={{ marginTop: 4, display: 'flex', gap: 4, flexWrap: 'wrap', fontSize: 10, color: '#646a73' }}>
                        {md && <span style={{ background: md.soft, color: md.deep, borderRadius: 8, padding: '1px 6px', fontWeight: 700 }}>{md.short}</span>}
                        {n.phase && <span style={{ background: '#f2f3f5', borderRadius: 8, padding: '1px 6px' }}>{n.phase}</span>}
                        {n.lane && <span style={{ background: '#fff7e6', color: '#9a6700', borderRadius: 8, padding: '1px 6px' }}>{n.lane}</span>}
                        {n.time && <span style={{ background: '#eff4ff', color: '#3370ff', borderRadius: 8, padding: '1px 6px' }}>{n.time}</span>}
                      </div>
                      <div style={{ marginTop: 5, fontSize: 11, color: n.sop || n.note ? '#454b52' : '#bfbfbf', lineHeight: 1.38, wordBreak: 'break-word', maxHeight: 46, overflow: 'hidden' }}>
                        {clampText(n.sop || n.note || '双击补 SOP / 验收标准…', 88)}
                      </div>
                      <div style={{ marginTop: 4, fontSize: 10, color: '#57606a', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                        产出：{n.output || '未定'}
                      </div>
                      <div style={{ display: 'flex', justifyContent: 'space-between', marginTop: 4, fontSize: 10, color: '#8f959e' }}>
                        <span style={{ color: n.needs ? md!.deep : undefined, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', maxWidth: 150 }}>{n.needs ? '需你：' + n.needs : (n.owner || '未定')}</span>
                        <span style={{ flexShrink: 0 }}>双击详情</span>
                      </div>
                    </>
                  ) : (
                    <>
                      <div style={{ marginTop: 4, fontSize: 11, color: n.note ? '#454b52' : '#bfbfbf', lineHeight: 1.4, wordBreak: 'break-word' }}>
                        {n.note || '双击写任务/说明…'}
                      </div>
                      <div style={{ display: 'flex', justifyContent: 'space-between', marginTop: 4, fontSize: 10, color: '#8f959e' }}>
                        <span>{key.split('/')[0]}</span>
                        <span>{r ? (r.pushed_at || '').slice(0, 10) : ''}</span>
                      </div>
                    </>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>
      )}
      </div>
    </div>
  );
}
