/* ===== API 客户端：统一 x-repo-board 防伪头，错误即 throw ===== */
export async function req<T = unknown>(path: string, opts: { method?: string; body?: unknown } = {}): Promise<T> {
  const r = await fetch(path, {
    method: opts.method || 'GET',
    headers: { 'x-repo-board': '1', ...(opts.body ? { 'Content-Type': 'application/json' } : {}) },
    body: opts.body ? JSON.stringify(opts.body) : undefined,
  });
  const t = await r.text();
  let d: Record<string, unknown> = {};
  try { d = t ? JSON.parse(t) : {}; } catch { d = { error: t.slice(0, 300) }; }
  if (!r.ok || (d && typeof d.error === 'string' && d.error)) {
    const e = new Error(String(d.error || `HTTP ${r.status}`));
    (e as { needAuth?: boolean }).needAuth = !!d.needAuth;
    throw e;
  }
  return d as T;
}

export const api = {
  version: () => req<{ v: string }>('/api/version'),
  authStatus: () => req<import('./types').AuthStatus>('/api/auth/status'),
  authClient: (clientId: string) => req('/api/auth/client', { method: 'POST', body: { clientId } }),
  authStart: (deleteScope: boolean) => req<{ device_code: string; user_code: string; verification_uri: string; expires_in: number; interval: number }>('/api/auth/start', { method: 'POST', body: { deleteScope } }),
  /* 轮询特殊处理：authorization_pending/slow_down 是正常节奏不是错误，不能走会抛 error 的 req */
  authPoll: async (device_code: string) => {
    const r = await fetch('/api/auth/poll', { method: 'POST', headers: { 'x-repo-board': '1', 'Content-Type': 'application/json' }, body: JSON.stringify({ device_code }) });
    if (r.status >= 500 || r.status === 429) throw new Error('GitHub 连接暂时中断');
    return r.json() as Promise<{ ok?: boolean; login?: string; error?: string; interval?: number }>;
  },
  logout: () => req('/api/auth/logout', { method: 'POST', body: {} }),

  repos: (refresh = false) => req<import('./types').Repo[]>('/api/repos' + (refresh ? '?refresh=1' : '')),
  todo: () => req<Record<string, unknown>>('/api/todo'),
  todoDetail: (repo: string, number: number, pr: boolean) => req<import('./types').TodoDetail>('/api/todo/detail?repo=' + encodeURIComponent(repo) + '&number=' + number + (pr ? '&pr=1' : '')),
  todoComment: (repo: string, number: number, body: string) => req('/api/todo/comment', { method: 'POST', body: { repo, number, body } }),
  todoState: (repo: string, number: number, pr: boolean, state: 'open' | 'closed') => req('/api/todo/state', { method: 'POST', body: { repo, number, pr, state } }),
  todoTransfer: (repo: string, number: number, target: string) => req<{ ok: boolean; newNumber: number; newUrl: string; removal: string }>('/api/todo/transfer', { method: 'POST', body: { repo, number, target } }),
  branches: (repos: string[]) => req<{ repos: Record<string, import('./types').BranchInfo> }>('/api/branches?repos=' + encodeURIComponent(repos.join(','))),
  setDescription: (repo: string, description: string) => req('/api/description', { method: 'POST', body: { repo, description } }),
  setTopics: (repo: string, topics: string[]) => req('/api/topics', { method: 'POST', body: { repo, topics } }),
  archive: (repo: string, archived: boolean) => req('/api/archive', { method: 'POST', body: { repo, archived } }),
  visibility: (repo: string, priv: boolean) => req('/api/visibility', { method: 'POST', body: { repo, private: priv } }),
  rename: (repo: string, name: string) => req('/api/rename', { method: 'POST', body: { repo, name } }),
  deleteRepo: (repo: string) => req('/api/delete', { method: 'POST', body: { repo } }),

  circles: () => req<import('./types').CirclesResp>('/api/circles'),
  circleSync: () => req<import('./types').CirclesResp>('/api/circles/sync', { method: 'POST', body: {} }),
  circleSave: (name: string, note?: string) => req<import('./types').CirclesResp>('/api/circles', { method: 'POST', body: { name, note } }),
  circleDelete: (name: string) => req<import('./types').CirclesResp>('/api/circles?name=' + encodeURIComponent(name), { method: 'DELETE' }),
  circleRepos: (name: string, repos: string[], op: 'add' | 'remove') => req<import('./types').CirclesResp>('/api/circles/repos', { method: 'POST', body: { name, repos, op } }),

  clone: (repos: string[], dir: string, update: boolean) => req<{ job: string; total: number }>('/api/clone', { method: 'POST', body: { repos, dir, update } }),
  cloneStatus: (job: string) => req<Record<string, unknown>>('/api/clone?job=' + encodeURIComponent(job)),
  pickDir: () => req<{ path?: string; cancelled?: boolean }>('/api/pick-dir', { method: 'POST', body: {} }),

  localRepos: (refresh = false) => req<{ scanning: boolean; at: number; repos: import('./types').LocalRepo[] }>('/api/local/repos' + (refresh ? '?refresh=1' : '')),
  localReveal: (path: string) => req('/api/local/reveal', { method: 'POST', body: { path } }),
  localPull: (path: string) => req('/api/local/pull', { method: 'POST', body: { paths: [path] } }),
  localTrash: (path: string) => req('/api/local/trash', { method: 'POST', body: { paths: [path] } }),
  localProjectInspect: (path: string) => req<import('./types').LocalProjectInspect>('/api/local/project/inspect', { method: 'POST', body: { path } }),
  localProjectPublish: (body: import('./types').LocalProjectPublishBody) => req<{ job: string }>('/api/local/project/publish', { method: 'POST', body }),
  localProjectPublishStatus: (job: string) => req<import('./types').PublishJobState>('/api/local/project/publish?job=' + encodeURIComponent(job)),

  chat: (messages: { role: string; content: string }[], providerId?: string, model?: string) =>
    req<{ reply: string; actions?: import('./types').ChatAction[]; steps?: unknown[]; provider?: string; model?: string }>('/api/chat', { method: 'POST', body: { messages, providerId, model } }),
  chatAction: (type: string, repo: string) => req<{ ok?: boolean; message?: string }>('/api/chat/action', { method: 'POST', body: { type, repo } }),

  skills: () => req<{ skills: import('./types').Skill[] }>('/api/skills'),
  saveSkills: (data: { skills: import('./types').Skill[] }) => req<{ skills: import('./types').Skill[] }>('/api/skills', { method: 'POST', body: data }),
  community: (refresh = false) => req<{ skills: import('./types').CommunitySkill[]; at: number }>('/api/skills/community' + (refresh ? '?refresh=1' : '')),

  models: () => req<{ providers: import('./types').ModelProvider[] }>('/api/models'),
  saveProvider: (body: Record<string, unknown>) => req('/api/models', { method: 'POST', body }),
  testModel: (providerId: string, model: string) => req<{ ok?: boolean; error?: string; latencyMs?: number }>('/api/models/test', { method: 'POST', body: { id: providerId, model } }),

  generate: (prompt: string, name: string, providerId?: string, model?: string) => req<{ job: string }>('/api/generate', { method: 'POST', body: { prompt, name, providerId, model } }),
  genStatus: (job: string) => req<import('./types').GenJob>('/api/generate?job=' + encodeURIComponent(job)),
  projects: () => req<{ projects: import('./types').Project[] }>('/api/projects'),
  projectFile: (name: string, path: string) => req<{ content: string }>('/api/projects/file?name=' + encodeURIComponent(name) + '&path=' + encodeURIComponent(path)),
  pushProject: (body: { name: string; owner?: string; repoName: string; private: boolean; commitMessage?: string }) => req<{ job?: string; url?: string }>('/api/projects/push', { method: 'POST', body }),
  deleteProject: (name: string) => req('/api/projects?name=' + encodeURIComponent(name), { method: 'DELETE' }),

  plan: () => req<import('./types').PlanData>('/api/graph/plan'),
  updatePlan: (snapshot: string, key: string, changes: Record<string, string | number | null>) =>
    req<import('./types').PlanData>('/api/graph/plan', { method: 'PATCH', body: { snapshot, key, changes } }),
  graph: () => req<import('./types').GraphResp>('/api/graph'),
  saveGraph: (body: unknown) => req('/api/graph', { method: 'POST', body }),
  graphSwitch: (name: string) => req('/api/graph/switch', { method: 'POST', body: { name } }),
  graphDrop: (name: string) => req('/api/graph/drop', { method: 'POST', body: { name } }),
  graphSeedOpflows: () => req<import('./types').GraphResp>('/api/graph/seed-opflows', { method: 'POST', body: {} }),
};
