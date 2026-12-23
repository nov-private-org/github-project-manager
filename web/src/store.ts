/* ===== 全局状态（zustand）：仓库/圈子/筛选/选择/视图 ===== */
import { create } from 'zustand';
import { api } from './api';
import type { Repo, CirclesResp, BranchInfo, Mark } from './types';

export const MARK_SET = new Set(['core', 'watching', 'parked', 'done']);

interface BoardState {
  authed: boolean | null;
  login: string;
  repos: Repo[];
  circlesData: CirclesResp | null;
  branches: Record<string, BranchInfo>;
  loadingRepos: boolean;
  err: string;
  filter: string;
  search: string;
  circleFilter: string | null;
  selection: string[];
  sortKey: 'name' | 'push' | 'br';
  sortAsc: boolean;
  view: 'table' | 'graph' | 'plan';
  aiOpen: boolean;
  aiTab: string;
  batchMsg: string;

  setAuthed: (a: boolean, login?: string) => void;
  loadRepos: (refresh?: boolean) => Promise<void>;
  loadCircles: () => Promise<void>;
  loadBranches: (names: string[]) => Promise<void>;
  setFilter: (f: string) => void;
  setSearch: (s: string) => void;
  setCircleFilter: (c: string | null) => void;
  toggleSelect: (full: string) => void;
  setSelection: (s: string[]) => void;
  setSort: (k: 'name' | 'push' | 'br') => void;
  setView: (v: 'table' | 'graph' | 'plan') => void;
  setAiOpen: (b: boolean) => void;
  setAiTab: (t: string) => void;
  setBatchMsg: (m: string) => void;
  markOf: (full: string) => Mark | null;
  tagsOf: (full: string) => string[];
  circlesOf: (full: string) => string[];
}

export const useBoard = create<BoardState>((set, get) => ({
  authed: null,
  login: '',
  repos: [],
  circlesData: null,
  branches: {},
  loadingRepos: false,
  err: '',
  filter: 'all',
  search: '',
  circleFilter: null,
  selection: [],
  sortKey: 'push',
  sortAsc: false,
  view: (() => {
    const v = new URLSearchParams(location.search).get('view');
    return v === 'table' || v === 'graph' ? v : 'plan';
  })(),
  aiOpen: false,
  aiTab: 'chat',
  batchMsg: '',

  setAuthed: (a, login = '') => set({ authed: a, login }),
  loadRepos: async (refresh = false) => {
    // 已有列表时后台静默刷新，不闪表格加载圈
    set(s => ({ loadingRepos: !s.repos.length, err: '' }));
    try {
      const d = await api.repos(refresh) as unknown as { repos?: Repo[] } | Repo[];
      set({ repos: Array.isArray(d) ? d : (d.repos || []), loadingRepos: false });
    } catch (e) {
      set(s => ({ err: s.repos.length ? s.err : (e as Error).message, loadingRepos: false }));
    }
  },
  loadCircles: async () => {
    try { set({ circlesData: await api.circles() }); } catch { /* 云端未配置时静默 */ }
  },
  loadBranches: async (names) => {
    if (!names.length) return;
    try {
      const d = await api.branches(names.slice(0, 60));
      set({ branches: { ...get().branches, ...d.repos } });
    } catch (e) {
      const next = { ...get().branches };
      for (const n of names) if (!next[n]) next[n] = { error: (e as Error)?.message || '加载失败' };
      set({ branches: next });
    }
  },
  setFilter: (filter) => set({ filter }),
  setSearch: (search) => set({ search }),
  setCircleFilter: (circleFilter) => set({ circleFilter }),
  toggleSelect: (full) => {
    const sel = get().selection;
    set({ selection: sel.includes(full) ? sel.filter(x => x !== full) : [...sel, full] });
  },
  setSelection: (selection) => set({ selection }),
  setSort: (k) => {
    const s = get();
    set({ sortKey: k, sortAsc: s.sortKey === k ? !s.sortAsc : k === 'name' });
  },
  setView: (view) => set({ view }),
  setAiOpen: (aiOpen) => set({ aiOpen }),
  setAiTab: (aiTab) => set({ aiTab }),
  setBatchMsg: (batchMsg) => set({ batchMsg }),
  markOf: (full) => {
    const r = get().repos.find(x => x.full_name === full);
    if (!r) return null;
    const hit = (r.topics || []).find(t => MARK_SET.has(t));
    return (hit as Mark) || null;
  },
  tagsOf: (full) => {
    const r = get().repos.find(x => x.full_name === full);
    return r ? (r.topics || []).filter(t => !MARK_SET.has(t)) : [];
  },
  circlesOf: (full) => (get().circlesData?.circles || []).filter(c => c.repos.includes(full)).map(c => c.name),
}));

/* marks/tags 在 circles 数据里（云同步）；过滤逻辑放 selector 外用纯函数 */
export function repoVisible(r: Repo, s: Pick<BoardState, 'filter' | 'search' | 'circleFilter'> & { markOf: (f: string) => Mark | null; circlesOf: (f: string) => string[]; tagsOf: (f: string) => string[] }): boolean {
  const q = s.search.toLowerCase().trim();
  if (q) {
    const hay = (r.full_name + ' ' + (r.description || '') + ' ' + r.topics.join(' ')).toLowerCase();
    if (!hay.includes(q)) return false;
  }
  if (s.circleFilter && !s.circlesOf(r.full_name).includes(s.circleFilter)) return false;
  switch (s.filter) {
    case 'all': return true;
    case 'unmarked': return !r.fork && !s.markOf(r.full_name);
    case 'core': case 'watching': case 'parked': case 'done':
      return s.markOf(r.full_name) === s.filter;
    case 'priv': return r.private;
    case 'active': return !r.archived;
    case 'archived': return r.archived;
    default:
      if (s.filter.startsWith('tag:')) return s.tagsOf(r.full_name).includes(s.filter.slice(4));
      return true;
  }
}
