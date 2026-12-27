import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Alert, App, Button, Card, Checkbox, Descriptions, Drawer, Empty, Input, InputNumber, Modal, Progress, Radio, Select, Space, Spin, Table, Tabs, Tag, Timeline, Tooltip,
} from 'antd';
import { LockOutlined, PlusOutlined, ReloadOutlined } from '@ant-design/icons';
import QuestEditor, { canEdit } from './QuestEditor';
import GlobalHeader from './GlobalHeader';
import { v2Req, type InspirationItem, type Quest, type QuestDetail, type PriorityEval } from '../v2';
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

export default function Quests({ embedded = false }: { embedded?: boolean }) {
  const { message, modal } = App.useApp();
  const [quests, setQuests] = useState<Quest[]>([]);
  const [approval, setApproval] = useState<'pending' | 'approved'>('pending');
  const [inspirations, setInspirations] = useState<InspirationItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [editing, setEditing] = useState<Quest[]>([]);
  const [selected, setSelected] = useState<string[]>([]);
  const [detail, setDetail] = useState<QuestDetail | null>(null);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [tab, setTab] = useState('main');
  const [inspFilter, setInspFilter] = useState<string | undefined>();
  const [inspTasks, setInspTasks] = useState<Quest[] | null>(null);
  const [inspDetail, setInspDetail] = useState<Record<string, unknown> | null>(null);
  const [actionModal, setActionModal] = useState<{ kind: 'approve_reject' | 'review'; ids: string[]; decision: 'approve' | 'reject' } | null>(null);
  const [actionNote, setActionNote] = useState('');
  const [manualOpen, setManualOpen] = useState(false);
  const [manual, setManual] = useState({ title: '', project: '创业雷达', instruction: '', deliverable_type: 'doc', deliverable_desc: '', acceptance: '', priority: 1 });
  const [researchBusy, setResearchBusy] = useState(false);
  const [researchTip, setResearchTip] = useState('');
  const autoQuestRef = useRef<string | null>(new URLSearchParams(location.search).get('quest'));

  const load = useCallback(async (silent = false) => {
    if (!silent) setLoading(true);
    try {
      const [q, ins] = await Promise.all([
        v2Req<{ quests: Quest[] }>('/api/v2/quests?limit=200'),
        v2Req<{ items: InspirationItem[] }>('/api/v2/inspirations/unprocessed?triage_status=all&limit=100'),
      ]);
      const sorted = [...(q.quests || [])].sort((a, b) =>
        (Number(b.priority_eval?.score) || 0) - (Number(a.priority_eval?.score) || 0) || a.priority - b.priority
      );
      setQuests(sorted);
      setInspirations(ins.items || []);
      setError('');
    } catch (e) {
      setError(e instanceof Error ? e.message : '加载失败');
    } finally { setLoading(false); }
  }, []);

  async function openDetail(id: string) {
    try {
      const d = await v2Req<QuestDetail>(`/api/v2/quests/${encodeURIComponent(id)}`);
      setDetail(d);
      setDrawerOpen(true);
    } catch (e) { message.error(e instanceof Error ? e.message : '任务详情加载失败'); }
  }

  useEffect(() => {
    document.title = embedded ? '创业雷达 · GitHub Project Manager' : '任务看板 · GitHub Project Manager';
    void load().then(() => {
      const qid = autoQuestRef.current;
      if (qid) { autoQuestRef.current = null; void openDetail(qid); }
    });
    const timer = window.setInterval(() => {
      if (document.visibilityState === 'visible') void load(true);
    }, 60000);
    const onVis = () => { if (document.visibilityState === 'visible') void load(true); };
    document.addEventListener('visibilitychange', onVis);
    return () => { window.clearInterval(timer); document.removeEventListener('visibilitychange', onVis); };
  }, [load, embedded]);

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

  const submitManual = async () => {
    setBusy(true);
    try {
      await v2Req('/api/v2/quests/create', { method: 'POST', body: manual });
      setManualOpen(false);
      setApproval('approved');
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
            setResearchTip(s.error ? `调研中断：${s.error}` : `已完成 ${s.done}/${s.total} 条，按优先级重排`);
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

  const pending = useMemo(() => quests.filter(q => q.status === 'pending_approval'), [quests]);
  const approved = useMemo(() => quests.filter(q => q.status !== 'pending_approval'), [quests]);
  const scopeQuests = approval === 'pending' ? pending : approved;
  const mainList = useMemo(() => scopeQuests.filter(q => q.quest_type === 'main'), [scopeQuests]);
  const sideList = useMemo(() => scopeQuests.filter(q => q.quest_type === 'side'), [scopeQuests]);

  const groups = useMemo(() => {
    const map = new Map<string, { title: string; items: Quest[] }>();
    for (const q of mainList) {
      const key = q.arc_id || '__none';
      if (!map.has(key)) map.set(key, { title: q.arc_title || '未分篇章', items: [] });
      map.get(key)!.items.push(q);
    }
    return [...map.values()];
  }, [mainList]);

  const priorityCell = (q: Quest) => {
    const e: PriorityEval = q.priority_eval || {};
    if (!e.score) return <Tag color="default">待调研</Tag>;
    const tip = [e.rationale, ...(e.evidence || []).slice(0, 2)].filter(Boolean).join('\n');
    return (
      <Tooltip title={tip || '按收入天花板 / 耗时 / 竞争适合度计算'}>
        <span style={{ whiteSpace: 'nowrap', fontSize: 12 }}>
          <b style={{ color: e.score >= 70 ? '#cf1322' : e.score >= 50 ? '#d46b08' : '#4e5969' }}>P{e.score}</b>
          <span style={{ color: '#4e5969' }}> · ¥{e.ceiling_monthly || '?'}/月 · {e.effort_days || '?'}天 · {e.competition || '待验证'}</span>
        </span>
      </Tooltip>
    );
  };

  const editButton = (q: Quest) => canEdit(q) && (
    <Button size="small" type="link" onClick={() => setEditing([q])}>编辑任务</Button>
  );

  const questCols = [
    { title: '任务标题', dataIndex: 'title', render: (v: string, r: Quest) => <a onClick={() => void openDetail(r.id)}><Tag>{r.codex_prefix}</Tag><b>{v}</b></a> },
    { title: '优先级', width: 210, render: (_: unknown, r: Quest) => priorityCell(r) },
    { title: '类型', dataIndex: 'quest_type', width: 72, render: (v: string) => <Tag color={v === 'main' ? 'blue' : 'default'}>{v === 'main' ? '主线' : '支线'}</Tag> },
    { title: '项目 / 篇章', width: 150, render: (_: unknown, r: Quest) => <div><div>{r.project}</div><small style={{ color: '#4e5969' }}>{r.arc_title || '未分篇章'}</small></div> },
    { title: '状态', dataIndex: 'status', width: 100, render: (s: string, r: Quest) => (
      <Space size={4}><StatusTag status={s} />{r.unmet_prereq_count > 0 && r.status === 'available' && <Tag><LockOutlined /> 锁定</Tag>}</Space>
    ) },
    { title: '交付物', width: 180, render: (_: unknown, r: Quest) => <div><Tag>{r.deliverable_type}</Tag><div style={{ fontSize: 12, color: '#4e5969' }}>{r.deliverable_desc.slice(0, 60)}</div></div> },
    { title: '四要素与风险', render: (_: unknown, r: Quest) => (
      <div style={{ fontSize: 12 }}>
        <div>动作：{r.instruction.slice(0, 60)}{r.instruction.length > 60 ? '…' : ''}</div>
        <div style={{ color: '#4e5969' }}>验收：{r.acceptance.slice(0, 60)}</div>
        {r.risk_flags.length > 0 && <div style={{ marginTop: 4 }}>{r.risk_flags.map(f => <Tag color="red" key={f}>{f}</Tag>)}</div>}
      </div>
    ) },
    { title: '领取人', dataIndex: 'claimed_by', width: 120, render: (v?: string | null) => v || '—' },
    {
      title: '操作', width: 220, render: (_: unknown, r: Quest) => (
        <Space size={4} wrap>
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

  const renderCard = (q: Quest) => {
    const locked = q.status === 'available' && q.unmet_prereq_count > 0;
    return (
      <Card key={q.id} size="small" className={'qb-card' + (locked ? ' is-locked' : '')} onClick={() => void openDetail(q.id)}
        title={<span className="qb-card-title"><Tag>{q.codex_prefix}</Tag>{q.title}</span>}
        extra={<Space onClick={e => e.stopPropagation()}>
          <StatusTag status={q.status} />
          {canEdit(q) && <Checkbox aria-label={'选择' + q.title} checked={selected.includes(q.id)}
            onChange={e => setSelected(ids => e.target.checked ? [...ids, q.id] : ids.filter(id => id !== q.id))} />}
        </Space>}>
        <div className="qb-meta">{priorityCell(q)}<Tag>{q.project}</Tag><span>交付：{q.deliverable_type}</span>{q.require_human_review && <Tag color="purple">人工验收</Tag>}</div>
        <p className="qb-desc">{q.deliverable_desc}</p>
        <div className="qb-flags">
          {locked && <Tag><LockOutlined /> {q.locked_reason}</Tag>}
          {q.claimed_by && <Tag color="processing">领取：{q.claimed_by}</Tag>}
          {q.risk_flags.map(f => <Tag color="red" key={f}>{f}</Tag>)}
        </div>
        <div className="qb-card-actions" onClick={e => e.stopPropagation()}>
          <Button size="small" type="link" onClick={() => void openDetail(q.id)}>详情</Button>
          {editButton(q)}
          {q.status === 'pending_approval' ? (
            <>
              <Button size="small" type="link" onClick={() => void runApprove([q.id], 'approve')}>批准</Button>
              <Button size="small" type="link" danger onClick={() => { setActionNote(''); setActionModal({ kind: 'approve_reject', ids: [q.id], decision: 'reject' }); }}>驳回</Button>
            </>
          ) : (
            <>
              {q.status === 'submitted' && <Button size="small" type="primary" onClick={() => { setActionNote(''); setActionModal({ kind: 'review', ids: [q.id], decision: 'approve' }); }}>去验收</Button>}
              {!['completed', 'rejected', 'cancelled'].includes(q.status) && (
                <Button size="small" type="link" danger onClick={() => modal.confirm({ title: '确认取消该任务？', content: q.title, onOk: () => runManage(q.id, 'cancel') })}>取消</Button>
              )}
            </>
          )}
        </div>
      </Card>
    );
  };

  const detailInsp = (inspDetail?.inspiration || null) as Record<string, unknown> | null;
  const detailQuests = (inspDetail?.quests || []) as Quest[];

  return (
    <>
      {!embedded && <GlobalHeader current="radar" />}
      <main className="qb">
        {error && <Alert type="error" showIcon message={error} action={<Button size="small" onClick={() => void load()}>重试</Button>} style={{ marginBottom: 12 }} />}
        <section className="qb-board">
          <div className="qb-approval-bar">
            <Radio.Group
              value={approval}
              onChange={e => { setApproval(e.target.value as 'pending' | 'approved'); setSelected([]); }}
              optionType="button"
              buttonStyle="solid"
              aria-label="按审批状态筛选任务"
              options={[
                { label: `待审批 (${pending.length})`, value: 'pending' },
                { label: `已审批 (${approved.length})`, value: 'approved' },
              ]}
            />
            <Space wrap>
              <Button disabled={!selected.length} onClick={() => setEditing(quests.filter(q => selected.includes(q.id) && canEdit(q)))}>
                逐条确认{selected.length ? ' (' + selected.length + ')' : ''}
              </Button>
              {approval === 'pending' && (
                <>
                  <Button type="primary" disabled={!selected.length} loading={busy} onClick={() => void runApprove(selected, 'approve')}>批准入池{selected.length ? ` (${selected.length})` : ''}</Button>
                  <Button danger disabled={!selected.length} onClick={() => { setActionNote(''); setActionModal({ kind: 'approve_reject', ids: selected, decision: 'reject' }); }}>批量驳回</Button>
                  <Button loading={researchBusy} onClick={() => void runPriorityResearch()}>按优先级调研排序</Button>
                </>
              )}
              <Button icon={<PlusOutlined />} type="dashed" onClick={() => setManualOpen(true)}>新建主线</Button>
              <Button icon={<ReloadOutlined />} onClick={() => void load()} loading={loading} aria-label="刷新" />
            </Space>
          </div>
          {researchTip && <div className="qb-research-tip">{researchTip}</div>}
          <Tabs activeKey={tab} onChange={setTab} items={[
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
            { key: 'side', label: `支线 (${sideList.length})`, children: <Table rowKey="id" size="small" dataSource={sideList} columns={questCols} loading={loading} scroll={{ x: 'max-content' }} pagination={{ pageSize: 20 }} rowSelection={{ selectedRowKeys: selected, preserveSelectedRowKeys: true, getCheckboxProps: q => ({ disabled: !canEdit(q) }), onChange: keys => setSelected(keys.map(String)) }} /> },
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
                  {inspTasks && <div style={{ marginTop: 20 }}><h3>关联任务（{inspTasks.filter(q => approval === 'pending' ? q.status === 'pending_approval' : q.status !== 'pending_approval').length}）</h3><Table rowKey="id" size="small" dataSource={inspTasks.filter(q => approval === 'pending' ? q.status === 'pending_approval' : q.status !== 'pending_approval')} columns={questCols} scroll={{ x: 'max-content' }} pagination={false} /></div>}
                </div>
              ),
            },
          ]} />
        </section>
      </main>

      {editing.length > 0 && <QuestEditor key={editing[0].id} quest={editing[0]} remaining={editing.length}
        onClose={() => setEditing([])} onNext={saved => {
          const id = editing[0].id;
          setEditing(items => items.slice(1));
          setSelected(ids => ids.filter(x => x !== id));
          if (saved) {
            void load(true);
            if (drawerOpen && detail?.quest.id === id) void openDetail(id);
          }
        }} />}
      <Drawer
        title={detail ? detail.quest.title : '任务详情'}
        open={drawerOpen}
        onClose={() => setDrawerOpen(false)}
        width={700}
        extra={detail && <Space>{editButton(detail.quest)}<StatusTag status={detail.quest.status} /></Space>}
      >
        {detail && (
          <div className="qb-drawer">
            {detail.quest.codex_thread && <a href={'codex://threads/' + encodeURIComponent(detail.quest.codex_thread)}>打开本机 Codex 会话 · {detail.quest.codex_prefix} {detail.quest.title}</a>}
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
            <Table rowKey="id" size="small" dataSource={detailQuests} columns={questCols} scroll={{ x: 'max-content' }} pagination={false} />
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
