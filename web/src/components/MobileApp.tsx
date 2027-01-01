import { SYSTEM_LINKS } from './GlobalHeader';
import MarketQuadrant, {MapMode} from './MarketQuadrant';
import {allQuests} from '../questRanking';
import {allModules} from '../marketQuadrant';
import { useCallback, useEffect, useState } from 'react';
import { Alert, App, Button, Drawer, Empty, Spin, Tag } from 'antd';
import {
  CloseOutlined, EditOutlined, ExperimentOutlined, ShoppingOutlined, MenuOutlined, ProjectOutlined,
  RadarChartOutlined, ReloadOutlined, RightOutlined, ThunderboltOutlined, SolutionOutlined,
} from '@ant-design/icons';
import { v2Req, type ModuleDetail, type ModuleItem, type Quest } from '../v2';
import './MobileApp.css';
import Shop from './shop/Shop';
import QuickDesk from './quick/QuickDesk';

type SectionKey = 'business' | 'radar' | 'quests' | 'ideas' | 'cases' | 'drafts' | 'shop';
const SECTIONS: { key: SectionKey; label: string; desc: string; icon: React.ReactNode }[] = [
  { key: 'radar', label: '创业雷达待审', desc: '人工核读证据后决定项目/不考虑', icon: <RadarChartOutlined /> },
  { key: 'business', label: '创业点子', desc: '全部在评点子的红蓝海象限', icon: <RadarChartOutlined /> },
  { key: 'drafts', label: '随手备稿', desc: '手机写稿，电脑续编', icon: <EditOutlined aria-hidden="true" /> },
  { key: 'shop', label: '万能购', desc: '说出需求，比较规格和到手价', icon: <ShoppingOutlined aria-hidden="true" /> },
  { key: 'quests', label: '任务看板', desc: '主线和支线；原列表保留待审批操作', icon: <ProjectOutlined /> },
  { key: 'ideas', label: '灵感模块', desc: '日常灵感与素材', icon: <ThunderboltOutlined /> },
  { key: 'cases', label: '创业案例', desc: '公开来源案例档', icon: <ExperimentOutlined /> },
];
const MODULE_STATUS: Record<string, { text: string; color: string }> = {
  unprocessed: { text: '未处理', color: 'orange' }, processed: { text: '已处理', color: 'green' },
  archived: { text: '已归档', color: 'default' }, dismissed: { text: '不考虑', color: 'default' },
};
type CaseRow = { id: string; title: string; topic: string; use: string; reason: string; next_check: string; sources: { id: string; label: string; url: string; role: string; access: string; observed_at: string }[]; claims: { subject: string; metric: string; value: number | null; currency: string | null; period: string; verified: string; note: string; source_id: string }[]; market?: { eligible?: boolean; checks?: Record<string, boolean>; evaluated_at?: string } };

