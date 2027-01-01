import { useEffect, useState } from 'react';
import { Dropdown, App } from 'antd';
import AgentTokensModal from './AgentTokensModal';
import GlobalSearch from './GlobalSearch';
import {
  HomeOutlined, ReadOutlined, ShoppingOutlined, CompassOutlined, AppstoreOutlined, BranchesOutlined, PlaySquareOutlined,
  EditOutlined, RadarChartOutlined, RobotOutlined, LogoutOutlined, SettingOutlined, DownOutlined, KeyOutlined, SearchOutlined, SolutionOutlined,
} from '@ant-design/icons';
import { api } from '../api';
import './global.css';

export type NavKey = 'home' | 'board' | 'video' | 'radar' | 'flow' | 'drafts' | string;

const NAV_ITEMS: { key: string; label: string; href: string; icon: typeof AppstoreOutlined }[] = [
  { key: 'home', label: '工作台', href: '/', icon: AppstoreOutlined },
  { key: 'briefing', label: 'AI 快讯', href: '/briefing', icon: ReadOutlined },
  { key: 'board', label: '仓库看板', href: '/?view=table', icon: BranchesOutlined },
  { key: 'video', label: '视频提取', href: '/video', icon: PlaySquareOutlined },
  { key: 'drafts', label: '备稿中心', href: '/drafts', icon: EditOutlined },
  { key: 'rental', label: '找租房', href: '/?view=rental', icon: HomeOutlined },
  { key: 'travel', label: '四季旅游', href: '/travel', icon: CompassOutlined },
  { key: 'shop', label: '万能购', href: '/?view=shop', icon: ShoppingOutlined },
  { key: 'jobs', label: '找工作', href: '/jobs', icon: SolutionOutlined },
  { key: 'radar', label: '创业雷达', href: '/radar', icon: RadarChartOutlined },
  { key: 'model-admin', label: '模型管理', href: '/admin/models?view=history', icon: SettingOutlined },
  { key: 'blue', label: '蓝海工作台', href: '/blue', icon: CompassOutlined },
];

