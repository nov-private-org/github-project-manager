import MarketQuadrant, {MapMode} from './MarketQuadrant';
import { pageSnapshot } from '../pageSnapshot';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Alert, App, Button, Pagination, Descriptions, Drawer, Input, InputNumber, Modal, Radio, Select, Space, Spin, Table, Tabs, Tag, Timeline, Tooltip,
} from 'antd';
import { LockOutlined, PlusOutlined, ReloadOutlined } from '@ant-design/icons';
import QuestEditor, { canEdit } from './QuestEditor';
import GlobalHeader from './GlobalHeader';
import blueSoftware from '../blue/docs/board.json';
import { v2Req, type InspirationItem, type Quest, type QuestDetail, type PriorityEval } from '../v2';
import { dailyQueue, needsDecision, type DailyQueue, allQuests, defaultDirection, hourly, market, matchesMarket, orders, productTitle, rankQuests, type Direction, type Order } from '../questRanking';
import { desireHref } from '../desire';
import './Quests.css';

const STATUS_LABEL: Record<string, { text: string; color: string }> = {
  pending_approval: { text: '待审批', color: 'orange' },
  available: { text: '可领取', color: 'blue' },
  claimed: { text: '进行中', color: 'processing' },
  submitted: { text: '待验收', color: 'purple' },
  completed: { text: '已完成', color: 'green' },
  rejected: { text: '已驳回', color: 'red' },
  paused: { text: '已搁置', color: 'default' },
  cancelled: { text: '已取消', color: 'default' },
};

const TRIAGE_LABEL: Record<string, string> = {
  unprocessed: '未处理', draft_pending: '草稿待审', in_progress: '进行中',
  landed: '已落地', collected: '已收藏', dismissed: '已丢弃',
};

const HANDLING_LABEL: Record<string, string> = {
  unprocessed: '未处理', grouped: '已归模块', collected: '已收藏', dismissed: '已丢弃', in_tasks: '已转任务', landed: '已落地',
};

const MODULE_STATUS_LABEL: Record<string, { text: string; color: string }> = {
  unprocessed: { text: '未处理', color: 'orange' },
  processed: { text: '已处理', color: 'green' },
  archived: { text: '已归档', color: 'default' },
};

export function StatusTag({ status }: { status: string }) {
  const s = STATUS_LABEL[status] || { text: status, color: 'default' };
  return <Tag color={s.color}>{s.text}</Tag>;
}

function ModuleStatusTag({ status }: { status: string }) {
  const s = MODULE_STATUS_LABEL[status] || { text: status, color: 'default' };
  return <Tag color={s.color}>{s.text}</Tag>;
}

const dailyKey = 'gpm.quest-decisions.v1';
function previousDay(): DailyQueue | undefined {
  try {
    const data = JSON.parse(localStorage.getItem(dailyKey) || 'null');
    if (Array.isArray(data?.ids) && data.ids.length <= 3 && data.seen &&
        Object.values(data.seen).every(v => typeof v === 'string')) return data;
  } catch { /* Storage may be disabled. */ }
}

