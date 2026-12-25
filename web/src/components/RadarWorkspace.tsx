import { useEffect, useState } from 'react';
import GlobalHeader from './GlobalHeader';
import InboxCheck from './InboxCheck';
import ModulesPanel from './ModulesPanel';
import TaskPools from './TaskPools';
import Quests from './Quests';
import './InspirationHub.css';
import './RadarWorkspace.css';

/* 一个入口，一行 Tab，点哪个只看哪个。旧路径自动替换为 /radar#tab。 */
type Tab = 'inbox' | 'modules' | 'radar' | 'quests';
const TABS: { key: Tab; label: string }[] = [
  { key: 'inbox', label: '收件箱' },
  { key: 'modules', label: '灵感模块' },
  { key: 'radar', label: '创业雷达' },
  { key: 'quests', label: '任务看板' },
];
const keys = new Set<string>(TABS.map(t => t.key));

function tabOf(): Tab {
  const seg = (location.hash || '').replace(/^#/, '').split('/')[0];
  if (keys.has(seg)) return seg as Tab;
  const p = location.pathname;
  if (p.startsWith('/ideas')) return 'modules';
  if (p.startsWith('/quests')) return 'quests';
  if (p.startsWith('/pools')) return 'radar';
  return 'radar';
}

export default function RadarWorkspace() {
  const [tab, setTab] = useState<Tab>(tabOf);

  useEffect(() => {
    // 统一 URL 到 /radar#tab，避免多路由并存
    if (location.pathname !== '/radar') history.replaceState(null, '', '/radar#' + tab);
    else if (!location.hash) history.replaceState(null, '', '/radar#' + tab);
    document.title = '创业雷达 · GitHub Project Manager';
    const sync = () => setTab(tabOf());
    window.addEventListener('hashchange', sync);
    window.addEventListener('popstate', sync);
    return () => {
      window.removeEventListener('hashchange', sync);
      window.removeEventListener('popstate', sync);
    };
  }, [tab]);

  const go = (next: Tab) => {
    if (next === tab) return;
    history.pushState(null, '', '/radar#' + next);
    setTab(next);
  };

  return (
    <>
      <GlobalHeader current="radar" />
      <div className="rw-tabs" role="tablist" aria-label="创业雷达">
        {TABS.map(t => (
          <button key={t.key} type="button" role="tab" aria-selected={tab === t.key}
            className={'rw-tab' + (tab === t.key ? ' is-active' : '')} onClick={() => go(t.key)}>
            {t.label}
          </button>
        ))}
      </div>
      <main className="rw-main">
        {tab === 'inbox' && <InboxCheck hideCheckButton />}
        {tab === 'modules' && <ModulesPanel openModuleId={new URLSearchParams(location.search).get('module')} />}
        {tab === 'radar' && <TaskPools embedded />}
        {tab === 'quests' && <Quests embedded />}
      </main>
    </>
  );
}
