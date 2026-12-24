import { useEffect, useState } from 'react';
import { Tabs } from 'antd';
import GlobalHeader from './GlobalHeader';
import Ideas from './Ideas';
import InboxCheck from './InboxCheck';
import ModulesPanel from './ModulesPanel';
import './Quests.css';
import './Ideas.css';

/* 视频/灵感接口统一 POST /api/video */
async function videoRequest<T>(action: string, params: object): Promise<T> {
  const res = await fetch('/api/video', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-repo-board': '1' },
    body: JSON.stringify({ action, ...params }),
  });
  if (res.status === 401) throw Error('请先回到工作台登录，再打开灵感中心。');
  const d = await res.json();
  if (!res.ok) throw Error(d.error || '暂时无法处理');
  return d;
}

const TAB_KEYS = ['modules', 'flow', 'archive', 'inbox'] as const;
type TabKey = typeof TAB_KEYS[number];

function parseHash(): { tab: TabKey; hash: string; moduleId: string | null } {
  const raw = location.hash || '';
  const parts = raw.replace(/^#/, '').split('/');
  const seg = parts[0];
  if (seg === 'check-inbox') return { tab: 'inbox', hash: raw, moduleId: null };
  const tab = (TAB_KEYS as readonly string[]).includes(seg) ? seg as TabKey : 'modules';
  const moduleId = tab === 'modules' && parts[1] ? decodeURIComponent(parts[1]) : null;
  return { tab, hash: raw, moduleId };
}

export default function InspirationHub() {
  const [route, setRoute] = useState(parseHash);
  const [queryModule, setQueryModule] = useState(() => new URLSearchParams(location.search).get('module'));

  useEffect(() => {
    document.title = '灵感中心 · GitHub Project Manager';
    const sync = () => {
      setRoute(parseHash());
      setQueryModule(new URLSearchParams(location.search).get('module'));
    };
    window.addEventListener('hashchange', sync);
    window.addEventListener('popstate', sync);
    return () => {
      window.removeEventListener('hashchange', sync);
      window.removeEventListener('popstate', sync);
    };
  }, []);

  const openExtract = (url: string) => {
    location.href = '/video?url=' + encodeURIComponent(url) + '#extract';
  };

  const switchTab = (key: string) => {
    if (queryModule) {
      setQueryModule(null);
      history.replaceState(null, '', '/ideas' + (location.hash || ''));
    }
    if (key === route.tab) return;
    if (location.hash === '#' + key) setRoute(parseHash());
    else location.hash = key;
  };

  const moduleId = route.moduleId || queryModule;

  return (
    <>
      <GlobalHeader current="ideas" />
      <main className="qb">
        <div className="qb-head">
          <div>
            <h1>灵感中心</h1>
            <p>飞书收件 → 自动聚类成灵感模块 → 拆解为任务 → 蒸馏归档，全部集中在这一个页面里。</p>
          </div>
        </div>
        <div className="qb-board ih-tabs">
          <Tabs
            activeKey={route.tab}
            onChange={switchTab}
            items={[
              {
                key: 'modules', label: '灵感模块',
                children: <ModulesPanel openModuleId={moduleId} />,
              },
              {
                key: 'flow', label: '灵感工作流',
                children: <Ideas embedded flow hash={route.hash} path="#flow" request={videoRequest} open={openExtract} />,
              },
              {
                key: 'archive', label: '灵感归档',
                children: <Ideas embedded flow={false} hash={route.hash} path="#archive" request={videoRequest} open={openExtract} />,
              },
              {
                key: 'inbox', label: '飞书灵感箱',
                children: <InboxCheck request={videoRequest} />,
              },
            ]}
          />
        </div>
      </main>
    </>
  );
}