export default function Quests({ embedded = false, desireCount }: { embedded?: boolean; desireCount?: number }) {
  const { message, modal } = App.useApp();
  const [quests, setQuests] = useState<Quest[]>(() => questCache.read()?.quests || []);
  const [approval, setApproval] = useState<'all' | 'pending' | 'approved'>('all');
  const [inspirations, setInspirations] = useState<InspirationItem[]>(() => questCache.read()?.inspirations || []);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [editing, setEditing] = useState<Quest[]>([]);
  const [selected, setSelected] = useState<string[]>([]);
  const [detail, setDetail] = useState<QuestDetail | null>(null);
  const [detailId, setDetailId] = useState('');
  const [detailError, setDetailError] = useState('');
  const request = useRef<AbortController | null>(null);
  const [map,setMap]=useState(true);
  const [showControls,setShowControls]=useState(false);
  const [compact, setCompact] = useState(false);
  const [queue, setQueue] = useState(previousDay);
  const [tab, setTab] = useState('all');
  const [page, setPage] = useState(1);
  const [order, setOrder] = useState<Order>('rank');
  const [direction, setDirection] = useState<Direction>('ascend');
  const [marketFilter, setMarketFilter] = useState(() => new URLSearchParams(location.search).get('market') === 'desire' ? 'desire' : '');
  const [search, setSearch] = useState('');
  const [inspFilter, setInspFilter] = useState<string | undefined>();
  const [inspTasks, setInspTasks] = useState<Quest[] | null>(null);
  const [inspDetail, setInspDetail] = useState<Record<string, unknown> | null>(null);
  const [actionModal, setActionModal] = useState<{ kind: 'approve_reject' | 'review'; ids: string[]; decision: 'approve' | 'reject' } | null>(null);
  const [actionNote, setActionNote] = useState('');
  const [manualOpen, setManualOpen] = useState(false);
  const [manual, setManual] = useState({ title: '', project: '创业雷达', instruction: '', deliverable_type: 'doc', deliverable_desc: '', acceptance: '', priority: 1 });
  const [researchBusy, setResearchBusy] = useState(false);
  const [researchTip, setResearchTip] = useState('');

  const remember = useCallback((key: string, value: string) => {
    if (!embedded || location.hash !== '#quests') return;
    const url = new URL(location.href);
    if (value) url.searchParams.set(key, value);
    else url.searchParams.delete(key);
    history.replaceState(history.state, '', url);
  }, [embedded]);

  const load = useCallback(async (silent = false) => {
    if (!silent) setLoading(true);
    try {
      const [q, ins] = await Promise.all([
        allQuests(v2Req),
        v2Req<{ items: InspirationItem[] }>('/api/v2/inspirations/unprocessed?triage_status=all&limit=100'),
      ]);
      questCache.save({ quests: q, inspirations: ins.items || [] });
      setQuests(q);
      const day = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Shanghai' }).format(new Date());
      const next = dailyQueue(q, day, previousDay());
      try { localStorage.setItem(dailyKey, JSON.stringify(next)); } catch { /* Keep this session's picks. */ }
      setQueue(current => current?.day === day ? current : next);
      setInspirations(ins.items || []);
      setError('');
    } catch (e) {
      setError(e instanceof Error ? e.message : '加载失败');
    } finally { setLoading(false); }
  }, []);

  function closeDetail() {
    remember('quest', '');
    request.current?.abort();
    request.current = null;
    setDetailId('');
  }

  const openDetail = useCallback(async (id: string) => {
    remember('quest', id);
    request.current?.abort();
    const controller = new AbortController();
    request.current = controller;
    setDetailId(id);
    setDetailError('');
    setDetail(null);
    try {
      const d = await v2Req<QuestDetail>(`/api/v2/quests/${encodeURIComponent(id)}`, { signal: controller.signal });
      if (!controller.signal.aborted) setDetail(d);
    } catch (e) {
      if (!controller.signal.aborted) setDetailError(e instanceof Error ? e.message : '任务详情加载失败');
    }
  }, [remember]);

  useEffect(() => () => request.current?.abort(), []);

  useEffect(() => {
    document.title = embedded ? '创业雷达 · GitHub Project Manager' : '任务看板 · GitHub Project Manager';
    const qid = new URLSearchParams(location.search).get('quest');
    if (qid) void openDetail(qid);
    void load(!!questCache.read());
    const timer = window.setInterval(() => {
      if (document.visibilityState === 'visible') void load(true);
    }, 60000);
    const onVis = () => { if (document.visibilityState === 'visible') void load(true); };
    document.addEventListener('visibilitychange', onVis);
    return () => { window.clearInterval(timer); document.removeEventListener('visibilitychange', onVis); };
  }, [load, embedded, openDetail]);

  const runApprove = async (ids: string[], decision: 'approve' | 'reject', reason = '') => {
    setBusy(true);
    try {
      await v2Req('/api/v2/quests/approve', { method: 'POST', body: { ids, decision, reason } });
      message.success(decision === 'approve' ? `已批准 ${ids.length} 条任务入池` : `已驳回 ${ids.length} 条任务`);
      setSelected([]);
      if (compact && ids.includes(detailId)) closeDetail();
      setActionModal(null);
      await load(true);
    } catch (e) { message.error(e instanceof Error ? e.message : '审批操作失败'); }
    finally { setBusy(false); }
  };

  const runReview = async (ids: string[], decision: 'approve' | 'reject', note = '') => {
    const active = request.current;
    setBusy(true);
    try {
      await v2Req('/api/v2/quests/review', { method: 'POST', body: { ids, decision, note } });
      message.success(decision === 'approve' ? '验收通过，任务已完成并触发联动' : '已退回重做，任务回到可领取池');
      setActionModal(null);
      if (active && active === request.current && ids.includes(detailId)) void openDetail(detailId);
      await load(true);
    } catch (e) { message.error(e instanceof Error ? e.message : '验收失败'); }
    finally { setBusy(false); }
  };

  const runManage = async (id: string, decision: 'pause' | 'cancel' | 'resume') => {
    const active = request.current;
    try {
      await v2Req('/api/v2/quests/manage', { method: 'POST', body: { ids: [id], decision } });
      message.success('状态已更新');
      await load(true);
      if (active && active === request.current && detailId === id) void openDetail(id);
    } catch (e) { message.error(e instanceof Error ? e.message : '操作失败'); }
  };

  const submitManual = async () => {
    setBusy(true);
    try {
      await v2Req('/api/v2/quests/create', { method: 'POST', body: manual });
      setManualOpen(false);
      setApproval('approved'); setPage(1); setSelected([]); setSearch(''); setMarketFilter(''); setTab('all');
      message.success('主线任务已入池');
      await load(true);
    } catch (e) { message.error(e instanceof Error ? e.message : '创建失败'); }
    finally { setBusy(false); }
  };

  const runPriorityResearch = async () => {
    if (researchBusy) return;
    setResearchBusy(true); setResearchTip('正在按天花板 / 耗时 / 平台竞争密度调研排序…');
    try {
      await v2Req('/api/v2/quests/priority', { method: 'POST', body: { ids: pending.map(q => q.id) } });
      const timer = window.setInterval(async () => {
        try {
          const s = await v2Req<{ running: boolean; done: number; total: number; error?: string }>('/api/v2/quests/priority');
          if (!s.running) {
            window.clearInterval(timer);
            setResearchBusy(false);
            setResearchTip(s.error ? `调研中断：${s.error}` : `已完成 ${s.done}/${s.total} 条，已更新优先分`);
            await load(true);
          } else setResearchTip(`调研中 ${s.done}/${s.total}…`);
        } catch { window.clearInterval(timer); setResearchBusy(false); setResearchTip('调研状态读取失败'); }
      }, 2500);
    } catch (e) { setResearchBusy(false); setResearchTip(e instanceof Error ? e.message : '调研启动失败'); }
  };

  const showInspTasks = async (inspId: string) => {
    setInspFilter(inspId);
    try {
      const d = await v2Req<{ quests: Quest[] }>(`/api/v2/quests?inspiration_id=${encodeURIComponent(inspId)}&limit=200`);
      setInspTasks(d.quests || []);
    } catch (e) { message.error(e instanceof Error ? e.message : '关联任务加载失败'); }
  };

  const showInspDetail = async (id: string) => {
    try {
      const d = await v2Req<Record<string, unknown>>(`/api/v2/inspirations/${encodeURIComponent(id)}`);
      setInspDetail(d);
    } catch (e) { message.error(e instanceof Error ? e.message : '灵感详情加载失败'); }
  };

  const today = (queue?.ids || []).flatMap(id => quests.filter(q => q.id === id && needsDecision(q)));
  const pending = useMemo(() => quests.filter(q => q.status === 'pending_approval'), [quests]);
  const approved = useMemo(() => quests.filter(q => q.status !== 'pending_approval'), [quests]);
  const scopeQuests = approval === 'all' ? quests : approval === 'pending' ? pending : approved;
  const canApprove = selected.length > 0 && selected.every(id => pending.some(q => q.id === id));
  const related = inspTasks?.filter(q => approval === 'all' || (approval === 'pending') === (q.status === 'pending_approval'));
  const mainList = useMemo(() => scopeQuests.filter(q => q.quest_type === 'main'), [scopeQuests]);
  const sideList = useMemo(() => scopeQuests.filter(q => q.quest_type === 'side'), [scopeQuests]);

  const source = tab === 'main' ? mainList : tab === 'side' ? sideList : scopeQuests;
  const baseline = useMemo(() => rankQuests(source, 'rank'), [source]);
  const positions = useMemo(() => new Map(baseline.map((q, i) => [q.id, i + 1])), [baseline]);
  const ranked = useMemo(() => {
    const term = search.trim().toLowerCase();
    const matches = baseline.filter(q => matchesMarket(q, marketFilter) &&
      [q.title, productTitle(q), q.project, q.arc_title, market(q), q.economics?.evidence?.fact].some(s => s?.toLowerCase().includes(term)));
    return rankQuests(matches, order, direction);
  }, [baseline, search, marketFilter, order, direction]);
  function sortBy(key: Order, next = defaultDirection(key)) {
    setOrder(key);
    setDirection(next);
    setPage(1);
  }
  const current = Math.min(page, Math.ceil(ranked.length / 10) || 1);
  const start = (current - 1) * 10;

  const priorityCell = (q: Quest) => {
    const e: PriorityEval = q.priority_eval || {};
    if (!e.score) return <Tag color="default">待调研</Tag>;
    const tip = [e.rationale, ...(e.evidence || []).slice(0, 2)].filter(Boolean).join('\n');
    return (
      <Tooltip title={tip || '按收入天花板 / 耗时 / 竞争适合度计算'}>
        <span style={{ fontSize: 12 }}>
          <b style={{ color: e.score >= 70 ? '#cf1322' : e.score >= 50 ? '#d46b08' : '#4e5969' }}>P{e.score}</b>
          <span style={{ color: '#4e5969' }}> · {e.ceiling_monthly ? '月流水假设 ¥' + e.ceiling_monthly : '月流水未估算'} · {e.effort_days || '?'}天 · {e.competition || '待验证'}</span>
        </span>
      </Tooltip>
    );
  };

  const editButton = (q: Quest) => canEdit(q) && (
    <Button size="small" type="link" onClick={() => setEditing([q])}>编辑任务</Button>
  );

  const questCols = [
    { key: 'title', title: '任务', ellipsis: true, render: (_: unknown, r: Quest) => (
      <div className="qb-title">
        <Tag color={r.quest_type === 'main' ? 'blue' : undefined}>{r.quest_type === 'main' ? '主线' : '支线'}</Tag>
        <small className="qb-prefix">{r.codex_prefix}</small>
        {!!r.desire_count && !!market(r) && <Tag color="blue">动机 {r.desire_count}</Tag>}
        {r.risk_flags.length > 0 && <Tooltip title={r.risk_flags.join('、')}><Tag color="red">风险</Tag></Tooltip>}
        <Tooltip title={[r.title, r.project, r.arc_title, r.deliverable_desc].filter(Boolean).join(' · ')}>
          <button onClick={() => void openDetail(r.id)}>{productTitle(r)}</button>
        </Tooltip>
      </div>
    ) },
    { key: 'value', title: <Tooltip title="首年模拟现金结余 ÷ 全程工时，未扣本人薪酬和税费。">元/小时</Tooltip>, width: 104,
      render: (_: unknown, r: Quest) => {
        const value = hourly(r);
        return value == null ? '—' : <b className={value > 0 ? 'qb-positive' : 'qb-loss'}>{value.toFixed(2)}</b>;
      } },
    { key: 'net', title: '首年结余', width: 96, render: (_: unknown, r: Quest) => r.economics ? '¥' + Math.round(r.economics.net).toLocaleString('zh-CN') : '—' },
    { key: 'hours', title: '年工时', width: 80, render: (_: unknown, r: Quest) => r.economics ? Math.round(r.economics.hours) + 'h' : '—' },
    { key: 'market', title: '市场证据', width: 208, render: (_: unknown, r: Quest) => {
      const e = r.economics?.evidence;
      if (!market(r) && r.desire_count) return <button className="qb-evidence" onClick={() => void openDetail(r.id)}>
        <Tag color="blue">欲望雷达</Tag> {r.desire_count} 条证据</button>;
      if (!e) return market(r) || '未测算';
      return <Tooltip title={[e.fact, e.growth, e.entry].join(' ')}>
        <button className="qb-evidence" onClick={() => void openDetail(r.id)}>
          <Tag color={e.kind === '成交' ? 'blue' : e.kind === '众筹' ? 'purple' : undefined}>{e.kind}</Tag>{e.headline}
        </button>
      </Tooltip>;
    } },
    { key: 'score', title: '原优先分', width: 96, render: (_: unknown, r: Quest) => <Tooltip title={r.priority_eval?.rationale || '原优先分，与性价比分开计算'}>{r.priority_eval?.score || '—'}</Tooltip> },
    { key: 'status', title: '状态', width: 96, render: (_: unknown, r: Quest) => (
      <Space size={0}><StatusTag status={r.status} />{r.unmet_prereq_count > 0 && r.status === 'available' && <Tooltip title={r.locked_reason}><LockOutlined /></Tooltip>}</Space>
    ) },
    {
      title: '操作', width: 211, render: (_: unknown, r: Quest) => (
        <Space size={0}>
          <Button size="small" type="link" onClick={() => void openDetail(r.id)}>详情</Button>
          {editButton(r)}
          {r.status === 'pending_approval' ? (
            <>
              <Button size="small" type="link" onClick={() => void runApprove([r.id], 'approve')}>批准</Button>
              <Button size="small" type="link" danger onClick={() => { setActionNote(''); setActionModal({ kind: 'approve_reject', ids: [r.id], decision: 'reject' }); }}>驳回</Button>
            </>
          ) : (
            <>
              {r.status === 'submitted' && <Button size="small" type="primary" onClick={() => { setActionNote(''); setActionModal({ kind: 'review', ids: [r.id], decision: 'approve' }); }}>去验收</Button>}
              {r.status === 'available' && <Button size="small" type="link" onClick={() => void runManage(r.id, 'pause')}>搁置</Button>}
              {r.status === 'paused' && <Button size="small" type="link" onClick={() => void runManage(r.id, 'resume')}>恢复</Button>}
              {!['completed', 'rejected', 'cancelled'].includes(r.status) && (
                <Button size="small" type="link" danger onClick={() => modal.confirm({ title: '确认取消该任务？', content: r.title, okText: '取消任务', cancelText: '保留', onOk: () => runManage(r.id, 'cancel') })}>取消</Button>
              )}
            </>
          )}
        </Space>
      ),
    },
  ];

  const inspCols = [
    { title: '灵感标题', dataIndex: 'title', render: (v: string, r: InspirationItem) => <a onClick={() => void showInspDetail(r.id)}>{v}</a> },
    { title: '分拣状态', dataIndex: 'triage_status', width: 100, render: (s: string) => <Tag>{TRIAGE_LABEL[s] || s}</Tag> },
    { title: '处理状态', dataIndex: 'handling_state', width: 100, render: (s: string) => <Tag>{HANDLING_LABEL[s] || s}</Tag> },
    { title: '所属模块', width: 170, render: (_: unknown, r: InspirationItem) => r.module_id
      ? <a href={'/radar?module=' + encodeURIComponent(r.module_id)}>{r.module_title || r.module_id.slice(0, 8)}</a>
      : <span style={{ color: '#8c8c8c' }}>游离</span> },
    { title: '关联任务', dataIndex: 'quest_count', width: 90, render: (n: number, r: InspirationItem) => <a onClick={() => void showInspTasks(r.id)}>{n} 个任务</a> },
    { title: '来源时间', dataIndex: 'source_created_at', width: 180, render: (v: string) => new Date(v).toLocaleString('zh-CN', { hour12: false }) },
  ];

  const ranking = (
    <div className="qb-ranking">
      <div className="qb-scroll" key={[tab, approval, current, order].join('-')}>
        <Table<Quest> rowKey="id" size="small" tableLayout="fixed" pagination={false}
          dataSource={ranked.slice(start, start + 10)} loading={loading}
          showSorterTooltip={false}
          onChange={(_, __, sort) => {
            const item = Array.isArray(sort) ? sort[0] : sort;
            const key = orders.find(k => k === item?.columnKey);
            if (key && item.order) sortBy(key, item.order);
          }}
          columns={[
            { key: 'rank', title: '排名', width: 66, render: (_: unknown, r: Quest) => {
              const n = positions.get(r.id);
              if (!n || hourly(r) == null) return '—';
              return <span className={n <= 3 ? 'qb-top' : undefined}>{n}</span>;
            } }, ...questCols,
          ].map(column => {
            const key = orders.find(k => k === column.key);
            if (!key) return column;
            const first = defaultDirection(key);
            return { ...column, sorter: true, sortOrder: order === key ? direction : null,
              sortDirections: [first, first === 'ascend' ? 'descend' : 'ascend', first] };
          })}
          rowSelection={{ selectedRowKeys: selected, preserveSelectedRowKeys: true,
            getCheckboxProps: q => ({ disabled: !canEdit(q), 'aria-label': '选择' + q.title }),
            onChange: keys => setSelected(keys.map(String)) }} />
      </div>
      <div className="qb-footer">
        <span>首年模拟 · {ranked.filter(q => q.economics).length} 项已测算 / 共 {ranked.length} 项</span>
        <Pagination size="small" showLessItems current={current} total={ranked.length} pageSize={10}
          showSizeChanger={false} onChange={setPage} />
      </div>
    </div>
  );

  const task = detail?.quest ?? (detailId ? [...quests, ...(inspTasks || [])].find(q => q.id === detailId) : undefined);
  const product = task && blueSoftware.find(app => app.link === '/radar?quest=' + task.id + '#quests');
  const projection = task?.economics;
  const proof = projection?.evidence;
  const parent = quests.find(q => q.id === task?.screening?.parent);
  const detailInsp = (inspDetail?.inspiration || null) as Record<string, unknown> | null;
  const detailQuests = (inspDetail?.quests || []) as Quest[];

  return (
    <>
      {!embedded && <GlobalHeader current="radar" />}
      <main className="qb">
        {error && <Alert type="error" showIcon message={error} action={<Button size="small" onClick={() => void load()}>重试</Button>} style={{ marginBottom: 12 }} />}
        {compact ? (
          <section className="qb-board qb-today">
            <header>
              <strong>今日待办</strong>
              <Button type="link" onClick={() => setCompact(false)}>全部任务 →</Button>
            </header>
            {today.map(q => (
              <button key={q.id} className="qb-decision" onClick={() => void openDetail(q.id)}>
                <StatusTag status={q.status} />
                <span>{productTitle(q)}</span>
                {q.risk_flags.length > 0 && <Tag color="red">风险</Tag>}
                <b>查看 ›</b>
              </button>
            ))}
            {!today.length && !error && <p role="status">{loading || !queue ? '正在读取…' : '今天没有待办了'}</p>}
          </section>
        ) : (
        <section className="qb-board">
          <div className="mq-boardmodes"><MapMode map={map} onChange={setMap}/>{map&&<button type="button" aria-expanded={showControls} onClick={()=>setShowControls(!showControls)}>审批筛选与操作</button>}</div><div className="qb-approval-bar" style={map&&!showControls?{display:"none"}:undefined}>
            <Button onClick={() => { setSelected([]); setCompact(true); }}>返回今日</Button>
            <Radio.Group
              value={approval}
              onChange={e => { setApproval(e.target.value as typeof approval); setSelected([]); setPage(1); }}
              optionType="button"
              buttonStyle="solid"
              aria-label="按审批状态筛选任务"
              options={[
                { label: '全部状态', value: 'all' },
                { label: `待审批 (${pending.length})`, value: 'pending' },
                { label: `已审批 (${approved.length})`, value: 'approved' },
              ]}
            />
            <Space wrap>
              <Button disabled={!selected.length} onClick={() => setEditing(quests.filter(q => selected.includes(q.id) && canEdit(q)))}>
                逐条确认{selected.length ? ' (' + selected.length + ')' : ''}
              </Button>
              {approval !== 'approved' && (
                <>
                  <Button type="primary" disabled={!canApprove} loading={busy} onClick={() => void runApprove(selected, 'approve')}>批准入池{selected.length ? ` (${selected.length})` : ''}</Button>
                  <Button danger disabled={!canApprove} onClick={() => { setActionNote(''); setActionModal({ kind: 'approve_reject', ids: selected, decision: 'reject' }); }}>批量驳回</Button>
                  <Button loading={researchBusy} onClick={() => void runPriorityResearch()}>更新优先分</Button>
                </>
              )}
              <Button href={desireHref()}>欲望雷达{desireCount != null && <span className="qb-desire-count">· {desireCount}</span>}</Button>
              <Button icon={<PlusOutlined />} type="dashed" onClick={() => setManualOpen(true)}>新建主线</Button>
              <Button icon={<ReloadOutlined />} onClick={() => void load()} loading={loading} aria-label="刷新" />
            </Space>
          </div>
          {researchTip && <div className="qb-research-tip">{researchTip}</div>}
          <Tabs destroyOnHidden className={tab === 'inspirations' ? '' : 'qb-tabs'} activeKey={tab}
            onChange={key => { setTab(key); setPage(1); setSelected([]); setSearch(''); }}
            tabBarExtraContent={tab !== 'inspirations' && <Space wrap size={8}>
              <Input.Search allowClear placeholder="搜索任务或项目" aria-label="搜索任务或项目" size="small"
                value={search} onChange={e => { setSearch(e.target.value); setPage(1); setSelected([]); }} />
              <Select size="small" aria-label="市场证据筛选" style={{ width: 116 }} value={marketFilter}
                onChange={value => { setMarketFilter(value); remember('market', value === 'desire' ? value : ''); setPage(1); setSelected([]); }}
                options={[['', '全部证据'], ['desire', '欲望雷达'], ['products', '仅已测算'], ['成交', '成交案例'], ['众筹', '众筹认购'],
                  ['相邻', '相邻市场'], ['报价', '报价与上架'], ['替代', '免费替代']].map(([value, label]) =>
                    ({ value, label: label + ' ' + baseline.filter(q => matchesMarket(q, value)).length }))} />
              <Button size="small" onClick={() => sortBy('rank')}>恢复排名</Button>
            </Space>} items={[
            { key: 'all', label: `全部 (${scopeQuests.length})` },
            { key: 'main', label: `主线 (${mainList.length})` },
            { key: 'side', label: `支线 (${sideList.length})` },
            {
              key: 'inspirations', label: '按灵感查看',
              children: (
                <div>
                  <div className="qb-insp-filter">
                    <span>按灵感筛选任务：</span>
                    <Select
                      allowClear showSearch style={{ width: 460 }} placeholder="选择灵感查看其关联任务"
                      value={inspFilter}
                      onChange={v => v ? void showInspTasks(v) : (setInspFilter(undefined), setInspTasks(null))}
                      options={inspirations.map(i => ({ value: i.id, label: `${i.title.slice(0, 36)} (${TRIAGE_LABEL[i.triage_status] || i.triage_status} · ${i.quest_count} 任务)` }))}
                      filterOption={(input, option) => String(option?.label || '').toLowerCase().includes(input.toLowerCase())}
                    />
                    {inspFilter && <Button type="link" onClick={() => void showInspDetail(inspFilter)}>查看灵感原文</Button>}
                  </div>
                  <Table rowKey="id" size="small" dataSource={inspirations} columns={inspCols} scroll={{ x: 'max-content' }} pagination={{ pageSize: 10 }} />
                  {related && <div style={{ marginTop: 20 }}><h3>关联任务（{related.length}）</h3><Table rowKey="id" size="small" dataSource={related} columns={questCols} scroll={{ x: 1120 }} pagination={false} /></div>}
                </div>
              ),
            },
          ]} />
          {tab !== 'inspirations' && (map ? <MarketQuadrant title="任务看板" kind="quest" rows={ranked} allRows={quests} loading={loading} onOpen={id=>void openDetail(id)}/> : ranking)}
        </section>
        )}
      </main>

      {editing.length > 0 && <QuestEditor key={editing[0].id} quest={editing[0]} remaining={editing.length}
        onClose={() => setEditing([])} onNext={saved => {
          const id = editing[0].id;
          setEditing(items => items.slice(1));
          setSelected(ids => ids.filter(x => x !== id));
          if (saved) {
            void load(true);
            if (detailId === id && request.current) void openDetail(id);
          }
        }} />}
      <Drawer
        title={task?.title || '任务详情'}
        open={!!detailId}
        onClose={closeDetail}
        width={700}
        extra={detail && <Space>{editButton(detail.quest)}<StatusTag status={detail.quest.status} /></Space>}
      >
        {task && (
          <div className="qb-drawer">
            {compact && detail && detail.quest.status === 'pending_approval' && (
              <Space>
                <Button type="primary" loading={busy} onClick={() => { setActionNote(''); setActionModal({ kind: 'approve_reject', ids: [detail.quest.id], decision: 'approve' }); }}>批准入池</Button>
                <Button danger onClick={() => { setActionNote(''); setActionModal({ kind: 'approve_reject', ids: [detail.quest.id], decision: 'reject' }); }}>驳回</Button>
              </Space>
            )}
            {product && <Space wrap>
              <Button type="primary" href={'/blue#/app/'+product.slug}>试用软件</Button>
              <Button target="_blank" href={'/radar?run='+product.slug+'#runs'}>查看执行记录 ↗</Button>
            </Space>}
            <div className="qb-desire">
              <a href={desireHref({ task: task.id })}>从欲望雷达关联证据</a>
              {detail?.desire?.map(e => <section className="qb-mod-summary" key={e.id}>
                <strong>{e.product} · {e.behavior} · {e.kind}</strong>
                <div>{e.observation}</div>
                <div>替代选择　{e.alternative}</div>
                <Space wrap>
                  <a href={desireHref({ item: e.id })}>查看证据和对照</a>
                  <a href={e.sources[0][0]} target="_blank" rel="noreferrer">原文 ↗</a>
                </Space>
              </section>)}
            </div>
            {proof && <section className="qb-mod-summary">
              <strong>{proof.kind} · {proof.headline}</strong>　{proof.date}
              <div>{proof.fact}</div>
              <div><b>增长判断　</b>{proof.growth}</div>
              <div><b>进入建议　</b>{proof.entry}</div>
              <Space wrap>{proof.sources.map((url, i) =>
                <a href={url} key={url} target="_blank" rel="noreferrer">{i + 1}. {new URL(url).hostname.replace(/^www[.]/, '')}</a>)}</Space>
            </section>}
            {task.codex_thread && <a href={'codex://threads/' + encodeURIComponent(task.codex_thread)}>打开本机 Codex 会话 · {task.codex_prefix} {task.title}</a>}
            {task.risk_flags.length > 0 && (
              <Alert type="warning" showIcon message="风险特征扫描命中" description={<Space wrap>{task.risk_flags.map(f => <Tag color="red" key={f}>{f}</Tag>)}</Space>} />
            )}
            {task.screening && <p>{task.screening.label} · 不单独计收入
              {parent && <Button type="link" onClick={() => void openDetail(parent.id)}>{productTitle(parent)}</Button>}</p>}
            {projection?.inputs && <div className="qb-mod-summary">
              <strong>{projection.product} · 首年现金模拟（未扣人工和税费）</strong>
              <p>保守 ¥{projection.low}　正常 ¥{projection.net}　乐观 ¥{projection.high}</p>
              <div>单价 ¥{projection.inputs[0]} / {projection.inputs[4] ? '月' : '次'}，启动 ¥{projection.inputs[1]}，每月固定 ¥{projection.inputs[2]}，
                贡献率 {projection.inputs[3]}%，月流失 {projection.inputs[4] ? projection.inputs[4] + '%' : '不适用'}。
                每月 {projection.inputs[5]} 小时，另计每单位 {projection.inputs[6]} 小时。
                第 {projection.inputs[7]} 月起每月新增 {projection.inputs[8]} 单。</div>
              {!proof && <a href={projection.source} target="_blank" rel="noreferrer">同类参考</a>}
            </div>}
            <Descriptions column={2} size="small" bordered items={[
              { key: 'prefix', label: '任务前缀', children: task.codex_prefix }, { key: 'lock', label: '限制', children: task.locked_reason || '无' },
              { key: 'priority', label: '优先级', span: 2, children: priorityCell(task) },
              ...(task.economics ? [{ key: 'market', label: '首年模拟', span: 2, children:
                <div>{(!proof || task.economics.verdict === '偏好排除') && task.economics.verdict + ' · '}结余 ¥{task.economics.net} · {task.economics.hours} 小时 · 备款 ¥{task.economics.reserve}{!proof && <div>{task.economics.reason}</div>}</div> }] : []),
              { key: 'type', label: '类型', children: task.quest_type === 'main' ? '主线' : '支线' },
              { key: 'project', label: '项目', children: task.project },
              { key: 'arc', label: '所属篇章', children: task.arc_title || '未分篇章' },
              { key: 'human', label: '人工验收', children: task.require_human_review ? '需要' : '不需要（提交即完成）' },
              { key: 'claim', label: '领取 Agent', children: task.claimed_by || '尚未领取' },
              { key: 'lease', label: '租约到期', children: task.lease_expires_at ? new Date(task.lease_expires_at).toLocaleString('zh-CN') : '—' },
            ]} />
            <h4>执行指令 instruction</h4>
            <pre className="qb-pre">{task.instruction}</pre>
            <h4>验收标准 acceptance</h4>
            <pre className="qb-pre">{task.acceptance}</pre>
            <h4>交付物要求</h4>
            <p><Tag>{task.deliverable_type}</Tag>{task.deliverable_desc}</p>

            {task.result_summary && (
              <>
                <h4>提交结果</h4>
                <pre className="qb-pre">{task.result_summary}</pre>
                <Space direction="vertical" size={4}>
                  {[...task.pr_urls, ...task.result_urls].map(u => <a key={u} href={u} target="_blank" rel="noreferrer">{u} ↗</a>)}
                </Space>
              </>
            )}

          </div>
        )}
        {detailError ? <Alert type="warning" message={detailError} action={<Button onClick={() => void openDetail(detailId)}>重试</Button>} />
          : !detail && detailId ? <Space role="status"><Spin size="small" />正在加载关联信息…</Space> : null}
        {detail && (
          <div className="qb-drawer">
            {detail.quest.status === 'submitted' && (
              <Space style={{ marginTop: 16 }}>
                <Button type="primary" loading={busy} onClick={() => void runReview([detail.quest.id], 'approve')}>验收通过</Button>
                <Button danger onClick={() => { setActionNote(''); setActionModal({ kind: 'review', ids: [detail.quest.id], decision: 'reject' }); }}>退回重做</Button>
              </Space>
            )}
            {!['completed', 'cancelled', 'rejected'].includes(detail.quest.status) && (
              <Space style={{ marginTop: 16 }}>
                {detail.quest.status === 'available' && <Button onClick={() => void runManage(detail.quest.id, 'pause')}>搁置</Button>}
                {detail.quest.status === 'paused' && <Button onClick={() => void runManage(detail.quest.id, 'resume')}>恢复</Button>}
                <Button danger onClick={() => void runManage(detail.quest.id, 'cancel')}>取消任务</Button>
              </Space>
            )}

            {detail.module && (
              <>
                <h4 style={{ marginTop: 24 }}>关联灵感模块</h4>
                <div className="qb-mod-bg">
                  <div><b>{detail.module.title}</b> <ModuleStatusTag status={detail.module.status} /> <a href={'/radar?module=' + encodeURIComponent(detail.module.id)} style={{ marginLeft: 4 }}>打开模块</a></div>
                  <p style={{ margin: '4px 0', color: '#4e5969', fontSize: 12 }}>{detail.module.summary}</p>
                  {!!detail.module_members?.length && (
                    <div className="qb-mod-members">
                      {detail.module_members.map(mm => <div key={mm.id} className="qb-mod-member-mini"><Tag>{mm.kind}</Tag><span>{mm.title.slice(0, 44)}</span></div>)}
                    </div>
                  )}
                  {detail.untrusted_notice && <Alert type="info" showIcon message={detail.untrusted_notice} style={{ marginTop: 8 }} />}
                </div>
              </>
            )}

            <h4 style={{ marginTop: 24 }}>前置任务 ({detail.prereqs.length})</h4>
            {!detail.prereqs.length ? <p style={{ color: '#8c8c8c' }}>无前置依赖</p> : detail.prereqs.map(p => (
              <div key={p.id} className="qb-dep-row"><a onClick={() => void openDetail(p.id)}>{p.title}</a><StatusTag status={p.status} /></div>
            ))}

            <h4 style={{ marginTop: 24 }}>关联灵感 ({detail.inspirations.length})</h4>
            {detail.inspirations.map(i => <div key={i.id} className="qb-dep-row"><span>{i.title}</span><Tag>{TRIAGE_LABEL[i.triage_status] || i.triage_status}</Tag></div>)}

            <h4 style={{ marginTop: 24 }}>进度与事件日志 ({detail.events.length})</h4>
            <Timeline items={detail.events.map(e => ({
              children: <div><b>{e.event_type}</b> · <span style={{ color: '#4e5969' }}>{e.actor}</span>
                <div style={{ fontSize: 12, color: '#8c8c8c' }}>{new Date(e.created_at).toLocaleString('zh-CN', { hour12: false })}</div>
                {e.payload && typeof e.payload.note === 'string' && e.payload.note && <div style={{ fontSize: 12 }}>{e.payload.note}</div>}
              </div>,
            }))} />
          </div>
        )}
      </Drawer>

      <Modal
        title={actionModal?.kind === 'review'
          ? (actionModal.decision === 'approve' ? '确认验收通过？' : '退回重做')
          : (actionModal?.decision === 'approve' ? '确认批准入池？' : compact ? '驳回任务？' : '批量驳回草稿')}
        open={!!actionModal}
        onCancel={() => setActionModal(null)}
        confirmLoading={busy}
        okText={actionModal?.decision === 'approve' ? '确认通过' : '确认驳回'}
        cancelText="取消"
        onOk={() => {
          if (!actionModal) return;
          if (actionModal.kind === 'review') void runReview(actionModal.ids, actionModal.decision, actionNote);
          else void runApprove(actionModal.ids, actionModal.decision, actionNote);
        }}
      >
        <p>共 {actionModal?.ids.length || 0} 条任务。</p>
        <Input.TextArea rows={3} value={actionNote} onChange={e => setActionNote(e.target.value)} placeholder="备注 / 驳回原因（可选）" />
      </Modal>

      <Modal
        title={detailInsp ? String(detailInsp.title || '灵感详情') : '灵感详情'}
        open={!!inspDetail}
        onCancel={() => setInspDetail(null)}
        footer={null}
        width={720}
      >
        {inspDetail && (
          <Spin spinning={false}>
            <Alert type="info" showIcon message={String(inspDetail.notice || '')} style={{ marginBottom: 12 }} />
            <p><b>分拣状态：</b><Tag>{TRIAGE_LABEL[String(detailInsp?.triage_status)] || String(detailInsp?.triage_status)}</Tag></p>
            <pre className="qb-pre">{String(detailInsp?.detail || detailInsp?.summary || '')}</pre>
            {!!(detailInsp?.urls as string[] | undefined)?.length && (
              <div>{(detailInsp?.urls as string[]).map(u => <div key={u}><a href={u} target="_blank" rel="noreferrer">{u} ↗</a></div>)}</div>
            )}
            {!!(detailInsp?.attachment_urls as string[] | undefined)?.length && (
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginTop: 12 }}>
                {(detailInsp?.attachment_urls as string[]).map(u => <img key={u} src={u} alt="灵感附件" style={{ width: 160, height: 160, objectFit: 'cover', borderRadius: 6, border: '1px solid #e5e7ec' }} />)}
              </div>
            )}
            <h4 style={{ marginTop: 16 }}>Outcomes（交付汇总 {((inspDetail.outcomes || []) as unknown[]).length}）</h4>
            <pre className="qb-pre">{JSON.stringify(inspDetail.outcomes || [], null, 2)}</pre>
            <h4>关联任务 ({detailQuests.length})</h4>
            <Table rowKey="id" size="small" dataSource={detailQuests} columns={questCols} scroll={{ x: 1120 }} pagination={false} />
          </Spin>
        )}
      </Modal>

      <Modal
        title="新建主线任务" open={manualOpen} onCancel={() => setManualOpen(false)}
        onOk={() => void submitManual()} confirmLoading={busy} okText="创建并入池" cancelText="取消" width={640}
      >
        <div className="qb-form">
          <Button size="small" type="link" style={{ alignSelf: 'flex-start', padding: 0 }} onClick={() => setManual({
            title: '健身 APP：周末一天用 Swift 做出可跑原型并试上架 App Store',
            project: 'pure-sport',
            instruction: '周末花一天写 Swift 原型：训练记录 + 动作库 + 本地持久化，跑通真机；按 Apple 开发者流程检查能否直接上架，列出阻塞项与替代路径。',
            deliverable_type: 'pr',
            deliverable_desc: '一个能在 iPhone 上跑起来的 Swift 原型 + 上架阻塞清单',
            acceptance: '周日晚前真机可运行并截图；给出 App Store 上架所需账号/协议/隐私清单/审核周期的具体阻塞项；不允许只停留在计划。',
            priority: 1,
          })}>填入「健身 APP 周末 Swift」</Button>
          <label>标题<Input value={manual.title} onChange={e => setManual({ ...manual, title: e.target.value })} placeholder="要做什么" /></label>
          <label>项目<Input value={manual.project} onChange={e => setManual({ ...manual, project: e.target.value })} placeholder="pure-sport / 创业雷达" /></label>
          <label>执行指令<Input.TextArea rows={3} value={manual.instruction} onChange={e => setManual({ ...manual, instruction: e.target.value })} /></label>
          <label>交付物类型<Input value={manual.deliverable_type} onChange={e => setManual({ ...manual, deliverable_type: e.target.value })} placeholder="report / doc / pr / script" /></label>
          <label>交付物描述<Input value={manual.deliverable_desc} onChange={e => setManual({ ...manual, deliverable_desc: e.target.value })} /></label>
          <label>验收标准<Input.TextArea rows={3} value={manual.acceptance} onChange={e => setManual({ ...manual, acceptance: e.target.value })} /></label>
          <label>优先级（1 最高） <InputNumber min={1} max={5} value={manual.priority} onChange={v => setManual({ ...manual, priority: Number(v) || 1 })} /></label>
        </div>
      </Modal>
    </>
  );
}

const questCache = pageSnapshot<{ quests: Quest[]; inspirations: InspirationItem[] }>();