export default function GlobalHeader({
  current, login = '', aiOpen, onToggleAi, onNavSelect,
}: {
  current: NavKey;
  login?: string;
  aiOpen?: boolean;
  onToggleAi?: () => void;
  onNavSelect?: (key: string, e: React.MouseEvent<HTMLAnchorElement>) => void;
}) {
  const { modal } = App.useApp();
  const [poolAlerts, setPoolAlerts] = useState(0);
  const [tokenModalOpen, setTokenModalOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  function openSearch() {
    const input = document.getElementById('workspace-query');
    if (input) input.focus();
    else setSearchOpen(true);
  }

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); openSearch(); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  useEffect(() => {
    let alive = true;
    const poll = () => fetch('/api/task-pools', {
      method: 'POST',
      headers: { 'x-repo-board': '1', 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'alerts' }),
    }).then(r => r.json()).then(d => { if (alive) setPoolAlerts(d.alerts?.length || 0); }).catch(() => {});
    void poll();
    const t = setInterval(poll, 60000);
    return () => { alive = false; clearInterval(t); };
  }, []);

  useEffect(() => {
    const menu=document.querySelector<HTMLElement>('.gh-menu');
    const active=menu?.querySelector<HTMLElement>('[aria-current="page"]');
    if(menu&&active&&menu.scrollWidth>menu.clientWidth){
      const rect=active.getBoundingClientRect(), box=menu.getBoundingClientRect();
      if(rect.right>box.right)menu.scrollLeft+=rect.right-box.right+8;
      else if(rect.left<box.left)menu.scrollLeft-=box.left-rect.left+8;
    }
  },[current]);

  const logout = () => {
    modal.confirm({
      title: '退出登录？',
      content: '会清除本机保存的 GitHub token，下次使用需要重新授权。',
      okText: '退出登录',
      cancelText: '取消',
      onOk: async () => { await api.logout(); location.href = '/'; },
    });
  };

  const userMenu = {
    items: [
      { key: 'models', icon: <SettingOutlined />, label: <a href="/admin/models?view=history">模型管理</a> },
      { key: 'agent-tokens', icon: <KeyOutlined />, label: 'Agent Token 管理' },
      ...(login ? [{ key: 'logout', icon: <LogoutOutlined />, danger: true, label: '退出登录' }] : []),
    ],
    onClick: ({ key }: { key: string }) => { if (key === 'logout') logout(); if (key === 'agent-tokens') setTokenModalOpen(true); },
  };

  return (
    <>
    <header className="gh">
      <div className="gh-inner">
        <a className="gh-brand" href="/" aria-label="Repo Board 首页">
          <svg className="gh-logo" viewBox="0 0 32 32" aria-hidden="true">
            <rect width="32" height="32" rx="8" fill="#1f2937" />
            <rect x="7" y="7" width="8" height="8" rx="2" fill="#5b8cff" />
            <rect x="17" y="7" width="8" height="8" rx="2" fill="#fff" />
            <rect x="7" y="17" width="8" height="8" rx="2" fill="#fff" opacity="0.85" />
            <rect x="17" y="17" width="8" height="8" rx="2" fill="#5b8cff" opacity="0.7" />
          </svg>
          <span className="gh-title">Repo Board</span>
        </a>

        <nav className="gh-nav" aria-label="主导航">
          <ul className="gh-menu">
            {NAV_ITEMS.map(item => {
              const active = item.key === current || (item.key === 'board' && current === 'graph');
              const Icon = item.icon;
              return (
                <li key={item.key}>
                  <a
                    href={item.href}
                    className={'gh-link' + (active ? ' is-active' : '')}
                    aria-current={active ? 'page' : undefined}
                    onClick={e => onNavSelect?.(item.key, e)}
                  >
                    <Icon className="gh-link-icon" aria-hidden="true" />
                    <span>{item.label}</span>
                    {item.key === 'radar' && poolAlerts > 0 && (
                      <span className="gh-alert-dot" title={`${poolAlerts} 个渠道到达半额保留线`} aria-label={`${poolAlerts} 条提醒`}>{poolAlerts}</span>
                    )}
                  </a>
                </li>
              );
            })}
          </ul>
        </nav>

        <div className="gh-right">
          <button type="button" className="gh-search-btn" onClick={() => openSearch()} aria-label="全局搜索">
            <SearchOutlined aria-hidden="true" /><span className="gh-search-label">搜索</span><kbd>⌘K</kbd>
          </button>
          {onToggleAi ? (
            <button type="button" className={'gh-ai-btn' + (aiOpen ? ' is-active' : '')} onClick={onToggleAi} aria-pressed={!!aiOpen} aria-label="AI 助手">
              <RobotOutlined aria-hidden="true" /><span className="gh-ai-label">AI 助手</span>
            </button>
          ) : (
            <a className="gh-ai-btn" href="/?panel=chat" aria-label="AI 助手">
              <RobotOutlined aria-hidden="true" /><span className="gh-ai-label">AI 助手</span>
            </a>
          )}
          {login ? (
            <Dropdown menu={userMenu} trigger={['click']} placement="bottomRight">
              <button type="button" className="gh-user" aria-label={`账号 ${login} 菜单`}>
                <span className="gh-avatar" aria-hidden="true">{login.slice(0, 1).toUpperCase()}</span>
                <span className="gh-username">{login}</span>
                <DownOutlined className="gh-caret" aria-hidden="true" />
              </button>
            </Dropdown>
          ) : null}
        </div>
      </div>
    </header>
    <AgentTokensModal open={tokenModalOpen} onClose={() => setTokenModalOpen(false)} />
    <GlobalSearch open={searchOpen} onClose={() => setSearchOpen(false)} />
    </>
  );
}
