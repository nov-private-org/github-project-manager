import { useEffect, useState } from 'react';
import { Alert, App, Button, Card, Input, Popconfirm, Select, Space, Tag, Typography } from 'antd';
import { req } from '../api';

type Group = { id: string; members: string[]; routing: string };
type State = {
  groups: Group[];
  models: { id: string; free: boolean; canDistill?: boolean }[];
  policy: { id?: string; paused?: boolean } | null;
  lastLimit?: { model: string; at: number };
  lastSuccess?: { model: string; at: number };
  retryAt?: number | null;
  login: string; signedIn: boolean; safe: boolean;
};
const endpoint = '/api/models/magpie';
const short = (id: string) => id.replace(/^workbuddy-ai\//, '');
const post = (body: unknown) => req<{ url?: string; login?: string }>(endpoint, { method: 'POST', body });

export default function MagpiePanel() {
  const { message } = App.useApp();
  const [data, setData] = useState<State>();
  const [error, setError] = useState('');
  const [url, setUrl] = useState('');
  const [busy, setBusy] = useState(false);
  const [selected, setSelected] = useState('');
  const [name, setName] = useState('gpm-distill');
  const [members, setMembers] = useState<string[]>([]);
  const group = data?.groups.find(g => g.id === selected);
  const id = group?.id || name;
  const allowed = (id: string) => data?.models.some(m => m.id === id && m.free);
  const valid = members.length > 0 && members.every(allowed);
  const executable = members.some(id => data?.models.some(m => m.id === id && m.canDistill));
  const saved = group && JSON.stringify(group.members) === JSON.stringify(members);
  const bound = data?.policy?.id === id;

  async function load(preferred?: string) {
    try {
      const d = await req<State>(endpoint);
      setData(d);
      const g = d.groups.find(g => g.id === (preferred ?? d.policy?.id ?? 'free-only'));
      setSelected(g?.id || '');
      setMembers(g?.members || []);
      setError('');
    } catch (e) { setError((e as Error).message); }
  }
  useEffect(() => { void load(); }, []);
  useEffect(() => {
    if (!url) return;
    const timer = setInterval(async () => {
      try {
        const { login } = await post({ action: 'status' });
        if (login === 'waiting') return;
        setUrl('');
        if (login === 'done') { message.success('授权完成'); await load(); }
        else setError('授权失败或超时，请重新登录');
      } catch { setUrl(''); setError('授权状态不可用，请刷新'); }
    }, 3000);
    return () => clearInterval(timer);
  }, [url, message]);

  async function act(action: string) {
    setBusy(true);
    setError('');
    try {
      const result = await post({ action, id, members, previous: group?.members });
      if (result.url) setUrl(result.url);
      else { message.success('已更新'); await load(id); }
    } catch (e) { setError((e as Error).message); }
    finally { setBusy(false); }
  }
  return <Card size="small" title="Magpie · WorkBuddy AI" style={{ marginTop: 12 }}
    extra={<Button type="link" size="small" disabled={busy} onClick={() => load(selected)}>刷新</Button>}>
    <Space orientation="vertical" style={{ width: '100%' }} size={12}>
      {error && <Alert type="error" title={error} showIcon />}
      {url ? <Button type="primary" href={url} target="_blank" rel="noopener noreferrer">打开 WorkBuddy AI 授权页</Button>
        : <Button disabled={busy} onClick={() => act('login')}>{data?.signedIn ? '已登录 · 重新授权 WorkBuddy AI' : '登录 WorkBuddy AI'}</Button>}
      {data && <>
        {!data.safe && <Alert type="warning" title="无法确认配置或存在供应商回退，禁止绑定" />}
        <Typography.Text type="secondary">当前服务器 · 目录 {data.models.length} 个模型，零倍率免费 {data.models.filter(m => m.free).length} 个</Typography.Text>
        <Space wrap>
          <Tag color={data.policy?.id ? 'blue' : 'default'}>文字蒸馏 · {data.policy?.paused ? '对账异常，已暂停' : data.policy?.id || '沿用原配置'}</Tag>
          {data.policy && <Button size="small" disabled={busy} onClick={() => act('disable')}>恢复原配置</Button>}
        </Space>
        {data.retryAt && <Alert type="warning" title={'Magpie 共享限流 · '+new Date(data.retryAt).toLocaleString()+' 前暂停全部该端点调用'} />}
        {data.lastLimit && <Typography.Text type="warning">最近 429 · {short(data.lastLimit.model)} · {new Date(data.lastLimit.at).toLocaleString()}</Typography.Text>}
        {data.lastSuccess && <Typography.Text>最近成功 · {short(data.lastSuccess.model)} · {new Date(data.lastSuccess.at).toLocaleString()}</Typography.Text>}
        <Select aria-label="路由组" style={{ width: '100%' }} value={selected}
          options={[{ value: '', label: '＋ 新建路由组' }, ...data.groups.map(g => ({ value: g.id, label: 'group/' + g.id + ' · ' + g.routing }))]}
          onChange={v => { setSelected(v); setMembers(data.groups.find(g => g.id === v)?.members || []); }} />
        {!group && <Input aria-label="组 ID" value={name} onChange={e => setName(e.target.value)} placeholder="gpm- 开头的小写组名" />}
        <Typography.Text>组成员 · 蒸馏按选择顺序调用</Typography.Text>
        <Select mode="multiple" aria-label="WorkBuddy 模型" style={{ width: '100%' }} value={members}
          placeholder="选择免费模型" onChange={setMembers} optionFilterProp="label"
          options={data.models.map(m => ({ value: m.id, label: short(m.id) + (!m.free ? ' · 非免费或未核实' : !m.canDistill ? ' · 可管理，暂未核实计量' : ''), disabled: !m.free }))} />
        {members.filter(m => !allowed(m)).map(m => <Alert key={m} type="warning" title={short(m) + ' 不可用，请移除或新建组'} />)}
        <Space wrap>
          <Popconfirm title={group ? '更新此组会影响使用它的其他客户端，确认保存？' : '在当前服务器创建路由组？'}
            onConfirm={() => act(group ? 'edit' : 'create')}>
            <Button disabled={busy || !valid || bound || !!saved}>{group ? '保存组成员' : '创建组'}</Button>
          </Popconfirm>
          <Popconfirm title="允许将手动和定时整理的文字发送给所选 WorkBuddy 模型？"
            description="仅授权免费且有可核计量的成员。Magpie 遇 429 整端点按 Retry-After 冷却，不切换同端点模型。"
            onConfirm={() => act('enable')}>
            <Button type="primary" disabled={busy || !valid || !executable || !saved || bound || !data.safe || !data.signedIn}>用于文字蒸馏</Button>
          </Popconfirm>
        </Space>
        <Typography.Text type="secondary">仅明确免费白名单且账本可核的 DeepSeek 可执行文字蒸馏；其他目录免费成员仍可管理，计量未核实不调用。转写保持原配置，摘要共用免费预算与冷却。</Typography.Text>
      </>}
    </Space>
  </Card>;
}
