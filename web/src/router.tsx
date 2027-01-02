import './workspace.css';
import GlobalHeader from './components/GlobalHeader';
import { readBoard } from './jobs/snapshot';
import { isJobHub } from './jobs/entry';
import { BrowserRouter, Link, Outlet, useLocation, useNavigate, useRoutes, matchRoutes, type RouteObject } from 'react-router';
import React, { useEffect, useState } from 'react';
import { Button, ConfigProvider, App as AntApp, Result, theme } from 'antd';
import zhCN from 'antd/locale/zh_CN';
import { useBoard } from './store';

const loadApp = () => import('./App');
const loadVideo = () => import('./components/Video');
const loadDrafts = () => import('./components/Drafts');
const loadRadar = () => import('./components/RadarWorkspace');
const loadMobile = () => import('./components/MobileApp');

const Briefing = React.lazy(() => import('./components/Briefing'));
const ModelHistory = React.lazy(() => import('./components/ModelHistory'));
const ModelAdmin = React.lazy(() => import('./components/ModelAdmin'));
const Rental = React.lazy(() => import('./components/Rental'));
const SeasonalTravel = React.lazy(() => import('./components/SeasonalTravel'));
const ShopChannelAdmin = React.lazy(() => import('./components/ShopChannelAdmin'));
const loadJobs = () => import('./jobs/JobHub');
const JobHub = React.lazy(loadJobs);
function warmJobs() {
  void loadJobs().catch(() => {});
  void readBoard().catch(() => {});
}
if (isJobHub(new URL(location.href))) warmJobs();
const CleanJobs = React.lazy(() => import('./jobs/CleanJobs'));
const LazyApp = React.lazy(loadApp);
const LazyVideo = React.lazy(loadVideo);
const LazyDrafts = React.lazy(loadDrafts);
const TechCues = React.lazy(() => import('./components/TechCues'));
const LazyRadar = React.lazy(loadRadar);
const BlueWorkspace = React.lazy(() => import('./blue/src/main'));
const LazyMobile = React.lazy(loadMobile);


function Jobs() {
  const {pathname,search}=useLocation();
  return isJobHub(new URL(pathname+search, location.origin)) ? <JobHub/> : <CleanJobs/>;
}

function Home() {
  const {search}=useLocation();
  const view=new URLSearchParams(search).get('view');
  if (view==='rental') return <Rental/>;
  if (view==='shop') return <LazyMobile key={search} workspace/>;
  if (view==='jobs') return <Jobs/>;
  return <LazyApp view={view==='table'||view==='graph'?view:'plan'}/>;
}

function Models() {
  const {pathname,search}=useLocation();
  return new URLSearchParams(search).get('view')==='history'
    ? <ModelHistory/> : <ModelAdmin key={pathname+search}/>;
}

function Drafts() {
  const {search}=useLocation();
  return <LazyDrafts key={search}/>;
}

function Mobile() {
  const {search}=useLocation();
  return <LazyMobile key={search}/>;
}

const routes:RouteObject[]=[
  {path:'m',element:<Mobile/>},
  {element:<Workspace/>,children:[
    {index:true,element:<Home/>},
    {path:'briefing',element:<Briefing/>},
    {path:'video',element:<LazyVideo/>},
    {path:'drafts',element:<Drafts/>},
    {path:'drafts/tech',element:<TechCues/>,handle:'drafts'},
    ...['pools','quests','ideas','radar'].map(path=>({path,element:<LazyRadar/>,handle:'radar'})),
    {path:'blue',element:<BlueWorkspace/>},
    {path:'travel',element:<SeasonalTravel/>},
    {path:'jobs',element:<Jobs/>},
    {path:'jobs/practice',element:<Jobs/>},
    {path:'lab',element:<LegacyFrame src="/legacy/lab" title="想法箱"/>},
    {path:'flow',element:<LegacyFrame src="/legacy/flow" title="工作流编排"/>},
    {path:'drafts/income',element:<LegacyFrame src="/legacy/drafts-income" title="自媒体收入账"/>},
    {path:'admin/shop',element:<ShopChannelAdmin/>,handle:'shop'},
    {path:'admin/models',element:<Models/>,handle:'model-admin'},
    {path:'admin/vt',element:<Models/>,handle:'video-usage'},
  ]},
];

function LegacyFrame({src,title}:{src:string;title:string}) {
  return <iframe className="legacy-frame" src={src} title={title} style={{width:'100%',height:'calc(100vh - 56px)',border:0,display:'block'}}/>;
}

function Workspace() {
  const route=useLocation();
  const leaf=matchRoutes(routes,route)?.at(-1)?.route;
  const view=new URLSearchParams(route.search).get('view');
  const homeKey=view==='table'||view==='graph'?'board':
    view==='rental'||view==='shop'||view==='jobs'?view:'home';
  const inbox=leaf?.handle==='model-admin' && view==='history' && new URLSearchParams(route.search).get('tab')==='inbox';
  const media=leaf?.path==='blue' && route.hash.split('?')[0]==='#/app/media21';
  const leafPath=leaf?.path ?? '';
  const current=media?'media21':inbox?'inbox-history':leafPath.startsWith('jobs')?'jobs':leafPath==='lab'||leafPath==='flow'?'home':leaf?.handle ?? leaf?.path ?? homeKey;
  const login=useBoard(s=>s.login);
  const authed=useBoard(s=>s.authed);
  const aiOpen=useBoard(s=>s.aiOpen);
  const board=current==='home'||current==='board';
  React.useLayoutEffect(()=>{ window.scrollTo(0,0); },[current]);
  return <>
    {(!board||authed!==false)&&<GlobalHeader current={current} login={login} aiOpen={aiOpen}
      onToggleAi={board?()=>useBoard.getState().setAiOpen(!aiOpen):undefined}/>}
    <PageBoundary resetKey={route.key}>
      <React.Suspense fallback={<div className="app-loading">正在打开页面…</div>}>
        <Outlet/>
      </React.Suspense>
    </PageBoundary>
  </>;
}

