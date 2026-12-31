import type { Board, Listing } from './hubModel';

export const manualLeadKey = 'gpm.jobs.imported-leads.v1';
const maxRows = 300;
const maxChars = 256 * 1024;
const keys = ['title','company','city','url','pay','experience','work','skills','roles','sourceName','publishedAt','updatedAt','deadline'] as const;
type Field = typeof keys[number];
type ManualInput = Partial<Record<Exclude<Field,'skills'|'roles'>, string>> & {
  title: string; company: string; url: string; skills?: string[]; roles?: string[];
};
export type ManualLead = { row: ManualInput; importedAt: number };

function text(value: unknown, name: string, n: number, required = false) {
  if (value === null || value === undefined) value = '';
  if (typeof value !== 'string' || value.length > n || /[\u0000-\u001f\u007f]/.test(value)) throw Error(name + ' 不是有效的短文本');
  const v = value.trim();
  if (required && !v) throw Error(name + ' 不能为空');
  return v;
}

// Scope is deliberately lexical: we never resolve the host, request the URL, or
// assert that an apparently public DNS name is actually public or safe.
const privateHost = /(?:^|\.)(?:local|localhost|localdomain|home|internal|lan|corp|intranet|test|invalid|onion|example)$|(?:^|\.)home\.arpa$/i;
const dnsLabel = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/i;
function sensitiveKey(value: string) {
  // Match common signing, authentication, credential and contact fields without
  // rejecting ordinary IDs, requisition codes or document fragment anchors.
  const key = value.normalize('NFKC').toLowerCase().replace(/[\s_.-]/g, '');
  return /^(?:auth(?:orization)?|bearer|jwt|session|sid|password|passwd|pwd|credential|apikey|accesskey|secret|cookie|email(?:address)?|phone(?:number)?|mobile(?:number)?|signature|sig|token)$/.test(key) ||
    /(?:token|signature|credential|secret|password|sessionid|apikey|accesskey|privatekey|emailaddress|phonenumber)$/.test(key);
}
function checkUrlParameters(raw: string) {
  let candidate = raw;
  // Query keys, fragment parameters and SPA hash routes share one check. Decode
  // defensively at successive layers so escaped separators and encoded key names
  // cannot conceal common secrets. Bound the work by the URL size/depth limit.
  for (let depth = 0; depth < 8; depth++) {
    if (/[\u0000-\u001f\u007f]/.test(candidate))
      throw Error('来源链接不能包含凭证或个人联系方式');
    for (const part of candidate.normalize('NFKC').split(/[?&#;]/)) {
      const equal = part.indexOf('=');
      const key = equal < 0 ? part : part.slice(0, equal);
      if (key.split(/[\/\[\]]/).some(sensitiveKey))
        throw Error('来源链接不能包含凭证或个人联系方式');
    }
    const plus = candidate.replace(/\+/g, ' ');
    let decoded: string;
    try { decoded = decodeURIComponent(plus); }
    catch {
      // Mixed malformed escapes must not hide an otherwise valid ASCII key.
      decoded = plus.replace(/%([\da-f]{2})/gi, (_, hex: string) => String.fromCharCode(parseInt(hex, 16)));
    }
    if (decoded === candidate) return;
    candidate = decoded;
  }
  throw Error('来源链接编码层数过多，无法安全导入');
}
function publicUrl(value: unknown) {
  const raw = text(value, 'url', 1024, true);
  let u: URL;
  try { u = new URL(raw); } catch { throw Error('需要有效的 HTTPS 来源链接'); }
  const authority = raw.match(/^https:\/\/([^/?#]+)/i)?.[1];
  // URL normalizes DNS case, percent-encoded host characters and IPv4 aliases.
  // Strip the DNS root dot for checking; reject malformed repeated root dots.
  const host = u.hostname.toLowerCase().replace(/\.+$/, '');
  if (u.protocol !== 'https:' || !authority || /[\s\\:@]/.test(authority) ||
      u.username || u.password || u.port || !host.includes('.') || host.length > 253 ||
      u.hostname.endsWith('..') || !host.split('.').every(label => dnsLabel.test(label)) ||
      /^(?:\d+\.)+\d+$/.test(host) || privateHost.test(host))
    throw Error('来源必须是公开 HTTPS 域名，不能带凭证、端口或内部地址');
  checkUrlParameters(u.search.slice(1));
  checkUrlParameters(u.hash.slice(1));
  return raw; // Keep unmodified lawful source/application links and attribution.
}

function date(value: unknown, name: string, now: number, future = false) {
  const v = text(value, name, 10);
  if (!v) return '';
  if (!/^\d{4}-\d{2}-\d{2}$/.test(v) || !Number.isFinite(Date.parse(v)) ||
      new Date(v).toISOString().slice(0, 10) !== v ||
      (!future && v > new Date(now + 8 * 3600000).toISOString().slice(0,10)))
    throw Error(name + ' 必须是有效日期' + (future ? '' : '，且不能晚于今天'));
  return v;
}
function terms(value: unknown, name: string) {
  if (value == null) return [];
  if (!Array.isArray(value) || value.length > 30) throw Error(name + ' 必须为不超过 30 个短文本的数组');
  return [...new Set(value.map((x) => text(x, name, 50, true)))];
}

function normalize(raw: unknown, now: number): ManualInput {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw Error('每条岗位必须是 JSON 对象');
  const row = raw as Record<string, unknown>;
  if (Object.keys(row).some(k => !keys.includes(k as Field))) throw Error('包含不支持字段；请仅保留公开岗位事实，不含简历、联系人、Cookie 或令牌');
  const publishedAt = date(row.publishedAt,'publishedAt',now);
  const updatedAt = date(row.updatedAt,'updatedAt',now);
  const deadline = date(row.deadline,'deadline',now,true);
  if (publishedAt && updatedAt && updatedAt < publishedAt) throw Error('更新日不能早于首发日');
  if (deadline && (publishedAt && deadline < publishedAt || updatedAt && deadline < updatedAt)) throw Error('截止日不能早于首发或更新日');
  return {
    title: text(row.title,'title',160,true), company: text(row.company,'company',120,true),
    city: text(row.city,'city',120), url: publicUrl(row.url),
    pay: text(row.pay,'pay',120), experience: text(row.experience,'experience',120),
    work: text(row.work,'work',80), skills: terms(row.skills,'skills'), roles: terms(row.roles,'roles'),
    sourceName: text(row.sourceName,'sourceName',80), publishedAt, updatedAt, deadline,
  };
}

export function parseManualLeads(raw: string, now = Date.now()): ManualLead[] {
  if (raw.length > maxChars) throw Error('JSON 不能超过 256 KB');
  let value: unknown;
  try { value = JSON.parse(raw.replace(/^\uFEFF/, '')); } catch { throw Error('JSON 格式无效'); }
  const rows = Array.isArray(value) ? value :
    value && typeof value === 'object' && Object.keys(value).length === 1 ? (value as Record<string, unknown>).jobs : undefined;
  if (!Array.isArray(rows) || !rows.length || rows.length > maxRows) throw Error('请导入 1–300 条岗位数组，或 { jobs: [...] }');
  return rows.map((row,i) => {
    try { return { row: normalize(row, now), importedAt: now }; }
    catch (error) { throw Error('第 ' + (i+1) + ' 条：' + (error instanceof Error ? error.message : '字段无效')); }
  });
}

// Conservative identity: exact source URL except known ad parameters, employer,
// title and city. Same titles with distinct requisition numbers are not merged.
type Identity = Pick<ManualInput,'company'|'title'|'city'|'url'>;
export function identity(row: Identity) {
  const url = new URL(row.url);
  for (const name of [...url.searchParams.keys()]) if (/^(?:utm_.+|gclid|fbclid)$/i.test(name)) url.searchParams.delete(name);
  const key = (s?: string) => (s || '').normalize('NFKC').trim().replace(/\s+/g,' ').toLowerCase();
  return JSON.stringify([url.href, key(row.company), key(row.title), row.city === '地点未知' ? '' : key(row.city)]);
}

function stableId(row: ManualInput) {
  let hash = 0xcbf29ce484222325n;
  for (const c of identity(row)) hash = BigInt.asUintN(64, (hash ^ BigInt(c.codePointAt(0)!)) * 0x100000001b3n);
  return 'manual-' + hash.toString(16).padStart(16, '0');
}
export function manualListing(lead: ManualLead): Listing {
  const j = lead.row;
  return {
    id: stableId(j), title: j.title, company: j.company, city: j.city || '地点未知', url: j.url,
    source: 'manual-import', sourceName: 'JSON 导入' + (j.sourceName ? ' · ' + j.sourceName : '') + '（未核验）',
    skills: j.skills || [], roles: j.roles || [], topics: [], team: '',
    experience: j.experience || '', pay: j.pay || '', work: j.work || '',
    start: j.updatedAt || j.publishedAt || '', dateType: j.publishedAt && !j.updatedAt ? 'published' : undefined,
    firstPosted: j.publishedAt || '', end: j.deadline || '', checkedAt: 0,
    stale: true, direct: false, check: 'unknown', review: '手工导入 · 待核验',
    importedAt: lead.importedAt,
  };
}
export function mergeManual(existing: ManualLead[], incoming: ManualLead[]) {
  const seen = new Set(existing.map(x => identity(x.row)));
  const items = [...existing];
  for (const lead of incoming) {
    const key = identity(lead.row);
    if (seen.has(key)) continue;
    seen.add(key); items.push(lead);
  }
  if (items.length > maxRows) throw Error('本机导入线索最多 300 条，请先清理已有导入线索');
  return { items, added: items.length - existing.length, duplicates: incoming.length - (items.length - existing.length) };
}
export function readManualLeads() {
  try {
    const raw = localStorage.getItem(manualLeadKey);
    if (!raw) return { items: [] as ManualLead[], blocked: false };
    if (raw.length > maxChars + 64 * maxRows) throw Error();
    const stored = JSON.parse(raw);
    if (stored?.version !== 1 || !Array.isArray(stored.items) || stored.items.length > maxRows) throw Error();
    const items: ManualLead[] = stored.items.map((lead: ManualLead) => {
      if (!Number.isFinite(lead?.importedAt) || lead.importedAt < 1 || lead.importedAt > Date.now()) throw Error();
      return { row: normalize(lead.row, Date.now()), importedAt: lead.importedAt };
    });
    return { items: mergeManual([],items).items, blocked: false };
  } catch { return { items: [] as ManualLead[], blocked: true }; }
}
export function saveManualLeads(items: ManualLead[]) {
  const raw = JSON.stringify({version:1,items});
  if (raw.length > maxChars + 64 * maxRows) throw Error('本机导入线索超过存储上限');
  localStorage.setItem(manualLeadKey,raw);
}

// Imported items never enter the shared server snapshot, provider counts or priority.
export function withManualLeads(board: Board|undefined, leads: ManualLead[]): Board|undefined {
  if (!leads.length) return board;
  const existing = board?.jobs || [];
  const ids = new Set(existing.flatMap(j => { try { return [identity(j)]; } catch { return []; } }));
  const manual = leads.map(manualListing).filter(j => !ids.has(identity(j)));
  return {
    ...(board || { at:0, due:false, retryAt:0, failed:[], companies:[] }),
    jobs: [...existing, ...manual],
    companies: [...new Set([...(board?.companies || []), ...manual.map(j => j.company)])],
  };
}
