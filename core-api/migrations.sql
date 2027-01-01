CREATE TABLE IF NOT EXISTS api_tokens (
  id text PRIMARY KEY,
  name text NOT NULL,
  token_hash text NOT NULL UNIQUE,
  scopes text[] NOT NULL DEFAULT '{}',
  expires_at timestamptz,
  revoked_at timestamptz,
  last_used_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS inspirations (
  id text PRIMARY KEY,
  external_key text NOT NULL UNIQUE,
  title text NOT NULL DEFAULT '',
  summary text NOT NULL DEFAULT '',
  detail text NOT NULL DEFAULT '',
  urls jsonb NOT NULL DEFAULT '[]'::jsonb,
  tags text[] NOT NULL DEFAULT '{}',
  kind text NOT NULL DEFAULT 'text',
  source_created_at timestamptz NOT NULL DEFAULT now(),
  sync_created_at timestamptz NOT NULL DEFAULT now(),
  triage_status text NOT NULL DEFAULT 'unprocessed'
    CHECK (triage_status IN ('unprocessed','draft_pending','in_progress','landed','collected','dismissed')),
  outcomes jsonb NOT NULL DEFAULT '[]'::jsonb,
  attachments jsonb NOT NULL DEFAULT '[]'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS inspirations_triage_created_idx ON inspirations (triage_status, source_created_at DESC, id DESC);

CREATE TABLE IF NOT EXISTS inspiration_sync_state (
  name text PRIMARY KEY,
  last_created bigint NOT NULL DEFAULT 0,
  last_external_key text NOT NULL DEFAULT '',
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS quest_arcs (
  id text PRIMARY KEY,
  title text NOT NULL,
  goal text NOT NULL DEFAULT '',
  status text NOT NULL DEFAULT 'active',
  sort_order integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS quest_arcs_title_idx ON quest_arcs (title, sort_order, created_at);

CREATE TABLE IF NOT EXISTS quests (
  id text PRIMARY KEY,
  title text NOT NULL,
  instruction text NOT NULL,
  acceptance text NOT NULL,
  quest_type text NOT NULL CHECK (quest_type IN ('main','side')),
  arc_id text REFERENCES quest_arcs(id) ON DELETE SET NULL,
  project text NOT NULL,
  deliverable_type text NOT NULL,
  deliverable_desc text NOT NULL,
  priority integer NOT NULL DEFAULT 3,
  status text NOT NULL DEFAULT 'pending_approval'
    CHECK (status IN ('pending_approval','available','claimed','submitted','completed','rejected','paused','cancelled')),
  require_human_review boolean NOT NULL DEFAULT false,
  claimed_by text,
  claim_token_hash text,
  lease_expires_at timestamptz,
  result_summary text,
  result_urls jsonb NOT NULL DEFAULT '[]'::jsonb,
  pr_urls jsonb NOT NULL DEFAULT '[]'::jsonb,
  risk_flags text[] NOT NULL DEFAULT '{}',
  idempotency_key text UNIQUE,
  parent_quest_id text REFERENCES quests(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS quests_status_type_idx ON quests (status, quest_type, priority, created_at);
CREATE INDEX IF NOT EXISTS quests_arc_idx ON quests (arc_id);
CREATE INDEX IF NOT EXISTS quests_lease_idx ON quests (status, lease_expires_at) WHERE status = 'claimed';
CREATE INDEX IF NOT EXISTS quests_claim_token_idx ON quests (claim_token_hash) WHERE claim_token_hash IS NOT NULL;

CREATE TABLE IF NOT EXISTS quest_deps (
  quest_id text NOT NULL REFERENCES quests(id) ON DELETE CASCADE,
  prereq_id text NOT NULL REFERENCES quests(id) ON DELETE CASCADE,
  PRIMARY KEY (quest_id, prereq_id),
  CHECK (quest_id <> prereq_id)
);
CREATE INDEX IF NOT EXISTS quest_deps_prereq_idx ON quest_deps (prereq_id);

CREATE TABLE IF NOT EXISTS quest_inspirations (
  quest_id text NOT NULL REFERENCES quests(id) ON DELETE CASCADE,
  inspiration_id text NOT NULL REFERENCES inspirations(id) ON DELETE CASCADE,
  PRIMARY KEY (quest_id, inspiration_id)
);
CREATE INDEX IF NOT EXISTS quest_inspirations_insp_idx ON quest_inspirations (inspiration_id);

-- Reviewed observations are independent of the inbox and its approval state.
CREATE TABLE IF NOT EXISTS desire_evidence (
  id text PRIMARY KEY,
  report_day date NOT NULL,
  position integer NOT NULL,
  record jsonb NOT NULL CHECK (record->>'id' = id)
);

CREATE TABLE IF NOT EXISTS quest_desire_links (
  quest_id text NOT NULL REFERENCES quests(id) ON DELETE CASCADE,
  evidence_id text NOT NULL REFERENCES desire_evidence(id),
  origin boolean NOT NULL DEFAULT false,
  PRIMARY KEY (quest_id, evidence_id)
);
CREATE UNIQUE INDEX IF NOT EXISTS quest_desire_origin_idx ON quest_desire_links(evidence_id) WHERE origin;
CREATE INDEX IF NOT EXISTS quest_desire_evidence_idx ON quest_desire_links(evidence_id);

CREATE TABLE IF NOT EXISTS quest_events (
  id text PRIMARY KEY,
  quest_id text REFERENCES quests(id) ON DELETE CASCADE,
  actor text NOT NULL DEFAULT 'system',
  event_type text NOT NULL,
  payload jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS quest_events_quest_idx ON quest_events (quest_id, created_at DESC);

CREATE TABLE IF NOT EXISTS idea_modules (
  id text PRIMARY KEY,
  title text NOT NULL DEFAULT '',
  summary text NOT NULL DEFAULT '',
  status text NOT NULL DEFAULT 'unprocessed' CHECK (status IN ('unprocessed','processed','archived')),
  keywords text[] NOT NULL DEFAULT '{}',
  clustered_by text NOT NULL DEFAULT 'auto',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idea_modules_status_updated_idx ON idea_modules (status, updated_at DESC, id DESC);

ALTER TABLE idea_modules DROP CONSTRAINT IF EXISTS idea_modules_status_check;
ALTER TABLE idea_modules ADD CONSTRAINT idea_modules_status_check CHECK (status IN ('unprocessed','processed','archived','dismissed'));
ALTER TABLE idea_modules ADD COLUMN IF NOT EXISTS dismiss_reason text NOT NULL DEFAULT '';
ALTER TABLE idea_modules ADD COLUMN IF NOT EXISTS direction text NOT NULL DEFAULT '待定';
ALTER TABLE idea_modules ADD COLUMN IF NOT EXISTS category text NOT NULL DEFAULT '未分类';
CREATE INDEX IF NOT EXISTS idea_modules_dir_cat_idx ON idea_modules (direction, category);

ALTER TABLE inspirations ADD COLUMN IF NOT EXISTS needs_retry boolean NOT NULL DEFAULT false;
ALTER TABLE inspirations ADD COLUMN IF NOT EXISTS retry_source text NOT NULL DEFAULT '';

ALTER TABLE inspirations ADD COLUMN IF NOT EXISTS module_id text REFERENCES idea_modules(id) ON DELETE SET NULL;
ALTER TABLE inspirations ADD COLUMN IF NOT EXISTS context jsonb NOT NULL DEFAULT '{}'::jsonb;
ALTER TABLE idea_modules ADD COLUMN IF NOT EXISTS is_project boolean NOT NULL DEFAULT true;
CREATE INDEX IF NOT EXISTS inspirations_module_idx ON inspirations (module_id);

ALTER TABLE quests ADD COLUMN IF NOT EXISTS module_id text REFERENCES idea_modules(id) ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS quests_module_idx ON quests (module_id);

-- Public research evidence collected by an Agent, separate from source inbox and task approval.
CREATE TABLE IF NOT EXISTS research_cases (
  id text PRIMARY KEY,
  origin_url text NOT NULL UNIQUE,
  payload jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS research_cases_created_idx ON research_cases (created_at DESC, id DESC);

CREATE TABLE IF NOT EXISTS research_case_observations (
  seq BIGSERIAL PRIMARY KEY,
  case_id text NOT NULL REFERENCES research_cases(id) ON DELETE CASCADE,
  evidence_hash text NOT NULL,
  payload jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(case_id,evidence_hash)
);
CREATE INDEX IF NOT EXISTS research_case_observations_case_idx ON research_case_observations (case_id,seq DESC);

-- Startup radar: immutable submission/evidence snapshot and one dedicated module.
ALTER TABLE research_cases ADD COLUMN IF NOT EXISTS radar_private boolean NOT NULL DEFAULT false;
ALTER TABLE idea_modules ADD COLUMN IF NOT EXISTS radar_case_id text;
CREATE UNIQUE INDEX IF NOT EXISTS idea_modules_radar_case_idx ON idea_modules(radar_case_id) WHERE radar_case_id IS NOT NULL;
CREATE TABLE IF NOT EXISTS radar_inbox (
  case_id text PRIMARY KEY REFERENCES research_cases(id) ON DELETE RESTRICT,
  idempotency_key text NOT NULL UNIQUE,
  submitted_by text NOT NULL,
  module_id text NOT NULL UNIQUE REFERENCES idea_modules(id) ON DELETE RESTRICT,
  inspiration_id text NOT NULL UNIQUE REFERENCES inspirations(id) ON DELETE RESTRICT,
  origin_url text NOT NULL UNIQUE,
  seller text NOT NULL,
  listing_key text NOT NULL,
  variant text NOT NULL,
  payload jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(seller,listing_key,variant)
);

-- 任务优先级调研（收入天花板 / 做起来耗时 / 当前平台竞争适合度）
ALTER TABLE quests ADD COLUMN IF NOT EXISTS priority_eval jsonb NOT NULL DEFAULT '{}'::jsonb;

ALTER TABLE quests ADD COLUMN IF NOT EXISTS codex_prefix text NOT NULL DEFAULT 'T0';
ALTER TABLE quests ADD COLUMN IF NOT EXISTS codex_thread text;

-- Only explicit saves. Reading a feed never writes a draft or calls a model.
CREATE TABLE IF NOT EXISTS tech_cues (
  id text PRIMARY KEY,
  story jsonb NOT NULL,
  state text NOT NULL CHECK (state IN ('draft','ready','recorded')),
  revision integer NOT NULL DEFAULT 1,
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS tech_cue_title ON tech_cues ((story->>'title'));

-- One owner's paired desktop. One bounded command per quest, scoped to one turn.
CREATE TABLE IF NOT EXISTS blue_run_board (
  id smallint PRIMARY KEY CHECK (id=1),
  snapshot jsonb NOT NULL DEFAULT '{}'::jsonb,
  heartbeat timestamptz,
  limits jsonb NOT NULL DEFAULT '{"minutes":15,"actions":80,"reserve":50}'::jsonb,
  commands jsonb NOT NULL DEFAULT '{}'::jsonb
);
INSERT INTO blue_run_board(id) VALUES (1) ON CONFLICT DO NOTHING;
ALTER TABLE blue_run_board ADD COLUMN IF NOT EXISTS deliveries jsonb NOT NULL DEFAULT '{}'::jsonb;

-- Owner-only quick drafts. A day may contain several independent topics.
-- A model only updates variants. Human revisions are isolated by platform and version.
CREATE TABLE IF NOT EXISTS gpm_quick_drafts (
  id uuid PRIMARY KEY,
  import_key text UNIQUE,
  source text NOT NULL,
  module_id text REFERENCES idea_modules(id) ON DELETE SET NULL,
  day date NOT NULL,
  variants jsonb NOT NULL DEFAULT '{}',
  edits jsonb NOT NULL DEFAULT '{}',
  last_slot text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS gpm_quick_recent ON gpm_quick_drafts(updated_at DESC, id);
CREATE TABLE IF NOT EXISTS gpm_quick_assets (
  id uuid PRIMARY KEY,
  digest text NOT NULL UNIQUE,
  name text NOT NULL,
  mime text NOT NULL,
  data bytea NOT NULL CHECK (octet_length(data) BETWEEN 1 AND 33554432),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS gpm_quick_files (
  draft_id uuid NOT NULL REFERENCES gpm_quick_drafts(id) ON DELETE CASCADE,
  asset_id uuid NOT NULL REFERENCES gpm_quick_assets(id) ON DELETE CASCADE,
  added_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(draft_id, asset_id)
);
-- A manual entry is independent of the publishing worker and snapshots the actual copy.
CREATE TABLE IF NOT EXISTS gpm_quick_posts (
  id uuid PRIMARY KEY,
  draft_id uuid NOT NULL REFERENCES gpm_quick_drafts(id) ON DELETE CASCADE,
  platform text NOT NULL,
  version smallint NOT NULL,
  snapshot jsonb NOT NULL,
  url text NOT NULL DEFAULT '',
  recorded_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS gpm_quick_post_history ON gpm_quick_posts(draft_id,recorded_at DESC);

-- Owner-only profile snapshots. No initial personal data is embedded in the
-- migration. The current snapshot is the most recent immutable revision.
CREATE TABLE IF NOT EXISTS owner_profile_revisions (
  revision integer PRIMARY KEY CHECK (revision > 0),
  version integer NOT NULL CHECK (version > 0),
  profile jsonb NOT NULL CHECK (jsonb_typeof(profile) = 'object' AND jsonb_typeof(profile->'statements') = 'array' AND profile ? 'statements'),
  digest text NOT NULL CHECK (digest ~ '^[a-f0-9]{64}$'),
  actor text NOT NULL CHECK (length(actor) BETWEEN 1 AND 200),
  created_at timestamptz NOT NULL DEFAULT now()
);

-- Owner-confirmed individual settlements. Revisions preserve corrections.
-- The Agent scopes cannot insert, alter or read these private receipts.
CREATE TABLE IF NOT EXISTS owner_trade_revisions (
  order_key text NOT NULL CHECK (length(order_key) BETWEEN 1 AND 120),
  revision integer NOT NULL CHECK (revision > 0),
  payload jsonb NOT NULL CHECK (jsonb_typeof(payload)='object'),
  actor text NOT NULL CHECK (length(actor) BETWEEN 1 AND 200),
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(order_key,revision)
);

-- Private hash-only historical radar index. Imports append immutable entries;
-- the source observations and owner profile are never embedded in this DDL.
CREATE TABLE IF NOT EXISTS owner_history_index_batches (
  batch_id text PRIMARY KEY CHECK(batch_id ~ '^[0-9a-f]{64}$'),
  schema_version integer NOT NULL CHECK(schema_version=1),
  coverage jsonb NOT NULL CHECK(jsonb_typeof(coverage)='object'),
  imported_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS owner_history_index_entries (
  entry_key text PRIMARY KEY CHECK(entry_key ~ '^[0-9a-f]{64}$'),
  batch_id text NOT NULL REFERENCES owner_history_index_batches(batch_id),
  status text NOT NULL CHECK(status IN ('rejected','held','observed','unknown','unexecuted')),
  reason text NOT NULL,
  aliases text[] NOT NULL,
  terms text[] NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS owner_history_aliases_gin ON owner_history_index_entries USING gin(aliases);
CREATE INDEX IF NOT EXISTS owner_history_terms_gin ON owner_history_index_entries USING gin(terms);
CREATE TABLE IF NOT EXISTS owner_history_change_approvals (
  approval_key text PRIMARY KEY CHECK(approval_key ~ '^[0-9a-f]{64}$'),
  batch_id text NOT NULL REFERENCES owner_history_index_batches(batch_id),
  candidate_digest text NOT NULL CHECK(candidate_digest ~ '^[0-9a-f]{64}$'),
  material_digest text NOT NULL CHECK(material_digest ~ '^[0-9a-f]{64}$'),
  entry_keys text[] NOT NULL,
  actor text NOT NULL CHECK(actor='owner'),
  approved_at timestamptz NOT NULL DEFAULT now()
);

-- Technology intelligence is neither the Feishu inbox nor the startup radar.
-- One immutable project identity reuses one existing idea module; each
-- meaningful evidence/profile observation reuses one inspiration. Raw facts,
-- scores, share drafts and verification records remain append-only snapshots.
CREATE TABLE IF NOT EXISTS tech_intel_projects (
  id text PRIMARY KEY,
  project_key text NOT NULL UNIQUE CHECK(length(project_key) BETWEEN 1 AND 1500),
  module_id text NOT NULL UNIQUE REFERENCES idea_modules(id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS tech_intel_observations (
  id text PRIMARY KEY,
  seq BIGSERIAL NOT NULL UNIQUE,
  project_id text NOT NULL REFERENCES tech_intel_projects(id) ON DELETE RESTRICT,
  inspiration_id text NOT NULL UNIQUE REFERENCES inspirations(id) ON DELETE RESTRICT,
  version text,
  evidence_hash text NOT NULL CHECK(evidence_hash ~ '^[a-f0-9]{64}$'),
  profile_revision integer NOT NULL REFERENCES owner_profile_revisions(revision) ON DELETE RESTRICT,
  profile_digest text NOT NULL CHECK(profile_digest ~ '^[a-f0-9]{64}$'),
  record jsonb NOT NULL CHECK(jsonb_typeof(record)='object'),
  submitted_by text NOT NULL CHECK(length(submitted_by) BETWEEN 1 AND 200),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(project_id,evidence_hash,profile_revision),
  UNIQUE(project_id,id)
);
CREATE INDEX IF NOT EXISTS tech_intel_observations_latest_idx ON tech_intel_observations(project_id,seq DESC);
CREATE INDEX IF NOT EXISTS tech_intel_observations_version_idx ON tech_intel_observations(project_id,version,seq DESC);
CREATE TABLE IF NOT EXISTS tech_intel_requests (
  request_key text PRIMARY KEY CHECK(length(request_key) BETWEEN 1 AND 200),
  request_hash text NOT NULL CHECK(request_hash ~ '^[a-f0-9]{64}$'),
  project_id text NOT NULL,
  observation_id text NOT NULL,
  submitted_by text NOT NULL CHECK(length(submitted_by) BETWEEN 1 AND 200),
  created_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY(project_id,observation_id) REFERENCES tech_intel_observations(project_id,id) ON DELETE RESTRICT
);
CREATE TABLE IF NOT EXISTS tech_intel_observation_sources (
  observation_id text NOT NULL REFERENCES tech_intel_observations(id) ON DELETE RESTRICT,
  source_key text NOT NULL,
  source_url text NOT NULL,
  source_kind text NOT NULL CHECK(source_kind IN ('official','third_party','self_report','inference')),
  observed_at date NOT NULL,
  source_record jsonb NOT NULL CHECK(jsonb_typeof(source_record)='object'),
  PRIMARY KEY(observation_id,source_key)
);
CREATE INDEX IF NOT EXISTS tech_intel_sources_url_idx ON tech_intel_observation_sources(source_url,observed_at DESC);
-- Project release + intent, not report title or a calendar date, identifies
-- an approval draft. Re-observation never overwrites or reopens its quest.
CREATE TABLE IF NOT EXISTS tech_intel_quest_links (
  project_id text NOT NULL,
  version text NOT NULL CHECK(length(version) BETWEEN 1 AND 240),
  intent text NOT NULL CHECK(intent IN ('share','verify')),
  quest_id text NOT NULL UNIQUE REFERENCES quests(id) ON DELETE RESTRICT,
  observation_id text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(project_id,version,intent),
  FOREIGN KEY(project_id,observation_id) REFERENCES tech_intel_observations(project_id,id) ON DELETE RESTRICT
);
-- Do not let a generic update/delete accidentally rewrite evidence. The normal
-- quest approval lifecycle still updates existing quests and quest events.
CREATE OR REPLACE FUNCTION tech_intel_immutable() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'technology intelligence history is append-only' USING ERRCODE='55000';
END;
$$;
DROP TRIGGER IF EXISTS tech_intel_projects_immutable ON tech_intel_projects;
CREATE TRIGGER tech_intel_projects_immutable BEFORE UPDATE OR DELETE ON tech_intel_projects FOR EACH ROW EXECUTE FUNCTION tech_intel_immutable();
DROP TRIGGER IF EXISTS tech_intel_observations_immutable ON tech_intel_observations;
CREATE TRIGGER tech_intel_observations_immutable BEFORE UPDATE OR DELETE ON tech_intel_observations FOR EACH ROW EXECUTE FUNCTION tech_intel_immutable();
DROP TRIGGER IF EXISTS tech_intel_requests_immutable ON tech_intel_requests;
CREATE TRIGGER tech_intel_requests_immutable BEFORE UPDATE OR DELETE ON tech_intel_requests FOR EACH ROW EXECUTE FUNCTION tech_intel_immutable();
DROP TRIGGER IF EXISTS tech_intel_observation_sources_immutable ON tech_intel_observation_sources;
CREATE TRIGGER tech_intel_observation_sources_immutable BEFORE UPDATE OR DELETE ON tech_intel_observation_sources FOR EACH ROW EXECUTE FUNCTION tech_intel_immutable();
DROP TRIGGER IF EXISTS tech_intel_quest_links_immutable ON tech_intel_quest_links;
CREATE TRIGGER tech_intel_quest_links_immutable BEFORE UPDATE OR DELETE ON tech_intel_quest_links FOR EACH ROW EXECUTE FUNCTION tech_intel_immutable();

-- Technology rotor receipts: coordinator-reported dispatch/result events,
-- explicitly not live process telemetry. No claim of activity on plan creation.
CREATE TABLE IF NOT EXISTS tech_intel_runs (
  id text PRIMARY KEY,
  idempotency_key text NOT NULL UNIQUE,
  profile_revision integer NOT NULL CHECK(profile_revision >= 1),
  profile_digest text NOT NULL,
  created_by text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS tech_intel_run_seats (
  run_id text NOT NULL REFERENCES tech_intel_runs(id) ON DELETE RESTRICT,
  seat_id text NOT NULL CHECK(seat_id IN ('01','02','03','04','05','06')),
  role text NOT NULL,
  state text NOT NULL CHECK(state IN ('planned','dispatched','reported','failed')),
  task_ref text,
  dispatched_at timestamptz,
  reported_at timestamptz,
  receipt jsonb NOT NULL DEFAULT '{}'::jsonb,
  PRIMARY KEY(run_id,seat_id),
  CHECK ((state='planned' AND task_ref IS NULL AND dispatched_at IS NULL AND reported_at IS NULL) OR
         (state='dispatched' AND task_ref IS NOT NULL AND dispatched_at IS NOT NULL AND reported_at IS NULL) OR
         (state IN ('reported','failed') AND task_ref IS NOT NULL AND dispatched_at IS NOT NULL AND reported_at IS NOT NULL))
);
CREATE UNIQUE INDEX IF NOT EXISTS tech_intel_distinct_task_ref ON tech_intel_run_seats(run_id,task_ref) WHERE task_ref IS NOT NULL;

-- Owner-reviewed quadrant settings are separated from ranking, status and original evidence.
CREATE TABLE IF NOT EXISTS market_quadrant_thresholds (
  name text PRIMARY KEY CHECK(name='default'),
  saturation double precision NOT NULL CHECK(saturation>=1 AND saturation<=99),
  annual double precision NOT NULL CHECK(annual>=1 AND annual<=1000000000000),
  revision integer NOT NULL DEFAULT 1 CHECK(revision>=1),
  actor text NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS market_quadrant_assessments (
  kind text NOT NULL CHECK(kind IN ('module','quest')),
  id text NOT NULL,
  module_id text REFERENCES idea_modules(id) ON DELETE CASCADE,
  quest_id text REFERENCES quests(id) ON DELETE CASCADE,
  status text NOT NULL CHECK(status IN ('assessed','pending','not_applicable')),
  saturation double precision CHECK(saturation>=0 AND saturation<=100),
  annual double precision CHECK(annual>=0 AND annual<=1000000000000),
  basis text NOT NULL,
  sources jsonb NOT NULL DEFAULT '[]'::jsonb,
  confidence text NOT NULL CHECK(confidence IN ('low','medium','high')),
  revision integer NOT NULL DEFAULT 1 CHECK(revision>=1),
  actor text NOT NULL,
  reviewed_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(kind,id),
  CHECK((kind='module' AND module_id IS NOT NULL AND module_id=id AND quest_id IS NULL) OR
        (kind='quest' AND quest_id IS NOT NULL AND quest_id=id AND module_id IS NULL)),
  CHECK((status='assessed' AND saturation IS NOT NULL AND annual IS NOT NULL AND jsonb_array_length(sources)>0) OR
        (status='pending' AND (saturation IS NULL OR annual IS NULL)) OR
        (status='not_applicable' AND saturation IS NULL AND annual IS NULL))
);

-- AI estimates never share the owner-reviewed table or its write permissions.
-- The source row itself is the durable queue: unassessed or changed market
-- inputs are selected by anti-join, so every committed insertion is enqueued.
CREATE TABLE IF NOT EXISTS market_quadrant_ai_estimates (
 kind text NOT NULL CHECK(kind IN ('module','quest')),
 id text NOT NULL,
 module_id text REFERENCES idea_modules(id) ON DELETE CASCADE,
 quest_id text REFERENCES quests(id) ON DELETE CASCADE,
 input_version text NOT NULL,
 revision integer NOT NULL DEFAULT 1 CHECK(revision>=1),
 payload jsonb NOT NULL,
 payload_digest text NOT NULL,
 actor text NOT NULL,
 estimated_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(kind,id),
 CHECK((kind='module' AND module_id IS NOT NULL AND module_id=id AND quest_id IS NULL) OR
       (kind='quest' AND quest_id IS NOT NULL AND quest_id=id AND module_id IS NULL)),
 CHECK(payload->>'status' IN ('estimated','not_applicable'))
);

CREATE TABLE IF NOT EXISTS inbox_processing (
  singleton boolean PRIMARY KEY DEFAULT true CHECK (singleton),
  enabled boolean NOT NULL,
  changed_at timestamptz NOT NULL DEFAULT now()
);
INSERT INTO inbox_processing(enabled) VALUES (true) ON CONFLICT DO NOTHING;

CREATE TABLE IF NOT EXISTS inbox_conversions (
  inspiration_id text NOT NULL REFERENCES inspirations(id) ON DELETE CASCADE,
  request_id uuid NOT NULL,
  stage text NOT NULL,
  provider text NOT NULL,
  model text NOT NULL,
  channel text NOT NULL,
  outcome text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (inspiration_id, request_id)
);
CREATE INDEX IF NOT EXISTS inbox_conversions_time ON inbox_conversions(inspiration_id, created_at DESC);

ALTER TABLE inbox_processing ADD COLUMN IF NOT EXISTS mode text CHECK(mode IN ('cloud','mac','dot','off'));
ALTER TABLE inbox_processing ADD COLUMN IF NOT EXISTS revision integer NOT NULL DEFAULT 0;
ALTER TABLE inbox_processing ADD COLUMN IF NOT EXISTS receipt jsonb;
ALTER TABLE inbox_processing ADD COLUMN IF NOT EXISTS workers jsonb NOT NULL DEFAULT '{}';
ALTER TABLE inbox_conversions ADD COLUMN IF NOT EXISTS audit jsonb;

CREATE TABLE IF NOT EXISTS model_history_snapshots (
  device text PRIMARY KEY CHECK (device IN ('mac','cloud')),
  records jsonb NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- Private editorial snapshots. Deliberately independent of the publishing queue.
CREATE TABLE IF NOT EXISTS draft_editions (
  day text PRIMARY KEY,
  payload jsonb NOT NULL,
  revision integer NOT NULL DEFAULT 1
);
CREATE TABLE IF NOT EXISTS draft_edition_assets (
  day text NOT NULL REFERENCES draft_editions(day),
  name text NOT NULL,
  content bytea NOT NULL,
  PRIMARY KEY(day,name)
);

CREATE TABLE IF NOT EXISTS draft_comments (
  id text PRIMARY KEY,
  platform text NOT NULL,
  author text NOT NULL,
  link text NOT NULL,
  content text NOT NULL,
  category text NOT NULL,
  reply text NOT NULL,
  done boolean NOT NULL DEFAULT false,
  revision integer NOT NULL DEFAULT 1,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS draft_comments_queue ON draft_comments(done,created_at DESC);
