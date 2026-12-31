export type EvidenceKind = 'explicit' | 'observation' | 'inference' | 'unknown';
export type OwnerValue = string | number | boolean | null | string[] | number[];

export interface OwnerStatement {
  id: string;
  category: string;
  statement: string;
  kind: EvidenceKind;
  confidence: number | null;
  source: string | null;
  asOf: string | null;
  value?: OwnerValue;
}

export interface OwnerProfile {
  statements: OwnerStatement[];
}

export type ValueMode = 'number' | 'positiveInteger' | 'range' | 'boolean' | 'list' | 'text';
interface RuleSpec {
  id: string;
  category: string;
  label: string;
  mode: ValueMode;
  unit?: string;
}

export const ownerRules: RuleSpec[] = [
  { id: 'maxStartupCny', category: 'budget', label: '最高启动资金', mode: 'number', unit: '元' },
  { id: 'monthlyNetTarget', category: 'budget', label: '月净收益目标', mode: 'range', unit: '元/月' },
  { id: 'separateLivingReserve', category: 'budget', label: '生活保障与创业预算独立', mode: 'boolean' },
  { id: 'requireSoloFirstOrder', category: 'constraints', label: '首单必须一人可完成', mode: 'boolean' },
  { id: 'requireNoSpecialNetwork', category: 'constraints', label: '不依赖特殊人脉', mode: 'boolean' },
  { id: 'targetValidationDays', category: 'constraints', label: '验证周期上限', mode: 'positiveInteger', unit: '天' },
  { id: 'maxTeamSize', category: 'constraints', label: '团队人数上限', mode: 'positiveInteger', unit: '人' },
  { id: 'preferredTeamSize', category: 'constraints', label: '团队偏好人数', mode: 'positiveInteger', unit: '人' },
  { id: 'availableHoursPerWeek', category: 'constraints', label: '每周可投入时间', mode: 'number', unit: '小时' },
  { id: 'skills', category: 'skills', label: '已有技能', mode: 'list' },
  { id: 'preferredWorkflows', category: 'preferences', label: '偏好的工作方式', mode: 'list' },
  { id: 'excludedCategories', category: 'constraints', label: '明确排除的赛道', mode: 'list' },
  { id: 'priorities', category: 'preferences', label: '实际优先级', mode: 'list' },
];

export function statementLabel(row: OwnerStatement): string {
  return ownerRules.find(rule => rule.id === row.id)?.label || row.category;
}

export function statementValueText(row?: OwnerStatement): string {
  if (!row || row.kind === 'unknown') return '未知';
  const rule = ownerRules.find(rule => rule.id === row.id);
  const value = row.value;
  if (value === undefined || value === null) return '未知';
  const rendered = rule?.mode === 'range' && Array.isArray(value) ? value.map(valueText).join('–') : valueText(value);
  return rendered + (rule?.unit ? ' ' + rule.unit : '');
}

export function statementMode(row: OwnerStatement): ValueMode {
  const rule = ownerRules.find(rule => rule.id === row.id);
  if (rule) return rule.mode;
  if (typeof row.value === 'boolean') return 'boolean';
  if (typeof row.value === 'number') return 'number';
  if (Array.isArray(row.value) && row.value.every(x => typeof x === 'string')) return 'list';
  return 'text';
}

export function emptyStatement(rule: RuleSpec): OwnerStatement {
  return { id: rule.id, category: rule.category, statement: rule.label + '尚未确认', kind: 'unknown',
    confidence: null, source: null, asOf: null, value: null };
}

/** Corrections are explicit owner actions, not reclassification by a score. */
export function correctStatement(row: OwnerStatement, statement: string, value: OwnerValue,
    unknown: boolean, date: string): OwnerStatement {
  const description = statement.trim();
  if (!description || description.length > 1000) throw new Error('请填写 1–1000 字的说明');
  if (unknown) return { ...row, statement: description, kind: 'unknown', confidence: null, source: null, asOf: date, value: null };
  const mode = statementMode(row);
  const nonnegative = (x: unknown): x is number => typeof x === 'number' && Number.isFinite(x) && x >= 0;
  if (value != null) {
    if (mode === 'number' && !nonnegative(value)) throw new Error('请输入非负数值');
    if (mode === 'positiveInteger' && (!nonnegative(value) || !Number.isInteger(value) || value < 1)) throw new Error('请输入正整数');
    if (mode === 'range' && (!Array.isArray(value) || value.length !== 2 ||
        !nonnegative(value[0]) || !nonnegative(value[1]) || value[0] > value[1])) throw new Error('请填写有效的净目标范围');
    if (mode === 'boolean' && typeof value !== 'boolean') throw new Error('请选择是或否');
    if (mode === 'list' && (!Array.isArray(value) || value.length > 50 ||
        value.some(x => typeof x !== 'string' || !x.trim() || x.length > 100))) throw new Error('最多 50 项，每项不超过 100 字');
    if (mode === 'text' && (typeof value !== 'string' || !value.trim() || value.length > 800)) throw new Error('文本值不得超过 800 字');
  }
  // Confirmation establishes provenance only; it does not verify external facts.
  return { ...row, statement: description, kind: 'explicit', confidence: 1, source: '主人本人主动纠正（GPM）',
    asOf: date, value };
}

