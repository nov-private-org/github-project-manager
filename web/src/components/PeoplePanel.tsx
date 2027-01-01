import { useCallback, useEffect, useState } from 'react';
import { useLocation, useNavigate } from 'react-router';
import { Alert, Button, Collapse, Empty, Input, Modal, Space, Tag, Typography } from 'antd';
import { fields, openSearch, peopleProject, peopleTask, profiles } from '../people';
import { allQuests } from '../questRanking';
import { questHref } from '../desire';
import { v2Req, type Quest } from '../v2';
import { StatusTag } from './Quests';

export default function PeoplePanel() {
  const location = useLocation();
  const navigate = useNavigate();
  const params = new URLSearchParams(location.search);
  const field = fields.find(f => f === params.get('field')) || '全部';
  const [query, setQuery] = useState('');
  const [tasks, setTasks] = useState<Quest[]>([]);
  const [loading, setLoading] = useState(true);
  const [creating, setCreating] = useState(false);
  const [preview, setPreview] = useState(false);
  const [error, setError] = useState('');
  const draft = peopleTask(field, profiles);
  const active = openSearch(tasks, draft.title);
  const reports = tasks.filter(t => field === '全部' || t.title === draft.title || t.title === '寻找牛人 · 全部');
  const matches = profiles.filter(p => (field === '全部' || p.fields.includes(field)) &&
    [p.name, p.headline, p.steps, p.start].join(' ').toLowerCase().includes(query.trim().toLowerCase()));
  const update = (next: string, id?: string) => {
    const p = new URLSearchParams({view:'people'});
    if (next !== '全部') p.set('field', next);
    if (id) p.set('person', id);
    void navigate('/radar?' + p + '#radar');
  };
  const refresh = useCallback(async () => {
    setError('');
    setLoading(true);
    try {
      const rows = await allQuests(url => v2Req(url + '&project=' + encodeURIComponent(peopleProject)));
      setTasks(rows.filter(t => t.project === peopleProject).sort((a,b) => b.created_at.localeCompare(a.created_at)));
    } catch (e) {
      setError(e instanceof Error ? e.message : '任务读取失败');
    } finally { setLoading(false); }
  }, []);
  useEffect(() => { void refresh(); }, [refresh]);

  async function create() {
    if (creating || active) return;
    setCreating(true);
    try {
      const {quest} = await v2Req<{quest:Quest}>('/api/v2/quests/create', {method:'POST', body:draft});
      setTasks(old => [quest,...old]);
    } catch (e) {
      setError(e instanceof Error ? e.message : '创建失败，请刷新任务确认');
    } finally { setCreating(false); setPreview(false); }
  }

  return <section className="people-panel">
    <header>
      <div><h2>寻找牛人</h2><Typography.Text type="secondary">优先看普通家庭、非名校起步的人，追踪他们练了什么、谁帮了忙、第一步怎么走。</Typography.Text></div>
      {active ? <Button href={questHref(active.id)}>查看本轮任务</Button> :
        <Button type="primary" loading={loading} disabled={!!error} onClick={() => setPreview(true)}>找下一批{field === '全部' ? '' : ' · ' + field}</Button>}
    </header>
    <header>
      <Space wrap>{fields.map(f => <Button key={f} aria-pressed={field === f} type={field === f ? 'primary' : 'default'}
        onClick={() => { setQuery(''); update(f); }}>{f}</Button>)}</Space>
      <Input.Search aria-label="搜人物或作品" placeholder="搜人物或作品" allowClear value={query} onChange={e => setQuery(e.target.value)} style={{maxWidth:260}}/>
    </header>
    {error && <Alert type="error" message={error} action={<Button onClick={() => void refresh()}>刷新任务</Button>}/>}
    {reports.length > 0 && <div>
      <Space wrap><b>调研任务与报告</b><Button type="link" loading={loading} onClick={() => void refresh()}>刷新</Button></Space>
      {reports.map(t => <p key={t.id}><StatusTag status={t.status}/><a href={questHref(t.id)}>{t.title} · {t.created_at.slice(0,10)}</a>
        {t.result_summary && <span className="people-result">{t.result_summary}</span>}</p>)}
    </div>}
    <Typography.Text type="secondary">首批档案 · 2027-01-01 · {matches.length} 人　家庭支持、实际学历和转行前资源分开看。资料不足时保留疑问。</Typography.Text>
    {!matches.length && <Empty description="没有匹配的人物"><Button onClick={() => {setQuery('');update('全部');}}>清除筛选</Button></Empty>}
    {(['优先看','待核实','资源对照'] as const).map(group => {
      const rows = matches.filter(p => p.group === group);
      if (!rows.length) return null;
      return <section key={group}><h3>{group} · {rows.length}</h3>
        <Collapse accordion activeKey={params.get('person') || ''} onChange={keys => update(field, keys[0])}
          items={rows.map(p => ({
            key:p.id, label:<Space wrap><strong>{p.name}</strong>{p.fields.map(f => <Tag key={f}>{f}</Tag>)}{p.headline}</Space>,
            children:<>
              <p><b>起点　</b>{p.start}</p><p><b>转折　</b>{p.steps}</p>
              <p><b>谁帮过忙　</b>{p.help}</p><p><b>可以试试　</b>{p.lesson}</p>
              <p><b>证据边界　</b>{p.limits}</p>
              <Space wrap>{p.sources.map(([name,url]) => <a key={url} href={url} target="_blank" rel="noreferrer">{name} ↗</a>)}</Space>
            </>,
          }))}/>
      </section>;
    })}
    <Modal title={draft.title} open={preview} onOk={() => void create()} confirmLoading={creating}
      onCancel={() => !creating && setPreview(false)} okText="创建可领取任务" cancelText="取消">
      <p>创建后由任务看板中的执行者领取，结果会回到本页。不会自动定时运行。</p>
      {draft.instruction.split('\n').map(line => <p key={line}>{line}</p>)}
      <Typography.Text type="secondary">{draft.acceptance}</Typography.Text>
    </Modal>
  </section>;
}
