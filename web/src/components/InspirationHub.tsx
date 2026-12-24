import { useEffect, useState } from 'react';
import { Tabs } from 'antd';
import GlobalHeader from './GlobalHeader';
import Ideas, { FlowStatus } from './Ideas';
import InboxCheck from './InboxCheck';
import ModulesPanel from './ModulesPanel';
import './Quests.css';
import './Ideas.css';
import './InspirationHub.css';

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

const TAB_KEYS = ['inbox', 'modules', 'archive'] as const;
type TabKey = typeof TAB_KEYS[number];

function parseHash(): { tab: TabKey; hash: string; moduleId: string | null } {
  const raw = location.hash || '';
  const parts = raw.replace(/^#/, '').split('/');
  const seg = parts[0];
  let tab: TabKey = 'inbox';
  if (seg === 'modules' || seg === 'archive') tab = seg;
  else if (seg === 'flow' || seg === 'ideas') tab = 'archive';
  const moduleId = tab === 'modules' && parts[1] ? decodeURIComponent(parts[1]) : null;
  return { tab, hash: '#' + (tab === seg ? seg : tab) + (parts[1] && tab === 'archive' ? '/' + parts[1] : ''), moduleId };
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
          <h1>灵感中心</h1>
        </div>
        <FlowStatus request={videoRequest} />
        <div className="qb-board ih-tabs">
          <Tabs
            activeKey={route.tab}
            onChange={switchTab}
            items={[
              { key: 'inbox', label: '收件箱', children: <div className="ih-inbox"><InboxCheck request={videoRequest} hideCheckButton /></div> },
              { key: 'modules', label: '灵感模块', children: <div className="ih-modules"><ModulesPanel openModuleId={moduleId} /></div> },
              { key: 'archive', label: '灵感归档', children: <div className="ih-archive"><Ideas hash={route.hash} path="#archive" request={videoRequest} open={openExtract} /></div> },
            ]}
          />
        </div>
      </main>
    </>
  );
}
