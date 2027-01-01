import { useLocation, useNavigate } from 'react-router';
import { pageSnapshot } from '../pageSnapshot';
import { lazy, Suspense, useEffect, useState } from 'react';
import InboxPanel from './RadarInbox';
import IdeasPanel from './IdeasPanel';
import Quests from './Quests';
import { v2Req, type Stats } from '../v2';
import { desireHref } from '../desire';
import './RadarWorkspace.css';

const ModulesPanel=lazy(()=>import('./ModulesPanel'));
const Atlas=lazy(()=>import('../atlas/Atlas'));
const BlueRuns = lazy(() => import('./BlueRuns'));
const PeoplePanel = lazy(() => import('./PeoplePanel'));
const DesirePanel = lazy(() => import('./DesirePanel'));
const OwnerProfilePanel = lazy(() => import('./OwnerProfilePanel'));
const TechIntelligencePanel = lazy(() => import('./TechIntelligencePanel'));
type Tab = 'inbox' | 'radar' | 'tech' | 'quests' | 'atlas' | 'runs';
const TABS: { key: Tab; label: string }[] = [
  { key: 'inbox', label: '收件箱' },
  { key: 'radar', label: '创业雷达' },
  { key: 'tech', label: '技术情报雷达' },
  { key: 'quests', label: '任务看板' },
  { key: 'atlas', label: '全球覆盖' },
  { key: 'runs', label: 'Codex 任务进度' },
];

function readRoute(location: ReturnType<typeof useLocation>) {
  const h = location.hash.slice(1);
  const search = location.pathname==='/ideas' && !location.search ? '?view=modules' : location.search;
  const params = new URLSearchParams(search);
  const people = params.get('view') === 'people';
  const desire = params.get('view') === 'desire';
  const modules=params.get('view')==='modules';
  const owner = params.get('view') === 'owner';
  const tab: Tab = h === 'atlas' || h === 'inbox' || h === 'radar' || h === 'runs' || h === 'tech' ? h : !h && (people || desire || owner || modules || params.has('module')) ? 'radar' : 'quests';
  return { tab, search, people: tab === 'radar' && people, modules:tab==='radar'&&modules, desire: tab === 'radar' && desire, owner: tab === 'radar' && owner };
}

export default function RadarWorkspace() {
  const location=useLocation();
  const navigate=useNavigate();
  const {tab,search,people,desire,owner,modules}=readRoute(location);
  const [stats, setStats] = useState<Stats | null>(() => statsCache.read() ?? null);

  useEffect(() => {
    document.title = tab === 'tech' ? '技术情报雷达 · GitHub Project Manager' : (people ? '寻找牛人 · ' : owner ? '主人画像 · ' : desire ? '欲望雷达 · ' : '') + '创业雷达 · GitHub Project Manager';
    if (location.pathname !== '/radar' || !location.hash)
      void navigate('/radar'+search+'#'+tab,{replace:true});
  }, [tab,people,desire,owner,search,location,navigate]);

  useEffect(() => {
    const load = () => v2Req<Stats>('/api/v2/stats').then(data => setStats(statsCache.save(data))).catch(() => {});
    void load();
    const timer = setInterval(() => { if (document.visibilityState === 'visible') void load(); }, 60000);
    return () => clearInterval(timer);
  }, [tab]);

  const go = (next: Tab) => {
    if (next === tab) return;
    void navigate('/radar#'+next);
  };
  const count = (t: Tab): number | null => {
    if (!stats || t === 'atlas' || t === 'runs' || t === 'tech') return null;
    if (t === 'inbox') return stats.raw.pending + stats.raw.retry;
    if (t === 'radar') return stats.modules.total - stats.modules.dismissed;
    return null;
  };

  return (
    <>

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
            <a href="/radar?view=modules#radar" aria-current={modules ? 'page' : undefined}>灵感模块</a>
            <a href="/radar#radar" aria-current={!people && !desire && !owner && !modules ? 'page' : undefined}>创业点子</a>
            <a href="/radar?view=people#radar" aria-current={people ? 'page' : undefined}>寻找牛人</a>
            <a href={desireHref()} aria-current={desire ? 'page' : undefined}>欲望雷达
              {stats?.radar?.desire != null && <span>{stats.radar.desire}</span>}</a>
            <a href="/radar?view=owner#radar" aria-current={owner ? 'page' : undefined}>主人画像</a>
            {desire && <small>有更便宜的选择，为什么还愿意付钱？</small>}
          </nav>
          {people ? <Suspense fallback={<p>正在读取人物…</p>}><PeoplePanel /></Suspense> : modules ? <Suspense fallback={<p>正在读取灵感模块…</p>}><ModulesPanel openModuleId={new URLSearchParams(search).get('module')}/></Suspense> : owner ? <Suspense fallback={<p>正在读取主人画像…</p>}><OwnerProfilePanel /></Suspense> :
            desire ? <Suspense fallback={<p>正在读取买家证据…</p>}><DesirePanel search={search} /></Suspense> : <IdeasPanel />}
        </div>}
        {tab === 'tech' && <Suspense fallback={<p>正在读取技术情报…</p>}><TechIntelligencePanel /></Suspense>}
        {tab === 'quests' && <Quests embedded desireCount={stats?.radar?.desire} />}
        {tab === 'atlas' && <Suspense fallback={<p>正在加载地球…</p>}><Atlas board /></Suspense>}
        {tab === 'runs' && <Suspense fallback={<p>正在读取执行记录…</p>}><BlueRuns /></Suspense>}
      </main>
    </>
  );
}

const statsCache = pageSnapshot<Stats>();
