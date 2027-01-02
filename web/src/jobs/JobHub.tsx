import {createPortal} from 'react-dom';
import {useLayoutEffect} from 'react';
import { useLocation, useNavigate, useSearchParams } from 'react-router';
import Tool from '../fieldkit/Tool';
import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { App, Button, ConfigProvider, Empty, Spin } from 'antd';
import {
  AimOutlined,
  ExperimentOutlined,
  ArrowLeftOutlined,
  BarChartOutlined,
  FileTextOutlined,
  InboxOutlined,
  SearchOutlined,
  SolutionOutlined,
} from '@ant-design/icons';
import { boards, readBoard } from './snapshot';
import { v2Req } from '../v2';
import { useTracking } from './Tracking';
import {
  baseId,
  emptyBase,
  evidence,
  libraryKey,
  makeVersion,
  readLibrary,
  type Board,
  type Listing,
  type Version,
} from './hubModel';
import './hub.css';
import './catalog.css';
import { jobHref } from './entry';
import { readManualLeads, withManualLeads } from './manualLeads';

const Targets = lazy(() => import('./JobTargets'));
const Practice = lazy(() => import('./Practice'));
const StatsView = lazy(() => import('./StatsView'));
const CleanJobs = lazy(() => import('./CleanJobs'));
const Studio = lazy(() => import('./ResumeStudio'));
const tabs = [
  { id: 'search', label: '找岗位', icon: <SearchOutlined /> },
  { id: 'targets', label: '投递池', icon: <AimOutlined /> },
  { id: 'practice', label: '练手', icon: <ExperimentOutlined /> },
  { id: 'stats', label: '市场统计', icon: <BarChartOutlined /> },
  { id: 'resume', label: '我的简历', icon: <FileTextOutlined /> },
  { id: 'tracking', label: '投递记录', icon: <InboxOutlined /> },
];



