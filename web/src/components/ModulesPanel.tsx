import { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  Alert, App, Button, Checkbox, Dropdown, Image, Input, Modal, Select, Space, Tag, Tooltip,
} from 'antd';
import { CopyOutlined, InfoCircleOutlined, MoreOutlined, ReloadOutlined, ThunderboltOutlined } from '@ant-design/icons';
import { buildModulePrompt } from './agentPrompt';
import { v2Req, type ModuleDetail, type ModuleItem } from '../v2';
import { CATEGORIES } from './taxonomy';
import { includeLocatedModule, useModulePages, type ModuleSource } from './useModulePages';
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
  dismissed: { text: '不考虑', color: 'default' },
};

function ModuleStatusTag({ status }: { status: string }) {
  const s = MODULE_STATUS_LABEL[status] || { text: status, color: 'default' };
  return <Tag color={s.color}>{s.text}</Tag>;
}

export default function ModulesPanel({ openModuleId, toolbarSlot, hideSourceFilter = false }: { openModuleId?: string | null; toolbarSlot?: HTMLDivElement | null; hideSourceFilter?: boolean }) {
  const { message, modal } = App.useApp();
  const [busy, setBusy] = useState(false);
  const [detailError, setDetailError] = useState('');
  const [moduleDetail, setModuleDetail] = useState<ModuleDetail | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(openModuleId || null);
  const [selectedMembers, setSelectedMembers] = useState<string[]>([]);
  const [renameTarget, setRenameTarget] = useState<ModuleItem | null>(null);
  const [renameTitle, setRenameTitle] = useState('');
  const [renameSummary, setRenameSummary] = useState('');
  const [mergeTarget, setMergeTarget] = useState<ModuleItem | null>(null);
  const [mergeInto, setMergeInto] = useState<string | undefined>();
  const [moveTarget, setMoveTarget] = useState<ModuleItem | null>(null);
  const [moveInto, setMoveInto] = useState<string | undefined>();
  const [modulePromptModal, setModulePromptModal] = useState<{ title: string; text: string } | null>(null);
  const [classifyTarget, setClassifyTarget] = useState<ModuleItem | null>(null);
  const [classifyDir, setClassifyDir] = useState('待定');
  const [classifyCat, setClassifyCat] = useState('未分类');
  const [taxonomy, setTaxonomy] = useState<Record<string, string[]>>(CATEGORIES);
  const [directionFilter, setDirectionFilter] = useState(() => {
    const c = new URLSearchParams(location.search).get('category');
    return c && c.includes(' / ') ? c.split(' / ')[0] : '全部';
  });
  const [categoryFilter, setCategoryFilter] = useState(() => {
    const c = new URLSearchParams(location.search).get('category');
    return c && c.includes(' / ') ? c.split(' / ').slice(1).join(' / ') : '全部';
  });
  const [sourceFilter, setSourceFilter] = useState<ModuleSource>('all');
  const [filter, setFilter] = useState<'active' | 'dismissed'>('active');
  const [batchMode, setBatchMode] = useState(false);
  const [checkedIds, setCheckedIds] = useState<string[]>([]);
  const [aiBusy, setAiBusy] = useState(false);
  const detailRequest = useRef(0);
  const { items, hasMore, loading, error, load, loadMore } = useModulePages(sourceFilter);
  const modules = includeLocatedModule(items, moduleDetail?.module || null, sourceFilter);

  useEffect(() => {
    void v2Req<{ categories: Record<string, string[]> }>('/api/v2/taxonomy').then(r => { if (r.categories) setTaxonomy(r.categories); }).catch(() => {});
  }, []);

  const openModule = useCallback(async (id: string, fromLink = false) => {
    const epoch = ++detailRequest.current;
    setSelectedId(id);
    setDetailError('');
    setModuleDetail(prev => prev?.module.id === id ? prev : null);
    setSelectedMembers([]);
    try {
      const d = await v2Req<ModuleDetail>(`/api/v2/modules/${encodeURIComponent(id)}`);
      if (detailRequest.current !== epoch) return;
      if (d.module.id !== id) throw new Error('模块详情与请求不一致');
      if (fromLink) {
        setSourceFilter(d.module.radar_case_id ? 'radar' : 'daily');
        setDirectionFilter('全部');
        setCategoryFilter('全部');
        setFilter(d.module.status === 'dismissed' ? 'dismissed' : 'active');
      }
      setModuleDetail(d);
    } catch (e) {
      if (detailRequest.current === epoch) {
        setModuleDetail(null);
        setDetailError(e instanceof Error ? e.message : '模块详情加载失败');
        message.error(e instanceof Error ? e.message : '模块详情加载失败');
      }
    }
  }, [message]);

  const refresh = async () => {
    const epoch = detailRequest.current;
    await load();
    if (selectedId && detailRequest.current === epoch) await openModule(selectedId);
  };

  const switchSource = (source: ModuleSource) => {
    ++detailRequest.current;
    setModuleDetail(null);
    setSelectedId(null);
    setDetailError('');
    setSourceFilter(source);
  };

  useEffect(() => {
    const timer = window.setInterval(() => {
      if (document.visibilityState === 'visible') void load(true);
    }, 60000);
    const onVis = () => { if (document.visibilityState === 'visible') void load(true); };
    document.addEventListener('visibilitychange', onVis);
    return () => { window.clearInterval(timer); document.removeEventListener('visibilitychange', onVis); };
  }, [load]);

  useEffect(() => {
    if (openModuleId) void openModule(openModuleId, true);
    return () => { ++detailRequest.current; };
  }, [openModuleId, openModule]);

  // 切换筛选条件后退出批量模式并清空勾选，避免操作到不可见的模块
  useEffect(() => { setCheckedIds([]); setBatchMode(false); }, [filter, directionFilter, categoryFilter, sourceFilter]);

  const copyText = async (text: string, label: string) => {
    try { await navigator.clipboard.writeText(text); message.success(`已复制${label}`); }
    catch { message.warning('浏览器拒绝自动复制，请在文本框中手动全选复制'); }
  };

  const openModulePrompt = (m: { id: string; title: string; is_project?: boolean }) => {
    const text = buildModulePrompt({ baseUrl: location.origin.replace(/\/+$/, ''), moduleId: m.id, moduleTitle: m.title, token: '你的Token', isProject: m.is_project });
    setModulePromptModal({ title: `交给 Agent 的提示词 · ${m.title}`, text });
  };

  const runModuleGroup = async (body: Record<string, unknown>, okMsg: string) => {
    const epoch = detailRequest.current;
    setBusy(true);
    try {
      const r = await v2Req<{ module?: { id: string }; detail?: ModuleDetail }>('/api/v2/modules/group', { method: 'POST', body });
      message.success(okMsg);
      setRenameTarget(null);
      setMergeTarget(null);
      setMoveTarget(null);
      await load();
      if (detailRequest.current !== epoch) return;
      const nextId = r.module?.id;
      if (nextId) await openModule(nextId);
      else if (selectedId) await openModule(selectedId);
    } catch (e) { message.error(e instanceof Error ? e.message : '模块操作失败'); }
    finally { setBusy(false); }
  };

  const runModuleStatus = async (moduleId: string, status: 'unprocessed' | 'processed' | 'archived' | 'dismissed', reason = '') => {
    const epoch = detailRequest.current;
    setBusy(true);
    try {
      const r = await v2Req<{ members_dismissed?: number; members_restored?: number }>(
        '/api/v2/modules/status', { method: 'POST', body: { module_id: moduleId, status, reason } });
      message.success(
        status === 'dismissed'
          ? (r.members_dismissed ? `已标为不考虑，${r.members_dismissed} 条素材移入已处理` : '已标为不考虑')
          : status === 'unprocessed'
            ? (r.members_restored ? `已恢复，${r.members_restored} 条素材回到未处理` : '模块已恢复')
            : '模块状态已更新'
      );
      await load();
      if (selectedId && detailRequest.current === epoch) await openModule(selectedId);
    } catch (e) { message.error(e instanceof Error ? e.message : '模块状态更新失败'); }
    finally { setBusy(false); }
  };

  const dismissModules = async (ids: string[]) => {
    if (!ids.length || busy) return;
    const epoch = detailRequest.current;
    setBusy(true);
    try {
      const r = await v2Req<{ members_dismissed?: number }>(
        '/api/v2/modules/status', { method: 'POST', body: { ids, status: 'dismissed' } });
      message.success(
        (ids.length > 1 ? `已将 ${ids.length} 个模块标为不考虑` : '已标为不考虑')
        + (r.members_dismissed ? `，${r.members_dismissed} 条素材移入已处理` : '')
      );
      setCheckedIds(cur => cur.filter(id => !ids.includes(id)));
      await load();
      if (selectedId && ids.includes(selectedId) && detailRequest.current === epoch) await openModule(selectedId);
    } catch (e) {
      message.error(e instanceof Error ? e.message : '操作失败');
    } finally { setBusy(false); }
  };

  const runProjectKind = async (moduleId: string, isProject: boolean) => {
    if (busy) return;
    const epoch = detailRequest.current;
    setBusy(true);
    try {
      await v2Req('/api/v2/modules/group', { method: 'POST', body: { action: 'project_kind', module_id: moduleId, is_project: isProject } });
      message.success(isProject ? '已设为项目（走蓝海工作流）' : '已设为非项目（不走蓝海工作流）');
      await load();
      if (detailRequest.current === epoch) await openModule(moduleId);
    } catch (e) { message.error(e instanceof Error ? e.message : '修改失败'); }
    finally { setBusy(false); }
  };

  const toggleCheck = (id: string, on: boolean) =>
    setCheckedIds(cur => on ? [...new Set([...cur, id])] : cur.filter(x => x !== id));

  const openClassify = (m: ModuleItem) => {
    setClassifyTarget(m);
    setClassifyDir(m.direction && taxonomy[m.direction] ? m.direction : '待定');
    setClassifyCat(m.category && taxonomy[m.direction || '待定']?.includes(m.category) ? m.category : '未分类');
  };

  const runAutoClassify = async () => {
    setBusy(true);
    try {
      const r = await v2Req<{ scanned: number; updated: number; recognized: number }>('/api/v2/modules/classify', { method: 'POST', body: { action: 'auto' } });
      message.success(`分类完成：扫描 ${r.scanned} 个，更新 ${r.updated} 个，识别出 ${r.recognized} 个`);
      await load();
    } catch (e) { message.error(e instanceof Error ? e.message : '自动分类失败'); }
    finally { setBusy(false); }
  };

  const runSetClassify = async () => {
    if (!classifyTarget) return;
    const epoch = detailRequest.current;
    setBusy(true);
    try {
      await v2Req('/api/v2/modules/classify', { method: 'POST', body: { action: 'set', module_id: classifyTarget.id, direction: classifyDir, category: classifyCat } });
      message.success('分类已更新');
      setClassifyTarget(null);
      await load();
      if (selectedId && detailRequest.current === epoch) await openModule(classifyTarget.id);
    } catch (e) { message.error(e instanceof Error ? e.message : '分类保存失败'); }
    finally { setBusy(false); }
  };

  const runRecluster = () => {
    modal.confirm({
      title: '重新按主题分组？',
      content: '只重排未处理的模块与消息，已处理、已拆任务或手动改过的分组不动。',
      okText: '重新分组',
      cancelText: '取消',
      onOk: async () => {
        setBusy(true);
        try {
          const r = await v2Req<{ modules_created: number; items_assigned: number; items_total: number }>('/api/v2/modules/recluster', { method: 'POST', body: {} });
          message.success(`聚类完成：新建 ${r.modules_created} 个模块，分配 ${r.items_assigned} 条素材`);
          await load();
          ++detailRequest.current;
          setModuleDetail(null);
          setSelectedId(null);
        } catch (e) { message.error(e instanceof Error ? e.message : '重新聚类失败'); }
        finally { setBusy(false); }
      },
    });
  };

  const runAiOrganize = () => {
    modal.confirm({
      title: '用 AI 重新整理未处理灵感？',
      content: 'AI 会先逐张识别图片、结合已转写视频摘要和原文做意图归并（不生成单条模块），并默认判定项目/非项目。只重建「未处理 + 自动/AI分组 + 未关联任务」的模块，原始消息不删除。约需 1–3 分钟。',
      okText: '开始 AI 整理',
      cancelText: '取消',
      onOk: async () => {
        setAiBusy(true);
        const hide = message.loading('AI 正在阅读并整理全部未处理素材，请勿关闭页面…', 0);
        try {
          const r = await v2Req<{
            items: number; modules_created: number; dissolved_modules: number;
            repaired?: number; skipped_locked?: number; model?: string;
            is_project_modules?: number; is_non_project_modules?: number;
            vision?: { newly_understood_items?: number };
          }>('/api/v2/modules/ai-organize', { method: 'POST', body: {} });
          hide();
          message.success(`AI 整理完成：${r.items} 条素材归为 ${r.modules_created} 个模块（无单条组；项目 ${r.is_project_modules ?? '-'} · 非项目 ${r.is_non_project_modules ?? '-'}）`
            + (r.vision?.newly_understood_items ? `，新识别图片素材 ${r.vision.newly_understood_items} 条` : ''));
          await load();
          ++detailRequest.current;
          setModuleDetail(null);
          setSelectedId(null);
        } catch (e) {
          hide();
          message.error(e instanceof Error ? e.message : 'AI 整理失败');
        } finally { setAiBusy(false); }
      },
    });
  };

  const dismissedCount = modules.filter(m => m.status === 'dismissed').length;
  const dirs = Object.keys(taxonomy);
  const catOptions = (directionFilter === '全部' ? dirs.flatMap(d => taxonomy[d]) : taxonomy[directionFilter] || []);
  const visible = modules.filter(m =>
    (filter === 'active' ? m.status !== 'dismissed' : m.status === 'dismissed')
    && (directionFilter === '全部' || (m.direction || '待定') === directionFilter)
    && (categoryFilter === '全部' || m.category === categoryFilter)
  );
  const firstVisible = visible[0]?.id;
  useEffect(() => { if (!selectedId && firstVisible && !detailError) void openModule(firstVisible); }, [selectedId, firstVisible, detailError, openModule]);
  const visibleIds = visible.map(m => m.id);
  const allChecked = visibleIds.length > 0 && visibleIds.every(id => checkedIds.includes(id));
  const someChecked = !allChecked && visibleIds.some(id => checkedIds.includes(id));
  const toggleAll = (on: boolean) =>
    setCheckedIds(cur => on ? [...new Set([...cur, ...visibleIds])] : cur.filter(id => !visibleIds.includes(id)));

  const toolbar = (
    <div className="qm-toolbar">
      <div className="qm-filters">
        {!hideSourceFilter && <Select size="small" aria-label="灵感来源" value={sourceFilter} onChange={switchSource}
          options={[{value:'all',label:'全部来源'},{value:'daily',label:'日常灵感'},{value:'radar',label:'创业雷达'}]} />}
        <div className="qm-cats">
          {['全部', ...dirs].map(d => {
            const n = d === '全部' ? modules.filter(m => filter === 'active' ? m.status !== 'dismissed' : m.status === 'dismissed').length
              : modules.filter(m => (filter === 'active' ? m.status !== 'dismissed' : m.status === 'dismissed') && (m.direction || '待定') === d).length;
            return <button key={d} aria-pressed={directionFilter === d} onClick={() => { setDirectionFilter(d); setCategoryFilter('全部'); }}>{d}<small>{n}</small></button>;
          })}
        </div>
        <Select size="small" className="qm-cat-select" allowClear placeholder="全部分类" value={categoryFilter === '全部' ? undefined : categoryFilter}
          onChange={v => { setCategoryFilter(v || '全部'); }}
          options={catOptions.map(c => ({ value: c, label: c }))} />
        <div className="qm-filter">
          <button aria-pressed={filter === 'active'} onClick={() => setFilter('active')}>有效 {modules.length - dismissedCount}</button>
          <button aria-pressed={filter === 'dismissed'} onClick={() => setFilter('dismissed')}>不考虑 {dismissedCount}</button>
        </div>
      </div>
      <div className="qm-actions">
        <Button size="small" type="primary" ghost icon={<ThunderboltOutlined />}
          loading={aiBusy} onClick={runAiOrganize}>
          {aiBusy ? '整理中…' : 'AI 智能整理'}
        </Button>
        <Dropdown trigger={['click']} menu={{
          items: [
            { key: 'kw', label: '关键词分类', disabled: busy, onClick: () => void runAutoClassify() },
            { key: 'recluster', label: '词面重新分组', disabled: busy, onClick: runRecluster },
          ],
        }}>
          <Button size="small" icon={<MoreOutlined />} loading={busy}>更多</Button>
        </Dropdown>
        <Tooltip title="刷新">
          <Button size="small" type="text" icon={<ReloadOutlined spin={loading} />} aria-label="刷新" onClick={() => void refresh()} />
        </Tooltip>
      </div>
    </div>
  );

  return (
    <div className="qm-root">
      {detailError && <Alert type="error" showIcon message={detailError} action={selectedId && <Button size="small" onClick={() => void openModule(selectedId, !moduleDetail && selectedId === openModuleId)}>重试详情</Button>} style={{ marginBottom: 8, flexShrink: 0 }} />}
      {error && <Alert type="error" showIcon message={error} action={<Button size="small" onClick={() => void load()}>重试</Button>} style={{ marginBottom: 8, flexShrink: 0 }} />}
      {toolbarSlot ? createPortal(toolbar, toolbarSlot) : toolbar}
      <div className="qm-split">
        <div className="qm-list">
          {filter === 'active' && !!visible.length && (
            <div className="qm-list-bar">
              {batchMode ? (<>
                <Checkbox checked={allChecked} indeterminate={someChecked}
                  onChange={e => toggleAll(e.target.checked)}>全选</Checkbox>
                <span className="qm-bar-spacer" />
                <Button size="small" danger disabled={!checkedIds.length} loading={busy}
                  onClick={() => void dismissModules(checkedIds)}>
                  不考虑{checkedIds.length ? `（${checkedIds.length}）` : ''}
                </Button>
                <Button size="small" type="text"
                  onClick={() => { setBatchMode(false); setCheckedIds([]); }}>完成</Button>
              </>) : (
                <>
                  <span className="qm-bar-spacer" />
                  <Button size="small" onClick={() => setBatchMode(true)}>批量操作</Button>
                </>
              )}
            </div>
          )}
          {visible.map(m => {
            const checked = checkedIds.includes(m.id);
            return (
            <div key={m.id} role="button" tabIndex={0}
              aria-current={selectedId === m.id && !batchMode ? 'true' : undefined}
              className={'qm-row'
                + (selectedId === m.id && !batchMode ? ' is-selected' : '')
                + (m.status === 'dismissed' ? ' is-dismissed' : '')
                + (batchMode ? ' is-batch' : '')
                + (checked ? ' is-checked' : '')}
              onClick={() => {
                if (batchMode) toggleCheck(m.id, !checked);
                else void openModule(m.id);
              }}
              onKeyDown={e => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  if (batchMode) toggleCheck(m.id, !checked);
                  else void openModule(m.id);
                }
              }}>
              {batchMode && (
                <Checkbox className="qm-row-check" checked={checked}
                  onClick={e => e.stopPropagation()}
                  onChange={e => toggleCheck(m.id, e.target.checked)} />
              )}
              <div className="qm-row-body">
                <div className="qm-row-top"><ModuleStatusTag status={m.status} />{m.radar_case_id && <Tag color="purple">创业雷达</Tag>}<span className="qm-row-count">{m.member_count} 条</span></div>
                <div className="qm-row-title">{m.title}</div>
                <div className="qm-row-sub">{m.direction || '待定'} · {m.category || '未分类'}{!!m.linked_quest_count ? ' · ' + m.linked_quest_count + ' 个任务' : ''}</div>
              </div>
            </div>
            );
          })}
          {!visible.length && <div className="qm-empty">{loading ? '正在加载模块…' : '没有符合条件的已加载模块'}</div>}
          {hasMore && <div style={{padding:12,textAlign:'center'}}><Button size="small" loading={loading} onClick={() => void loadMore()}>加载更多模块</Button><div className="qm-row-sub">已加载 {items.length} 条，筛选计数仅含已加载模块</div></div>}
        </div>
          {moduleDetail ? (<>
            {/* 中栏：组成该模块的原始素材（收件箱记录） */}
            <div className="qm-col qm-col-source">
              <div className="qm-col-head">
                <div className="qm-col-title">
                  <h2>{moduleDetail.module.title}</h2>
                  <div className="qm-col-meta">
                    <ModuleStatusTag status={moduleDetail.module.status} />
                    {moduleDetail.module.radar_case_id && <Tag color="purple">创业雷达 · 人工审核</Tag>}
                    <Tag color={moduleDetail.module.is_project === false ? 'default' : 'blue'}>{moduleDetail.module.is_project === false ? '非项目' : '项目'}</Tag>
                    <span>原始素材 {moduleDetail.members.length} 条{selectedMembers.length ? ` · 已选 ${selectedMembers.length}` : ''}</span>
                    {!!moduleDetail.notice && (
                      <Tooltip title={moduleDetail.notice}><InfoCircleOutlined className="qm-notice-icon" aria-label="素材安全提示" /></Tooltip>
                    )}
                  </div>
                </div>
                {!moduleDetail.module.radar_case_id && <Space wrap>
                  <Button size="small" disabled={!selectedMembers.length || busy} onClick={() => { setMoveTarget(moduleDetail.module); setMoveInto(undefined); }}>移动选中</Button>
                  <Button size="small" disabled={!selectedMembers.length || busy}
                    onClick={() => {
                      const ids = [...selectedMembers];
                      modal.confirm({
                        title: `把选中的 ${ids.length} 条成员拆出成新模块？`, okText: '拆出', cancelText: '取消',
                        onOk: async () => { await runModuleGroup({ action: 'split', module_id: moduleDetail.module.id, inspiration_ids: ids }, '已拆出新模块'); setSelectedMembers([]); },
                      });
                    }}>拆出新模块</Button>
                </Space>}
              </div>
              <div className="qb-mod-member-list">
                {moduleDetail.module.radar_case_id && <Alert type="warning" showIcon message={moduleDetail.radar_gate?.mode === 'observation' ? '待验证 '+(moduleDetail.radar_gate.evidence_level || '')+'（提交者判断，非实锤）：'+ moduleDetail.radar_gate.reason : moduleDetail.radar_gate?.eligible !== true && moduleDetail.radar_gate?.eligible !== false ? "门禁信息未加载，禁止确认项目或拆任务。" : moduleDetail.radar_gate?.eligible === false ? "证据失效／变更：" + moduleDetail.radar_gate.reason + "。禁止拆任务，保留历史待核查。" : "通过结构门禁，未核实真实性与盈利。人工核读原证据，确认项目并设为已处理后，才可委托 Agent 拆任务。"} description={moduleDetail.radar_gate?.mode === 'observation' ? <><div>证据缺口：{moduleDetail.radar_gate.gaps?.join('；')}</div><div>下一步：{moduleDetail.radar_gate.next_check}</div></> : undefined} style={{marginBottom:12}} />}
                {moduleDetail.members.map(m => (
                  <div key={m.id} className="qb-mod-member">
                    <div className="qb-mod-member-head">
                      <Checkbox checked={selectedMembers.includes(m.id)}
                        onChange={e => setSelectedMembers(cur => e.target.checked ? [...new Set([...cur, m.id])] : cur.filter(x => x !== m.id))} />
                      <Tag>{m.kind === 'radar' ? '创业雷达证据' : m.kind === 'image' || m.kind === 'file' || m.kind === 'image_followup' ? '图片/文件' : m.kind === 'video' || m.kind === 'video_followup' ? '视频链接' : m.kind === 'post' ? '富文本' : '文本'}</Tag>
                      <b>{m.title}</b>
                      <span className="qb-mod-time">{new Date(m.source_created_at).toLocaleString('zh-CN', { hour12: false })}</span>
                      <Tag color={m.triage_status === 'unprocessed' ? 'blue' : m.triage_status === 'landed' ? 'green' : m.triage_status === 'draft_pending' ? 'orange' : 'default'}>{TRIAGE_LABEL[m.triage_status] || m.triage_status}</Tag>
                    </div>
                    {!!m.detail && m.detail.trim() !== (m.title || '').trim() && <pre className="qb-pre qb-member-detail">{m.kind !== 'radar' && m.detail.length > 1200 ? m.detail.slice(0, 1200) + '…' : m.detail}</pre>}
                    {!!m.attachment_urls?.length && (
                      <div className="qb-member-imgs">
                        <Image.PreviewGroup>
                          {m.attachment_urls.map(u => <Image key={u} width={110} height={110} src={u} alt="模块素材图片" style={{ objectFit: 'cover', borderRadius: 6, border: '1px solid #e5e7ec' }} />)}
                        </Image.PreviewGroup>
                      </div>
                    )}
                    {!!m.image_insight && (
                      <div className="qm-insight-box"><b>图片识别</b>{m.image_insight}</div>
                    )}
                    {!!m.urls?.length && <div>{m.urls.map(u => <div key={u}><a href={u} target="_blank" rel="noreferrer">{u} ↗</a></div>)}</div>}
                    {!!m.video_summaries?.length && m.video_summaries.map((v, idx) => (
                      <div key={idx} className="qm-video-note">
                        <b>视频摘要{v.title ? ` · ${v.title}` : ''}</b>
                        <p>{v.summary}</p>
                      </div>
                    ))}
                  </div>
                ))}
              </div>
            </div>

            {/* 右栏：操作 + 信息 */}
            <div className="qm-col qm-col-side">
              {moduleDetail.module.status === 'dismissed' && !!moduleDetail.module.dismiss_reason && (
                <Alert type="warning" showIcon message={'不考虑的原因：' + moduleDetail.module.dismiss_reason} style={{ marginBottom: 12 }} />
              )}

              <section className="qm-side-section">
                <h4>操作</h4>
                <div className="qm-action-grid">
                  <Button onClick={() => openClassify(moduleDetail.module)}>改分类</Button>
                  <Button onClick={() => { setRenameTarget(moduleDetail.module); setRenameTitle(moduleDetail.module.title); setRenameSummary(moduleDetail.module.summary); }}>改名/摘要</Button>
                  {!moduleDetail.module.radar_case_id && <Button onClick={() => { setMergeTarget(moduleDetail.module); setMergeInto(undefined); }}>合并模块</Button>}
                  <Button disabled={!!moduleDetail.module.radar_case_id && (moduleDetail.module.status !== 'processed' || !moduleDetail.module.is_project || moduleDetail.radar_gate?.eligible !== true)} type={moduleDetail.module.status === 'unprocessed' ? 'primary' : 'default'} icon={<CopyOutlined />} onClick={() => openModulePrompt(moduleDetail.module)}>Agent 提示词</Button>
                </div>
                <div className="qm-status-row">
                  <span className="qm-side-label">状态</span>
                  {(['unprocessed', 'processed', 'archived'] as const).map(st => (
                    <Button key={st} size="small" disabled={moduleDetail.module.status === st || busy}
                      onClick={() => modal.confirm({
                        title: `把模块设为「${MODULE_STATUS_LABEL[st].text}」？`,
                        okText: '确认', cancelText: '取消',
                        onOk: () => runModuleStatus(moduleDetail.module.id, st),
                      })}>{MODULE_STATUS_LABEL[st].text}</Button>
                  ))}
                  {moduleDetail.module.status === 'dismissed'
                    ? <Button size="small" disabled={busy} onClick={() => void runModuleStatus(moduleDetail.module.id, 'unprocessed')}>恢复</Button>
                    : <Button size="small" danger disabled={busy} onClick={() => void dismissModules([moduleDetail.module.id])}>不考虑</Button>}
                </div>
                <div className="qm-status-row" style={{ marginTop: 8 }}>
                  <span className="qm-side-label">类型</span>
                  <Button size="small" type={moduleDetail.module.is_project !== false ? 'primary' : 'default'}
                    ghost={moduleDetail.module.is_project !== false} disabled={busy || (!!moduleDetail.module.radar_case_id && moduleDetail.radar_gate?.eligible !== true)}
                    onClick={() => void runProjectKind(moduleDetail.module.id, true)}>项目·走蓝海</Button>
                  <Button size="small" type={moduleDetail.module.is_project === false ? 'primary' : 'default'} disabled={busy}
                    onClick={() => void runProjectKind(moduleDetail.module.id, false)}>非项目</Button>
                </div>
              </section>

              <section className="qm-side-section">
                <h4>信息</h4>
                <div className="qm-kv-list">
                  <div className="qm-kv"><span>分类</span><b>{moduleDetail.module.direction || '待定'} · {moduleDetail.module.category || '未分类'}</b></div>
                  <div className="qm-kv"><span>成员</span><div>{moduleDetail.module.member_count} 条<small>文本 {moduleDetail.module.text_count} · 图 {moduleDetail.module.image_count} · 链 {moduleDetail.module.link_count}</small></div></div>
                  <div className="qm-kv"><span>聚类</span><b>{moduleDetail.module.clustered_by || 'auto'}</b></div>
                  <div className="qm-kv"><span>更新</span><b>{new Date(moduleDetail.module.updated_at).toLocaleString('zh-CN', { hour12: false })}</b></div>
                </div>
                {!!moduleDetail.module.summary && <p className="qm-summary">{moduleDetail.module.summary}</p>}
                {!!moduleDetail.module.keywords?.length && (
                  <div className="qm-keywords">{moduleDetail.module.keywords.map(k => <Tag key={k}>{k}</Tag>)}</div>
                )}
              </section>

              <section className="qm-side-section">
                <h4>关联任务（{moduleDetail.quests.length}）</h4>
                {!moduleDetail.quests.length ? <p className="qm-side-empty">尚未从该模块产出任务草稿</p> : moduleDetail.quests.map(q => (
                  <div key={q.id} className="qb-dep-row">
                    <a href={'/quests?quest=' + encodeURIComponent(q.id)}>{q.title}</a>
                    <Space size={4}><Tag color={STATUS_LABEL[q.status]?.color}>{STATUS_LABEL[q.status]?.text || q.status}</Tag>{q.claimed_by && <Tag>领取：{q.claimed_by}</Tag>}</Space>
                  </div>
                ))}
              </section>
            </div>
          </>) : (
            <div className="qm-col qm-col-placeholder qm-empty">从左侧选择一个模块查看内容</div>
          )}
      </div>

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

      <Modal title={classifyTarget ? `分类 · ${classifyTarget.title}` : '分类'} open={!!classifyTarget} onCancel={() => setClassifyTarget(null)}
        confirmLoading={busy} okText="保存" cancelText="取消" onOk={() => void runSetClassify()}>
        <div style={{ display: 'grid', gap: 10 }}>
          <Select placeholder="方向" value={classifyDir} onChange={v => { setClassifyDir(v); setClassifyCat(taxonomy[v]?.[0] || '未分类'); }}
            options={Object.keys(taxonomy).map(d => ({ value: d, label: d }))} />
          <Select placeholder="细分类型" value={classifyCat} onChange={setClassifyCat}
            options={(taxonomy[classifyDir] || []).map(c => ({ value: c, label: c }))} />
        </div>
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
