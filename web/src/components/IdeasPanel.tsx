import { useEffect, useMemo, useState } from 'react';
import { App, Button, Tag } from 'antd';
import { CheckOutlined, CloseOutlined } from '@ant-design/icons';
import { v2Req, type ModuleDetail, type ModuleItem } from '../v2';
import './IdeasPanel.css';

/* 灵感模块与创业雷达点子合并：这里只决定「做 / 不做」，不在这里改模块 */
export default function IdeasPanel() {
  const { message } = App.useApp();
  const [modules, setModules] = useState<ModuleItem[]>([]);
  const [selected, setSelected] = useState<string | null>(null);
  const [detail, setDetail] = useState<ModuleDetail | null>(null);
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');

  const load = async () => {
    try {
      const r: { items: ModuleItem[] } = await v2Req('/api/v2/modules?limit=100');
      setModules(r.items || []);
      setSelected(prev => prev && (r.items || []).some(m => m.id === prev) ? prev : (r.items || [])[0]?.id || null);
    } catch (e) { setError(e instanceof Error ? e.message : '加载失败'); }
  };
  useEffect(() => { void load(); }, []);
  useEffect(() => {
    if (!selected) { setDetail(null); return; }
    void v2Req<ModuleDetail>('/api/v2/modules/' + encodeURIComponent(selected))
      .then(setDetail).catch(e => setError(e instanceof Error ? e.message : '详情加载失败'));
  }, [selected]);

  const active = useMemo(() => modules.filter(m => m.status !== 'dismissed'), [modules]);
  const cur = detail?.module || null;

  const decide = async (doIt: boolean) => {
    if (!cur || busy) return;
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
              title: cur.title,
              project: '创业雷达',
              instruction: `验证点子「${cur.title}」是否值得做。${cur.summary || ''}`,
              acceptance: '给出做/不做的结论，附可核实的付费或需求证据；无证据标待验证，并给出最小验证动作与止损线。',
              deliverable_type: '决策',
              deliverable_desc: '一页结论：目标人群、真实成交证据、最小验证动作、止损线。',
            }],
          },
        });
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
      <div className="ip-split">
        <div className="ip-list">
          {active.map(m => (
            <button key={m.id} type="button" className={'ip-row' + (selected === m.id ? ' is-selected' : '')}
              onClick={() => setSelected(m.id)}>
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
              </div>
            </div>
            {cur.summary && <p className="ip-summary">{cur.summary}</p>}
            {detail?.radar_gate?.eligible === false && <div className="ip-warn">证据失效：{detail.radar_gate.reason}，不建议现在做。</div>}
            <div className="ip-members">
              <h4>依据（{detail?.members?.length || 0} 条原始素材）</h4>
              {(detail?.members || []).slice(0, 8).map(m => (
                <div key={m.id} className="ip-member">
                  <b>{m.title || m.summary || m.detail?.slice(0, 60) || '素材'}</b>
                  {m.image_insight && <p>{m.image_insight}</p>}
                  {m.digest_lesson && <p>{m.digest_lesson}</p>}
                </div>
              ))}
            </div>
            <div className="ip-decide">
              <Button size="large" danger icon={<CloseOutlined />} loading={busy === 'drop'} disabled={!!busy}
                onClick={() => void decide(false)}>不做</Button>
              <Button size="large" type="primary" icon={<CheckOutlined />} loading={busy === 'do'}
                disabled={!!busy || cur.status === 'processed'} onClick={() => void decide(true)}>
                {cur.status === 'processed' ? '已转任务' : '做 → 转成任务'}
              </Button>
            </div>
          </>}
        </section>
      </div>
    </div>
  );
}