export default function JobHub() {
  const { message, modal } = App.useApp();
  const [page]=useSearchParams();
  const navigate=useNavigate();
  const {pathname}=useLocation();
  const [board, setBoard] = useState<Board | undefined>(() => boards.read());
  const [manual] = useState(readManualLeads);
  const displayBoard = useMemo(() => withManualLeads(board, manual.items), [board, manual.items]);
  const revision = useRef(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);
  const [initial] = useState(readLibrary);
  const [versions, setVersions] = useState(initial.list);
  const [saved, setSaved] = useState(!initial.blocked);
  const scroll = useRef(0);
  const rawTab = page.get('tab');
  const tab = /^\/jobs\/practice\/?$/.test(pathname) ? 'practice'
    : rawTab === 'market' || rawTab === 'analysis' ? 'stats'
    : tabs.find((t) => t.id === rawTab)?.id || 'search';
  const version = versions.find((v) => v.id === page.get('cv')) || versions[0];
  const target = displayBoard?.jobs.find((j) => j.id === page.get('target'));
  const refresh = useCallback(async () => {
    const ticket = ++revision.current;
    setBusy(true);
    setError(false);
    try {
      const next = await v2Req<Board>('/api/clean-jobs', { method: 'POST', body: { op: 'refreshCities', wait: false } });
      if (ticket === revision.current) setBoard(boards.save(next));
    } catch {
      setError(true);
    } finally {
      setBusy(false);
    }
  }, []);
  useEffect(() => {
    const old = document.title;
    document.title = '纯净招聘 · GPM';
    const ctrl = new AbortController();
    const read = () => {
      const ticket = revision.current;
      return readBoard()
        .then((next) => {
          if (ctrl.signal.aborted || ticket !== revision.current) return;
          setBoard(next);
          setError(false);
        })
        .catch(() => {
          if (!ctrl.signal.aborted) setError(true);
        });
    };
    const resume = () => {
      if (document.visibilityState === 'visible') void read();
    };
    document.addEventListener('visibilitychange', resume);
    const timer = window.setInterval(resume, 300000);
    void read();
    return () => {
      clearInterval(timer);
      ctrl.abort();
      document.removeEventListener('visibilitychange', resume);
      document.title = old;
    };
  }, []);

  useEffect(() => {
    if (!board?.refreshing || error || document.visibilityState === 'hidden') return;
    const ctrl = new AbortController();
    const timer = window.setTimeout(
      () => {
        const ticket = revision.current;
        readBoard(true)
          .then((data) => {
            if (!ctrl.signal.aborted && ticket === revision.current) setBoard(data);
          })
          .catch(() => {
            if (!ctrl.signal.aborted) setError(true);
          });
      },
      board.jobs.some((j) => !j.review) ? 30000 : 5000,
    );
    return () => {
      clearTimeout(timer);
      ctrl.abort();
    };
  }, [board, error]);
  function go(section: string, params: Record<string, string> = {}, replace = false) {
    const href = jobHref(section, params);
    if (href === location.pathname + location.search) return;
    if (tab === 'search' && !page.get('detail')) scroll.current = window.scrollY;
    void navigate(href,{replace,state:{jobs:true}});
  }
  useEffect(() => {
    if (tab === 'search' && !page.get('detail')) window.scrollTo(0, scroll.current);
    else window.scrollTo(0, 0);
  }, [tab, page]);
  function persist(next: Version[]) {
    setVersions(next);
    if (initial.blocked) return;
    try {
      localStorage.setItem(libraryKey, JSON.stringify(next));
      setSaved(true);
    } catch {
      setSaved(false);
    }
  }
  function change(doc: Version['doc']) {
    persist(versions.map((v) => (v.id === version.id ? { ...v, doc, updated: Date.now() } : v)));
  }
  function tailor(job: Listing) {
    const existing = versions.some((v) => v.id === job.id);
    if (!existing) {
      if (!evidence(versions[0].doc)) {
        go('resume', { target: job.id });
        return;
      }
      persist([...versions, makeVersion(versions[0].doc, job)]);
      message.success('已按岗位整理副本，基础简历已保留');
    }
    go('resume', { cv: job.id }, tab === 'resume' && !!target);
  }
  function remove() {
    modal.confirm({
      title: version.job ? '删除这份岗位简历？' : '清空基础简历？',
      content: '只影响这份本机简历，其他版本和投递记录都会保留。',
      okText: version.job ? '删除' : '清空',
      okButtonProps: { danger: true },
      cancelText: '取消',
      onOk() {
        if (version.job) {
          persist(versions.filter((v) => v.id !== version.id));
          go('resume', {}, true);
        } else persist([emptyBase(), ...versions.slice(1)]);
      },
    });
  }
  const tracking = useTracking((id) =>
    versions.some((v) => v.id === id) ? (
      <Button onClick={() => go('resume', { cv: id })}>查看岗位简历</Button>
    ) : null,
  );
  function application(j: Listing) {
    return tracking.has(j.id) ? (
      <Button onClick={() => go('tracking')}>已投递 · 看进度</Button>
    ) : (
      <Button onClick={() => tracking.mark(j)}>标记已投</Button>
    );
  }
  const activeJob = version.job && displayBoard?.jobs.find((j) => j.id === version.id);
  const [slot,setSlot]=useState<Element|null>(null);
  useLayoutEffect(()=>{
    const wide=window.matchMedia('(min-width: 1100px)');
    const update=()=>setSlot(wide.matches?document.querySelector('.gh-sidebar [data-job-menu]'):null);
    update();
    wide.addEventListener('change',update);
    return ()=>wide.removeEventListener('change',update);
  },[]);
  useEffect(()=>{
    slot?.querySelector('[aria-current]')?.scrollIntoView({block:'nearest'});
  },[slot,tab]);
  const menu=(
        <header className="jh-top">
          <div className="jh-shell">
            <a className="jh-home" href="/" title="返回 GPM 工作台">
              <ArrowLeftOutlined /> GPM
            </a>
            <div className="jh-brand">
              <SolutionOutlined />
              纯净招聘
            </div>
            <nav aria-label="纯净招聘">
              {tabs.map((t) => (
                <button key={t.id} aria-current={tab === t.id ? 'page' : undefined} onClick={() => go(t.id)}>
                  {t.icon}
                  {t.label}
                  {t.id === 'tracking' && tracking.list.length > 0 && <small>{tracking.list.length}</small>}
                </button>
              ))}
            </nav>
            <a className="jh-classic" href="/jobs?scope=licensed">
              授权远程来源
            </a>
          </div>
        </header>
  );
  return (
    <ConfigProvider
      theme={{
        token: { colorPrimary: '#0369a1', colorLink: '#0369a1', fontSize: 14 },
        components: {
          Button: { colorPrimary: '#0369a1', colorPrimaryHover: '#075985', colorPrimaryActive: '#0c4a6e' },
        },
      }}
    >

      <div className="jobhub">
        {slot ? createPortal(menu,slot) : menu}
        <main className="jh-shell">
          <div hidden={tab !== 'search'} className="jh-embed-cj">
            <Suspense fallback={<Spin />}><CleanJobs /></Suspense>
          </div>
          {tab === 'targets' && <Suspense fallback={<Spin />}><Targets /></Suspense>}
          {tab === 'practice' && <Suspense fallback={<Spin />}><Practice /></Suspense>}
          {tab === 'stats' && (
            <Suspense fallback={<Spin />}>
              <StatsView board={board} error={error} busy={busy} refresh={refresh}
                open={id => go('search', { detail: id })} />
            </Suspense>
          )}
          {tab === 'tracking' && (
            <div className="jh-track">
              <div><Tool name="jobs">投递核对</Tool><Tool name="reply">职场回复</Tool></div>
              {tracking.history}
              {tracking.list.length === 0 && (
                <Empty description="投递后，在岗位详情里点「标记已投」">
                  <Button onClick={() => go('search')}>去找岗位</Button>
                </Empty>
              )}
            </div>
          )}
          {tab === 'resume' && (
            <Suspense fallback={<Spin />}>
              <Studio
                key={version.id}
                version={version}
                versions={versions}
                target={target}
                live={activeJob}
                saved={saved}
                blocked={initial.blocked}
                onChange={change}
                remove={remove}
                select={(id) => go('resume', id === baseId ? {} : { cv: id }, true)}
                tailor={tailor}
                back={() => go('search')}
                apply={activeJob ? application(activeJob) : null}
              />
            </Suspense>
          )}
        </main>
      </div>
    </ConfigProvider>
  );
}
