import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Alert, App, Button, Checkbox, Descriptions, Drawer, Image, Input, Modal, Select, Space, Table, Tag,
} from 'antd';
import { CopyOutlined, SyncOutlined } from '@ant-design/icons';
import { buildModulePrompt } from './agentPrompt';
import { v2Req, type ModuleDetail, type ModuleItem } from '../v2';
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

const MODULE_STATUS_LABEL: Record<string, { text: string; color: string }> = {
  unprocessed: { text: '未处理', color: 'orange' },
  processed: { text: '已处理', color: 'green' },
  archived: { text: '已归档', color: 'default' },
};

function ModuleStatusTag({ status }: { status: string }) {
  const s = MODULE_STATUS_LABEL[status] || { text: status, color: 'default' };
  return <Tag color={s.color}>{s.text}</Tag>;
}

export default function ModulesPanel({ openModuleId }: { openModuleId?: string | null }) {
  const { message, modal } = App.useApp();
  const [modules, setModules] = useState<ModuleItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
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
  const autoRef = useRef<string | null>(openModuleId || null);

  const load = useCallback(async (silent = false) => {
    if (!silent) setLoading(true);
    try {
      const mods = await v2Req<{ items: ModuleItem[] }>('/api/v2/modules?limit=100');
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
    void load().then(() => {
      const mid = autoRef.current;
      if (mid) { autoRef.current = null; void openModule(mid); }
    });
    const timer = window.setInterval(() => {
      if (document.visibilityState === 'visible') void load(true);
    }, 30000);
    const onVis = () => { if (document.visibilityState === 'visible') void load(true); };
    document.addEventListener('visibilitychange', onVis);
    return () => { window.clearInterval(timer); document.removeEventListener('visibilitychange', onVis); };
  }, [load, openModule]);

  useEffect(() => {
    if (!openModuleId) return;
    void openModule(openModuleId);
  }, [openModuleId, openModule]);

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

  return (
    <div>
      {error && <Alert type="error" showIcon message={error} action={<Button size="small" onClick={() => void load()}>重试</Button>} style={{ marginBottom: 12 }} />}
      <div className="qb-mod-head">
        <span>系统自动把相关文本/图片/链接聚成灵感模块；Agent 按模块阅读并拆解为任务草稿，Owner 可在此合并、拆分、改名或调整状态。</span>
        <Space>
          <Button icon={<SyncOutlined />} loading={busy} onClick={runRecluster}>重新自动聚类</Button>
          <Button onClick={() => void load()} loading={loading}>刷新</Button>
        </Space>
      </div>
      <Table rowKey="id" size="small" dataSource={modules} columns={moduleCols} loading={loading} pagination={{ pageSize: 20 }} locale={{ emptyText: '暂无灵感模块' }} />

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
                <a href={'/quests?quest=' + encodeURIComponent(q.id)}>{q.title}</a>
                <Space size={4}><Tag color={STATUS_LABEL[q.status]?.color}>{STATUS_LABEL[q.status]?.text || q.status}</Tag>{q.claimed_by && <Tag>领取：{q.claimed_by}</Tag>}</Space>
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
    </div>
  );
}
