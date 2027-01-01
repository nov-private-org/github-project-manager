import { useNavigate, useSearchParams } from 'react-router';
/* ===== 仓库看板工具栏：视图切换 / 搜索筛选 / 紧凑统计 / 操作按钮 ===== */
import { useMemo, useState } from 'react';
import { Button, Dropdown, Input, Segmented, Tooltip } from 'antd';
import {
  SearchOutlined, FilterOutlined, ReloadOutlined, DownOutlined, CarryOutOutlined,
  LaptopOutlined, CloudUploadOutlined, MoreOutlined, ThunderboltOutlined,
} from '@ant-design/icons';
import { useBoard, MARK_SET } from '../store';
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
  const navigate=useNavigate();
  const [params]=useSearchParams();
  const view=params.get('view');
  const { repos, filter, setFilter, search, setSearch, markOf } = useBoard();
  const [status, setStatus] = useState('');
  const [todoOpen, setTodoOpen] = useState(false);

  const stats = useMemo(() => ({
    unmarked: repos.filter(r => !r.fork && !markOf(r.full_name)).length,
  }), [repos, markOf]);

  const allTags = useMemo(() => {
    const s = new Set<string>();
    for (const r of repos) for (const t of r.topics || []) if (!MARK_SET.has(t)) s.add(t);
    return [...s].sort();
  }, [repos]);

  const refresh = async () => {
    setStatus('正在同步 GitHub…');
    await useBoard.getState().loadRepos(true);
    setStatus('已更新');
    setTimeout(() => setStatus(''), 2500);
  };

  const currentFilterLabel = FILTER_LABEL[filter] || (filter.startsWith('tag:') ? '#' + filter.slice(4) : '筛选');

  return (
    <div className="rb-toolbar" role="region" aria-label="仓库工具栏">
      <Segmented
        className="rb-view-switch"
        value={view === 'graph' ? 'graph' : 'table'}
        onChange={v => navigate('/?view='+v)}
        options={[
          { value: 'table', label: '仓库列表' },
          { value: 'graph', label: '图库甘特' },
        ]}
      />
      <Input
        className="rb-search"
        prefix={<SearchOutlined style={{ color: '#9aa0ab' }} />}
        placeholder="搜索仓库、用途或标签…"
        value={search}
        onChange={e => setSearch(e.target.value)}
        allowClear
        aria-label="搜索仓库"
      />
      <Dropdown
        menu={{
          items: [
            ...FILTER_ITEMS.map(i => 'key' in i ? {
              ...i,
              label: <span style={filter === (i as { key: string }).key ? { fontWeight: 600, color: '#3370ff' } : {}}>{(i as { label: string }).label}</span>,
            } : i),
            ...(allTags.length ? [{ type: 'divider' as const }, ...allTags.map(t => ({
              key: 'tag:' + t,
              label: <span style={filter === 'tag:' + t ? { fontWeight: 600, color: '#3370ff' } : {}}>#{t}</span>,
            }))] : []),
          ] as never,
          onClick: ({ key }) => setFilter(key),
        }}
      >
        <Button icon={<FilterOutlined />}>{currentFilterLabel} <DownOutlined style={{ fontSize: 10 }} /></Button>
      </Dropdown>
      <Tooltip title="重新从 GitHub 拉取仓库">
        <Button icon={<ReloadOutlined />} onClick={refresh} aria-label="刷新仓库列表" />
      </Tooltip>
      {status && <span className="rb-refresh-ok">{status}</span>}
      <span className="rb-stats-inline">
        <span>共 <b>{repos.length}</b></span>
        <span>未梳理 <b className={stats.unmarked ? 'warn' : ''}>{stats.unmarked}</b></span>
      </span>

      <div className="rb-toolbar-right">
        <Button icon={<CarryOutOutlined />} onClick={() => setTodoOpen(true)}>待办</Button>
        <Button icon={<LaptopOutlined />} onClick={onOpenLocal}>本地仓库</Button>
        <Button type="primary" icon={<CloudUploadOutlined />} onClick={onOpenPublish}>推项目</Button>
        <Dropdown
          menu={{
            items: [
              { key: 'skills', icon: <ThunderboltOutlined />, label: '技能商店' },
              { key: 'lab', label: <a href="/lab">想法箱</a> },
              { key: 'flow', label: <a href="/flow">工作流编排</a> },
            ],
            onClick: ({ key }) => { if (key === 'skills') onOpenSkills(); },
          }}
        >
          <Button icon={<MoreOutlined />} aria-label="更多操作" />
        </Dropdown>
      </div>
      <TodoModal open={todoOpen} onClose={() => setTodoOpen(false)} />
    </div>
  );
}
