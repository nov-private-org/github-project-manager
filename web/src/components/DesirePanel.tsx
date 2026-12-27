import { useEffect, useRef, useState } from 'react';
import { Alert, App, Button, Empty, Input, Modal, Select, Spin, Tag } from 'antd';
import { ArrowLeftOutlined, LinkOutlined, SearchOutlined } from '@ant-design/icons';
import { v2Req, type Quest, type QuestDetail } from '../v2';
import { allQuests, productTitle } from '../questRanking';
import { behaviors, desireHref, desireState, matchDesire, matchesScope, opposite, questHref, scopes, type DesireItem } from '../desire';
import { StatusTag } from './Quests';
import './DesirePanel.css';

function navigate(url: string, replace = false) {
  if (replace) history.replaceState(history.state, '', url);
  else history.pushState(null, '', url);
  window.dispatchEvent(new PopStateEvent('popstate'));
}

function describe(error: unknown) {
  return error instanceof Error ? error.message : '请求失败，请重试';
}

function EvidenceTag({ item }: { item: DesireItem }) {
  return <Tag color={item.kind === '反例' ? 'orange' : item.kind === '付费自述' ? 'blue' : 'default'}>{item.kind}</Tag>;
}

function TaskActions({ item, target, reload }: { item: DesireItem; target?: Quest; reload: () => void }) {
  const { message, modal } = App.useApp();
  const [mode, setMode] = useState<'draft' | 'attach' | null>(null);
  const [title, setTitle] = useState('验证 ' + item.product + ' 的付费动机 · ' + (item.kind === '反例' ? '核对反例' : item.behavior));
  const [tasks, setTasks] = useState<Quest[]>();
  const [chosen, setChosen] = useState(target?.id);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const linked = (id: string) => item.tasks.some(t => t.id === id);

  useEffect(() => {
    if (mode !== 'attach' || target) return;
    let current = true;
    void allQuests(v2Req).then(list => { if (current) setTasks(list); })
      .catch(e => { if (current) setError(describe(e)); });
    return () => { current = false; };
  }, [mode, target]);

  async function save(action: 'draft' | 'attach' | 'detach', id?: string) {
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      const r = await v2Req<{ quest_id: string; changed: boolean }>('/api/v2/desire', {
        method: 'POST', body: { action, evidence_id: item.id, quest_id: id, title: action === 'draft' ? title.trim() : undefined },
      });
      setMode(null);
      if (action === 'draft') {
        message.success(r.changed ? '已生成待审批任务' : '已有对应任务，已为你打开');
        navigate(questHref(r.quest_id));
      } else {
        message.success(action === 'attach' ? '已关联到任务' : '已解除关联，任务保留');
        reload();
      }
    } catch (e) { setError(describe(e)); }
    finally { setBusy(false); }
  }

  const available = target ? [target] : tasks?.filter(t => !linked(t.id));
  const draft = mode === 'draft';
  const ready = draft ? !!title.trim() : available?.some(t => t.id === chosen);
  return <>
    <div className="dr-actions">
      {!target && !item.tasks.length &&
        <Button type="primary" onClick={() => { setError(''); setMode('draft'); }}>生成待审批任务</Button>}
      {target && linked(target.id) ? <Button href={questHref(target.id)}>已关联 · 查看任务</Button> :
        <Button icon={<LinkOutlined />} type={target ? 'primary' : 'default'}
          onClick={() => { setTasks(undefined); setError(''); setMode('attach'); }}>
          {target ? '关联到此任务' : '关联已有任务'}
        </Button>}
    </div>
    {!!item.tasks.length && <section className="dr-tasks">
      <h3>关联任务 · {item.tasks.length}</h3>
      {item.tasks.map(t => <div key={t.id}>
        <StatusTag status={t.status} /><a href={questHref(t.id)}>{t.title}</a>
        {!t.origin && <Button type="link" size="small" disabled={busy} onClick={() => modal.confirm({
          title: '解除与「' + t.title + '」的关联？', content: '只移除这条证据的关联，保留任务和审批状态。',
          okText: '解除关联', cancelText: '取消', onOk: () => save('detach', t.id),
        })}>解除关联</Button>}
      </div>)}
    </section>}
    {!mode && error && <Alert type="error" title={error} />}
    <Modal open={!!mode} title={draft ? '生成待审批任务' : '关联已有任务'}
      okText={draft ? '送到任务看板' : '确认关联'} cancelText="取消" confirmLoading={busy}
      okButtonProps={{ disabled: !ready }} onOk={() => mode && void save(mode, chosen)}
      onCancel={() => { if (!busy) { setMode(null); setError(''); } }}>
      <p><b>{item.product} · {item.kind}</b>　{item.observation}</p>
      {draft ? <>
        <Input aria-label="验证任务标题" maxLength={200} value={title} onChange={e => setTitle(e.target.value)} />
        <p>将带上替代选择、证据局限和来源。待你审批后才能领取。</p>
      </> : <>
        {target ? <p>关联到「{target.title}」</p> : <Select style={{ width: '100%' }} placeholder="搜索任务或项目" aria-label="选择要关联的任务"
          value={tasks ? chosen : undefined} onChange={setChosen} showSearch={{ optionFilterProp: 'label' }}
          loading={!tasks && !error} disabled={!tasks} notFoundContent="没有可关联的任务"
          options={available?.map(t => ({ value: t.id, label: [productTitle(t), t.project, t.id.slice(0, 6)].join(' · ') }))} />}
        {available?.length === 0 ? <p>没有可关联的任务。</p> : <p>只添加这条证据，保留原有任务内容和审批状态。</p>}
      </>}
      {error && <Alert type="error" title={error} showIcon />}
    </Modal>
  </>;
}

