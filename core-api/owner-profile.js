'use strict';

const { createHash } = require('node:crypto');

// Only versioned, explicitly authored records enter storage. Unknowns stay null;
// provenance and confidence distinguish the owner's words from interpretation.
const VERSION = 1;
const MAX_BYTES = 64 * 1024;
const LOCK_SQL = 'SELECT pg_advisory_xact_lock(71367, 1)';
const KINDS = new Set(['explicit', 'observation', 'inference', 'unknown']);
const RULE_IDS = new Set([
  'maxStartupCny', 'monthlyNetTarget', 'requireSoloFirstOrder',
  'requireNoSpecialNetwork', 'separateLivingReserve', 'targetValidationDays',
  'maxTeamSize', 'availableHoursPerWeek', 'skills', 'preferredWorkflows',
  'excludedCategories', 'priorities', 'preferredTeamSize', 'depriorities',
  'initialMonthlyNetTarget', 'stageTargetWeeklyOrders', 'stageTargetMonthlyOrders',
]);
const NUMERIC_IDS = new Set(['maxStartupCny', 'targetValidationDays', 'maxTeamSize', 'preferredTeamSize', 'availableHoursPerWeek']);
const BOOL_IDS = new Set(['requireSoloFirstOrder', 'requireNoSpecialNetwork', 'separateLivingReserve']);
const ARRAY_IDS = new Set(['skills', 'preferredWorkflows', 'excludedCategories', 'priorities', 'depriorities']);
const RANGE_IDS = new Set(['monthlyNetTarget', 'initialMonthlyNetTarget', 'stageTargetWeeklyOrders', 'stageTargetMonthlyOrders']);
// Deliberately closed vocabulary for the least-privileged agent projection.
// Arbitrary user-entered strings remain visible only to owner/evaluator.
const PUBLIC_TOKENS = new Set([
  'frontend_engineering', 'react', 'typescript', 'javascript', 'html_css', 'vibe_coding', 'ai_agent', 'automation',
  'online_first', 'solo_first', 'visual_learning', 'hands_on', 'structured_ranking', 'observe_imitate_feedback',
  'ai_assisted_information_processing', 'self_directed', 'low_inventory', 'self_service',
  'illegal_or_deceptive', 'high_financing', 'brand_endorsement', 'complex_low_level_engineering', 'custom_hardware',
  'long_professional_training', 'heavy_personal_ip', 'heavy_social_dependency', 'high_after_sales', 'high_inventory', 'high_fixed_cost',
  'p0_physical_light_asset', 'p0_physical_digital', 'p1_vertical_ecommerce', 'p1_cross_border_niche_consumer',
  'p1_small_business_ai_automation', 'p2_low_complexity_vertical_software', 'p2_other_evidence_supported',
  'avoid_custom_hardware', 'avoid_hiring', 'avoid_fundraising',
]);

function fail(message, status = 400) {
  throw Object.assign(new Error(message), { status });
}
function exactObject(value, keys, field) {
  if (!value || typeof value !== 'object' || Array.isArray(value) ||
      ![Object.prototype, null].includes(Object.getPrototypeOf(value))) {
    fail(`${field} 必须为对象`);
  }
  if (Object.keys(value).some(k => !keys.includes(k))) fail(`${field} 含未定义字段`);
}
function string(value, max, field) {
  if (typeof value !== 'string' || !value.trim() || value.length > max || /\u0000/.test(value)) {
    fail(`${field} 必须是非空字符串（不超过 ${max} 字符）`);
  }
  return value.trim();
}
function date(value, field) {
  if (value === null || value === undefined) return null;
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) fail(`${field} 应为 YYYY-MM-DD 或 null`);
  const parsed = new Date(`${value}T00:00:00.000Z`);
  if (!Number.isFinite(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== value) fail(`${field} 日期无效`);
  return value;
}
function machineValue(id, raw) {
  if (raw === null) return null;
  const nonnegative = x => typeof x === 'number' && Number.isFinite(x) && x >= 0;
  if (NUMERIC_IDS.has(id)) {
    if (!nonnegative(raw) || (['maxTeamSize', 'preferredTeamSize', 'targetValidationDays'].includes(id) && (!Number.isInteger(raw) || raw < 1))) {
      fail(`${id} 必须是有效数值或 null`);
    }
    return raw;
  }
  if (BOOL_IDS.has(id)) {
    if (typeof raw !== 'boolean') fail(`${id} 必须是布尔值或 null`);
    return raw;
  }
  if (RANGE_IDS.has(id)) {
    if (!Array.isArray(raw) || raw.length !== 2 || !raw.every(nonnegative) || raw[0] > raw[1] ||
        (id.startsWith('stageTarget') && !raw.every(Number.isSafeInteger))) fail(`${id} 必须为升序 [min,max] 或 null`);
    return [...raw];
  }
  if (ARRAY_IDS.has(id)) {
    if (!Array.isArray(raw) || raw.length > 50 || raw.some(x => typeof x !== 'string')) fail(`${id} 必须是字符串数组或 null`);
    return raw.map(x => string(x, 100, id));
  }
  if (typeof raw === 'boolean' || (typeof raw === 'number' && Number.isFinite(raw))) return raw;
  if (typeof raw === 'string') return string(raw, 800, id);
  if (Array.isArray(raw) && raw.length <= 50 && (raw.every(x => typeof x === 'string') || raw.every(x => typeof x === 'number' && Number.isFinite(x)))) {
    return raw.map(x => typeof x === 'string' ? string(x, 100, id) : x);
  }
  fail('value 仅允许有限数值、布尔值、字符串、同类型数组或 null');
}

