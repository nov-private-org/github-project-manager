import React from 'react';
import ReactDOM from 'react-dom/client';
import { ConfigProvider, App as AntApp, theme } from 'antd';
import zhCN from 'antd/locale/zh_CN';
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
          borderRadius: 8,
          fontSize: 13,
        },
      }}
    >
      <AntApp>
        <React.Suspense fallback={<div style={{padding:32}}>正在打开工作台…</div>}>
          <Page />
        </React.Suspense>
      </AntApp>
    </ConfigProvider>
  </React.StrictMode>,
);