// Lazy module failures otherwise unmount the entire application. Never reload
// automatically: another tab or an editor may have unsaved work.
class PageBoundary extends React.Component<React.PropsWithChildren<{resetKey:string}>, { failed: boolean }> {
  state = { failed: false };
  componentDidUpdate(prev:Readonly<{resetKey:string}>) {
    if(this.state.failed && prev.resetKey!==this.props.resetKey)this.setState({failed:false});
  }
  static getDerivedStateFromError() { return { failed: true }; }
  render() {
    if (!this.state.failed) return this.props.children;
    return (
      <Result
        status="warning"
        title="页面加载失败"
        subTitle="请重新加载当前页面，或返回工作台。"
        extra={[
          <Button key="reload" type="primary" onClick={() => location.reload()}>重新加载</Button>,
          <Link key="home" to="/">返回工作台</Link>,
        ]}
      />
    );
  }
}


function Pages(){
  const navigate=useNavigate();
  const content=useRoutes(routes);
  useEffect(()=>{
    // Ant Design buttons and older content still render native anchors.
    const onClick = (e: MouseEvent) => {
      if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      const target = (e.target as Element | null)?.closest?.('a[href]') as HTMLAnchorElement | null;
      if (!target || target.target || target.hasAttribute('download')) return;
      let url: URL;
      try { url = new URL(target.href, location.href); } catch { return; }
      if (url.origin !== location.origin || !matchRoutes(routes,url)) return;
      if (url.pathname===location.pathname && url.search===location.search && url.hash) return;
      e.preventDefault();
      void navigate(url.pathname+url.search+url.hash);
    };
    document.addEventListener('click', onClick);

    // Load on intent instead of competing with the first screen for bandwidth.
    const warm = (event: Event) => {
      const link = (event.target as Element | null)?.closest?.('a[href]') as HTMLAnchorElement | null;
      if (!link || link.origin !== location.origin) return;
      if (isJobHub(new URL(link.href))) return warmJobs();
      const loaders: Record<string, () => Promise<unknown>> = {
        '': loadApp, video: loadVideo, drafts: loadDrafts, radar: loadRadar, m: loadMobile,
        ideas: loadRadar, pools: loadRadar, quests: loadRadar, briefing: () => import('./components/Briefing'),
        blue: () => import('./blue/src/main'), travel: () => import('./components/SeasonalTravel'),
      };
      const key = link.pathname.split('/')[1];
      if (Object.hasOwn(loaders, key)) void loaders[key]().catch(() => {});
    };
    document.addEventListener('pointerover', warm);
    document.addEventListener('focusin', warm);
    document.addEventListener('pointerdown', warm);
    const prefetchTimer = setTimeout(() => {
      if (!document.hidden && location.pathname === '/' && !location.search) warmJobs();
    }, 1500);

    return () => {
      document.removeEventListener('click', onClick);
      document.removeEventListener('pointerover', warm);
      document.removeEventListener('focusin', warm);
      document.removeEventListener('pointerdown', warm);
      clearTimeout(prefetchTimer);
    };
  },[navigate]);
  return content;
}

export default function Root() {
  const [reduceMotion, setReduceMotion] = useState(() => matchMedia('(prefers-reduced-motion: reduce)').matches);

  useEffect(() => {
    const media = matchMedia('(prefers-reduced-motion: reduce)');
    const sync = () => setReduceMotion(media.matches);
    media.addEventListener('change', sync);
    return () => media.removeEventListener('change', sync);
  }, []);

  return (
    <ConfigProvider
      locale={zhCN}
      theme={{
        algorithm: theme.defaultAlgorithm,
        token: {
          // Instant CSS transitions can end before AntD has positioned its popup.
          motion: !reduceMotion,
          colorPrimary: '#3370ff',
          colorInfo: '#3370ff',
          colorLink: '#3370ff',
          colorText: '#1f2329',
          colorTextSecondary: '#4e5969',
          colorBorderSecondary: '#e8ebf0',
          borderRadius: 8,
          fontSize: 13,
          fontFamily: '-apple-system, BlinkMacSystemFont, "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", "Segoe UI", sans-serif',
        },
        components: {
          Button: {
            fontWeight: 600, defaultShadow: 'none', primaryShadow: 'none',
            colorPrimary: '#18213d', colorPrimaryHover: '#354572', colorPrimaryActive: '#0f1731',
            defaultBg: '#f4f6fb', defaultColor: '#334164', defaultBorderColor: '#dbe0ef',
            defaultHoverBg: '#eaf0ff', defaultHoverColor: '#20346c', defaultHoverBorderColor: '#859bda',
          },
          Table: { headerBg: '#f8f9fb', headerColor: '#4e5969', headerSplitColor: 'transparent', rowHoverBg: '#f7faff', cellPaddingBlockSM: 10 },
          Tag: { borderRadiusSM: 4 },
          Segmented: { itemSelectedBg: '#ffffff' },
        },
      }}
    >
      <AntApp>
        <BrowserRouter>
          <React.Suspense fallback={<div className="app-loading">正在打开页面…</div>}>
            <Pages/>
          </React.Suspense>
        </BrowserRouter>
      </AntApp>
    </ConfigProvider>
  );
}
