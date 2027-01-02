import { Link } from 'react-router';
import { useEffect, useState } from 'react';
import { Dropdown, App, Drawer } from 'antd';
import AgentTokensModal from './AgentTokensModal';
import GlobalSearch from './GlobalSearch';
import {
  InboxOutlined, BarChartOutlined, MenuOutlined, HomeOutlined, ReadOutlined, ShoppingOutlined, CompassOutlined, AppstoreOutlined, BranchesOutlined, PlaySquareOutlined,
  EditOutlined, RadarChartOutlined, RobotOutlined, LogoutOutlined, SettingOutlined, DownOutlined, KeyOutlined, SearchOutlined, SolutionOutlined,
} from '@ant-design/icons';
import { api } from '../api';
import './global.css';

export type NavKey = 'home' | 'board' | 'video' | 'radar' | 'flow' | 'drafts' | string;

export const SYSTEM_LINKS = [
  { key: 'model-admin', label: '模型管理', href: '/admin/models?view=history', icon: SettingOutlined },
  { key: 'inbox-history', label: '飞书转换', href: '/admin/models?view=history&tab=inbox', icon: InboxOutlined },
  { key: 'video-usage', label: '视频转文字用量', href: '/admin/vt?view=history', icon: BarChartOutlined },
];

const NAV_GROUPS = [
  { title: '常用', items: [
    { key: 'home', label: '工作台', href: '/', icon: AppstoreOutlined },
    { key: 'briefing', label: 'AI 快讯', href: '/briefing', icon: ReadOutlined },
    { key: 'board', label: '仓库看板', href: '/?view=table', icon: BranchesOutlined },
  ] },
  { title: '内容创作', items: [
    { key: 'video', label: '视频提取', href: '/video', icon: PlaySquareOutlined },
    { key: 'media21', label: '自媒体孵化', href: '/blue#/app/media21', icon: ReadOutlined },
    { key: 'drafts', label: '备稿中心', href: '/drafts', icon: EditOutlined },
  ] },
  { title: '创业研究', items: [
    { key: 'radar', label: '创业雷达', href: '/radar', icon: RadarChartOutlined },
    { key: 'blue', label: '蓝海工作台', href: '/blue', icon: CompassOutlined },
  ] },
  { title: '工作与生活', items: [
    { key: 'jobs', label: '找工作', href: '/jobs', icon: SolutionOutlined },
    { key: 'rental', label: '找租房', href: '/?view=rental', icon: HomeOutlined },
    { key: 'travel', label: '四季旅游', href: '/travel', icon: CompassOutlined },
    { key: 'shop', label: '万能购', href: '/?view=shop', icon: ShoppingOutlined },
  ] },
  { title: '系统', items: SYSTEM_LINKS },
];

export default function GlobalHeader({
  current, login = '', aiOpen, onToggleAi,
}: {
  current: NavKey;
  login?: string;
  aiOpen?: boolean;
  onToggleAi?: () => void;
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

  const [menuOpen, setMenuOpen] = useState(false);
  useEffect(() => {
    const desktop = window.matchMedia('(min-width: 1100px)');
    const close = () => setMenuOpen(false);
    desktop.addEventListener('change', close);
    return () => desktop.removeEventListener('change', close);
  }, []);
  useEffect(() => {
    document.querySelector('.gh-sidebar [aria-current="page"]')?.scrollIntoView({ block: 'nearest' });
  }, [current]);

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
      { key: 'models', icon: <SettingOutlined />, label: <Link to="/admin/models?view=history">模型管理</Link> },
      { key: 'agent-tokens', icon: <KeyOutlined />, label: 'Agent Token 管理' },
      ...(login ? [{ key: 'logout', icon: <LogoutOutlined />, danger: true, label: '退出登录' }] : []),
    ],
    onClick: ({ key }: { key: string }) => { if (key === 'logout') logout(); if (key === 'agent-tokens') setTokenModalOpen(true); },
  };

  const navigation = (
    <nav className="gh-nav" aria-label="主导航">
      {NAV_GROUPS.map(group => (
        <div key={group.title}>
          <div className="gh-group">{group.title}</div>
          <ul className="gh-menu" aria-label={group.title}>
            {group.items.map(item => {
              const active = item.key === current || (item.key === 'board' && current === 'graph');
              const Icon = item.icon;
              return (
                <li key={item.key}>
                  <Link
                    to={item.href}
                    className={'gh-link' + (active ? ' is-active' : '')}
                    aria-current={active ? 'page' : undefined}
                    onClick={() => setMenuOpen(false)}
                  >
                    <Icon className="gh-link-icon" aria-hidden="true" />
                    <span>{item.label}</span>
                    {item.key === 'radar' && poolAlerts > 0 && (
                      <span className="gh-alert-dot" title={`${poolAlerts} 个渠道到达半额保留线`} aria-label={`${poolAlerts} 条提醒`}>{poolAlerts}</span>
                    )}
                  </Link>
                  {active && item.key === 'jobs' && <div data-job-menu="" />}
                </li>
              );
            })}
          </ul>
        </div>
      ))}
    </nav>
  );

  return (
    <>
    <header className={current === 'home' ? 'gh gh-home' : 'gh'}>
      <div className="gh-inner">
        <button type="button" className="gh-toggle" aria-label="打开主导航" aria-expanded={menuOpen} onClick={() => setMenuOpen(true)}>
          <MenuOutlined />
        </button>
        <Link className="gh-brand" to="/" aria-label="GPM 首页">
          <svg className="gh-logo" viewBox="0 0 32 32" aria-hidden="true">
            <rect width="32" height="32" rx="8" fill="#1f2937" />
            <rect x="7" y="7" width="8" height="8" rx="2" fill="#5b8cff" />
            <rect x="17" y="7" width="8" height="8" rx="2" fill="#fff" />
            <rect x="7" y="17" width="8" height="8" rx="2" fill="#fff" opacity="0.85" />
            <rect x="17" y="17" width="8" height="8" rx="2" fill="#5b8cff" opacity="0.7" />
          </svg>
          <span className="gh-title">GPM</span>
        </Link>

        <div className="gh-right">
          <button type="button" className="gh-search-btn" onClick={() => openSearch()} aria-label="全局搜索">
            <SearchOutlined aria-hidden="true" /><span className="gh-search-label">搜索</span><kbd>⌘K</kbd>
          </button>
          {onToggleAi ? (
            <button type="button" className={'gh-ai-btn' + (aiOpen ? ' is-active' : '')} onClick={onToggleAi} aria-pressed={!!aiOpen} aria-label="AI 助手">
              <RobotOutlined aria-hidden="true" /><span className="gh-ai-label">AI 助手</span>
            </button>
          ) : (
            <Link className="gh-ai-btn" to="/?panel=chat" aria-label="AI 助手">
              <RobotOutlined aria-hidden="true" /><span className="gh-ai-label">AI 助手</span>
            </Link>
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
    <aside className="gh-sidebar">{navigation}</aside>
    <Drawer title="主导航" placement="left" size={260} open={menuOpen} onClose={() => setMenuOpen(false)} destroyOnHidden>
      {navigation}
    </Drawer>
    <AgentTokensModal open={tokenModalOpen} onClose={() => setTokenModalOpen(false)} />
    <GlobalSearch open={searchOpen} onClose={() => setSearchOpen(false)} />
    </>
  );
}
