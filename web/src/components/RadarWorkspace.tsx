import { useEffect, useState } from 'react';
import GlobalHeader from './GlobalHeader';
import InboxPanel from './RadarInbox';
import IdeasPanel from './IdeasPanel';
import Quests from './Quests';
import { v2Req, type Stats } from '../v2';
import './RadarWorkspace.css';

/* 创业雷达三个 Tab：收件箱（处理素材）→ 创业雷达（做不做）→ 任务看板（执行） */
type Tab = 'inbox' | 'radar' | 'quests';
const TABS: { key: Tab; label: string }[] = [
  { key: 'inbox', label: '收件箱' },
  { key: 'radar', label: '创业雷达' },
  { key: 'quests', label: '任务看板' },
];

function currentView(): { tab: Tab; moduleId: string | null } {
  const moduleId = new URLSearchParams(location.search).get('module') || null;
  if (moduleId) return { tab: 'radar', moduleId };
  const h = location.hash.replace(/^#/, '');
  if (h === 'inbox') return { tab: 'inbox', moduleId: null };
  if (h === 'radar' || h === 'modules' || location.pathname.replace(/\/$/, '') === '/ideas') return { tab: 'radar', moduleId: null };
  return { tab: 'quests', moduleId: null };
}

export default function RadarWorkspace() {
  const [view, setView] = useState(currentView);
  const { tab, moduleId } = view;
  const [stats, setStats] = useState<Stats | null>(null);

  useEffect(() => {
    document.title = '创业雷达 · GitHub Project Manager';
    const sync = () => {
      const next = currentView();
      const target = '/radar' + location.search + '#' + next.tab;
      if (location.pathname + location.search + location.hash !== target) history.replaceState(null, '', target);
      setView(next);
    };
    sync();
    window.addEventListener('hashchange', sync);
    window.addEventListener('popstate', sync);
    return () => { window.removeEventListener('hashchange', sync); window.removeEventListener('popstate', sync); };
  }, []);

  useEffect(() => {
    const load = () => v2Req<Stats>('/api/v2/stats').then(setStats).catch(() => {});
    void load();
    const timer = setInterval(() => { if (document.visibilityState === 'visible') void load(); }, 60000);
    return () => clearInterval(timer);
  }, []);

  const go = (next: Tab) => {
    if (next === tab && !moduleId) return;
    history.pushState(null, '', '/radar#' + next);
    setView({ tab: next, moduleId: null });
  };
  const count = (t: Tab): number | null => {
    if (!stats) return null;
    if (t === 'inbox') return stats.raw.unprocessed + stats.raw.grouped;
    if (t === 'radar') return stats.modules.total - stats.modules.dismissed;
    return stats.quests.pending_approval + stats.quests.available + stats.quests.claimed + stats.quests.submitted;
  };

  return (
    <>
      <GlobalHeader current="radar" />
      <div className="rw-tabs" role="tablist" aria-label="创业雷达">
        {TABS.map(t => (
          <button key={t.key} type="button" role="tab" aria-selected={tab === t.key}
            className={'rw-tab' + (tab === t.key ? ' is-active' : '')} onClick={() => go(t.key)}>
            {t.label}
            {count(t.key) !== null && <span className="rw-count">{count(t.key)}</span>}
          </button>
        ))}
      </div>
      <main className="rw-main">
        {tab === 'inbox' && <InboxPanel totalRaw={stats?.raw.total} />}
        {tab === 'radar' && <IdeasPanel openModuleId={moduleId} />}
        {tab === 'quests' && <Quests embedded />}
      </main>
    </>
  );
}
