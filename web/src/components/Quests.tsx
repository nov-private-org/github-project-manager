import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Alert, App, Button, Card, Checkbox, Descriptions, Drawer, Empty, Image, Modal, Progress, Select, Space, Spin, Table, Tabs, Tag, Timeline, Input,
} from 'antd';
import { CopyOutlined, LockOutlined, ReloadOutlined, SyncOutlined } from '@ant-design/icons';
import { buildModulePrompt } from './agentPrompt';
import GlobalHeader from './GlobalHeader';
import { v2Req, type InspirationItem, type ModuleDetail, type ModuleItem, type Quest, type QuestDetail, type Stats } from '../v2';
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

function StatusTag({ status }: { status: string }) {
  const s = STATUS_LABEL[status] || { text: status, color: 'default' };
  return <Tag color={s.color}>{s.text}</Tag>;
}

function ModuleStatusTag({ status }: { status: string }) {
  const s = MODULE_STATUS_LABEL[status] || { text: status, color: 'default' };
  return <Tag color={s.color}>{s.text}</Tag>;
}

export default function Quests() {
  const { message, modal } = App.useApp();
  const [pending, setPending] = useState<Quest[]>([]);
  const [mainList, setMainList] = useState<Quest[]>([]);
  const [sideList, setSideList] = useState<Quest[]>([]);
  const [inspirations, setInspirations] = useState<InspirationItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [selected, setSelected] = useState<string[]>([]);
  const [detail, setDetail] = useState<QuestDetail | null>(null);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [tab, setTab] = useState('main');
  const [inspFilter, setInspFilter] = useState<string | undefined>();
  const [inspTasks, setInspTasks] = useState<Quest[] | null>(null);
  const [inspDetail, setInspDetail] = useState<Record<string, unknown> | null>(null);
  const [actionModal, setActionModal] = useState<{ kind: 'approve_reject' | 'review'; ids: string[]; decision: 'approve' | 'reject' } | null>(null);
  const [actionNote, setActionNote] = useState('');
  const [stats, setStats] = useState<Stats | null>(null);
  const [modules, setModules] = useState<ModuleItem[]>([]);
  const [moduleDetail, setModuleDetail] = useState<ModuleDetail | null>(null);
  const [moduleDrawerOpen, setModuleDrawerOpen] = useState(false);
  const [selectedMembers, setSelectedMembers] = useState<string[]>([]);
  const [renameTarget, setRenameTarget] = useState<ModuleItem | null>(null);
  const [renameTitle, setRenameTitle] = useState('');
  const [renameSummary, setRenameSummary] = useState('');
  const [mergeTarget, setMergeTarget] = useState<ModuleItem | null>(null);
  const [mergeInto, setMergeInto] = useState<string | undefined>();
  const [moveTarget, setMoveTarget] = useState<ModuleItem | null>(null);
  const [moveInto, setMoveInto] = useState<string | undefined>();
  const [modulePromptModal, setModulePromptModal] = useState<{ title: string; text: string } | null>(null);
  const autoModuleRef = useRef<string | null>(new URLSearchParams(location.search).get('module'));

  const load = useCallback(async (silent = false) => {
    if (!silent) setLoading(true);
    try {
      const [p, m, s, ins, st, mods] = await Promise.all([
        v2Req<{ quests: Quest[] }>('/api/v2/quests?status=pending_approval&limit=200'),
        v2Req<{ quests: Quest[] }>('/api/v2/quests?quest_type=main&limit=200'),
        v2Req<{ quests: Quest[] }>('/api/v2/quests?quest_type=side&limit=200'),
        v2Req<{ items: InspirationItem[] }>('/api/v2/inspirations/unprocessed?triage_status=all&limit=100'),
        v2Req<Stats>('/api/v2/stats'),
        v2Req<{ items: ModuleItem[] }>('/api/v2/modules?limit=100'),
      ]);
      setPending(p.quests || []);
      setMainList(m.quests || []);
      setSideList(s.quests || []);
      setInspirations(ins.items || []);
      setStats(st);
      setModules(mods.items || []);
      setError('');
    } catch (e) {
      setError(e instanceof Error ? e.message : '加载失败');
    } finally { setLoading(false); }
  }, []);

  const openModule = useCallback(async (id: string) => {
    try {
      const d = await v2Req<ModuleDetail>(`/api/v2/modules/${encodeURIComponent(id)}`);
      setModuleDetail(d);
      setSelectedMembers([]);
      setModuleDrawerOpen(true);
    } catch (e) { message.error(e instanceof Error ? e.message : '模块详情加载失败'); }
  }, [message]);

  useEffect(() => {
    document.title = '任务看板 · GitHub Project Manager';
    void load().then(() => {
      const mid = autoModuleRef.current;
      if (mid) { autoModuleRef.current = null; void openModule(mid); }
    });
    const timer = window.setInterval(() => {
      if (document.visibilityState === 'visible') void load(true);
    }, 30000);
    const onVis = () => { if (document.visibilityState === 'visible') void load(true); };
    document.addEventListener('visibilitychange', onVis);
    return () => { window.clearInterval(timer); document.removeEventListener('visibilitychange', onVis); };
  }, [load, openModule]);

  const openDetail = async (id: string) => {
    try {
      const d = await v2Req<QuestDetail>(`/api/v2/quests/${encodeURIComponent(id)}`);
      setDetail(d);
      setDrawerOpen(true);
    } catch (e) { message.error(e instanceof Error ? e.message : '任务详情加载失败'); }
  };

  const copyText = async (text: string, label: string) => {
    try { await navigator.clipboard.writeText(text); message.success(`已复制${label}`); }
    catch { message.warning('浏览器拒绝自动复制，请在文本框中手动全选复制'); }
  };

  const openModulePrompt = (m: { id: string; title: string }) => {
    const text = buildModulePrompt({ baseUrl: location.origin.replace(/\/+$/, ''), moduleId: m.id, moduleTitle: m.title, token: '你的Token' });
    setModulePromptModal({ title: `交给 Agent 的提示词 · ${m.title}`, text });
  };

  const runModuleGroup = async (body: Record<string, unknown>, okMsg: string) => {
    setBusy(true);
    try {
      const r = await v2Req<{ module?: { id: string }; detail?: ModuleDetail }>('/api/v2/modules/group', { method: 'POST', body });
      message.success(okMsg);
      setRenameTarget(null);
      setMergeTarget(null);
      setMoveTarget(null);
      await load(true);
      const nextId = r.module?.id;
      if (nextId && moduleDrawerOpen) await openModule(nextId);
      else if (nextId && moduleDetail) await openModule(nextId);
    } catch (e) { message.error(e instanceof Error ? e.message : '模块操作失败'); }
    finally { setBusy(false); }
  };

  const runModuleStatus = async (moduleId: string, status: 'unprocessed' | 'processed' | 'archived') => {
    setBusy(true);
    try {
      await v2Req('/api/v2/modules/status', { method: 'POST', body: { module_id: moduleId, status } });
      message.success('模块状态已更新');
      await load(true);
      if (moduleDrawerOpen) await openModule(moduleId);
    } catch (e) { message.error(e instanceof Error ? e.message : '模块状态更新失败'); }
    finally { setBusy(false); }
  };

  const runRecluster = () => {
    modal.confirm({
      title: '重新自动聚类未处理素材？',
      content: '只会重聚类自动生成且未处理的模块与游离消息，不覆盖已处理模块、已拆任务的模块和手动调整过的模块。',
      okText: '开始聚类',
      cancelText: '取消',
      onOk: async () => {
        setBusy(true);
        try {
          const r = await v2Req<{ modules_created: number; items_assigned: number; items_total: number }>('/api/v2/modules/recluster', { method: 'POST', body: {} });
          message.success(`聚类完成：新建 ${r.modules_created} 个模块，分配 ${r.items_assigned} 条素材`);
          await load(true);
          setModuleDrawerOpen(false);
          setModuleDetail(null);
        } catch (e) { message.error(e instanceof Error ? e.message : '重新聚类失败'); }
        finally { setBusy(false); }
      },
    });
  };

  const runApprove = async (ids: string[], decision: 'approve' | 'reject', reason = '') => {
    setBusy(true);
    try {
      await v2Req('/api/v2/quests/approve', { method: 'POST', body: { ids, decision, reason } });
      message.success(decision === 'approve' ? `已批准 ${ids.length} 条任务入池` : `已驳回 ${ids.length} 条任务`);
      setSelected([]);
      setActionModal(null);
      await load(true);
    } catch (e) { message.error(e instanceof Error ? e.message : '审批操作失败'); }
    finally { setBusy(false); }
  };

  const runReview = async (ids: string[], decision: 'approve' | 'reject', note = '') => {
    setBusy(true);
    try {
      await v2Req('/api/v2/quests/review', { method: 'POST', body: { ids, decision, note } });
      message.success(decision === 'approve' ? '验收通过，任务已完成并触发联动' : '已退回重做，任务回到可领取池');
      setActionModal(null);
      if (detail) await openDetail(detail.quest.id);
      await load(true);
    } catch (e) { message.error(e instanceof Error ? e.message : '验收失败'); }
    finally { setBusy(false); }
  };

  const runManage = async (id: string, decision: 'pause' | 'cancel' | 'resume') => {
    try {
      await v2Req('/api/v2/quests/manage', { method: 'POST', body: { ids: [id], decision } });
      message.success('状态已更新');
      await load(true);
      if (detail && detail.quest.id === id) await openDetail(id);
    } catch (e) { message.error(e instanceof Error ? e.message : '操作失败'); }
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

  const groups = useMemo(() => {
    const map = new Map<string, { title: string; items: Quest[] }>();
    for (const q of mainList) {
      const key = q.arc_id || '__none';
      if (!map.has(key)) map.set(key, { title: q.arc_title || '未分篇章', items: [] });
      map.get(key)!.items.push(q);
    }
    return [...map.values()];
  }, [mainList]);

  const moduleCols = [
    { title: '模块', render: (_: unknown, m: ModuleItem) => <div><a onClick={() => void openModule(m.id)}><b>{m.title}</b></a><div style={{ fontSize: 12, color: '#4e5969' }}>{m.summary}</div></div> },
    { title: '状态', dataIndex: 'status', width: 90, render: (s: string) => <ModuleStatusTag status={s} /> },
    { title: '成员', width: 190, render: (_: unknown, m: ModuleItem) => <div><b>{m.member_count}</b> 条<div style={{ fontSize: 12, color: '#4e5969' }}>文本 {m.text_count} · 图片 {m.image_count} · 链接 {m.link_count}</div></div> },
    { title: '关联任务', width: 180, render: (_: unknown, m: ModuleItem) => m.linked_quest_count
      ? <div><a onClick={() => void openModule(m.id)}>{m.linked_quest_count} 个任务</a><div style={{ fontSize: 12 }}>{Object.entries(m.quest_status_counts || {}).map(([st, n]) => <Tag key={st}>{STATUS_LABEL[st]?.text || st} {n}</Tag>)}</div></div>
      : <span style={{ color: '#8c8c8c' }}>尚无任务</span> },
    { title: '更新时间', dataIndex: 'updated_at', width: 160, render: (v: string) => new Date(v).toLocaleString('zh-CN', { hour12: false }) },
    { title: '操作', width: 150, render: (_: unknown, m: ModuleItem) => (
      <Space size={4}>
        <Button size="small" type="link" onClick={() => void openModule(m.id)}>查看</Button>
        <Button size="small" type="link" icon={<CopyOutlined />} onClick={() => openModulePrompt(m)}>提示词</Button>
      </Space>
    ) },
  ];

  const pendingCols = [
    { title: '任务标题', dataIndex: 'title', render: (v: string, r: Quest) => <a onClick={() => void openDetail(r.id)}><b>{v}</b></a> },
    { title: '类型', dataIndex: 'quest_type', width: 72, render: (v: string) => <Tag color={v === 'main' ? 'blue' : 'default'}>{v === 'main' ? '主线' : '支线'}</Tag> },
    { title: '项目 / 篇章', width: 170, render: (_: unknown, r: Quest) => <div><div>{r.project}</div><small style={{ color: '#4e5969' }}>{r.arc_title || '未分篇章'}</small></div> },
    { title: '交付物', width: 200, render: (_: unknown, r: Quest) => <div><Tag>{r.deliverable_type}</Tag><div style={{ fontSize: 12, color: '#4e5969' }}>{r.deliverable_desc.slice(0, 60)}</div></div> },
    { title: '四要素与风险', render: (_: unknown, r: Quest) => (
      <div style={{ fontSize: 12 }}>
        <div>动作：{r.instruction.slice(0, 60)}{r.instruction.length > 60 ? '…' : ''}</div>
        <div style={{ color: '#4e5969' }}>验收：{r.acceptance.slice(0, 60)}</div>
        {r.risk_flags.length > 0 && <div style={{ marginTop: 4 }}>{r.risk_flags.map(f => <Tag color="red" key={f}>{f}</Tag>)}</div>}
      </div>
    ) },
    {
      title: '操作', width: 140, render: (_: unknown, r: Quest) => (
        <Space size={4}>
          <Button size="small" type="link" onClick={() => void runApprove([r.id], 'approve')}>批准</Button>
          <Button size="small" type="link" danger onClick={() => { setActionNote(''); setActionModal({ kind: 'approve_reject', ids: [r.id], decision: 'reject' }); }}>驳回</Button>
        </Space>
      ),
    },
  ];

  const sideCols = [
    { title: '标题', dataIndex: 'title', render: (v: string, r: Quest) => <a onClick={() => void openDetail(r.id)}>{v}</a> },
    { title: '项目', dataIndex: 'project', width: 160 },
    { title: '状态', dataIndex: 'status', width: 110, render: (s: string, r: Quest) => (
      <Space size={4}><StatusTag status={s} />{r.unmet_prereq_count > 0 && r.status === 'available' && <Tag><LockOutlined /> 锁定</Tag>}</Space>
    ) },
    { title: '领取人', dataIndex: 'claimed_by', width: 140, render: (v?: string | null) => v || '—' },
    { title: '交付物', render: (_: unknown, r: Quest) => <span><Tag>{r.deliverable_type}</Tag>{r.deliverable_desc.slice(0, 40)}</span> },
    {
      title: '操作', width: 250, render: (_: unknown, r: Quest) => (
        <Space size={4} wrap>
          <Button size="small" type="link" onClick={() => void openDetail(r.id)}>详情</Button>
          {r.status === 'submitted' && <Button size="small" type="primary" onClick={() => { setActionNote(''); setActionModal({ kind: 'review', ids: [r.id], decision: 'approve' }); }}>去验收</Button>}
          {r.status === 'available' && <Button size="small" type="link" onClick={() => void runManage(r.id, 'pause')}>搁置</Button>}
          {r.status === 'paused' && <Button size="small" type="link" onClick={() => void runManage(r.id, 'resume')}>恢复</Button>}
          {!['completed', 'rejected', 'cancelled'].includes(r.status) && (
            <Button size="small" type="link" danger onClick={() => modal.confirm({ title: '确认取消该任务？', content: r.title, okText: '取消任务', cancelText: '保留', onOk: () => runManage(r.id, 'cancel') })}>取消</Button>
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
      ? <a onClick={() => void openModule(r.module_id!)}>{r.module_title || r.module_id.slice(0, 8)}</a>
      : <span style={{ color: '#8c8c8c' }}>游离</span> },
    { title: '关联任务', dataIndex: 'quest_count', width: 90, render: (n: number, r: InspirationItem) => <a onClick={() => void showInspTasks(r.id)}>{n} 个任务</a> },
    { title: '来源时间', dataIndex: 'source_created_at', width: 180, render: (v: string) => new Date(v).toLocaleString('zh-CN', { hour12: false }) },
  ];

  const renderCard = (q: Quest) => {
    const locked = q.status === 'available' && q.unmet_prereq_count > 0;
    return (
      <Card key={q.id} size="small" className={'qb-card' + (locked ? ' is-locked' : '')} onClick={() => void openDetail(q.id)}
        title={<span className="qb-card-title">{q.title}</span>}
        extra={<StatusTag status={q.status} />}>
        <div className="qb-meta"><Tag>{q.project}</Tag><span>交付：{q.deliverable_type}</span>{q.require_human_review && <Tag color="purple">人工验收</Tag>}</div>
        <p className="qb-desc">{q.deliverable_desc}</p>
        <div className="qb-flags">
          {locked && <Tag><LockOutlined /> {q.locked_reason}</Tag>}
          {q.claimed_by && <Tag color="processing">领取：{q.claimed_by}</Tag>}
          {q.risk_flags.map(f => <Tag color="red" key={f}>{f}</Tag>)}
        </div>
        <div className="qb-card-actions" onClick={e => e.stopPropagation()}>
          <Button size="small" type="link" onClick={() => void openDetail(q.id)}>详情</Button>
          {q.status === 'submitted' && <Button size="small" type="primary" onClick={() => { setActionNote(''); setActionModal({ kind: 'review', ids: [q.id], decision: 'approve' }); }}>去验收</Button>}
          {!['completed', 'rejected', 'cancelled'].includes(q.status) && (
            <Button size="small" type="link" danger onClick={() => modal.confirm({ title: '确认取消该任务？', content: q.title, onOk: () => runManage(q.id, 'cancel') })}>取消</Button>
          )}
        </div>
      </Card>
    );
  };

  const detailInsp = (inspDetail?.inspiration || null) as Record<string, unknown> | null;
  const detailQuests = (inspDetail?.quests || []) as Quest[];
  const rawSt = stats?.raw, modSt = stats?.modules, qSt = stats?.quests;
  const rawUnprocessed = (rawSt?.unprocessed || 0) + (rawSt?.grouped || 0);
  const rawHandled = (rawSt?.collected || 0) + (rawSt?.dismissed || 0) + (rawSt?.in_tasks || 0) + (rawSt?.landed || 0);
  const taskActive = (qSt?.available || 0) + (qSt?.claimed || 0) + (qSt?.submitted || 0) + (qSt?.paused || 0);

  return (
    <>
      <GlobalHeader current="quests" />
      <main className="qb">
        <div className="qb-head">
          <div>
            <h1>任务看板</h1>
            <p>飞书灵感拆解为带四要素的主线/支线任务：草稿经你审批后入池，外部 Agent 凭 Token 领取、续租与提交交付。</p>
          </div>
          <Space>
            <Button icon={<ReloadOutlined />} onClick={() => void load()} loading={loading}>刷新</Button>
          </Space>
        </div>
        {error && <Alert type="error" showIcon message={error} action={<Button size="small" onClick={() => void load()}>重试</Button>} style={{ marginBottom: 16 }} />}

        {stats && (
          <section className="qb-kpis" aria-label="原始消息/模块/任务三口径统计">
            <div className="qb-kpi">
              <small>原始消息</small>
              <div className="qb-kpi-main">未处理 {rawUnprocessed} / 已处理 {rawHandled}</div>
              <div className="qb-kpi-sub">游离 {rawSt?.unprocessed || 0} · 已归模块 {rawSt?.grouped || 0} · 已收藏 {rawSt?.collected || 0} · 已丢弃 {rawSt?.dismissed || 0} · 已转任务 {rawSt?.in_tasks || 0} · 已落地 {rawSt?.landed || 0}</div>
            </div>
            <div className="qb-kpi">
              <small>模块</small>
              <div className="qb-kpi-main">未处理 {modSt?.unprocessed || 0} / 已处理 {modSt?.processed || 0}</div>
              <div className="qb-kpi-sub">已归档 {modSt?.archived || 0} · 共 {modSt?.total || 0} 个模块</div>
            </div>
            <div className="qb-kpi">
              <small>任务</small>
              <div className="qb-kpi-main">待审批 {qSt?.pending_approval || 0} / 进行中 {taskActive} / 已完成 {qSt?.completed || 0}</div>
              <div className="qb-kpi-sub">可领 {qSt?.available || 0} · 执行中 {qSt?.claimed || 0} · 待验收 {qSt?.submitted || 0} · 已驳回 {qSt?.rejected || 0} · 已取消 {qSt?.cancelled || 0}</div>
            </div>
          </section>
        )}

        <section className="qb-pending">
          <div className="qb-sec-head">
            <h2>待审批任务草稿 <Tag color="orange">{pending.length}</Tag></h2>
            <Space>
              <Button type="primary" disabled={!selected.length} loading={busy} onClick={() => void runApprove(selected, 'approve')}>批准入池{selected.length ? ` (${selected.length})` : ''}</Button>
              <Button danger disabled={!selected.length} onClick={() => { setActionNote(''); setActionModal({ kind: 'approve_reject', ids: selected, decision: 'reject' }); }}>批量驳回</Button>
            </Space>
          </div>
          <Table
            rowKey="id" size="small" dataSource={pending} columns={pendingCols} loading={loading}
            pagination={{ pageSize: 10, hideOnSinglePage: true }}
            rowSelection={{ selectedRowKeys: selected, onChange: keys => setSelected(keys.map(String)) }}
            locale={{ emptyText: '暂无待审批草稿' }}
          />
        </section>

        <section className="qb-board">
          <Tabs activeKey={tab} onChange={setTab} items={[
            {
              key: 'modules', label: `灵感模块 (${modules.length})`,
              children: (
                <div>
                  <div className="qb-mod-head">
                    <span>系统自动把相关文本/图片/链接聚成灵感模块；Agent 按模块阅读并拆解为任务草稿，Owner 可在此合并、拆分、改名或调整状态。</span>
                    <Space>
                      <Button icon={<SyncOutlined />} loading={busy} onClick={runRecluster}>重新自动聚类</Button>
                      <Button onClick={() => void load()} loading={loading}>刷新</Button>
                    </Space>
                  </div>
                  <Table rowKey="id" size="small" dataSource={modules} columns={moduleCols} loading={loading} pagination={{ pageSize: 20 }} locale={{ emptyText: '暂无灵感模块' }} />
                </div>
              ),
            },
            {
              key: 'main', label: `主线 (${mainList.length})`,
              children: (
                <div>
                  {!groups.length && <Empty description="暂无主线任务" />}
                  {groups.map(g => {
                    const done = g.items.filter(x => x.status === 'completed').length;
                    const pct = g.items.length ? Math.round(done * 100 / g.items.length) : 0;
                    return (
                      <div className="qb-arc" key={g.title}>
                        <div className="qb-arc-head">
                          <h3>{g.title} <span>{done}/{g.items.length} 已完成</span></h3>
                          <Progress percent={pct} size="small" style={{ maxWidth: 280 }} />
                        </div>
                        <div className="qb-cards">{g.items.map(renderCard)}</div>
                      </div>
                    );
                  })}
                </div>
              ),
            },
            { key: 'side', label: `支线 (${sideList.length})`, children: <Table rowKey="id" size="small" dataSource={sideList} columns={sideCols} pagination={{ pageSize: 20 }} /> },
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
                  <Table rowKey="id" size="small" dataSource={inspirations} columns={inspCols} pagination={{ pageSize: 10 }} />
                  {inspTasks && <div style={{ marginTop: 20 }}><h3>关联任务（{inspTasks.length}）</h3><Table rowKey="id" size="small" dataSource={inspTasks} columns={sideCols} pagination={false} /></div>}
                </div>
              ),
            },
          ]} />
        </section>
      </main>

      <Drawer
        title={detail ? detail.quest.title : '任务详情'}
        open={drawerOpen}
        onClose={() => setDrawerOpen(false)}
        width={700}
        extra={detail && <StatusTag status={detail.quest.status} />}
      >
        {detail && (
          <div className="qb-drawer">
            {detail.quest.risk_flags.length > 0 && (
              <Alert type="warning" showIcon message="风险特征扫描命中" description={<Space wrap>{detail.quest.risk_flags.map(f => <Tag color="red" key={f}>{f}</Tag>)}</Space>} />
            )}
            <Descriptions column={2} size="small" bordered items={[
              { key: 'type', label: '类型', children: detail.quest.quest_type === 'main' ? '主线' : '支线' },
              { key: 'project', label: '项目', children: detail.quest.project },
              { key: 'arc', label: '所属篇章', children: detail.quest.arc_title || '未分篇章' },
              { key: 'human', label: '人工验收', children: detail.quest.require_human_review ? '需要（主线默认）' : '不需要（提交即完成）' },
              { key: 'claim', label: '领取 Agent', children: detail.quest.claimed_by || '尚未领取' },
              { key: 'lease', label: '租约到期', children: detail.quest.lease_expires_at ? new Date(detail.quest.lease_expires_at).toLocaleString('zh-CN') : '—' },
            ]} />
            <h4>执行指令 instruction</h4>
            <pre className="qb-pre">{detail.quest.instruction}</pre>
            <h4>验收标准 acceptance</h4>
            <pre className="qb-pre">{detail.quest.acceptance}</pre>
            <h4>交付物要求</h4>
            <p><Tag>{detail.quest.deliverable_type}</Tag>{detail.quest.deliverable_desc}</p>

            {detail.quest.result_summary && (
              <>
                <h4>提交结果</h4>
                <pre className="qb-pre">{detail.quest.result_summary}</pre>
                <Space direction="vertical" size={4}>
                  {[...detail.quest.pr_urls, ...detail.quest.result_urls].map(u => <a key={u} href={u} target="_blank" rel="noreferrer">{u} ↗</a>)}
                </Space>
              </>
            )}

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
                  <div><b>{detail.module.title}</b> <ModuleStatusTag status={detail.module.status} /> <Button size="small" type="link" onClick={() => void openModule(detail.module!.id)}>打开模块</Button></div>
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

      <Drawer
        title={moduleDetail ? `灵感模块 · ${moduleDetail.module.title}` : '灵感模块'}
        open={moduleDrawerOpen}
        onClose={() => setModuleDrawerOpen(false)}
        width={780}
        extra={moduleDetail && <ModuleStatusTag status={moduleDetail.module.status} />}
      >
        {moduleDetail && (
          <div className="qb-drawer">
            {moduleDetail.notice && <Alert type="info" showIcon message={moduleDetail.notice} style={{ marginBottom: 12 }} />}
            <div className="qb-mod-actions">
              <Space wrap>
                <Button onClick={() => { setRenameTarget(moduleDetail.module); setRenameTitle(moduleDetail.module.title); setRenameSummary(moduleDetail.module.summary); }}>改名/改摘要</Button>
                <Button onClick={() => { setMergeTarget(moduleDetail.module); setMergeInto(undefined); }}>合并到另一模块</Button>
                <Button icon={<CopyOutlined />} type={moduleDetail.module.status === 'unprocessed' ? 'primary' : 'default'} onClick={() => openModulePrompt(moduleDetail.module)}>交给 Agent 的提示词</Button>
              </Space>
              <Space wrap style={{ marginTop: 8 }}>
                <span style={{ fontSize: 12, color: '#4e5969' }}>设置状态：</span>
                {(['unprocessed', 'processed', 'archived'] as const).map(st => (
                  <Button key={st} size="small" disabled={moduleDetail.module.status === st || busy}
                    onClick={() => modal.confirm({
                      title: `把模块设为「${MODULE_STATUS_LABEL[st].text}」？`,
                      okText: '确认', cancelText: '取消',
                      onOk: () => runModuleStatus(moduleDetail.module.id, st),
                    })}>{MODULE_STATUS_LABEL[st].text}</Button>
                ))}
              </Space>
            </div>
            <Descriptions size="small" column={2} bordered style={{ marginTop: 12 }} items={[
              { key: 'members', label: '成员', children: `${moduleDetail.module.member_count} 条（文本 ${moduleDetail.module.text_count} · 图片 ${moduleDetail.module.image_count} · 链接 ${moduleDetail.module.link_count}）` },
              { key: 'cluster', label: '聚类来源', children: moduleDetail.module.clustered_by },
              { key: 'quests', label: '关联任务', children: moduleDetail.module.linked_quest_count ? `${moduleDetail.module.linked_quest_count} 个（已完成 ${moduleDetail.module.quest_progress?.completed || 0}）` : '尚无任务' },
              { key: 'updated', label: '更新时间', children: new Date(moduleDetail.module.updated_at).toLocaleString('zh-CN', { hour12: false }) },
            ]} />
            {!!moduleDetail.module.keywords?.length && (
              <div style={{ marginTop: 10 }}><small style={{ color: '#4e5969' }}>关键词：</small>{moduleDetail.module.keywords.map(k => <Tag key={k}>{k}</Tag>)}</div>
            )}
            <p className="qb-mod-summary">{moduleDetail.module.summary}</p>

            <div className="qb-sec-head" style={{ marginTop: 16 }}>
              <h4 style={{ margin: 0 }}>成员素材（{moduleDetail.members.length}）{selectedMembers.length ? ` · 已选 ${selectedMembers.length}` : ''}</h4>
              <Space wrap>
                <Button size="small" disabled={!selectedMembers.length || busy} onClick={() => { setMoveTarget(moduleDetail.module); setMoveInto(undefined); }}>移动选中成员</Button>
                <Button size="small" disabled={!selectedMembers.length || busy}
                  onClick={() => {
                    const ids = [...selectedMembers];
                    modal.confirm({
                      title: `把选中的 ${ids.length} 条成员拆出成新模块？`, okText: '拆出', cancelText: '取消',
                      onOk: async () => { await runModuleGroup({ action: 'split', module_id: moduleDetail.module.id, inspiration_ids: ids }, '已拆出新模块'); setSelectedMembers([]); },
                    });
                  }}>拆出成新模块</Button>
              </Space>
            </div>
            <div className="qb-mod-member-list">
              {moduleDetail.members.map(m => (
                <div key={m.id} className="qb-mod-member">
                  <div className="qb-mod-member-head">
                    <Checkbox checked={selectedMembers.includes(m.id)}
                      onChange={e => setSelectedMembers(cur => e.target.checked ? [...new Set([...cur, m.id])] : cur.filter(x => x !== m.id))} />
                    <Tag>{m.kind === 'image' || m.kind === 'file' ? '图片/文件' : m.kind === 'post' ? '富文本' : '文本'}</Tag>
                    <b>{m.title}</b>
                    <span className="qb-mod-time">{new Date(m.source_created_at).toLocaleString('zh-CN', { hour12: false })}</span>
                    <Tag color={m.triage_status === 'unprocessed' ? 'blue' : m.triage_status === 'landed' ? 'green' : m.triage_status === 'draft_pending' ? 'orange' : 'default'}>{TRIAGE_LABEL[m.triage_status] || m.triage_status}</Tag>
                  </div>
                  {!!m.detail && <pre className="qb-pre qb-member-detail">{m.detail.length > 1200 ? m.detail.slice(0, 1200) + '…' : m.detail}</pre>}
                  {!!m.attachment_urls?.length && (
                    <div className="qb-member-imgs">
                      <Image.PreviewGroup>
                        {m.attachment_urls.map(u => <Image key={u} width={110} height={110} src={u} alt="模块素材图片" style={{ objectFit: 'cover', borderRadius: 6, border: '1px solid #e5e7ec' }} />)}
                      </Image.PreviewGroup>
                    </div>
                  )}
                  {!!m.urls?.length && <div>{m.urls.map(u => <div key={u}><a href={u} target="_blank" rel="noreferrer">{u} ↗</a></div>)}</div>}
                </div>
              ))}
            </div>

            <h4 style={{ marginTop: 20 }}>关联任务（{moduleDetail.quests.length}）</h4>
            {!moduleDetail.quests.length ? <p style={{ color: '#8c8c8c' }}>尚未从该模块产出任务草稿</p> : moduleDetail.quests.map(q => (
              <div key={q.id} className="qb-dep-row">
                <a onClick={() => void openDetail(q.id)}>{q.title}</a>
                <Space size={4}><StatusTag status={q.status} />{q.claimed_by && <Tag>领取：{q.claimed_by}</Tag>}</Space>
              </div>
            ))}
          </div>
        )}
      </Drawer>

      <Modal title={renameTarget ? `修改模块 · ${renameTarget.title}` : '修改模块'} open={!!renameTarget} onCancel={() => setRenameTarget(null)}
        confirmLoading={busy} okText="保存" cancelText="取消"
        onOk={() => renameTarget && void runModuleGroup({ action: 'rename', module_id: renameTarget.id, title: renameTitle, summary: renameSummary }, '模块已更新')}>
        <div style={{ display: 'grid', gap: 10 }}>
          <Input value={renameTitle} onChange={e => setRenameTitle(e.target.value)} placeholder="模块标题" maxLength={120} />
          <Input.TextArea rows={3} value={renameSummary} onChange={e => setRenameSummary(e.target.value)} placeholder="模块摘要（可选）" maxLength={500} />
        </div>
      </Modal>

      <Modal title={mergeTarget ? `合并模块 · ${mergeTarget.title}` : '合并模块'} open={!!mergeTarget} onCancel={() => setMergeTarget(null)}
        confirmLoading={busy} okText="确认合并" cancelText="取消"
        onOk={() => {
          if (!mergeTarget || !mergeInto) { message.warning('请选择要合并进去的目标模块'); return; }
          const target = modules.find(x => x.id === mergeInto);
          void runModuleGroup({ action: 'merge', module_ids: [mergeInto, mergeTarget.id], title: target?.title }, '模块已合并');
        }}>
        <p>将当前模块的全部成员合并到目标模块，原模块会被删除。</p>
        <Select style={{ width: '100%' }} placeholder="选择目标模块" value={mergeInto} onChange={setMergeInto}
          options={modules.filter(m => m.id !== mergeTarget?.id).map(m => ({ value: m.id, label: `${m.title} (${m.member_count} 条 · ${MODULE_STATUS_LABEL[m.status]?.text || m.status})` }))} />
      </Modal>

      <Modal title={moveTarget ? `移动选中成员 · ${moveTarget.title}` : '移动成员'} open={!!moveTarget} onCancel={() => setMoveTarget(null)}
        confirmLoading={busy} okText="确认移动" cancelText="取消"
        onOk={() => {
          if (!moveInto) { message.warning('请选择目标模块'); return; }
          void runModuleGroup({ action: 'move', inspiration_ids: selectedMembers, target_module_id: moveInto }, '成员已移动').then(() => setSelectedMembers([]));
        }}>
        <p>共 {selectedMembers.length} 条成员。</p>
        <Select style={{ width: '100%' }} placeholder="选择目标模块" value={moveInto} onChange={setMoveInto}
          options={modules.filter(m => m.id !== moveTarget?.id).map(m => ({ value: m.id, label: `${m.title} (${m.member_count} 条)` }))} />
      </Modal>

      <Modal title={modulePromptModal?.title || '交给 Agent 的提示词'} open={!!modulePromptModal} onCancel={() => setModulePromptModal(null)} width={760}
        footer={[
          <Button key="close" onClick={() => setModulePromptModal(null)}>关闭</Button>,
          <Button key="copy" type="primary" icon={<CopyOutlined />} onClick={() => modulePromptModal && void copyText(modulePromptModal.text, '模块拆解提示词')}>一键复制提示词</Button>,
        ]}>
        <Alert type="info" showIcon message="把提示词中的 你的Token 替换为拆解 Agent 的 Token（可在右上角「Agent Token 管理」新建，创建成功页可直接复制已填好 Token 的提示词）" style={{ marginBottom: 12 }} />
        <Input.TextArea value={modulePromptModal?.text || ''} readOnly autoSize={false} onFocus={e => e.currentTarget.select()}
          style={{ height: 260, overflowY: 'auto', fontFamily: 'monospace', fontSize: 12, lineHeight: 1.5 }} />
      </Modal>

      <Modal
        title={actionModal?.kind === 'review'
          ? (actionModal.decision === 'approve' ? '确认验收通过？' : '退回重做')
          : (actionModal?.decision === 'approve' ? '确认批准入池？' : '批量驳回草稿')}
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
            <Table rowKey="id" size="small" dataSource={detailQuests} columns={sideCols} pagination={false} />
          </Spin>
        )}
      </Modal>
    </>
  );
}
