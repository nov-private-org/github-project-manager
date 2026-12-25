import { useCallback, useEffect, useState } from 'react';
import { App, Button, Tooltip } from 'antd';
import {
  InboxOutlined, RadarChartOutlined, AppstoreOutlined, ProjectOutlined,
  ArrowRightOutlined, SyncOutlined,
} from '@ant-design/icons';
import GlobalHeader from './GlobalHeader';
import InboxCheck from './InboxCheck';
import ModulesPanel from './ModulesPanel';
import TaskPools from './TaskPools';
import Quests from './Quests';
import { v2Req, type Stats } from '../v2';
import './InspirationHub.css';
import './RadarWorkspace.css';

/*
 * 一条工作流，一个入口：收灵感 → 聚类判断 → 雷达调研 → 拆任务执行。
 * 原先分散在 /ideas、/pools、/quests 三处；它们现在都是本工作区的阶段，
 * 旧路径全部保留为别名，外部深链与书签不失效。
 */
type Stage = 'inbox' | 'modules' | 'radar' | 'quests';

const STAGES: { key: Stage; label: string; desc: string; icon: typeof InboxOutlined }[] = [
  { key: 'inbox', label: '收件箱', desc: '飞书原始消息', icon: InboxOutlined },
  { key: 'modules', label: '灵感模块', desc: '聚类、蒸馏、人工判断', icon: AppstoreOutlined },
  { key: 'radar', label: '创业雷达', desc: '案例取证与调研派发', icon: RadarChartOutlined },
  { key: 'quests', label: '任务看板', desc: '审批、领取与验收', icon: ProjectOutlined },
];

const stageKeys = new Set<string>(STAGES.map(s => s.key));

function stageOf(hash: string, pathname: string): Stage {
  const seg = (hash || '').replace(/^#/, '').split('/')[0];
  if (stageKeys.has(seg)) return seg as Stage;
  if (pathname.startsWith('/pools')) return 'radar';
  if (pathname.startsWith('/quests')) return 'quests';
  if (pathname.startsWith('/ideas')) return 'modules';
  // 顶栏「创业雷达」即原自动调研池，默认落在雷达调研阶段；左侧阶段轨可一键回到收件/模块/任务
  return 'radar';
}

function badgeOf(stats: Stats | null, stage: Stage): number | null {
  if (!stats) return null;
  if (stage === 'inbox') return stats.raw.total;
  if (stage === 'modules') return stats.modules.total - stats.modules.dismissed;
  if (stage === 'radar') return stats.radar?.total ?? null;
  return stats.quests.pending_approval + stats.quests.available + stats.quests.submitted;
}

export default function RadarWorkspace() {
  const { message } = App.useApp();
  const [stage, setStage] = useState<Stage>(() => stageOf(location.hash, location.pathname));
  const [stats, setStats] = useState<Stats | null>(null);
  const [checking, setChecking] = useState(false);

  const sync = useCallback(() => setStage(stageOf(location.hash, location.pathname)), []);
  useEffect(() => {
    document.title = '创业雷达 · GitHub Project Manager';
    window.addEventListener('hashchange', sync);
    window.addEventListener('popstate', sync);
    return () => {
      window.removeEventListener('hashchange', sync);
      window.removeEventListener('popstate', sync);
    };
  }, [sync]);

  const loadStats = useCallback(async () => {
    try {
      const s = await v2Req<Stats>('/api/v2/stats');
      setStats(prev => JSON.stringify(prev) === JSON.stringify(s) ? prev : s);
    } catch { /* 保留上次数字 */ }
  }, []);

  useEffect(() => {
    void loadStats();
    const timer = window.setInterval(() => {
      if (document.visibilityState === 'visible') void loadStats();
    }, 60000);
    const onVis = () => { if (document.visibilityState === 'visible') void loadStats(); };
    document.addEventListener('visibilitychange', onVis);
    return () => { window.clearInterval(timer); document.removeEventListener('visibilitychange', onVis); };
  }, [loadStats]);

  const switchStage = (next: Stage) => {
    if (next === stage) return;
    // 深链带的 ?module= / ?quest= 只在首次进入时生效，手动切阶段时清掉
    history.pushState(null, '', '/radar#' + next);
    setStage(next);
    void loadStats();
  };

  const checkNow = async () => {
    if (checking) return;
    setChecking(true);
    try {
      const r = await v2Req<{ running?: boolean; starting?: boolean; queued?: boolean }>('/api/video', {
        method: 'POST', body: { action: 'inboxCheck' },
      });
      message.success(r?.running || r?.starting || r?.queued ? '已触发，后台开始整理' : '检查完成');
      void loadStats();
    } catch (e) {
      message.error(e instanceof Error ? e.message : '检查失败');
    } finally { setChecking(false); }
  };

  return (
    <>
      <GlobalHeader current="radar" />
      <main className="rw">
        <aside className="rw-rail" aria-label="创业工作流阶段">
          <div className="rw-rail-head">
            <span className="rw-rail-kicker">创业工作流</span>
            <span className="rw-rail-sub">收 → 辨 → 证 → 做</span>
          </div>
          <nav className="rw-stages">
            {STAGES.map((s, i) => {
              const Icon = s.icon;
              const n = badgeOf(stats, s.key);
              const active = stage === s.key;
              return (
                <button key={s.key} type="button" className={'rw-stage' + (active ? ' is-active' : '')}
                  aria-current={active ? 'step' : undefined} onClick={() => switchStage(s.key)}>
                  <span className="rw-stage-idx">{i + 1}</span>
                  <Icon className="rw-stage-icon" aria-hidden="true" />
                  <span className="rw-stage-text"><b>{s.label}</b><small>{s.desc}</small></span>
                  {n !== null && <span className="rw-stage-count">{n}</span>}
                </button>
              );
            })}
          </nav>
          <div className="rw-rail-foot">
            <Button size="small" type="primary" ghost loading={checking} icon={<SyncOutlined />}
              onClick={() => void checkNow()}>立即检查</Button>
            <Tooltip title="工作流说明：原始素材经聚类判断后，用创业雷达核实真实成交，再拆成可执行任务">
              <span className="rw-rail-hint">证据不足时不入箱、不拆任务<ArrowRightOutlined /></span>
            </Tooltip>
          </div>
        </aside>
        <div className="rw-body">
          {stage === 'inbox' && <InboxCheck hideCheckButton />}
          {stage === 'modules' && <ModulesPanel openModuleId={new URLSearchParams(location.search).get('module')} />}
          {stage === 'radar' && <TaskPools embedded />}
          {stage === 'quests' && <Quests embedded />}
        </div>
      </main>
    </>
  );
}
