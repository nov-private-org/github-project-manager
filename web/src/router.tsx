/* ===== 轻量 History API 路由（零新增依赖）：内部页面切换不整页刷新，空闲预取分包 ===== */
import React, { useEffect, useState } from 'react';
import { ConfigProvider, App as AntApp, theme } from 'antd';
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
const loadTaskPools = () => import('./components/TaskPools');
const loadQuests = () => import('./components/Quests');
const loadIdeas = () => import('./components/InspirationHub');
const loadMobile = () => import('./components/MobileApp');

const LazyApp = React.lazy(loadApp);
const LazyVideo = React.lazy(loadVideo);
const LazyDrafts = React.lazy(loadDrafts);
const LazyTaskPools = React.lazy(loadTaskPools);
const LazyQuests = React.lazy(loadQuests);
const LazyIdeas = React.lazy(loadIdeas);
const LazyMobile = React.lazy(loadMobile);

const SPA_PATH = /^\/(video|drafts|pools|quests|ideas|m)?\/?$/;

function PageFor({ pathname }: { pathname: string }) {
  if (/^\/m\/?$/.test(pathname)) return <LazyMobile />;
  if (/^\/pools\/?$/.test(pathname)) return <LazyTaskPools />;
  if (/^\/quests\/?$/.test(pathname)) return <LazyQuests />;
  if (/^\/ideas\/?$/.test(pathname)) return <LazyIdeas />;
  if (/^\/video\/?$/.test(pathname)) return <LazyVideo />;
  if (/^\/drafts\/?$/.test(pathname)) return <LazyDrafts />;
  return <LazyApp />;
}

export default function Root() {
  const [pathname, setPathname] = useState(location.pathname);

  useEffect(() => {
    applyLocationView();
    const sync = () => {
      applyLocationView();
      setPathname(location.pathname);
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

    // 首屏空闲后预取其余页面分包，后续切页不再等下载
    const prefetchTimer = setTimeout(() => {
      void loadApp();
      void loadVideo();
      void loadDrafts();
      void loadTaskPools();
      void loadQuests();
      void loadIdeas();
      void loadMobile();
    }, 600);

    return () => {
      window.removeEventListener('popstate', sync);
      document.removeEventListener('click', onClick);
      clearTimeout(prefetchTimer);
    };
  }, []);

  return (
    <ConfigProvider
      locale={zhCN}
      theme={{
        algorithm: theme.defaultAlgorithm,
        token: {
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
          Button: { fontWeight: 500, defaultShadow: 'none', primaryShadow: 'none' },
          Table: { headerBg: '#f8f9fb', headerColor: '#4e5969', headerSplitColor: 'transparent', rowHoverBg: '#f7faff', cellPaddingBlockSM: 10 },
          Tag: { borderRadiusSM: 4 },
          Segmented: { itemSelectedBg: '#ffffff' },
        },
      }}
    >
      <AntApp>
        <React.Suspense fallback={<div className="app-loading">正在打开页面…</div>}>
          <PageFor pathname={pathname} />
        </React.Suspense>
      </AntApp>
    </ConfigProvider>
  );
}