export function correctionBody(envelope: ProfileEnvelope, corrected: OwnerStatement) {
  const rows = envelope.profile?.statements || [];
  const statements = rows.some(row => row.id === corrected.id)
    ? rows.map(row => row.id === corrected.id ? corrected : row)
    : [...rows, corrected];
  return { expectedRevision: envelope.revision, version: 1, profile: { statements } };
}

export interface ProfileEnvelope {
  revision: number;
  version: number;
  profile: OwnerProfile | null;
  digest: string | null;
  createdAt?: string | null;
}

export interface AssessmentCheck {
  id: string;
  status: 'pass' | 'fail' | 'unknown';
  reason: string;
}

export interface AssessmentDimension {
  id: string;
  weight: number;
  score: number | null;
  reason: string;
}

export interface AssessmentField {
  value: unknown;
  source_ids: string[];
  locator: string | null;
}

export interface OwnerAssessment {
  scoreKnown: number;
  maxPossible: number;
  unknown: string[];
  band: string;
  status: 'eligible' | 'rejected' | 'unknown';
  checks: AssessmentCheck[];
  dimensions: AssessmentDimension[];
  validation: { complete: boolean; missing: string[]; invalid: string[] };
  profileRevision: number | null;
  profileDigest: string | null;
  fields: Record<string, AssessmentField>;
  facts: Record<string, unknown>;
  actualPayment?: { status: 'supported' | 'ineligible' | 'unknown'; reason: string; source_ids: string[] };
  evidence: unknown[];
  notice: string;
  pilotEligible: false;
}

export interface RankingItem {
  case_id: string;
  module_id: string;
  title: string;
  status: string;
  is_project: boolean;
  owner_assessment: OwnerAssessment;
  assessment_input: unknown;
  current_gate: { eligible: boolean; reason: string } | null;
  net_windows?: {
    start: string; end: string; cutoff: string; paid_count: number;
    refund_count: number; cancelled_count: number; net_count: number;
    source_id: string; locator: string;
  }[];
  net_benchmark?: { count: number; source_id: string; locator: string };
}

export interface RankingEnvelope {
  items: RankingItem[];
  unknown_count: number;
  excluded_count?: number;
  profile_revision: number | null;
  profile_digest: string | null;
  reason?: string | null;
}

export interface OwnerTradeSummary {
  months: { month: string; orders: number; grossOrders: number; netFen: number; receivedFen: number; positiveOrders: number }[];
  totalOrders: number;
  grossOrders: number;
  totalNetFen: number;
  firstOrderRecorded: boolean;
  targets?: {
    stage2?: { monthlyOrders: number[]; monthlyNetFen: number[] };
    stage3?: { monthlyNetFen: number[] };
  };
  notice?: string;
}

export const tradeCostLabels = {
  purchaseFen: '实际采购成本', logisticsFen: '物流成本', platformFen: '平台费用', refundFen: '已退款金额',
  afterSalesFen: '售后成本', marketingFen: '获客成本', fixedAllocationFen: '固定费用分摊',
  taxFen: '税费', otherFen: '其他实际成本',
};
type TradeCostKey = keyof typeof tradeCostLabels;

export interface TradeDraft {
  orderKey: string;
  caseId: string;
  settledDate: string;
  received: string;
  costs: Record<TradeCostKey, string>;
  receiptRef: string;
  ownerConfirmed: boolean;
  allCostsIncluded: boolean;
}

export function blankTrade(): TradeDraft {
  return { orderKey: '', caseId: '', settledDate: '', received: '', costs: {
    purchaseFen: '', logisticsFen: '', platformFen: '', refundFen: '', afterSalesFen: '',
    marketingFen: '', fixedAllocationFen: '', taxFen: '', otherFen: '',
  }, receiptRef: '', ownerConfirmed: false, allCostsIncluded: false };
}

