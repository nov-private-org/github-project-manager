import { useCallback, useEffect, useRef, useState } from 'react';
import { App, Button, Tag } from 'antd';
import { CheckOutlined, CloseOutlined, ReloadOutlined } from '@ant-design/icons';
import { v2Req, type ModuleDetail } from '../v2';
import { includeLocatedModule, useModulePages, type ModuleSource } from './useModulePages';
import './IdeasPanel.css';

/* 复用既有灵感模块：雷达证据先由 Owner 人工核查，再决定是否转待审任务。 */
export default function IdeasPanel({ openModuleId }: { openModuleId?: string | null }) {
  const { message } = App.useApp();
  const [source, setSource] = useState<ModuleSource>('all');
  const { items, hasMore, loading, error, load, loadMore } = useModulePages(source);
  const [selected, setSelected] = useState<string | null>(openModuleId || null);
  const [detail, setDetail] = useState<ModuleDetail | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailError, setDetailError] = useState('');
  const [failed, setFailed] = useState<{ id: string; fromLink: boolean } | null>(null);
  const [busy, setBusy] = useState('');
  const [actionError, setActionError] = useState('');
  const request = useRef(0);
  const actionPending = useRef(false);

  const open = useCallback(async (id: string, fromLink = false) => {
    const epoch = ++request.current;
    setSelected(id);
    setDetailLoading(true);
    setDetail(null);
    setFailed(null);
    setDetailError('');
    setActionError('');
    try {
      const d = await v2Req<ModuleDetail>('/api/v2/modules/' + encodeURIComponent(id));
      if (request.current !== epoch) return;
      if (d.module.id !== id) throw new Error('模块详情与请求不一致');
      if (fromLink) setSource(d.module.radar_case_id ? 'radar' : 'daily');
      setDetail(d);
    } catch (e) {
      if (request.current === epoch) {
        setDetailError(e instanceof Error ? e.message : '详情加载失败');
        setFailed({ id, fromLink });
      }
    } finally {
      if (request.current === epoch) setDetailLoading(false);
    }
  }, []);

  useEffect(() => {
    if (openModuleId) void open(openModuleId, true);
    else {
      setSelected(null); setDetail(null); setDetailLoading(false); setFailed(null); setDetailError(''); setActionError('');
    }
    return () => { ++request.current; };
  }, [openModuleId, open]);

  const modules = includeLocatedModule(items, detail?.module || null, source);
  const active = modules.filter(m => m.status !== 'dismissed' || m.id === selected);
  const firstId = active[0]?.id;
  useEffect(() => {
    if (!selected && firstId) void open(firstId);
  }, [selected, firstId, open]);

  const switchSource = (next: ModuleSource) => {
    ++request.current;
    setSelected(null);
    setDetail(null);
    setDetailLoading(false);
    setFailed(null);
    setDetailError('');
    setActionError('');
    setSource(next);
  };
  const refresh = async () => {
    const epoch = request.current;
    await load();
    if (selected && request.current === epoch) await open(selected, failed?.fromLink);
  };

  useEffect(() => {
    const timer = window.setInterval(() => {
      if (document.visibilityState === 'visible') void load(true);
    }, 60000);
    return () => window.clearInterval(timer);
  }, [load]);

  const cur = detail?.module || null;
  const radar = !!cur?.radar_case_id;
  const gate = detail?.radar_gate;
  const observation = gate?.mode === 'observation';
  const eligible = gate?.eligible === true && !observation;
  const reviewed = !!cur?.is_project && cur?.status === 'processed';
  const existingTask = !!detail?.quests?.length || !!cur?.linked_quest_count;
  const isClosed = cur?.status === 'dismissed' || cur?.status === 'archived';
  const canDraft = !!cur && !isClosed && !existingTask
    && (radar ? eligible && reviewed : cur.status !== 'processed');

  const decide = async (action: 'review' | 'do' | 'drop' | 'processed' | 'archived') => {
    if (!cur || actionPending.current || detailLoading || isClosed) return;
    if (action === 'do' && !canDraft) return;
    if (action === 'review' && (!radar || !eligible || reviewed)) return;
    if ((action === 'processed' || action === 'archived') && (!radar || !observation || cur.is_project)) return;
    actionPending.current = true;
    const epoch = request.current;
    const id = cur.id;
    setBusy(action); setActionError('');
    try {
      if (action === 'review') {
        // Only an explicit Owner click confirms the project; no draft is created here.
        if (!cur.is_project) await v2Req('/api/v2/modules/group', {
          method: 'POST', body: { action: 'project_kind', module_id: id, is_project: true },
        });
        if (cur.status !== 'processed') await v2Req('/api/v2/modules/status', {
          method: 'POST', body: { module_id: id, status: 'processed' },
        });
        message.success('已人工确认项目，尚未建任务');
      } else if (action === 'do') {
        await v2Req('/api/v2/triage', {
          method: 'POST',
          body: {
            module_id: id,
            action: 'create_quests',
            idempotency_key: 'owner-idea-decision:' + id,
            quests: [{
              quest_type: 'side',
              title: cur.title,
              project: '创业雷达',
              instruction: `验证点子「${cur.title}」是否值得做。${cur.summary || ''}`,
              acceptance: '给出做/不做的结论，附可核实的付费或需求证据；无证据标待验证，并给出最小验证动作与止损线。',
              deliverable_type: '决策',
              deliverable_desc: '一页结论：目标人群、真实成交证据、最小验证动作、止损线。',
            }],
          },
        });
        message.success('已提交待审任务，去任务看板审批');
      } else {
        const status = action === 'drop' ? 'dismissed' : action;
        await v2Req('/api/v2/modules/status', { method: 'POST', body: { ids: [id], status } });
        message.success(action === 'drop' ? '已决定不做，移到不考虑' : '已更新处理状态，未建任务');
      }
      await load();
      if (request.current === epoch) await open(id);
    } catch (e) {
      if (request.current === epoch) {
        await open(id); // Read back partial Owner action or newly changed gate; never claim success.
        if (request.current === epoch + 1) setActionError(e instanceof Error ? e.message : '操作失败');
      }
    } finally { setBusy(''); actionPending.current = false; }
  };

  return (
    <div className="ip">
      <div className="ip-split">
        <div className="ip-list">
          <div className="ip-controls">
            <select aria-label="灵感来源" value={source} onChange={e => switchSource(e.target.value as ModuleSource)}>
              <option value="all">全部来源</option><option value="daily">日常灵感</option><option value="radar">创业雷达</option>
            </select>
            <Button size="small" icon={<ReloadOutlined spin={loading} />} aria-label="刷新" onClick={() => void refresh()} />
            <span className="ip-muted">已加载 {items.length} 个</span>
          </div>
          {error && <div className="ip-error" role="alert">{error}</div>}
          {active.map(m => (
            <button key={m.id} type="button" className={'ip-row' + (selected === m.id ? ' is-selected' : '')}
              aria-current={selected === m.id ? 'true' : undefined} onClick={() => void open(m.id)}>
              <span className="ip-row-top">
                {m.radar_case_id && <Tag color="purple">雷达点子</Tag>}
                {!!m.linked_quest_count && <Tag color="green">已转任务</Tag>}
                {m.status === 'processed' && !m.linked_quest_count && <Tag>已处理</Tag>}
                {m.status === 'dismissed' && <Tag>不考虑</Tag>}
                <span className="ip-muted">{m.member_count} 条素材</span>
              </span>
              <b>{m.title}</b>
              {m.summary && <span className="ip-row-sub">{m.summary}</span>}
            </button>
          ))}
          {!active.length && <p className="ip-empty">{loading ? '读取中…' : '暂无点子'}</p>}
          {hasMore && <Button block loading={loading} onClick={() => void loadMore()}>加载更多模块（已加载 {items.length} 个）</Button>}
        </div>
        <section className="ip-detail">
          {detailError && <div className="ip-error" role="alert"><span>{detailError}</span> {failed && <Button size="small" onClick={() => void open(failed.id, failed.fromLink)}>重试详情</Button>}</div>}
          {!cur ? <p className="ip-empty">{detailLoading ? '读取模块详情…' : '点左边一个点子，决定做还是不做'}</p> : <>
            <div className="ip-head">
              <h2>{cur.title}</h2>
              <div className="ip-tags">
                {radar && <Tag color="purple">创业雷达 · 人工审核</Tag>}
                {radar && <Tag>{cur.is_project ? '项目' : '非项目'}</Tag>}
                {existingTask && <Tag color="green">已转任务</Tag>}
                {cur.status === 'processed' && !existingTask && <Tag>已处理</Tag>}
                {cur.status === 'archived' && <Tag>已归档</Tag>}
                {cur.status === 'dismissed' && <Tag>不考虑</Tag>}
                <Tag>{cur.member_count} 条素材</Tag>
              </div>
            </div>
            {cur.summary && <p className="ip-summary">{cur.summary}</p>}
            {radar && <div className="ip-warn" role="status">
              {observation ? <><b>待验证 {gate?.evidence_level}（提交者判断，非实锤）：{gate?.reason}</b>
                <div>证据缺口：{gate?.gaps?.join('；')}</div><div>下一步：{gate?.next_check}</div></>
                : eligible ? '通过结构门禁，未核实真实性与盈利。人工核读原证据后，先确认项目，再提交待审任务。'
                : gate?.eligible === false ? '证据失效／变更：' + gate.reason + '。禁止拆任务，保留历史待核查。'
                : '门禁信息未加载，禁止确认项目或拆任务。'}
            </div>}
            <div className="ip-members">
              <h4>依据（{detail?.members?.length || 0} 条原始素材） · 关联任务（{detail?.quests?.length || 0}）</h4>
              {(detail?.members || []).map(m => (
                <div key={m.id} className="ip-member">
                  <b>{m.title || m.summary || m.detail?.slice(0, 60) || '素材'}</b>
                  {m.image_insight && <p>{m.image_insight}</p>}
                  {m.digest_lesson && <p>{m.digest_lesson}</p>}
                  {radar && m.detail && <p className="ip-original">{m.detail.split('原始结构化证据')[0]}</p>}
                  {m.urls?.filter(url => /^https:\/\//i.test(url)).map((url, i) => <p key={i}><a href={url} target="_blank" rel="noopener noreferrer">{url}</a></p>)}
                  {m.detail && <details><summary>原始素材 / 完整证据详情</summary><p className="ip-original">{m.detail}</p></details>}
                </div>
              ))}
            </div>
            {actionError && <div className="ip-error" role="alert">{actionError}</div>}
            <div className="ip-decide">
              <Button size="large" danger icon={<CloseOutlined />} loading={busy === 'drop'} disabled={!!busy || isClosed}
                onClick={() => void decide('drop')}>不做</Button>
              {radar && <Button size="large" disabled={!!busy || !eligible || reviewed || isClosed} loading={busy === 'review'}
                onClick={() => void decide('review')}>{reviewed ? '已人工确认项目' : '人工确认项目'}</Button>}
              {observation && !cur.is_project && <>
                <Button size="large" disabled={!!busy || isClosed || cur.status === 'processed'} loading={busy === 'processed'} onClick={() => void decide('processed')}>标为已处理</Button>
                <Button size="large" disabled={!!busy || isClosed} loading={busy === 'archived'} onClick={() => void decide('archived')}>归档</Button>
              </>}
              <Button size="large" type="primary" icon={<CheckOutlined />} loading={busy === 'do'}
                disabled={!!busy || !canDraft} onClick={() => void decide('do')}>
                {existingTask ? '已转任务' : '做 → 转成待审任务'}
              </Button>
            </div>
          </>}
        </section>
      </div>
    </div>
  );
}