// Sorting object keys makes the hash independent of JSON key order (jsonb
// rewrites object keys); statement order is deliberately retained for editing.
function canonicalJSON(value) {
  if (Array.isArray(value)) return '[' + value.map(canonicalJSON).join(',') + ']';
  if (value && typeof value === 'object') return '{' + Object.keys(value).sort().map(k => JSON.stringify(k) + ':' + canonicalJSON(value[k])).join(',') + '}';
  return JSON.stringify(value);
}
function normalizeProfile(raw) {
  exactObject(raw, ['version', 'profile'], '画像请求');
  if (raw.version !== VERSION) fail('不支持的画像版本');
  exactObject(raw.profile, ['statements'], 'profile');
  if (!Array.isArray(raw.profile.statements) || raw.profile.statements.length > 100) fail('statements 必须为至多 100 条的数组');
  const ids = new Set();
  const statements = raw.profile.statements.map((row, index) => {
    const field = `statements[${index}]`;
    exactObject(row, ['id', 'category', 'statement', 'kind', 'confidence', 'source', 'asOf', 'value'], field);
    const id = string(row.id, 64, `${field}.id`);
    if (!/^[A-Za-z][A-Za-z0-9_.:-]*$/.test(id) || ids.has(id)) fail(`${field}.id 无效或重复`);
    ids.add(id);
    const category = string(row.category, 64, `${field}.category`);
    const statement = string(row.statement, 1000, `${field}.statement`);
    if (!KINDS.has(row.kind)) fail(`${field}.kind 无效`);
    const unknown = row.kind === 'unknown';
    if (unknown) {
      if (row.confidence !== null || (Object.hasOwn(row, 'value') && row.value !== null)) fail(`${field} 未知项不能有事实值或置信度`);
    } else if (typeof row.confidence !== 'number' || !Number.isFinite(row.confidence) || row.confidence < 0 || row.confidence > 1) {
      fail(`${field}.confidence 必须在 0–1 之间`);
    }
    const source = row.source === null && unknown ? null : string(row.source, 500, `${field}.source`);
    const normalized = { id, category, statement, kind: row.kind, confidence: row.confidence, source, asOf: date(row.asOf, `${field}.asOf`) };
    if (unknown) normalized.value = null;
    else if (Object.hasOwn(row, 'value')) normalized.value = machineValue(id, row.value);
    return normalized;
  });
  const version = VERSION, profile = { statements };
  const canonical = canonicalJSON({ version, profile });
  if (Buffer.byteLength(canonical, 'utf8') > MAX_BYTES) fail('画像过大', 413);
  return { version, profile, digest: createHash('sha256').update(canonical, 'utf8').digest('hex') };
}

function envelope(row) {
  if (!row) return null;
  return { revision: row.revision, version: row.version, profile: row.profile, digest: row.digest };
}

// A transaction-scoped lock is shared with callers needing an atomic profile
// snapshot for a submission. Only pass { lock: true } with a dedicated client
// already in a transaction; ordinary reads never lock or mutate state.
async function getProfile(executor, { lock = false } = {}) {
  if (lock) await executor.query(LOCK_SQL);
  const result = await executor.query('SELECT revision, version, profile, digest FROM owner_profile_revisions ORDER BY revision DESC LIMIT 1');
  return envelope(result.rows[0]);
}

// Every successful CAS appends one immutable revision. The active profile is
// simply the latest row; there is no mutable pointer to drift from history.
async function putProfile(pool, raw, { expectedRevision, actor } = {}) {
  if (!Number.isSafeInteger(expectedRevision) || expectedRevision < 0 || expectedRevision >= 2147483647) fail('expectedRevision 必须是非负整数');
  actor = string(actor, 200, 'actor');
  const normalized = normalizeProfile(raw);
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const current = await getProfile(client, { lock: true });
    if ((current?.revision || 0) !== expectedRevision) fail('画像已被更新，请重新读取后再提交', 409);
    const result = await client.query(`INSERT INTO owner_profile_revisions(revision, version, profile, digest, actor)
      VALUES($1,$2,$3::jsonb,$4,$5) RETURNING revision, version, profile, digest`,
      [expectedRevision + 1, normalized.version, JSON.stringify(normalized.profile), normalized.digest, actor]);
    await client.query('COMMIT');
    return envelope(result.rows[0]);
  } catch (err) {
    try { await client.query('ROLLBACK'); } catch {}
    throw err;
  } finally {
    client.release();
  }
}

async function history(pool) {
  const result = await pool.query('SELECT revision, version, profile, digest, actor, created_at FROM owner_profile_revisions ORDER BY revision DESC');
  return result.rows.map(row => ({ ...envelope(row), actor: row.actor, createdAt: row.created_at }));
}

// External radar receives only machine-readable, intentionally entered policy
// values; narrative, provenance, source dates and arbitrary custom claims stay
// owner-only. Unknowns remain null. Inferences are excluded entirely.
function projectProfile(record) {
  if (!record) return null;
  const { revision, version, digest } = record;
  const publicValue = row => {
    if (row.kind === 'unknown' || row.value == null) return null;
    if (!ARRAY_IDS.has(row.id)) return row.value;
    const recognized = row.value.filter(x => PUBLIC_TOKENS.has(x));
    return recognized.length || row.value.length === 0 ? recognized : null;
  };
  const statements = (record.profile?.statements || []).filter(row => RULE_IDS.has(row.id) && row.kind !== 'inference').map(row => ({
    id: row.id, kind: row.kind, confidence: row.confidence,
    value: publicValue(row),
  }));
  return { revision, version, digest, profile: { statements } };
}

module.exports = { VERSION, normalizeProfile, getProfile, putProfile, history, projectProfile };
