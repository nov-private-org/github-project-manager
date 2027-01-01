import ModelNav from './components/ModelNav';
/* ===== 应用骨架：登录门 / 顶栏 / 圈子栏 / 主区（表格|图库） / AI 抽屉 / 版本看门狗 ===== */
import { useEffect, useState, useCallback } from 'react';
import { App as AntApp, Button, Result } from 'antd';
import { useBoard } from './store';
import { api } from './api';
import Gate from './components/Gate';
import Topbar from './components/Topbar';
import CircleBar from './components/CircleBar';
import RepoTable from './components/RepoTable';
import Workbench from './components/Evening';
import GraphView from './components/GraphView';
import ChatPanel from './components/ChatPanel';
import SkillsModal from './components/SkillsModal';
import LocalReposModal from './components/LocalReposModal';
import PublishProjectModal from './components/PublishProjectModal';
import GlobalHeader from './components/GlobalHeader';

export default function App() {
  const { authed, setAuthed, loadRepos, loadCircles, view, setView, aiOpen, setAiOpen, login } = useBoard();
  const { message } = AntApp.useApp();
  const [verBanner, setVerBanner] = useState(false);
  const [skillsOpen, setSkillsOpen] = useState(false);
  const [localOpen, setLocalOpen] = useState(false);
  const [publishOpen, setPublishOpen] = useState(false);

  /* 深链：/?panel=models 直达 AI 抽屉某页签（lab 页「配置模型」入口用），消费一次后抹掉参数 */
  useEffect(() => {
    const q = new URLSearchParams(location.search);
    const panel = q.get('panel');
    if (panel) {
      setAiOpen(true);
      useBoard.getState().setAiTab(panel);
      const clean = new URLSearchParams(location.search);
      clean.delete('panel');
      const qs = clean.toString();
      history.replaceState(null, '', location.pathname + (qs ? '?' + qs : ''));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (location.pathname !== '/') return;
    const nextSearch = view === 'plan' ? '' : '?view=' + view;
    if (location.search !== nextSearch && !location.search.includes('panel=')) {
      history.replaceState(null, '', '/' + nextSearch);
    }
  }, [view]);

  useEffect(() => {
    const st = useBoard.getState();
    if (st.authed !== null) {
      // SPA 内切回仓库页：复用登录态与已有列表，后台静默补齐
      if (st.authed) { if (!st.repos.length) loadRepos(); loadCircles(); }
      return;
    }
    api.authStatus()
      .then(s => {
        setAuthed(s.authenticated, s.login);
        if (s.authenticated) { loadRepos(); loadCircles(); }
      })
      .catch(() => setAuthed(false));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    document.title = (view === 'plan' ? '工作台' : view === 'graph' ? '图库与完整甘特' : '仓库看板') + ' · Repo Board';
  }, [view]);

  /* 版本看门狗：服务更新后提示刷新 */
  useEffect(() => {
    let myVer: string | null = null;
    let alive = true;
    const chk = async () => {
      try {
        const d = await api.version();
        if (!alive) return;
        if (!myVer) myVer = d.v;
        else if (d.v !== myVer) setVerBanner(true);
      } catch { /* 离线时静默 */ }
    };
    chk();
    const t = setInterval(chk, 30000);
    return () => { alive = false; clearInterval(t); };
  }, []);

  const onAuth = useCallback((login: string) => {
    setAuthed(true, login);
    loadRepos();
    loadCircles();
    message.success('登录成功');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  if (authed === null) return null;
  if (!authed) return <Gate onAuth={onAuth} />;

  return (
    <div style={{ height: '100dvh', display: 'flex', flexDirection: 'column', overflow: 'hidden', background: 'var(--rb-bg)' }}>
      {verBanner && (
        <Button
          type="text" block
          style={{ background: '#b45309', color: '#fff', borderRadius: 0, height: 36, fontWeight: 600 }}
          onClick={() => location.reload()}
        >
          ⚠️ 看板已在后台更新，此页面是旧版——点击此处刷新
        </Button>
      )}
      <GlobalHeader
        current={view === 'plan' ? 'home' : view}
        login={login}
        aiOpen={aiOpen}
        onToggleAi={() => setAiOpen(!aiOpen)}
        onNavSelect={(key, e) => {
          if (key === 'home') { e.preventDefault(); setView('plan'); }
          else if (key === 'board') { e.preventDefault(); setView('table'); }
        }}
      />
      {view !== 'plan' && <Topbar onOpenSkills={() => setSkillsOpen(true)} onOpenLocal={() => setLocalOpen(true)} onOpenPublish={() => setPublishOpen(true)} />}
      {view !== 'plan' && view !== 'graph' && <CircleBar />}
      <div style={{ flex: 1, display: 'flex', minHeight: 0 }}>
        <div style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column' }}>
          {view === 'plan' ? <Workbench /> : view === 'table' ? <RepoTable /> : <GraphView />}
        </div>
        {aiOpen && <ChatPanel />}
      </div>
      <ModelNav/>
      <SkillsModal open={skillsOpen} onClose={() => setSkillsOpen(false)} />
      <LocalReposModal open={localOpen} onClose={() => setLocalOpen(false)} />
      <PublishProjectModal open={publishOpen} onClose={() => setPublishOpen(false)} />
    </div>
  );
}

export function ErrResult({ err }: { err: string }) {
  return <Result status="warning" title="加载失败" subTitle={err} />;
}
