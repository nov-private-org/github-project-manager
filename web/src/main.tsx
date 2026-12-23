import React from 'react';
import ReactDOM from 'react-dom/client';
import { ConfigProvider, App as AntApp, theme } from 'antd';
import zhCN from 'antd/locale/zh_CN';
import './index.css';

const Page = React.lazy(() => /^\/pools\/?$/.test(location.pathname) ? import('./components/TaskPools') : /^\/video\/?$/.test(location.pathname) ? import('./components/Video') : /^\/drafts\/?$/.test(location.pathname)
  ? import('./components/Drafts') : import('./App'));

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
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
        <React.Suspense fallback={<div className="app-loading">正在打开工作台…</div>}>
          <Page />
        </React.Suspense>
      </AntApp>
    </ConfigProvider>
  </React.StrictMode>,
);
