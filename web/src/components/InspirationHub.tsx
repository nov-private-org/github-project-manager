import { useEffect, useState } from 'react';
import { App, Button, Tabs } from 'antd';
import GlobalHeader from './GlobalHeader';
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

type TabKey = 'inbox' | 'modules';

function parseHash(): { tab: TabKey; hash: string; moduleId: string | null } {
  const raw = location.hash || '';
  const parts = raw.replace(/^#/, '').split('/');
  const seg = parts[0];
  const tab: TabKey = seg === 'inbox' ? 'inbox' : 'modules';
  const moduleId = tab === 'modules' && parts[1] ? decodeURIComponent(parts[1]) : null;
  return { tab, hash: '#' + tab, moduleId };
}

/* 手动触发后台整理：内部工具，一个按钮即可，不做状态大卡 */
function CheckButton() {
  const { message } = App.useApp();
  const [busy, setBusy] = useState(false);
  async function check() {
    if (busy) return;
    setBusy(true);
    try {
      const d = await videoRequest<{ running?: boolean; starting?: boolean; queued?: boolean }>('inboxCheck', {});
      message.success(d?.running || d?.starting || d?.queued ? '已触发，后台开始整理' : '检查完成');
    } catch (e) {
      message.error(e instanceof Error ? e.message : '检查失败');
    } finally {
      setBusy(false);
    }
  }
  return <Button size="small" type="primary" ghost loading={busy} onClick={() => void check()}>立即检查</Button>;
}

export default function InspirationHub() {
  const [route, setRoute] = useState(parseHash);
  const [queryModule, setQueryModule] = useState(() => new URLSearchParams(location.search).get('module'));
  const [toolbarSlot, setToolbarSlot] = useState<HTMLDivElement | null>(null);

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
      <main className={'qb ih-main' + (route.tab === 'modules' ? ' ih-modules-mode' : '')}>
        <Tabs
          className="ih-tabs"
          activeKey={route.tab}
          onChange={switchTab}
          tabBarExtraContent={(
            <div className="ih-tab-extra">
              <div ref={setToolbarSlot} className="ih-toolbar-slot"
                style={{ display: route.tab === 'modules' ? 'contents' : 'none' }} />
              <CheckButton />
            </div>
          )}
          items={[
            { key: 'inbox', label: '收件箱', children: <div className="ih-inbox"><InboxCheck hideCheckButton /></div> },
            { key: 'modules', label: '灵感模块', children: <div className="ih-modules"><ModulesPanel openModuleId={moduleId} toolbarSlot={toolbarSlot} /></div> },
          ]}
        />
      </main>
    </>
  );
}
