import MarketQuadrant, {MapMode} from './MarketQuadrant';
import {allModules} from '../marketQuadrant';
import { pageSnapshot } from '../pageSnapshot';
import { useEffect, useMemo, useState } from 'react';
import { App, Button, Checkbox, Input, Tag } from 'antd';
import { CheckOutlined, CloseOutlined } from '@ant-design/icons';
import { v2Req, type ModuleDetail, type ModuleItem } from '../v2';
import { questHref } from '../desire';
import './IdeasPanel.css';
import VideoSummaries from './VideoSummaries';

/* 灵感模块与创业雷达点子合并：这里只决定「做 / 不做」，不在这里改模块 */
export default function IdeasPanel() {
  const [map,setMap]=useState(!new URLSearchParams(location.search).has('module'));
  const { message } = App.useApp();
  const [modules, setModules] = useState<ModuleItem[]>(() => moduleCache.read() || []);
  const [selected, setSelected] = useState<string | null>(() => new URLSearchParams(location.search).get('module'));
  const [detail, setDetail] = useState<ModuleDetail | null>(null);
  const [sources, setSources] = useState<string[]>([]);
  const [title, setTitle] = useState('');
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');

  const load = async () => {
    try {
      const r = {items:await allModules(v2Req)};
      setModules(moduleCache.save(r.items || []));
      setSelected(prev => prev || r.items?.[0]?.id || null);
    } catch (e) { setError(e instanceof Error ? e.message : '加载失败'); }
  };
  useEffect(() => { void load(); }, []);
  useEffect(() => {
    setDetail(null); setSources([]); setTitle('');
    if (!selected) return;
    let current = true;
    void v2Req<ModuleDetail>('/api/v2/modules/' + encodeURIComponent(selected))
      .then(d => { if (current) setDetail(d); })
      .catch(e => { if (current) setError(e instanceof Error ? e.message : '详情加载失败'); });
    return () => { current = false; };
  }, [selected]);

  const active = useMemo(() => modules.filter(m => m.status !== 'dismissed'), [modules]);
  const cur = detail?.module.id === selected ? detail.module : null;
  const multi = (cur?.member_count || 0) > 1;
  const taskTitle = multi ? title.trim() : cur?.title;
  const ready = !!taskTitle && (!multi || sources.length > 0);

  const decide = async (doIt: boolean) => {
    if (!cur || busy || (doIt && !ready)) return;
    setBusy(doIt ? 'do' : 'drop'); setError('');
    try {
      if (doIt) {
        await v2Req('/api/v2/triage', {
          method: 'POST',
          body: {
            module_id: cur.id,
            action: 'create_quests',
            quests: [{
              quest_type: 'side',
              title: taskTitle,
              inspiration_ids: multi ? sources : undefined,
              project: '创业雷达',
              instruction: `验证点子「${taskTitle}」是否值得做。${multi ? '仅依据选中的原始素材。' : cur.summary || ''}`,
              acceptance: '给出做/不做的结论，附可核实的付费或需求证据；无证据标待验证，并给出最小验证动作与止损线。',
              deliverable_type: '决策',
              deliverable_desc: '一页结论：目标人群、真实成交证据、最小验证动作、止损线。',
            }],
          },
        });
        setSources([]); setTitle('');
        message.success('已决定做，任务已送到任务看板');
      } else {
        await v2Req('/api/v2/modules/status', { method: 'POST', body: { ids: [cur.id], status: 'dismissed' } });
        message.success('已决定不做，移到不考虑');
      }
      await load();
      if (selected) setDetail(await v2Req<ModuleDetail>('/api/v2/modules/' + encodeURIComponent(selected)));
    } catch (e) { setError(e instanceof Error ? e.message : '操作失败'); }
    finally { setBusy(''); }
  };

  return (
    <div className="ip">
      {error && <div className="ip-error">{error}</div>}
      <MapMode map={map} onChange={setMap}/>{map&&<div className="mq-host"><MarketQuadrant kind="module" title="创业点子" rows={active} allRows={modules} onOpen={id=>{setSelected(id);setMap(false)}}/></div>}
      <div className="ip-split" style={map?{display:"none"}:undefined}>
        <div className="ip-list">
          {active.map(m => (
            <button key={m.id} type="button" className={'ip-row' + (selected === m.id ? ' is-selected' : '')}
              disabled={!!busy} onClick={() => setSelected(m.id)}>
              <span className="ip-row-top">
                {m.radar_case_id && <Tag color="purple">雷达点子</Tag>}
                {m.status === 'processed' && <Tag color="green">已转任务</Tag>}
                <span className="ip-muted">{m.member_count} 条素材</span>
              </span>
              <b>{m.title}</b>
              {m.summary && <span className="ip-row-sub">{m.summary}</span>}
            </button>
          ))}
          {!active.length && <p className="ip-empty">暂无点子</p>}
        </div>
        <section className="ip-detail">
          {!cur ? <p className="ip-empty">点左边一个点子，决定做还是不做</p> : <>
            <div className="ip-head">
              <h2>{cur.title}</h2>
              <div className="ip-tags">
                {cur.radar_case_id && <Tag color="purple">创业雷达点子</Tag>}
                {cur.status === 'processed' && <Tag color="green">已转任务</Tag>}
                <Tag>{cur.member_count} 条素材</Tag>
                <Button href={'/drafts?line=quick&module=' + encodeURIComponent(cur.id)}>用这个点子备稿</Button>
              </div>
            </div>
            {cur.summary && <p className="ip-summary">{cur.summary}</p>}
            {detail?.quests.filter(q => q.desire_count).map(q =>
              <a key={q.id} href={questHref(q.id)}>欲望雷达 · {q.desire_count} 条买家证据　{q.title}</a>)}
            {detail?.radar_gate?.eligible === false && <div className="ip-warn">证据失效：{detail.radar_gate.reason}，不建议现在做。</div>}
            <div className="ip-members">
              <h4>依据（{detail?.members?.length || 0} 条原始素材）</h4>
              {multi && cur.status !== 'processed' && <>
                <Input aria-label="任务标题" placeholder="填写本次任务标题" maxLength={200} value={title} onChange={e => setTitle(e.target.value)} />
                <p>勾选同一想法的素材，已选 {sources.length} 条。其余待处理素材会保留。</p>
              </>}
              {(detail?.members || []).map(m => (
                <div key={m.id} className="ip-member">
                  {multi && cur.status !== 'processed' && <Checkbox
                    disabled={!!busy || m.triage_status !== 'unprocessed'} checked={sources.includes(m.id)}
                    onChange={e => setSources(prev => e.target.checked ? [...prev, m.id] : prev.filter(id => id !== m.id))}>
                    {m.triage_status === 'unprocessed' ? '选作来源' : '已处理'}
                  </Checkbox>}
                  <b>{m.title || m.summary || m.detail?.slice(0, 60) || '素材'}</b>
                  {m.detail && m.detail !== m.title && <p>{m.detail}</p>}
                  <VideoSummaries notes={m.video_summaries} />
                  {m.image_insight && <p>{m.image_insight}</p>}
                  {m.digest_lesson && <p>{m.digest_lesson}</p>}
                </div>
              ))}
            </div>
            <div className="ip-decide">
              <Button size="large" danger icon={<CloseOutlined />} loading={busy === 'drop'} disabled={!!busy}
                onClick={() => void decide(false)}>{multi ? '整组不做' : '不做'}</Button>
              <Button size="large" type="primary" icon={<CheckOutlined />} loading={busy === 'do'}
                disabled={!ready || !!busy || cur.status === 'processed'} onClick={() => void decide(true)}>
                {cur.status === 'processed' ? '已转任务' : '做 → 转成任务'}
              </Button>
            </div>
          </>}
        </section>
      </div>
    </div>
  );
}

const moduleCache = pageSnapshot<ModuleItem[]>();