export default function DesirePanel({ search }: { search: string }) {
  const filters = desireState(search);
  const { task, item, scope, behavior, q } = filters;
  const [items, setItems] = useState<DesireItem[]>();
  const [target, setTarget] = useState<Quest>();
  const [missing, setMissing] = useState('');
  const [error, setError] = useState('');
  const [version, setVersion] = useState(0);
  const active = useRef<HTMLAnchorElement>(null);
  const detail = useRef<HTMLElement>(null);
  const reload = () => { setError(''); setVersion(v => v + 1); };

  useEffect(() => {
    if (!task) return;
    const controller = new AbortController();
    void v2Req<QuestDetail>('/api/v2/quests/' + encodeURIComponent(task), { signal: controller.signal })
      .then(r => { if (!controller.signal.aborted) setTarget(r.quest); })
      .catch(() => { if (!controller.signal.aborted) setMissing(task); });
    return () => controller.abort();
  }, [task]);

  useEffect(() => {
    const controller = new AbortController();
    void v2Req<{ items: DesireItem[] }>('/api/v2/desire', { signal: controller.signal })
      .then(r => { if (!controller.signal.aborted) setItems(r.items); })
      .catch(e => { if (!controller.signal.aborted) setError(describe(e)); });
    return () => controller.abort();
  }, [version]);

  const matches = matchDesire(items || [], filters);
  const list = matches.filter(e => matchesScope(e, scope));
  const selected = item ? list.find(e => e.id === item) : list[0];
  const related = selected ? opposite(items || [], selected) : [];
  const options = (value: Partial<typeof filters>) => desireHref({ ...filters, item: '', ...value });
  const reset = desireHref({ task });

  useEffect(() => {
    active.current?.scrollIntoView({ block: 'nearest' });
    detail.current?.scrollTo(0, 0);
    if (item && detail.current && matchMedia('(max-width: 720px)').matches) detail.current.focus();
  }, [item, selected?.id]);

  if (error) return <Alert type="error" showIcon title={error} action={<Button onClick={reload}>重试</Button>} />;
  if (!items) return <div className="dr-loading"><Spin /> 正在读取买家证据…</div>;
  if (!items.length) return <Empty description="暂无已复核的买家证据" />;
  return <div className={'dr' + (item ? ' dr-open' : '')}>
    {task && <div className="dr-target">
      <span>{target?.id === task ? <>正在为<a href={questHref(task)}>「{target.title}」</a>选择证据</> :
        missing === task ? '读取任务失败，请退出选择后重试。' : '正在读取任务…'}</span>
      <a href={desireHref({ ...filters, task: '' })}>退出选择</a>
    </div>}
    <div className="dr-filters">
      <div className="dr-search">
        <Input prefix={<SearchOutlined />} allowClear placeholder="搜索产品、动机、替代品" aria-label="搜索买家证据"
          value={q} onChange={e => navigate(options({ q: e.target.value }), true)} />
        <Select aria-label="消费行为" value={behavior} onChange={value => navigate(options({ behavior: value }))}
          options={['', ...behaviors].map(value => ({ value, label: value || '全部行为' }))} />
      </div>
      <div className="dr-scopes" role="group" aria-label="按证据筛选">
        {scopes.map(s => <a key={s} href={options({ scope: s })} aria-current={s === scope ? 'true' : undefined}>
          {s === '本人对照' ? '有替代仍买' : s}<span>{matches.filter(e => matchesScope(e, s)).length}</span>
        </a>)}
      </div>
    </div>
    <div className="dr-split">
      <aside className="dr-index" aria-label="买家证据列表">
        <div className="dr-index-head">
          <span aria-live="polite">{new Set(list.map(e => e.product)).size} 款产品 · {list.length} 条记录</span>
          {scope === '已关联' && list.length > 0 ? <a href="/radar?market=desire#quests">看板查看任务 →</a> :
            (behavior || q || scope !== '全部') ? <a href={reset}>清空筛选</a> : <span>截至 {items[0].report_day}</span>}
        </div>
        <div className="dr-list">
          {list.map(e => <a key={e.id} ref={selected === e ? active : undefined} href={options({ item: e.id })}
            className="dr-row" aria-current={selected === e ? 'true' : undefined}>
            <div><b>{e.product}</b><EvidenceTag item={e} />{!!e.tasks.length && <small>已关联 {e.tasks.length}</small>}</div>
            <p>{e.observation}</p>
            <footer><span>{e.behavior}{matchesScope(e, '本人对照') && ' · 本人对照'}</span><time>{e.date}</time></footer>
          </a>)}
          {!list.length && <Empty description="没有匹配的记录"><Button href={reset}>清空筛选</Button></Empty>}
        </div>
      </aside>
      <article className="dr-detail" ref={detail} tabIndex={-1} aria-label="买家证据详情">
        <a className="dr-back" href={options({})}><ArrowLeftOutlined /> 返回列表</a>
        {!selected ? <Empty description={item ? '该记录不在当前结果中' : '没有匹配的记录'}>
          <Button href={reset}>查看全部证据</Button>
        </Empty> : <>
          <div className="dr-meta"><EvidenceTag item={selected} />{selected.behavior}<span>·</span>{selected.date}</div>
          <h2>{selected.product}</h2>
          <p className="dr-quote">{selected.observation}</p>
          {(!task || target?.id === task) && <TaskActions key={selected.id + ':' + task} item={selected}
            target={task ? target : undefined} reload={reload} />}
          <dl className="dr-facts">
            <dt>替代选择</dt><dd><b>{selected.compare}</b>　{selected.alternative}</dd>
            <dt>证据局限</dt><dd>{selected.limit}</dd>
          </dl>
          <section className="dr-related">
            <h3>{selected.kind === '反例' ? '同产品的付费自述' : '同产品的反例'}</h3>
            {related.map(e => <a key={e.id} href={desireHref({ item: e.id, task })}>
              <span>{e.observation}</span><span>查看 →</span>
            </a>)}
            {!related.length && <p>暂未收录。现有样本无法说明有多少人会付费。</p>}
          </section>
          <section className="dr-sources">
            <h3>原始来源 · {selected.sources.length}</h3>
            {selected.sources.map(([url, note]) => <a href={url} key={url} target="_blank" rel="noreferrer">
              <span>{new URL(url).hostname.replace(/^www[.]/, '')} ↗</span> {note}
            </a>)}
          </section>
          <footer className="dr-note">本人对照仅计入同一人提到免费、低价或已有选择，并自述付款的记录。自述未经交易流水核验。</footer>
        </>}
      </article>
    </div>
  </div>;
}
