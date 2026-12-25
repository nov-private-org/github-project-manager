import { useCallback, useEffect, useRef, useState } from 'react';
import { Alert, App, Button, Drawer, Empty, Spin, Tag } from 'antd';
import {
  CloseOutlined, ExperimentOutlined, MenuOutlined, ProjectOutlined,
  RadarChartOutlined, ReloadOutlined, RightOutlined, ThunderboltOutlined,
} from '@ant-design/icons';
import { v2Req, type ModuleDetail, type ModuleItem, type Quest } from '../v2';
import { includeLocatedModule, useModulePages } from './useModulePages';
import './MobileApp.css';

type SectionKey = 'radar' | 'quests' | 'ideas' | 'cases';
const SECTIONS: { key: SectionKey; label: string; desc: string; icon: React.ReactNode }[] = [
  { key: 'radar', label: '创业雷达待审', desc: '人工核读证据后决定项目/不考虑', icon: <RadarChartOutlined /> },
  { key: 'quests', label: '待审批任务', desc: '审批 Agent 提交的任务草稿', icon: <ProjectOutlined /> },
  { key: 'ideas', label: '灵感模块', desc: '日常灵感与素材', icon: <ThunderboltOutlined /> },
  { key: 'cases', label: '创业案例', desc: '公开来源案例档', icon: <ExperimentOutlined /> },
];
const MODULE_STATUS: Record<string, { text: string; color: string }> = {
  unprocessed: { text: '未处理', color: 'orange' }, processed: { text: '已处理', color: 'green' },
  archived: { text: '已归档', color: 'default' }, dismissed: { text: '不考虑', color: 'default' },
};
type CaseRow = { id: string; title: string; topic: string; use: string; reason: string; next_check: string; sources: { id: string; label: string; url: string; role: string; access: string; observed_at: string }[]; claims: { subject: string; metric: string; value: number | null; currency: string | null; period: string; verified: string; note: string; source_id: string }[]; market?: { eligible?: boolean; checks?: Record<string, boolean>; evaluated_at?: string } };