export default function MobileApp({workspace=false}:{workspace?:boolean}) {
  const { message, modal } = App.useApp();
  const [section, setSection] = useState<SectionKey>(() => {
    if (location.pathname === '/' && new URLSearchParams(location.search).get('view') === 'shop') return 'shop';
    const tab = new URLSearchParams(location.search).get('tab');
    return SECTIONS.find(s=>s.key===tab)?.key||'radar';
  });
  const [map,setMap]=useState(true);
  const [questLine,setQuestLine]=useState('all');
  const [menuOpen, setMenuOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [modules, setModules] = useState<ModuleItem[]>([]);
  const [quests, setQuests] = useState<Quest[]>([]);
  const [cases, setCases] = useState<CaseRow[]>([]);
  const [detail, setDetail] = useState<ModuleDetail | null>(null);
  const [questDetail, setQuestDetail] = useState<Quest | null>(null);
  const [caseDetail, setCaseDetail] = useState<CaseRow | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async (silent = false) => {
    if (section === 'drafts' || section === 'shop') return;
    if (!silent) setLoading(true);
    setError('');
    try {
      if (section === 'radar' || section === 'ideas'||section==='business') {
        const source = section === 'radar' ? 'radar' : section==='business'?'all':'daily';
        const rows=await allModules(v2Req,source);setModules(section==='business'?rows.filter(m=>m.status!=='dismissed'):rows);
      } else if (section === 'quests') {
        setQuests(await allQuests(v2Req));
      } else {
        const r = await v2Req<{ items: CaseRow[] }>('/api/v2/research/cases?limit=50&offset=0');
        setCases(r.items || []);
      }
    } catch (e) { setError(e instanceof Error ? e.message : '加载失败'); }
    finally { setLoading(false); }
  }, [section]);

  useEffect(() => { void load(); }, [load]);

  const openModule = async (id: string) => {
    try { setDetail(await v2Req<ModuleDetail>(`/api/v2/modules/${encodeURIComponent(id)}`)); }
    catch (e) { message.error(e instanceof Error ? e.message : '详情加载失败'); }
  };
  const openQuest = async (q: Quest) => {
    try {
      const d = await v2Req<{ quest: Quest }>(`/api/v2/quests/${encodeURIComponent(q.id)}`);
      setQuestDetail(d.quest || q);
    } catch { setQuestDetail(q); }
  };
  const refreshDetail = async (id: string) => {
    setDetail(await v2Req<ModuleDetail>(`/api/v2/modules/${encodeURIComponent(id)}`));
    await load(true);
  };
  const moduleAction = async (kind: 'project' | 'processed' | 'unprocessed' | 'dismissed') => {
    if (!detail || busy) return;
    setBusy(true);
    try {
      if (kind === 'project') await v2Req('/api/v2/modules/group', { method: 'POST', body: { action: 'project_kind', module_id: detail.module.id, is_project: true } });
      else await v2Req('/api/v2/modules/status', { method: 'POST', body: { module_id: detail.module.id, status: kind, ...(kind === 'dismissed' ? { reason: '手机端人工不考虑' } : {}) } });
      message.success(kind === 'project' ? '已设为项目（走蓝海）' : '模块状态已更新');
      await refreshDetail(detail.module.id);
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

  const [wide, setWide] = useState(() => matchMedia('(min-width: 960px)').matches);
  useEffect(() => {
    const media = matchMedia('(min-width: 960px)');
    const resize = () => setWide(media.matches);
    media.addEventListener('change',resize);
    return () => media.removeEventListener('change',resize);
  }, []);
  const current = SECTIONS.find(s => s.key === section)!;
  const statusTag = (s: string) => { const m = MODULE_STATUS[s] || { text: s, color: 'default' }; return <Tag color={m.color}>{m.text}</Tag>; };

  return (
    <div className={section === 'shop' ? 'case-shop ' + (wide ? 'case-pc' : 'case-h5') : 'mob-root'}>
      {!workspace && <>
      <header className="mob-header">
        <a className="mob-brand" href="/m" onClick={() => setSection('radar')} aria-label="GPM 手机版">GPM</a>
        <div className="mob-head-title">{current.label}</div>
        <Button className="mob-menu-btn" type="text" aria-label="打开菜单" icon={<MenuOutlined />} onClick={() => setMenuOpen(true)} />
      </header></>}

      <main className={section === 'shop' ? 'case-body' : 'mob-main'}>
        {section === 'shop' ? <Shop desktop={wide} /> : section === 'drafts' ? <QuickDesk mobile openModule={openModule} /> : <>
        <div className="mob-toolbar">
          <div><h1>{current.label}</h1><p>{current.desc}</p>
            {(section === 'business' || section === 'radar') && <a href="/radar?view=people#radar">寻找牛人 →</a>}
          </div>
          <Button icon={<ReloadOutlined spin={loading} />} aria-label="刷新" onClick={() => void load()} />
        </div>
        {error && <Alert type="error" showIcon message={error} action={<Button size="small" onClick={() => void load()}>重试</Button>} style={{ marginBottom: 10 }} />}

        {(section==='radar'||section==='ideas'||section==='business')&&<><MapMode map={map} onChange={setMap}/>{map&&<MarketQuadrant kind="module" title={current.label} rows={modules} onOpen={id=>void openModule(id)} loading={loading}/>}</>}
        {!map&&(section === 'radar' || section === 'ideas'||section==='business') && (
          loading && !modules.length ? <div className="mob-center"><Spin /></div> :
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

        {section==='quests'&&<><MapMode map={map} onChange={setMap}/>{map&&<><div className="mq-tools" role="group" aria-label="任务分线">{[['all','全部'],['main','主线'],['side','支线']].map(([k,t])=><button key={k} aria-pressed={questLine===k} onClick={()=>setQuestLine(k)}>{t}</button>)}</div><MarketQuadrant title="任务看板" kind="quest" rows={quests.filter(q=>questLine==='all'||q.quest_type===questLine)} allRows={quests} loading={loading} onOpen={id=>{const q=quests.find(v=>v.id===id);if(q)void openQuest(q)}}/></>}</>}
        {!map&&section === 'quests' && (
          loading && !quests.length ? <div className="mob-center"><Spin /></div> :
          !quests.some(q=>q.status==='pending_approval') ? <Empty description="没有待审批任务" /> :
          <div className="mob-list">
            {quests.filter(q=>q.status==='pending_approval').map(q => (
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
        </>}
      </main>

      <Drawer open={menuOpen} onClose={() => setMenuOpen(false)} placement="right" width="min(86vw, 340px)" title="菜单" styles={{ body: { padding: 12 } }}>
        <div className="mob-menu">
          <a className="mob-menu-link" href="/travel"><span>四季旅游</span><RightOutlined /></a>
          {SECTIONS.map(s => (
            <button key={s.key} type="button" className={'mob-menu-item' + (s.key === section ? ' is-active' : '')} onClick={() => {
              if (s.key !== section) {
                history.replaceState(history.state, '', '/m?tab=' + s.key);
                setSection(s.key);setMap(true);setQuestLine('all');setModules([]);setQuests([]);
                window.scrollTo(0, 0);
              }
              setMenuOpen(false);
            }}>
              <span className="mob-menu-icon">{s.icon}</span>
              <span><b>{s.label}</b><small>{s.desc}</small></span>
            </button>
          ))}
          <a className="mob-menu-item" href="/jobs" onClick={() => setMenuOpen(false)}>
            <span className="mob-menu-icon"><SolutionOutlined aria-hidden="true" /></span>
            <span><b>找工作</b><small>已核官网岗位、导入线索和简历</small></span>
          </a>
          <div className="mob-menu-sep">系统</div>
          {SYSTEM_LINKS.map(({label,href})=><a key={href} className="mob-menu-link" href={href}><span>{label}</span><RightOutlined /></a>)}
          <div className="mob-menu-sep">桌面端功能</div>
          {[
            ['AI 快讯', '/briefing'], ['视频提取', '/video'], ['备稿中心', '/drafts'], ['创业雷达', '/radar#radar'], ['仓库看板', '/?view=table'], ['完整工作台', '/'],
          ].map(([label, href]) => (
            <a key={href} className="mob-menu-link" href={href}><span>{label}</span><RightOutlined /></a>
          ))}
        </div>
      </Drawer>

      <Drawer open={!!detail} onClose={() => setDetail(null)} placement="right" width="100%" title={detail?.module.radar_case_id ? '创业雷达 · 人工审核' : '模块详情'} extra={<Button type="text" icon={<CloseOutlined />} onClick={() => setDetail(null)} aria-label="关闭详情" />}>
        {detail && (
          <div className="mob-detail">
            <div className="mob-card-top">{statusTag(detail.module.status)}{detail.module.radar_case_id && <Tag color="purple">创业雷达</Tag>}<Tag>{detail.module.is_project === false ? '非项目' : '项目'}</Tag></div>
            <h2>{detail.module.title}</h2>
            {section === 'drafts' ? <Button onClick={() => setDetail(null)}>返回当前草稿</Button> :
              <Button icon={<EditOutlined aria-hidden="true" />} href={'/m?tab=drafts&module=' + encodeURIComponent(detail.module.id)}>用这个点子备稿</Button>}
            {detail.module.radar_case_id && (
              <Alert type="warning" showIcon message={detail.radar_gate?.eligible === false ? '证据失效／变更：' + detail.radar_gate.reason + '。禁止拆任务，保留历史待核查。' : '通过结构门禁，未核实真实性与盈利。人工核读原证据后确认项目并设为已处理。'} style={{ marginBottom: 10 }} />
            )}
            {detail.module.radar_case_id && (
              <div className="mob-detail-actions">
                <Button type="primary" loading={busy} disabled={detail.radar_gate?.eligible === false} onClick={() => void moduleAction('project')}>项目·走蓝海</Button>
                <Button loading={busy} disabled={detail.module.status === 'processed' || (detail.module.is_project === true && detail.radar_gate?.eligible === false)} onClick={() => void moduleAction('processed')}>标为已处理</Button>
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
            {questDetail.status==='pending_approval'&&<div className="mob-detail-actions">
              <Button type="primary" loading={busy} onClick={() => void approveQuest(questDetail, 'approve')}>批准入池</Button>
              <Button danger loading={busy} onClick={() => modal.confirm({ title: '驳回该任务草稿？', okText: '驳回', cancelText: '取消', onOk: () => approveQuest(questDetail, 'reject') })}>驳回</Button>
            </div>}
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