/** Decimal strings in yuan to whole cents; blanks are UNKNOWN, never zero. */
export function parseYuan(value: string): number | null {
  if (!/^(0|[1-9]\d*)(\.\d{1,2})?$/.test(value) || value.length > 15) return null;
  const [whole, fraction = ''] = value.split('.');
  const fen = Number(whole) * 100 + Number(fraction.padEnd(2, '0'));
  return Number.isSafeInteger(fen) && fen <= 1e12 ? fen : null;
}

export function tradeBody(draft: TradeDraft, today: string) {
  const stable = (value: string) => /^[A-Za-z0-9_-]{1,120}$/.test(value);
  const parsedDate = Date.parse(draft.settledDate);
  if (!stable(draft.orderKey) || !stable(draft.caseId) || !stable(draft.receiptRef))
    throw new Error('请提供匿名稳定订单标识、案例标识、凭据引用（仅英数字、下划线、短横线）');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(draft.settledDate) || !Number.isFinite(parsedDate) ||
      new Date(parsedDate).toISOString().slice(0, 10) !== draft.settledDate || draft.settledDate > today)
    throw new Error('请选择实际且非未来的结算日期');
  const receivedFen = parseYuan(draft.received);
  if (receivedFen == null || receivedFen <= 0) throw new Error('退款前实收须为大于 0 的已到账金额');
  const costs = {} as Record<TradeCostKey, number>;
  for (const key of Object.keys(tradeCostLabels) as TradeCostKey[]) {
    const amount = parseYuan(draft.costs[key]);
    if (amount == null) throw new Error(tradeCostLabels[key] + '未知：确认后填写，只有确定无此成本才填写 0');
    costs[key] = amount;
  }
  if (costs.refundFen > receivedFen) throw new Error('退款不能超过退款前实收金额');
  if (!draft.ownerConfirmed || !draft.allCostsIncluded) throw new Error('须本人确认到账凭据及全部实际成本');
  return { orderKey: draft.orderKey, caseId: draft.caseId, expectedRevision: 0, settledDate: draft.settledDate,
    receivedFen, costs, receiptRef: draft.receiptRef, ownerConfirmed: true, allCostsIncluded: true };
}

export function fenText(value: unknown): string {
  if (typeof value !== 'number' || !Number.isSafeInteger(value)) return '未知';
  return (value < 0 ? '-' : '') + '¥' + (Math.abs(value) / 100).toFixed(2);
}

export function fenRange(value: unknown): string {
  return Array.isArray(value) && value.length === 2 && value.every(x => typeof x === 'number' && Number.isSafeInteger(x))
    ? value.map(fenText).join('–') : '未知';
}

export const kindLabels: Record<EvidenceKind, string> = {
  explicit: '主人明确表达',
  observation: '已观察事实',
  inference: '推断（待主人确认）',
  unknown: '未知',
};

export function valueText(value: unknown): string {
  if (value === null || value === undefined || value === '') return '未知';
  if (typeof value === 'boolean') return value ? '是' : '否';
  if (Array.isArray(value)) return value.length ? value.map(valueText).join('、') : '未填写';
  if (typeof value === 'number') return Number.isFinite(value) ? String(value) : '未知';
  if (typeof value === 'string') return value;
  // Can't silently turn unstructured backend data into a numerical fact.
  return '未提供可识别内容';
}

/** Never navigate to untrusted protocols or credential-bearing URLs. */
export function publicLink(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  try {
    const url = new URL(value);
    return (url.protocol === 'https:' || url.protocol === 'http:') && !url.username && !url.password ? url.href : null;
  } catch {
    return null;
  }
}

export function formatAssessmentScore(assessment: OwnerAssessment): string {
  if (assessment.status === 'unknown' || assessment.band === 'unknown' || assessment.unknown?.length ||
      !Number.isFinite(assessment.scoreKnown) || !Number.isFinite(assessment.maxPossible) ||
      assessment.scoreKnown !== assessment.maxPossible) return '未知（不可确定排序）';
  return String(assessment.scoreKnown);
}

/** Preserve server ordering; never infer eligibility, scores or add synthetic entries. */
export function currentRanking(profile: ProfileEnvelope | null, ranking: RankingEnvelope | null): RankingItem[] {
  if (!profile?.profile || !profile.digest || !ranking || ranking.profile_revision !== profile.revision ||
      ranking.profile_digest !== profile.digest || !Array.isArray(ranking.items)) return [];
  return ranking.items.filter(item => item?.owner_assessment?.profileRevision === profile.revision &&
    item.owner_assessment.profileDigest === profile.digest &&
    item.owner_assessment.status === 'eligible' && item.current_gate?.eligible === true &&
    item.owner_assessment.validation?.complete === true &&
    item.owner_assessment.actualPayment?.status === 'supported' &&
    formatAssessmentScore(item.owner_assessment) !== '未知（不可确定排序）').slice(0, 5);
}
