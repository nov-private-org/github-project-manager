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

-- An unverified lead has no authenticated SKU yet. Do not fabricate one:
-- original URL, case ID and idempotency key remain unique; real SKU uniqueness remains.
ALTER TABLE radar_inbox ALTER COLUMN seller DROP NOT NULL;
ALTER TABLE radar_inbox ALTER COLUMN listing_key DROP NOT NULL;
ALTER TABLE radar_inbox ALTER COLUMN variant DROP NOT NULL;
ALTER TABLE radar_inbox DROP CONSTRAINT IF EXISTS radar_inbox_identity_check;
ALTER TABLE radar_inbox ADD CONSTRAINT radar_inbox_identity_check CHECK (
  (seller IS NULL AND listing_key IS NULL AND variant IS NULL AND (payload->'case'->>'use') IS NOT DISTINCT FROM 'explain')
  OR (seller IS NOT NULL AND listing_key IS NOT NULL AND variant IS NOT NULL AND btrim(seller)<>'' AND btrim(listing_key)<>'' AND btrim(variant)<>'')
);