export default function MobileApp() {
  const { message, modal } = App.useApp();
  const [section, setSection] = useState<SectionKey>('radar');
  const [menuOpen, setMenuOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [located, setLocated] = useState<ModuleItem | null>(null);
  const [linkPending, setLinkPending] = useState(() => !!new URLSearchParams(location.search).get('module'));
  const [detailError, setDetailError] = useState('');
  const [failedDetail, setFailedDetail] = useState<{id:string; fromLink:boolean} | null>(null);
  const detailRequest = useRef(0);
  const deepLinkId = new URLSearchParams(location.search).get('module');
  const moduleSource = linkPending ? null : section === 'radar' ? 'radar' : section === 'ideas' ? 'daily' : null;
  const modulePages = useModulePages(moduleSource);
  const modules = includeLocatedModule(modulePages.items, located, moduleSource);
  const [quests, setQuests] = useState<Quest[]>([]);
  const [cases, setCases] = useState<CaseRow[]>([]);
  const [detail, setDetail] = useState<ModuleDetail | null>(null);
  const [questDetail, setQuestDetail] = useState<Quest | null>(null);
  const [caseDetail, setCaseDetail] = useState<CaseRow | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async (silent = false) => {
    if (section === 'radar' || section === 'ideas') { await modulePages.load(silent); return; }
    if (!silent) setLoading(true);
    setError('');
    try {
      if (section === 'quests') {
        const r = await v2Req<{ quests: Quest[] }>('/api/v2/quests?status=pending_approval&limit=100');
        setQuests(r.quests || []);
      } else if (section === 'cases') {
        const r = await v2Req<{ items: CaseRow[] }>('/api/v2/research/cases?limit=50&offset=0');
        setCases(r.items || []);
      }
    } catch (e) { setError(e instanceof Error ? e.message : '加载失败'); }
    finally { setLoading(false); }
  }, [section, modulePages.load]);

  useEffect(() => { if (section === 'quests' || section === 'cases') void load(); }, [section, load]);

  const openModule = useCallback(async (id: string, fromLink = false) => {
    const epoch = ++detailRequest.current;
    setDetailError('');
    setFailedDetail(null);
    setDetail(prev => prev?.module.id === id ? prev : null);
    try {
      const d = await v2Req<ModuleDetail>(`/api/v2/modules/${encodeURIComponent(id)}`);
      if (detailRequest.current !== epoch) return;
      if (d.module.id !== id) throw new Error('模块详情与请求不一致');
      if (fromLink) {
        setSection(d.module.radar_case_id ? 'radar' : 'ideas');
        setLocated(d.module);
      } else setLocated(prev => prev?.id === id ? d.module : prev);
      setDetail(d);
    } catch (e) {
      if (detailRequest.current === epoch) {
        setDetail(null);
        setFailedDetail({id, fromLink});
        setDetailError(e instanceof Error ? e.message : '详情加载失败');
        message.error(e instanceof Error ? e.message : '详情加载失败');
      }
    } finally {
      if (fromLink && detailRequest.current === epoch) setLinkPending(false);
    }
  }, [message]);
  useEffect(() => {
    if (deepLinkId) void openModule(deepLinkId, true);
    return () => { ++detailRequest.current; };
  }, [deepLinkId, openModule]);
  const closeDetail = () => { ++detailRequest.current; setDetail(null); };
  const switchSection = (next: SectionKey) => {
    closeDetail();
    setLocated(null);
    setLinkPending(false);
    setDetailError('');
    setFailedDetail(null);
    setError('');
    setSection(next);
    setMenuOpen(false);
  };
  const openQuest = async (q: Quest) => {
    try {
      const d = await v2Req<{ quest: Quest }>(`/api/v2/quests/${encodeURIComponent(q.id)}`);
      setQuestDetail(d.quest || q);
    } catch { setQuestDetail(q); }
  };
  const refreshDetail = async (id: string) => {
    await openModule(id);
    await load();
  };
  const moduleAction = async (kind: 'project' | 'processed' | 'unprocessed' | 'dismissed') => {
    if (!detail || busy) return;
    const epoch = detailRequest.current;
    setBusy(true);
    try {
      if (kind === 'project') await v2Req('/api/v2/modules/group', { method: 'POST', body: { action: 'project_kind', module_id: detail.module.id, is_project: true } });
      else await v2Req('/api/v2/modules/status', { method: 'POST', body: { module_id: detail.module.id, status: kind, ...(kind === 'dismissed' ? { reason: '手机端人工不考虑' } : {}) } });
      message.success(kind === 'project' ? '已设为项目（走蓝海）' : '模块状态已更新');
      if (detailRequest.current === epoch) await refreshDetail(detail.module.id);
    } catch (e) { message.error(e instanceof Error ? e.message : '操作失败'); }
    finally { setBusy(false); }
  };
  const approveQuest = async (q: Quest, decision: 'approve' | 'reject') => {
    if (busy) return;
    setBusy(true);
    try {
      await v2Req('/api/v2/quests/approve', { method: 'POST', body: { ids: [q.id], decision } });
      message.success(decision === 'approve' ? '已批准入池' : '已驳回');
      setQuestDetail(null);
      await load(true);
    } catch (e) { message.error(e instanceof Error ? e.message : '审批失败'); }
    finally { setBusy(false); }
  };

  const showingModules = section === 'radar' || section === 'ideas';
  const listLoading = showingModules ? modulePages.loading || linkPending : loading;
  const listError = showingModules ? modulePages.error : error;
  const current = SECTIONS.find(s => s.key === section)!;
  const statusTag = (s: string) => { const m = MODULE_STATUS[s] || { text: s, color: 'default' }; return <Tag color={m.color}>{m.text}</Tag>; };

  return (
    <div className="mob-root">
      <header className="mob-header">
        <a className="mob-brand" href="/m" aria-label="Repo Board 手机版">Repo Board</a>
        <div className="mob-head-title">{current.label}</div>
        <Button className="mob-menu-btn" type="text" aria-label="打开菜单" icon={<MenuOutlined />} onClick={() => setMenuOpen(true)} />
      </header>

      <main className="mob-main">
        <div className="mob-toolbar">
          <div><h1>{current.label}</h1><p>{current.desc}</p></div>
          <Button icon={<ReloadOutlined spin={listLoading} />} aria-label="刷新" onClick={() => void load()} />
        </div>
        {detailError && <Alert type="error" showIcon message={detailError} action={failedDetail && <Button size="small" onClick={() => { if (failedDetail.fromLink) setLinkPending(true); void openModule(failedDetail.id, failedDetail.fromLink); }}>重试详情</Button>} style={{ marginBottom: 10 }} />}
        {listError && <Alert type="error" showIcon message={listError} action={<Button size="small" onClick={() => void load()}>重试</Button>} style={{ marginBottom: 10 }} />}

        {(section === 'radar' || section === 'ideas') && (
          listLoading && !modules.length ? <div className="mob-center"><Spin /></div> :
          !modules.length ? <Empty description={section === 'radar' ? '暂无待人工审的创业雷达候选' : '暂无灵感模块'} /> :
          <div className="mob-list">
            {modules.map(m => (
              <button key={m.id} type="button" className="mob-card" onClick={() => void openModule(m.id)}>
                <div className="mob-card-top">{statusTag(m.status)}{m.radar_case_id && <Tag color="purple">创业雷达</Tag>}{m.is_project === false && <Tag>非项目</Tag>}<span className="mob-muted">{m.member_count} 条</span></div>
                <b className="mob-card-title">{m.title}</b>
                <span className="mob-card-sub">{m.direction || '待定'} · {m.category || '未分类'}</span>
                <RightOutlined className="mob-arrow" />
              </button>
            ))}
          </div>
        )}

        {showingModules && modulePages.hasMore && <Button block style={{ marginTop: 12 }} loading={modulePages.loading} onClick={() => void modulePages.loadMore()}>加载更多模块（已加载 {modulePages.items.length} 条）</Button>}

        {section === 'quests' && (
          loading && !quests.length ? <div className="mob-center"><Spin /></div> :
          !quests.length ? <Empty description="没有待审批任务" /> :
          <div className="mob-list">
            {quests.map(q => (
              <button key={q.id} type="button" className="mob-card" onClick={() => void openQuest(q)}>
                <div className="mob-card-top"><Tag color="orange">待审批</Tag><Tag>{q.quest_type === 'main' ? '主线' : '支线'}</Tag><span className="mob-muted">{q.project}</span></div>
                <b className="mob-card-title">{q.title}</b>
                <span className="mob-card-sub">{q.deliverable_desc}</span>
                <div className="mob-card-actions" onClick={e => e.stopPropagation()}>
                  <Button size="small" type="primary" loading={busy} onClick={() => void approveQuest(q, 'approve')}>批准</Button>
                  <Button size="small" danger loading={busy} onClick={() => modal.confirm({ title: '驳回该任务草稿？', okText: '驳回', cancelText: '取消', onOk: () => approveQuest(q, 'reject') })}>驳回</Button>
                </div>
              </button>
            ))}
          </div>
        )}

        {section === 'cases' && (
          loading && !cases.length ? <div className="mob-center"><Spin /></div> :
          !cases.length ? <Empty description="暂无研究案例" /> :
          <div className="mob-list">
            {cases.map(c => (
              <button key={c.id} type="button" className="mob-card" onClick={() => setCaseDetail(c)}>
                <div className="mob-card-top"><Tag color={c.use === 'pilot' ? 'green' : 'default'}>{c.use === 'pilot' ? '小试' : c.use === 'pass' ? '不跟' : '科普'}</Tag><Tag>{c.topic}</Tag></div>
                <b className="mob-card-title">{c.title}</b>
                <span className="mob-card-sub">{c.reason.slice(0, 90)}</span>
                <RightOutlined className="mob-arrow" />
              </button>
            ))}
          </div>
        )}
      </main>

      <Drawer open={menuOpen} onClose={() => setMenuOpen(false)} placement="right" width="min(86vw, 340px)" title="菜单" styles={{ body: { padding: 12 } }}>
        <div className="mob-menu">
          {SECTIONS.map(s => (
            <button key={s.key} type="button" className={'mob-menu-item' + (s.key === section ? ' is-active' : '')} onClick={() => switchSection(s.key)}>
              <span className="mob-menu-icon">{s.icon}</span>
              <span><b>{s.label}</b><small>{s.desc}</small></span>
            </button>
          ))}
          <div className="mob-menu-sep">桌面端功能</div>
          {[
            ['视频提取', '/video'], ['备稿中心', '/drafts'], ['创业雷达', '/radar#radar'], ['仓库看板', '/?view=table'], ['完整工作台', '/'],
          ].map(([label, href]) => (
            <a key={href} className="mob-menu-link" href={href}><span>{label}</span><RightOutlined /></a>
          ))}
        </div>
      </Drawer>

      <Drawer open={!!detail} onClose={closeDetail} placement="right" width="100%" title={detail?.module.radar_case_id ? '创业雷达 · 人工审核' : '模块详情'} extra={<Button type="text" icon={<CloseOutlined />} onClick={closeDetail} aria-label="关闭详情" />}>
        {detail && (
          <div className="mob-detail">
            <div className="mob-card-top">{statusTag(detail.module.status)}{detail.module.radar_case_id && <Tag color="purple">创业雷达</Tag>}<Tag>{detail.module.is_project === false ? '非项目' : '项目'}</Tag></div>
            <h2>{detail.module.title}</h2>
            {detail.module.radar_case_id && (
              <Alert type="warning" showIcon message={detail.radar_gate?.mode === 'observation' ? '待验证 '+(detail.radar_gate.evidence_level || '')+'（提交者判断，非实锤）：'+ detail.radar_gate.reason : detail.radar_gate?.eligible !== true && detail.radar_gate?.eligible !== false ? "门禁信息未加载，禁止确认项目或拆任务。" : detail.radar_gate?.eligible === false ? '证据失效／变更：' + detail.radar_gate.reason + '。禁止拆任务，保留历史待核查。' : '通过结构门禁，未核实真实性与盈利。人工核读原证据后确认项目并设为已处理。'} description={detail.radar_gate?.mode === 'observation' ? <><div>证据缺口：{detail.radar_gate.gaps?.join('；')}</div><div>下一步：{detail.radar_gate.next_check}</div></> : undefined} style={{ marginBottom: 10 }} />
            )}
            {detail.module.radar_case_id && (
              <div className="mob-detail-actions">
                <Button type="primary" loading={busy} disabled={detail.radar_gate?.eligible !== true} onClick={() => void moduleAction('project')}>项目·走蓝海</Button>
                <Button loading={busy} disabled={detail.module.status === 'processed' || (detail.module.is_project === true && detail.radar_gate?.eligible !== true)} onClick={() => void moduleAction('processed')}>标为已处理</Button>
                <Button loading={busy} onClick={() => modal.confirm({ title: '标为「不考虑」？', okText: '不考虑', cancelText: '取消', onOk: () => moduleAction('dismissed') })}>不考虑</Button>
                {detail.module.status !== 'unprocessed' && <Button loading={busy} onClick={() => void moduleAction('unprocessed')}>恢复未处理</Button>}
              </div>
            )}
            <div className="mob-section-label">原始素材（{detail.members.length} 条）</div>
            {detail.members.map(m => (
              <div key={m.id} className="mob-evidence">
                <div className="mob-card-top"><Tag>{m.kind === 'radar' ? '雷达证据' : m.kind}</Tag><span className="mob-muted">{new Date(m.source_created_at).toLocaleString('zh-CN', { hour12: false })}</span></div>
                <b>{m.title}</b>
                {!!m.detail && <pre>{m.detail}</pre>}
                {!!m.video_summaries?.length && m.video_summaries.map((v, i) => <div key={i} className="mob-video"><b>视频摘要 · {v.title}</b><p>{v.summary}</p></div>)}
              </div>
            ))}
            {!!detail.quests.length && <><div className="mob-section-label">关联任务（{detail.quests.length}）</div>{detail.quests.map(q => <div key={q.id} className="mob-evidence"><b>{q.title}</b><span className="mob-muted">{q.status}</span></div>)}</>}
          </div>
        )}
      </Drawer>

      <Drawer open={!!questDetail} onClose={() => setQuestDetail(null)} placement="right" width="100%" title="任务详情">
        {questDetail && (
          <div className="mob-detail">
            <div className="mob-card-top"><Tag color="orange">{questDetail.status}</Tag><Tag>{questDetail.quest_type === 'main' ? '主线' : '支线'}</Tag><Tag>{questDetail.project}</Tag></div>
            <h2>{questDetail.title}</h2>
            <div className="mob-kv"><span>动作</span><p>{questDetail.instruction}</p></div>
            <div className="mob-kv"><span>验收</span><p>{questDetail.acceptance}</p></div>
            <div className="mob-kv"><span>交付</span><p>{questDetail.deliverable_type} · {questDetail.deliverable_desc}</p></div>
            <div className="mob-detail-actions">
              <Button type="primary" loading={busy} onClick={() => void approveQuest(questDetail, 'approve')}>批准入池</Button>
              <Button danger loading={busy} onClick={() => modal.confirm({ title: '驳回该任务草稿？', okText: '驳回', cancelText: '取消', onOk: () => approveQuest(questDetail, 'reject') })}>驳回</Button>
            </div>
          </div>
        )}
      </Drawer>

      <Drawer open={!!caseDetail} onClose={() => setCaseDetail(null)} placement="right" width="100%" title="创业案例">
        {caseDetail && (
          <div className="mob-detail">
            <div className="mob-card-top"><Tag>{caseDetail.use}</Tag><Tag>{caseDetail.topic}</Tag></div>
            <h2>{caseDetail.title}</h2>
            <div className="mob-kv"><span>结论</span><p>{caseDetail.reason}</p></div>
            <div className="mob-kv"><span>下一步</span><p>{caseDetail.next_check}</p></div>
            <div className="mob-section-label">来源</div>
            {caseDetail.sources.map(s => <div key={s.id} className="mob-evidence"><div className="mob-card-top"><Tag>{s.role}</Tag><Tag>{s.access}</Tag><span className="mob-muted">{s.observed_at}</span></div><a href={s.url} target="_blank" rel="noreferrer">{s.label}</a></div>)}
            <div className="mob-section-label">数字口径</div>
            {caseDetail.claims.map((c, i) => <div key={i} className="mob-evidence"><b>{c.subject} · {c.metric}</b><p>{c.value === null ? '未知' : `${c.value} ${c.currency || ''}`} · {c.period} · {c.verified === 'verified' ? '来源已标注' : '待核验'}</p><small>{c.note}</small></div>)}
          </div>
        )}
      </Drawer>
    </div>
  );
}
