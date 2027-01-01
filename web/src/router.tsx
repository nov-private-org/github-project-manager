import './workspace.css';
import GlobalHeader from './components/GlobalHeader';
import { readBoard } from './jobs/snapshot';
import { isJobPage, isJobHub } from './jobs/entry';
/* ===== 轻量 History API 路由（零新增依赖）：内部页面切换不整页刷新，空闲预取分包 ===== */
import React, { useEffect, useState } from 'react';
import { Button, ConfigProvider, App as AntApp, Result, theme } from 'antd';
import zhCN from 'antd/locale/zh_CN';
import { useBoard } from './store';

function applyLocationView() {
  if (location.pathname !== '/') return;
  const v = new URLSearchParams(location.search).get('view');
  const target = v === 'table' || v === 'graph' ? v : 'plan';
  if (useBoard.getState().view !== target) useBoard.getState().setView(target);
}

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

const SPA_PATH = /^\/(briefing|video|drafts(?:\/tech)?|pools|quests|ideas|radar|blue|travel|jobs|m|admin\/(?:shop|models|vt))?\/?$/;

function PageFor({ route }: { route: string }) {
  const pathname = route.split('?')[0];
  if (pathname === '/' && new URLSearchParams(location.search).get('view') === 'rental') return <Rental />;
  if (pathname === '/' && new URLSearchParams(location.search).get('view') === 'shop') return <LazyMobile key={route} />;
  const url = new URL(route, location.origin);
  if (isJobPage(url)) return isJobHub(url) ? <JobHub /> : <CleanJobs />;
  if (pathname === '/briefing' || pathname === '/briefing/') return <Briefing />;
  if (pathname === '/admin/models' || pathname === '/admin/vt') return <>
    <GlobalHeader current="model-admin" />
    {url.searchParams.get('view')==='history'?<ModelHistory/>:<ModelAdmin key={route}/>}
  </>;
  if (pathname === '/admin/shop') return <ShopChannelAdmin />;
  if (/^\/m\/?$/.test(pathname)) return <LazyMobile key={route} />;
  if (/^\/(pools|quests|ideas|radar)\/?$/.test(pathname)) return <LazyRadar />;
  if (/^\/video\/?$/.test(pathname)) return <LazyVideo />;
  if (pathname === '/travel' || pathname === '/travel/') return <SeasonalTravel />;
  if (pathname === '/blue' || pathname === '/blue/') return <BlueWorkspace />;
  if (pathname === '/drafts/tech') return <TechCues />;
  if (/^\/drafts\/?$/.test(pathname)) return <LazyDrafts key={route} />;
  return <LazyApp />;
}

// Lazy module failures otherwise unmount the entire application. Never reload
// automatically: another tab or an editor may have unsaved work.
class PageBoundary extends React.Component<React.PropsWithChildren, { failed: boolean }> {
  state = { failed: false };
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
          <Button key="home" onClick={() => location.assign('/')}>返回工作台</Button>,
        ]}
      />
    );
  }
}

export default function Root() {
  const [pathname, setPathname] = useState(location.pathname + location.search);
  const [reduceMotion, setReduceMotion] = useState(() => matchMedia('(prefers-reduced-motion: reduce)').matches);

  useEffect(() => {
    const media = matchMedia('(prefers-reduced-motion: reduce)');
    const sync = () => setReduceMotion(media.matches);
    media.addEventListener('change', sync);
    return () => media.removeEventListener('change', sync);
  }, []);

  useEffect(() => {
    applyLocationView();
    const sync = () => {
      applyLocationView();
      const next = location.pathname + location.search;
      React.startTransition(() => setPathname(next));
    };
    window.addEventListener('popstate', sync);

    // 事件委托拦截内部 SPA 链接；带修饰键/新窗口/外站/非 SPA 路由一律放行默认行为
    const onClick = (e: MouseEvent) => {
      if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      const target = (e.target as Element | null)?.closest?.('a[href]') as HTMLAnchorElement | null;
      if (!target || target.target || target.hasAttribute('download')) return;
      let url: URL;
      try { url = new URL(target.href, location.href); } catch { return; }
      if (url.origin !== location.origin || !SPA_PATH.test(url.pathname)) return;
      // 同页面只变 hash：交给浏览器原生 hashchange，不重挂载组件
      if (url.pathname === location.pathname && url.search === location.search && url.hash) return;
      e.preventDefault();
      if (url.pathname + url.search + url.hash !== location.pathname + location.search + location.hash) {
        history.pushState(null, '', url.pathname + url.search + url.hash);
      }
      window.dispatchEvent(new PopStateEvent('popstate'));
      window.scrollTo(0, 0);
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
      window.removeEventListener('popstate', sync);
      document.removeEventListener('click', onClick);
      document.removeEventListener('pointerover', warm);
      document.removeEventListener('focusin', warm);
      document.removeEventListener('pointerdown', warm);
      clearTimeout(prefetchTimer);
    };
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
        <PageBoundary>
          <React.Suspense fallback={<div className="app-loading">正在打开页面…</div>}>
            <PageFor route={pathname} />
          </React.Suspense>
        </PageBoundary>
      </AntApp>
    </ConfigProvider>
  );
}
