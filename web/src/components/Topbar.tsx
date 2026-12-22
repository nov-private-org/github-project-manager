/* ===== 顶栏：统计/搜索/筛选/功能按钮/身份 ===== */
import { useMemo, useState, useEffect } from 'react';
import { Button, Dropdown, Input, Space, Tag, App } from 'antd';
import { useBoard, MARK_SET } from '../store';
import { api } from '../api';
import TodoModal from './TodoModal';

const FILTER_ITEMS = [
  { key: 'all', label: '全部' },
  { key: 'unmarked', label: '未梳理' },
  { type: 'divider' as const },
  { key: 'core', label: '核心' },
  { key: 'watching', label: '观望' },
  { key: 'parked', label: '弃置' },
  { key: 'done', label: '完结' },
  { type: 'divider' as const },
  { key: 'priv', label: '只看私仓' },
  { key: 'active', label: '未归档' },
  { key: 'archived', label: '已归档' },
];
const FILTER_LABEL: Record<string, string> = Object.fromEntries(FILTER_ITEMS.filter(i => 'key' in i).map(i => [(i as { key: string }).key, (i as { label: string }).label]));

export default function Topbar({ onOpenSkills, onOpenLocal, onOpenPublish }: { onOpenSkills: () => void; onOpenLocal: () => void; onOpenPublish: () => void }) {
  const { modal } = App.useApp();
  const { repos, filter, setFilter, search, setSearch, login, view, setView, setAiOpen, aiOpen, markOf } = useBoard();
  const [status, setStatus] = useState('');
  const [todoOpen, setTodoOpen] = useState(false);

  const [poolAlerts,setPoolAlerts]=useState(0)
  useEffect(()=>{
    const poll=()=>fetch('/api/task-pools',{method:'POST',headers:{'x-repo-board':'1','Content-Type':'application/json'},body:JSON.stringify({action:'alerts'})})
      .then(r=>r.json()).then(d=>setPoolAlerts(d.alerts?.length||0)).catch(()=>{})
    void poll()
    const timer=setInterval(poll,60000)
    return ()=>clearInterval(timer)
  },[])
  const stats = useMemo(() => ({
    priv: repos.filter(r => r.private).length,
    pub: repos.filter(r => !r.private).length,
    fork: repos.filter(r => r.fork).length,
    org: repos.filter(r => r.owner && r.owner !== login).length,
    unmarked: repos.filter(r => !r.fork && !markOf(r.full_name)).length,
  }), [repos, login, markOf]);

  const allTags = useMemo(() => {
    const s = new Set<string>();
    for (const r of repos) for (const t of r.topics || []) if (!MARK_SET.has(t)) s.add(t);
    return [...s].sort();
  }, [repos]);

  const refresh = async () => {
    setStatus('正在从 GitHub 实时读取…');
    await useBoard.getState().loadRepos();
    setStatus('已更新 ' + new Date().toLocaleTimeString());
    setTimeout(() => setStatus(''), 3000);
  };

  const logout = () => {
    modal.confirm({
      title: '退出登录？',
      content: '会清除本机保存的 GitHub token，下次使用需要重新授权。',
      onOk: async () => {
        await api.logout();
        location.reload();
      },
    });
  };

  if (view === 'plan') return (
    <div className="plan-nav">
      <strong>Repo Board</strong>
      <Button href="https://gpm.quads.ltd/pools" type="text">任务池{poolAlerts>0&&<Tag color="orange">{poolAlerts} 个渠道到半额</Tag>}</Button>
      <Button href="/video" type="text">视频提取</Button>
      <Button href="/video#ideas" type="text">灵感归档</Button>
      <Button href="/video#flow" type="text">灵感工作流</Button>
      <Button href="/drafts?line=video-transcriber" type="text">备稿中心</Button>
      <Button type="text" onClick={() => setView('table')}>仓库看板</Button>
      <Button type="text" onClick={() => setView('graph')}>图库与完整甘特</Button>
      <Button type="text" onClick={() => setAiOpen(!aiOpen)}>AI 助手</Button>
    </div>
  );
  return (
    <div style={{ background: '#fff', borderBottom: '1px solid #e4e7ed', padding: '8px 16px', display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
      <Button size="small" onClick={() => setView('plan')}>工作台</Button>
      <Button size="small" href="https://gpm.quads.ltd/pools">任务池{poolAlerts>0&&<Tag color="orange">{poolAlerts} 个渠道到半额</Tag>}</Button>
      <Button size="small" href="/video">视频提取</Button>
      <Button size="small" href="/video#ideas">灵感归档</Button>
      <Button size="small" href="/video#flow">灵感工作流</Button>
      <Button size="small" href="/drafts?line=video-transcriber">备稿中心</Button>
      <b style={{ fontSize: 15, whiteSpace: 'nowrap' }}>📦 仓库看板</b>
      <Space size={4} style={{ fontSize: 12 }}>
        <Tag color="gold">{stats.priv} 私仓</Tag>
        <Tag color="green">{stats.pub} 公仓</Tag>
        <Tag>{stats.fork} fork</Tag>
        <Tag color="purple">{stats.org} 组织</Tag>
        <Tag color={stats.unmarked ? 'orange' : 'default'}>{stats.unmarked} 未梳理</Tag>
      </Space>
      {status && <span style={{ fontSize: 11, color: '#8f959e' }}>{status}</span>}
      <Input.Search
        size="small"
        placeholder="搜索…"
        style={{ width: 150 }}
        value={search}
        onChange={e => setSearch(e.target.value)}
        allowClear
      />
      <Dropdown
        menu={{
          items: [
            ...FILTER_ITEMS.map(i => 'key' in i ? { ...i, label: <span style={filter === (i as { key: string }).key ? { fontWeight: 700, color: '#3370ff' } : {}}>{(i as { label: string }).label}</span> } : i),
            ...(allTags.length ? [{ type: 'divider' as const }, ...allTags.map(t => ({
              key: 'tag:' + t,
              label: <span style={filter === 'tag:' + t ? { fontWeight: 700, color: '#3370ff' } : {}}>🏷 {t}</span>,
            }))] : []),
          ] as never,
          onClick: ({ key }) => setFilter(key),
        }}
      >
        <Button size="small">{FILTER_LABEL[filter] || (filter.startsWith('tag:') ? '🏷 ' + filter.slice(4) : '全部')} ▾</Button>
      </Dropdown>
      <Button size="small" onClick={refresh} title="重新从 GitHub 拉取">↻</Button>
      <span style={{ flex: 1 }} />
      <Button size="small" onClick={() => setTodoOpen(true)}>📋 待办</Button>
      <Button size="small" type={view === 'graph' ? 'primary' : 'default'} onClick={() => setView(view === 'graph' ? 'table' : 'graph')}>🕸 图库</Button>
      <Button size="small" onClick={onOpenLocal}>🖥 本地仓库</Button>
      <Button size="small" onClick={onOpenPublish}>☁ 推项目</Button>
      <Button size="small" onClick={onOpenSkills}>🎯 技能</Button>
      <Button size="small" href="/lab">💡 想法</Button>
      <Button size="small" href="/flow">🧭 工作流</Button>
      <Button size="small" type={aiOpen ? 'primary' : 'default'} onClick={() => setAiOpen(!aiOpen)}>AI 助手</Button>
      <span style={{ fontSize: 12, color: '#8f959e' }}>{login}</span>
      <Button size="small" type="text" onClick={logout}>退出登录</Button>
      <TodoModal open={todoOpen} onClose={() => setTodoOpen(false)} />
    </div>
  );
}
