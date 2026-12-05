/* ===== 图库画布：节点拖拽/平移缩放/连线模式/双击写任务/边编辑，快照=赛道 ===== */
import { useCallback, useEffect, useRef, useState } from 'react';
import { AutoComplete, Button, Empty, Input, Modal, Select, Space, App } from 'antd';
import { api } from '../api';
import { useBoard, MARK_SET } from '../store';
import type { GraphData, GraphResp } from '../types';

const NODE_W = 170;
const NODE_H = 78;
const MARK_COLOR: Record<string, string> = { core: '#1a7f37', watching: '#9a6700', parked: '#8b949e', done: '#0969da' };

export default function GraphView() {
  const { message, modal } = App.useApp();
  const { repos, markOf } = useBoard();
  const [graph, setGraph] = useState<GraphData>({ nodes: {}, edges: [] });
  const [snapshots, setSnapshots] = useState<string[]>([]);
  const [current, setCurrent] = useState('');
  const [loaded, setLoaded] = useState(false);
  const [pan, setPan] = useState({ x: 60, y: 50 });
  const [zoom, setZoom] = useState(1);
  const [linkSrc, setLinkSrc] = useState<string | null>(null);
  const [addVal, setAddVal] = useState('');
  const stageRef = useRef<HTMLDivElement>(null);
  const dirty = useRef<ReturnType<typeof setTimeout> | null>(null);

  const pendingG = useRef<GraphData | null>(null);

  const flushSave = useCallback(async () => {
    if (dirty.current) { clearTimeout(dirty.current); dirty.current = null; }
    if (pendingG.current) {
      const g = pendingG.current;
      pendingG.current = null;
      await api.saveGraph(g).catch(e => message.error('图库保存失败：' + (e as Error).message));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const persist = useCallback((g: GraphData) => {
    pendingG.current = g;
    if (dirty.current) clearTimeout(dirty.current);
    dirty.current = setTimeout(() => {
      dirty.current = null;
      const snap = pendingG.current;
      pendingG.current = null;
      if (snap) api.saveGraph(snap).catch(e => message.error('图库保存失败：' + (e as Error).message));
    }, 600);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const update = useCallback((fn: (g: GraphData) => GraphData) => {
    setGraph(g => {
      const next = fn(JSON.parse(JSON.stringify(g)));
      persist(next);
      return next;
    });
  }, [persist]);

  const load = useCallback(async () => {
    try {
      const r = await api.graph();
      setGraph({ nodes: r.nodes || {}, edges: r.edges || [] });
      setSnapshots(r.snapshots || []);
      setCurrent(r.current || '');
      setLoaded(true);
    } catch { setLoaded(true); }
  }, []);

  useEffect(() => { load(); }, [load]);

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
  const nodeDrag = (e: React.PointerEvent, repo: string) => {
    if ((e.target as HTMLElement).closest('.gn-x,.gn-l,a')) return;
    e.preventDefault();
    e.stopPropagation();
    const n = graph.nodes[repo];
    if (!n) return;
    const sx = e.clientX, sy = e.clientY, ox = n.x, oy = n.y;
    let moved = false;
    const move = (ev: PointerEvent) => {
      const dx = (ev.clientX - sx) / zoom, dy = (ev.clientY - sy) / zoom;
      if (Math.abs(dx) + Math.abs(dy) > 4) moved = true;
      if (!moved) return;
      setGraph(g => ({ ...g, nodes: { ...g.nodes, [repo]: { ...g.nodes[repo], x: ox + dx, y: oy + dy } } }));
    };
    const up = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      if (moved) persist(graph);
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

  const removeNode = (repo: string) => {
    update(g => {
      delete g.nodes[repo];
      g.edges = g.edges.filter(e => e.from !== repo && e.to !== repo);
      return g;
    });
  };

  const nodeClick = (repo: string) => {
    if (!linkSrc) return;
    if (linkSrc === repo) { setLinkSrc(null); return; }
    update(g => {
      g.edges.push({ from: linkSrc, to: repo });
      return g;
    });
    setLinkSrc(null);
  };

  const editNote = (repo: string) => {
    const n = graph.nodes[repo];
    let val = n?.note || '';
    modal.confirm({
      title: '任务 / 说明 — ' + repo.split('/')[1],
      content: <Input.TextArea rows={3} defaultValue={val} onChange={e => { val = e.target.value; }} />,
      onOk: () => update(g => { g.nodes[repo].note = val; return g; }),
    });
  };

  const editEdge = (ei: number) => {
    const e = graph.edges[ei];
    if (!e) return;
    let val = e.label || '';
    modal.confirm({
      title: '连线说明',
      content: (
        <div>
          <Input.TextArea rows={2} defaultValue={val} onChange={ev => { val = ev.target.value; }} placeholder="两个项目间的关系…" />
          <Button danger size="small" style={{ marginTop: 8 }} onClick={() => {
            modal.destroyAll();
            update(g => { g.edges.splice(ei, 1); return g; });
          }}>删除这条连线</Button>
        </div>
      ),
      onOk: () => update(g => { g.edges[ei].label = val; return g; }),
    });
  };

  const autoLayout = () => {
    update(g => {
      const names = Object.keys(g.nodes);
      const cols = Math.max(2, Math.ceil(Math.sqrt(names.length)));
      names.forEach((nm, i) => {
        g.nodes[nm].x = 60 + (i % cols) * (NODE_W + 60);
        g.nodes[nm].y = 60 + Math.floor(i / cols) * (NODE_H + 70);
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

  const names = Object.keys(graph.nodes);

  return (
    <div style={{ flex: 1, display: 'flex', flexDirection: 'column', minHeight: 0, background: '#f7f9fc' }}>
      <div style={{ padding: '6px 12px', display: 'flex', gap: 6, alignItems: 'center', borderBottom: '1px solid #e4e7ed', flexWrap: 'wrap', background: '#fff' }}>
        <Select
          size="small"
          style={{ width: 140 }}
          value={current || undefined}
          onChange={switchSnap}
          options={snapshots.map(s => ({ value: s, label: s }))}
          placeholder="快照=赛道"
        />
        <Button size="small" onClick={newSnap}>+ 快照</Button>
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
        <Button size="small" onClick={autoLayout}>自动整理</Button>
        <Button size="small" type="text" onClick={() => useBoard.getState().setView('table')}>返回表格</Button>
        <span style={{ fontSize: 11, color: '#8f959e' }}>
          拖节点摆位 · 空白拖动平移 · 滚轮缩放 · 点节点 ⇄ 再点目标连线 · 双击写任务 · 点连线编辑/删除
        </span>
      </div>
      <div
        ref={stageRef}
        style={{ flex: 1, position: 'relative', overflow: 'hidden', cursor: 'grab' }}
        onPointerDown={panStart}
      >
        {!loaded ? null : names.length === 0 ? (
          <Empty style={{ marginTop: 80 }} description={<>图库还是空的<br />在上面输入仓库名，把项目一个个摆上来</>} />
        ) : (
          <div style={{ position: 'absolute', transform: `translate(${pan.x}px,${pan.y}px) scale(${zoom})`, transformOrigin: '0 0' }}>
            <svg style={{ position: 'absolute', overflow: 'visible', pointerEvents: 'none' }} width="1" height="1">
              <defs>
                <marker id="arr" markerWidth="8" markerHeight="8" refX="7" refY="3" orient="auto">
                  <path d="M0,0 L7,3 L0,6" fill="none" stroke="#8b949e" strokeWidth="1.2" />
                </marker>
              </defs>
              {graph.edges.map((e, i) => {
                const a = graph.nodes[e.from], b = graph.nodes[e.to];
                if (!a || !b) return null;
                const x1 = a.x + NODE_W / 2, y1 = a.y + NODE_H / 2, x2 = b.x + NODE_W / 2, y2 = b.y + NODE_H / 2;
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
            {names.map(repo => {
              const n = graph.nodes[repo];
              const r = repos.find(x => x.full_name === repo);
              const m = r ? markOf(r.full_name) : null;
              const color = (m && MARK_COLOR[m]) || '#d0d7de';
              const nm = repo.split('/')[1] || repo;
              return (
                <div
                  key={repo}
                  className="gnode"
                  onPointerDown={e => nodeDrag(e, repo)}
                  onClick={() => nodeClick(repo)}
                  onDoubleClick={() => editNote(repo)}
                  style={{
                    position: 'absolute', left: n.x, top: n.y, width: NODE_W, minHeight: NODE_H,
                    background: '#fff', border: linkSrc === repo ? '2px solid #3370ff' : '1px solid #d0d7de',
                    borderRadius: 10, padding: '8px 10px', cursor: 'move', userSelect: 'none',
                    boxShadow: '0 1px 4px rgba(0,0,0,.08)', fontSize: 12,
                  }}
                >
                  <span
                    className="gn-x"
                    title="从图库移除（不影响仓库）"
                    onClick={e => { e.stopPropagation(); removeNode(repo); }}
                    style={{ position: 'absolute', top: 4, right: 6, cursor: 'pointer', color: '#8f959e' }}
                  >×</span>
                  <span
                    className="gn-l"
                    title="连线：点我，再点目标节点"
                    onClick={e => { e.stopPropagation(); setLinkSrc(linkSrc === repo ? null : repo); }}
                    style={{ position: 'absolute', top: 4, left: 6, cursor: 'pointer', color: linkSrc === repo ? '#3370ff' : '#8f959e', fontWeight: 700 }}
                  >⇄</span>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 5, marginLeft: 16 }}>
                    <span style={{ width: 7, height: 7, borderRadius: 4, background: color, flexShrink: 0 }} />
                    <a href={'https://github.com/' + repo} target="_blank" rel="noreferrer" onClick={e => e.stopPropagation()} style={{ fontWeight: 600, fontSize: 12 }}>
                      {nm}
                    </a>
                  </div>
                  <div style={{ marginTop: 4, fontSize: 11, color: n.note ? '#454b52' : '#bfbfbf', lineHeight: 1.4, wordBreak: 'break-word' }}>
                    {n.note || '双击写任务/说明…'}
                  </div>
                  <div style={{ display: 'flex', justifyContent: 'space-between', marginTop: 4, fontSize: 10, color: '#8f959e' }}>
                    <span>{repo.split('/')[0]}</span>
                    <span>{r ? (r.pushed_at || '').slice(0, 10) : ''}</span>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
