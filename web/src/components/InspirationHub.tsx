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

const STAGE_COPY: Record<TabKey, { title: string; desc: string; next: string; href: string }> = {
  inbox: {
    title: '第一层 · 原始收件',
    desc: '飞书群刚收到的原始消息（含图片与链接），每条带当前处理状态，可在此手动触发后台检查。',
    next: '下一步：到「灵感模块」查看自动聚类结果 →',
    href: '#modules',
  },
  modules: {
    title: '第二层 · 聚类分拣',
    desc: '把相关原始消息自动聚成主题模块，可合并/拆分/改名/调整状态，并生成提示词交给 Agent 拆解成任务。',
    next: '下一步：去「任务看板」审批任务草稿 → /quests',
    href: '/quests',
  },
  archive: {
    title: '第三层 · 蒸馏笔记',
    desc: 'Mac 自动整理后的灵感笔记，含「收集→解析→调研→落地」流程与最终去向，可按赛道和结论检索。',
    next: '回到「飞书灵感箱」查看原始消息 →',
    href: '#inbox',
  },
};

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
  const renderStage = (key: TabKey, body: React.ReactNode) => {
    const info = STAGE_COPY[key];
    return (
      <div>
        <div className="ih-stage">
          <div><b>{info.title}</b><span>{info.desc}</span></div>
          <a href={info.href}>{info.next}</a>
        </div>
        {body}
      </div>
    );
  };

  return (
    <>
      <GlobalHeader current="ideas" />
      <main className="qb">
        <div className="qb-head">
          <div>
            <h1>灵感中心</h1>
            <p>一条飞书灵感从收到到落地分三层：原始收件 → 聚类分拣 → 蒸馏笔记。</p>
          </div>
        </div>
        <FlowStatus request={videoRequest} />
        <div className="qb-board ih-tabs">
          <Tabs
            activeKey={route.tab}
            onChange={switchTab}
            items={[
              {
                key: 'inbox', label: '飞书灵感箱 · 原始收件',
                children: renderStage('inbox', <InboxCheck request={videoRequest} hideCheckButton />),
              },
              {
                key: 'modules', label: '灵感模块 · 聚类分拣',
                children: renderStage('modules', <ModulesPanel openModuleId={moduleId} />),
              },
              {
                key: 'archive', label: '灵感归档 · 蒸馏笔记',
                children: renderStage('archive', <Ideas hash={route.hash} path="#archive" request={videoRequest} open={openExtract} />),
              },
            ]}
          />
        </div>
      </main>
    </>
  );
}
