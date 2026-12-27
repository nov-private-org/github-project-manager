import { lazy, Suspense, useEffect, useState } from 'react';
import GlobalHeader from './GlobalHeader';
import InboxPanel from './RadarInbox';
import IdeasPanel from './IdeasPanel';
import Quests from './Quests';
import { v2Req, type Stats } from '../v2';
import './RadarWorkspace.css';

const BlueRuns = lazy(() => import('./BlueRuns'));
type Tab = 'inbox' | 'radar' | 'quests' | 'runs';
const TABS: { key: Tab; label: string }[] = [
  { key: 'inbox', label: '收件箱' },
  { key: 'radar', label: '创业雷达' },
  { key: 'quests', label: '任务看板' },
  { key: 'runs', label: '执行监控' },
];

export default function RadarWorkspace() {
  const [tab, setTab] = useState<Tab>(() => {
    const h = location.hash.replace(/^#/, '');
    return h === 'inbox' || h === 'radar' || h === 'runs' ? h : 'quests';
  });
  const [stats, setStats] = useState<Stats | null>(null);

  useEffect(() => {
    document.title = '创业雷达 · GitHub Project Manager';
    if (location.pathname !== '/radar' || !location.hash) history.replaceState(null, '', '/radar#' + tab);
    const sync = () => {
      const h = location.hash.replace(/^#/, '');
      setTab(h === 'inbox' || h === 'radar' || h === 'runs' ? h : 'quests');
    };
    window.addEventListener('hashchange', sync);
    window.addEventListener('popstate', sync);
    return () => { window.removeEventListener('hashchange', sync); window.removeEventListener('popstate', sync); };
  }, [tab]);

  useEffect(() => {
    const load = () => v2Req<Stats>('/api/v2/stats').then(setStats).catch(() => {});
    void load();
    const timer = setInterval(() => { if (document.visibilityState === 'visible') void load(); }, 60000);
    return () => clearInterval(timer);
  }, []);

  const go = (next: Tab) => {
    if (next === tab) return;
    history.pushState(null, '', '/radar#' + next);
    setTab(next);
  };
  const count = (t: Tab): number | null => {
    if (!stats || t === 'runs') return null;
    if (t === 'inbox') return stats.raw.pending + stats.raw.retry;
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
        {tab === 'inbox' && <InboxPanel />}
        {tab === 'radar' && <IdeasPanel />}
        {tab === 'quests' && <Quests embedded />}
        {tab === 'runs' && <Suspense fallback={<p>正在读取执行记录…</p>}><BlueRuns /></Suspense>}
      </main>
    </>
  );
}
