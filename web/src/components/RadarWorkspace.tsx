import { pageSnapshot } from '../pageSnapshot';
import { lazy, Suspense, useEffect, useState } from 'react';
import GlobalHeader from './GlobalHeader';
import InboxPanel from './RadarInbox';
import IdeasPanel from './IdeasPanel';
import Quests from './Quests';
import { v2Req, type Stats } from '../v2';
import { desireHref } from '../desire';
import './RadarWorkspace.css';

const Atlas=lazy(()=>import('../atlas/Atlas'));
const BlueRuns = lazy(() => import('./BlueRuns'));
const DesirePanel = lazy(() => import('./DesirePanel'));
type Tab = 'inbox' | 'radar' | 'quests' | 'atlas' | 'runs';
const TABS: { key: Tab; label: string }[] = [
  { key: 'inbox', label: '收件箱' },
  { key: 'radar', label: '创业雷达' },
  { key: 'quests', label: '任务看板' },
  { key: 'atlas', label: '全球覆盖' },
  { key: 'runs', label: '执行监控' },
];

function readRoute() {
  const h = location.hash.slice(1);
  const search = location.search;
  const desire = new URLSearchParams(search).get('view') === 'desire';
  const tab: Tab = h === 'atlas' || h === 'inbox' || h === 'radar' || h === 'runs' ? h : !h && (desire || new URLSearchParams(search).has('module')) ? 'radar' : 'quests';
  return { tab, search, desire: tab === 'radar' && desire };
}

export default function RadarWorkspace() {
  const [{ tab, search, desire }, setRoute] = useState(readRoute);
  const [stats, setStats] = useState<Stats | null>(() => statsCache.read() ?? null);

  useEffect(() => {
    document.title = (desire ? '欲望雷达 · ' : '') + '创业雷达 · GitHub Project Manager';
    if (location.pathname !== '/radar' || !location.hash) history.replaceState(null, '', '/radar' + location.search + '#' + tab);
    const sync = () => setRoute(readRoute());
    window.addEventListener('hashchange', sync);
    window.addEventListener('popstate', sync);
    return () => { window.removeEventListener('hashchange', sync); window.removeEventListener('popstate', sync); };
  }, [tab, desire]);

  useEffect(() => {
    const load = () => v2Req<Stats>('/api/v2/stats').then(data => setStats(statsCache.save(data))).catch(() => {});
    void load();
    const timer = setInterval(() => { if (document.visibilityState === 'visible') void load(); }, 60000);
    return () => clearInterval(timer);
  }, [tab]);

  const go = (next: Tab) => {
    if (next === tab) return;
    history.pushState(null, '', '/radar#' + next);
    setRoute(readRoute());
  };
  const count = (t: Tab): number | null => {
    if (!stats || t === 'atlas' || t === 'runs') return null;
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
        {tab === 'inbox' && <InboxPanel key={search} />}
        {tab === 'radar' && <div className="rw-research">
          <nav className="rw-views" aria-label="创业雷达视图">
            <a href="/radar#radar" aria-current={!desire ? 'page' : undefined}>创业点子</a>
            <a href={desireHref()} aria-current={desire ? 'page' : undefined}>欲望雷达
              {stats?.radar?.desire != null && <span>{stats.radar.desire}</span>}</a>
            {desire && <small>有更便宜的选择，为什么还愿意付钱？</small>}
          </nav>
          {desire ? <Suspense fallback={<p>正在读取买家证据…</p>}><DesirePanel search={search} /></Suspense> : <IdeasPanel />}
        </div>}
        {tab === 'quests' && <Quests embedded desireCount={stats?.radar?.desire} />}
        {tab === 'atlas' && <Suspense fallback={<p>正在加载地球…</p>}><Atlas board /></Suspense>}
        {tab === 'runs' && <Suspense fallback={<p>正在读取执行记录…</p>}><BlueRuns /></Suspense>}
      </main>
    </>
  );
}

const statsCache = pageSnapshot<Stats>();
