import type { Observation } from './desire';

/* /api/v2 浏览器会话请求：统一携带 x-repo-board 防伪头（服务端同时校验站点 Cookie 会话） */
export async function v2Req<T = unknown>(path: string, opts: { method?: string; body?: unknown; signal?: AbortSignal } = {}): Promise<T> {
  const r = await fetch(path, {
    signal: opts.signal,
    method: opts.method || 'GET',
    headers: { 'x-repo-board': '1', ...(opts.body !== undefined ? { 'Content-Type': 'application/json' } : {}) },
    body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
  });
  const text = await r.text();
  let data: Record<string, unknown> = {};
  try { data = text ? JSON.parse(text) : {}; } catch { data = { error: text.slice(0, 200) }; }
  if (!r.ok || (data && typeof data.error === 'string' && data.error)) {
    throw new Error(String(data.error || `HTTP ${r.status}`));
  }
  return data as T;
}

export interface PriorityEval {
  scenario?: { annual_revenue?: number; annual_cash?:number; formula?:string } | null;
  score?: number; ceiling_monthly?: number; effort_days?: number; suitability?: number;
  competition?: string; rationale?: string; evidence?: string[]; keyword?: string; evaluated_at?: string;
}

export interface Quest {
  desire_count?: number;
  screening?: { label: string; parent?: string };
  economics?: { evidence?: {
    date: string; kind: '成交' | '众筹' | '相邻' | '报价' | '替代'; headline: string; fact: string;
    growth: string; entry: string; sources: string[];
  }; product?: string; source?: string; inputs?: number[]; low?: number; high?: number; hours: number; net: number; reserve: number; verdict: string; reason: string };
  codex_prefix?: string; codex_thread?: string | null;
  id: string; title: string; instruction: string; acceptance: string;
  quest_type: 'main' | 'side'; arc_id?: string | null; arc_title?: string | null;
  project: string; deliverable_type: string; deliverable_desc: string;
  priority: number; priority_eval?: PriorityEval; status: string; require_human_review: boolean;
  claimed_by?: string | null; lease_expires_at?: string | null;
  result_summary?: string | null; result_urls: string[]; pr_urls: string[];
  risk_flags: string[]; idempotency_key?: string | null; parent_quest_id?: string | null; module_id?: string | null;
  unmet_prereq_count: number; prereq_ids: string[]; locked_reason?: string | null;
  created_at: string; updated_at: string;
}

export interface QuestEvent { id: string; actor: string; event_type: string; payload: Record<string, unknown>; created_at: string }
export interface QuestDetail {
  desire?: Observation[];
  quest: Quest;
  prereqs: { id: string; title: string; status: string; quest_type: string }[];
  dependents: { id: string; title: string; status: string; quest_type: string }[];
  events: QuestEvent[];
  inspirations: { id: string; title: string; triage_status: string }[];
  module?: { id: string; title: string; summary: string; status: string; keywords: string[]; clustered_by: string } | null;
  module_members?: { id: string; kind: string; title: string; summary: string; detail: string; urls: string[]; attachment_urls: string[]; source_created_at: string; triage_status: string; handling_state: string }[];
  untrusted_notice?: string;
}

export interface VideoSummary {
  url: string; title: string; summary: string; videoId?: string; origin?: string;
}

export interface InspirationItem {
  id: string; title: string; summary: string; detail?: string; tags: string[]; urls: string[];
  kind: string; source_created_at: string; triage_status: string; quest_count: number;
  module_id?: string | null; module_title?: string | null; handling_state?: string;
  image_insight?:string; attachment_urls?: string[]; needs_retry?: boolean; video_summaries?: VideoSummary[];
}

export interface Stats {
  raw: { unprocessed: number; grouped: number; collected: number; dismissed: number; in_tasks: number; landed: number; total: number; pending: number; retry: number; processed: number };
  modules: { unprocessed: number; processed: number; archived: number; dismissed: number; total: number };
  categories?: { direction: string; category: string; count: number }[];
  quests: { pending_approval: number; available: number; claimed: number; submitted: number; completed: number; rejected: number; cancelled: number; paused: number; total: number };
  radar?: { total: number; unprocessed: number; processed: number; archived: number; dismissed: number; desire?: number };
}

export interface ModuleItem {
  id: string; title: string; summary: string; status: string; keywords: string[]; clustered_by: string;
  created_at: string; updated_at: string; dismiss_reason?: string; radar_case_id?: string | null;
  direction?: string; category?: string; is_project?: boolean; member_count: number; text_count: number; image_count: number; link_count: number;
  source_time_range: { from?: string | null; to?: string | null };
  linked_quest_count?: number; quest_status_counts?: Record<string, number>; quest_progress?: { total: number; completed: number };
}

export interface ModuleMember {
  id: string; external_key?: string; kind: string; title: string; summary: string; detail: string;
  urls: string[]; tags: string[]; attachments: string[]; attachment_urls: string[];
  source_created_at: string; triage_status: string; handling_state: string; outcomes?: unknown[];
  image_insight?: string; video_summaries?: VideoSummary[];
  digest_title?: string; digest_lesson?: string;
}

export interface ModuleDetail {
  module: ModuleItem;
  members: ModuleMember[];
  quests: Quest[]; radar_gate?: {eligible:boolean; reason:string};
  untrusted_fields?: string[];
  notice?: string;
}
