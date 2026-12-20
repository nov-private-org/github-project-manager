/* ===== 共享类型：与 server.js API 契约对齐 ===== */
export interface Repo {
  full_name: string;
  name: string;
  description: string | null;
  private: boolean;
  fork: boolean;
  archived: boolean;
  language: string | null;
  topics: string[];
  pushed_at: string;
  updated_at: string;
  stargazers_count: number;
  owner: string;
  created_at: string;
  size: number;
  open_issues_count: number;
  html_url: string;
  default_branch: string;
}

export type Mark = 'core' | 'watching' | 'parked' | 'done';
export const MARKS: [Mark, string][] = [['core', '核心'], ['watching', '观望'], ['parked', '弃置'], ['done', '完结']];

export interface Circle {
  name: string;
  note?: string;
  repos: string[];
}
export interface CirclesResp {
  circles: Circle[];
  marks?: Record<string, Mark>;
  tags?: Record<string, string[]>;
  sync?: SyncState;
}
export interface SyncState {
  state: 'ok' | 'syncing' | 'error' | 'off' | string;
  msg?: string;
  err?: string;
}

export interface BranchNode {
  name: string;
  target?: {
    committedDate?: string;
    all?: { totalCount: number };
    recent?: { totalCount: number };
  };
}
export type BranchInfo = BranchNode[] | { error: string };

export interface ChatMsg {
  role: 'user' | 'assistant' | 'system';
  content: string;
  actions?: ChatAction[];
  events?: ChatEvent[];
}
export interface ChatAction {
  type: string;
  repo: string;
  label: string;
  done?: boolean;
}
export interface ChatEvent {
  type: 'try' | 'ok' | 'fail';
  provider: string;
  model: string;
  error?: string;
}

export interface Skill {
  id: string;
  name: string;
  icon: string;
  desc: string;
  content: string;
  builtin?: boolean;
  src?: { repo: string; path: string };
}
export interface CommunitySkill {
  repo: string;
  path: string;
  official: boolean;
  name: string;
  desc: string;
  content: string;
}

export interface ModelProvider {
  id: string;
  name: string;
  baseUrl: string;
  apiKey?: string;
  enabled: boolean;
  free: boolean;
  freeModels: string[];
  defaultModel: string;
  models: string[];
  dailyLimit?: number;
  note?: string;
  cli?: boolean;
}

export interface GenJob {
  id: string;
  steps?: GenStep[];
  done?: boolean;
  error?: string;
  name?: string;
}
export interface GenStep { text: string; state: 'run' | 'ok' | 'fail' }
export interface Project {
  name: string;
  desc?: string;
  files?: string[];
  dir?: string;
  pushed?: string;
}

export interface LocalRepo {
  name: string;
  path: string;
  sizeMB: number;
  mtime: string;
  remote?: string;
  linked?: string | null;
  dirty?: boolean;
  ahead?: number;
  behind?: number;
}

/* ===== 本地项目发布 ===== */
export interface LocalProjectInspect {
  path: string;
  name: string;
  isGit: boolean;
  branch: string;
  hasCommits: boolean;
  dirty: number;
  remote: string;
  remoteRepo?: { owner: string; name: string; full: string } | null;
  suggestedName: string;
  suggestedOwner: string;
  login: string;
  empty: boolean;
  fileCount: number;
  hasGitignore: boolean;
  risky: string[];
}
export interface LocalProjectPublishBody {
  path: string;
  owner?: string;
  repoName?: string;
  private?: boolean;
  description?: string;
  commitMessage?: string;
  branches?: string;
  tags?: string;
  ensureGitignore?: boolean;
  allowRisky?: boolean;
  allowRemoteRewrite?: boolean;
}
export interface PublishJobEvent {
  step: string;
  status: 'run' | 'ok' | 'fail' | string;
  msg: string;
  at: number;
}
export interface PublishJobResult {
  ok: boolean;
  path: string;
  repo: string;
  url: string;
  createdRepo: boolean;
  branches?: { name: string; ok: boolean; msg: string }[];
  tags?: { name: string; ok: boolean; msg: string }[];
}
export interface PublishJobState {
  finished: boolean;
  error: string;
  events: PublishJobEvent[];
  result?: PublishJobResult | null;
  elapsed: number;
}

export type GraphNodeStatus = 'todo' | 'doing' | 'done' | 'blocked' | 'skipped';
/* 执行类别：谁才能把这个节点推动下去 —— human=必须你本人出面（硬性原材料/实名/拍板）
   ai=技术与美术实现，AI 可独立推进；semi=运营/内容，你出创意与提示词、AI 出稿、你确认发布
   research=必须先做市场/竞品/供需调研，没证据不许动手 */
export type ExecMode = 'human' | 'ai' | 'semi' | 'research';
export type PlanTrack = 'ai' | 'finance' | 'other';
export interface PlanData {
  snapshots: Record<string, GraphData>;
  current: string;
  stale: boolean;
  pending: boolean;
}
export interface GraphNode {
  planDate?: string;
  minutes?: number;
  track?: PlanTrack;
  x: number;
  y: number;
  note?: string;
  kind?: 'step';
  title?: string;
  phase?: string;
  time?: string;
  status?: GraphNodeStatus;
  mode?: ExecMode;
  needs?: string;
  owner?: string;
  output?: string;
  sop?: string;
  lane?: string;
  order?: number;
}
export interface GraphEdge { from: string; to: string; label?: string; dir?: 'fwd' | 'both' }
export interface GraphMeta { type?: 'process'; title?: string; product?: string; start?: string; schema?: number }
export interface GraphData { nodes: Record<string, GraphNode>; edges: GraphEdge[]; meta?: GraphMeta }
export interface GraphResp {
  nodes: Record<string, GraphNode>;
  edges: GraphEdge[];
  meta?: GraphMeta;
  current: string;
  snapshots: string[];
  sync?: SyncState;
  stale?: boolean;
}

export interface AuthStatus {
  renewal?: string;
  authenticated: boolean;
  login: string;
  clientId: string;
  cloneDir: string;
  projectsDir: string;
}

/* ===== 待办详情（内联操作台） ===== */
export interface TodoComment { author?: { login: string }; body: string; createdAt: string }
export interface TodoDetail {
  number: number; title: string; state: string; body: string; url: string;
  createdAt: string; updatedAt: string; author?: { login: string };
  labels: { nodes: { name: string }[] };
  comments: { totalCount: number; nodes: TodoComment[] };
  isDraft?: boolean; additions?: number; deletions?: number; changedFiles?: number;
  headRefName?: string; baseRefName?: string;
}
