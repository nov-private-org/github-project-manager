import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  blankTrade, correctStatement, correctionBody, currentRanking, emptyStatement, fenRange, fenText, formatAssessmentScore,
  parseYuan, tradeBody,
  ownerRules, publicLink, statementValueText, type OwnerAssessment, type ProfileEnvelope,
  type RankingEnvelope, type RankingItem,
} from '../src/ownerProfile.ts';

const empty: ProfileEnvelope = { revision: 0, version: 1, profile: null, digest: null };
const budget = emptyStatement(ownerRules[0]);
const known = correctStatement(budget, '合成测试预算上限', 123, false, '2026-01-01');
const profile: ProfileEnvelope = { revision: 1, version: 1, digest: 'synthetic-digest', profile: { statements: [known] } };
const assessment: OwnerAssessment = {
  scoreKnown: 90, maxPossible: 90, unknown: [], band: '85+', status: 'eligible',
  checks: [], dimensions: [], validation: { complete: true, missing: [], invalid: [] },
  profileRevision: 1, profileDigest: 'synthetic-digest', fields: {}, facts: {}, evidence: [],
  actualPayment: { status: 'supported', reason: 'Synthetic supported status, not actual proof', source_ids: ['fixture'] },
  notice: 'synthetic fixture, not payment evidence', pilotEligible: false,
};
const item = (id: string, patch: Partial<OwnerAssessment> = {}): RankingItem => ({
  case_id: id, module_id: id, title: 'Synthetic item ' + id, status: 'unprocessed', is_project: false,
  owner_assessment: { ...assessment, ...patch }, assessment_input: null, current_gate: { eligible: true, reason: 'Synthetic' },
});
const ranking = (items: RankingItem[]): RankingEnvelope => ({
  items, unknown_count: 0, profile_revision: 1, profile_digest: 'synthetic-digest',
});

test('unknown budget stays unknown while numeric zero and false remain explicit facts', () => {
  assert.equal(statementValueText(budget), '未知');
  assert.equal(statementValueText({ ...known, value: 0 }), '0 元');
  const reserve = emptyStatement(ownerRules.find(r => r.id === 'separateLivingReserve')!);
  assert.equal(statementValueText(correctStatement(reserve, '合成测试', false, false, '2026-01-01')), '否');
});

test('explicit correction creates version-checked full snapshot without changing other provenance', () => {
  const observation = { ...known, id: 'observation', kind: 'observation' as const, source: 'synthetic source' };
  const original = { ...profile, profile: { statements: [known, observation] } };
  const corrected = correctStatement(known, '测试修正', 456, false, '2026-01-02');
  const body = correctionBody(original, corrected);
  assert.equal(body.expectedRevision, 1);
  assert.equal(body.version, 1);
  assert.equal(corrected.kind, 'explicit');
  assert.equal(corrected.confidence, 1);
  assert.ok(corrected.source?.includes('本人'));
  assert.deepEqual(body.profile.statements, [corrected, observation]);
  assert.equal(known.value, 123);
  assert.equal(correctionBody(empty, corrected).expectedRevision, 0);
});

test('withdrawn or invalid values do not become known', () => {
  const withdrawn = correctStatement(known, '暂不确认', 999, true, '2026-01-02');
  assert.equal(withdrawn.kind, 'unknown');
  assert.equal(withdrawn.value, null);
  assert.equal(withdrawn.confidence, null);
  assert.throws(() => correctStatement(known, '不合法预算', -1, false, '2026-01-02'));
  const range = emptyStatement(ownerRules.find(r => r.id === 'monthlyNetTarget')!);
  assert.throws(() => correctStatement(range, '反向范围', [3, 2], false, '2026-01-02'));
});

test('no ranking with missing/stale profile or incomplete/unknown/failed assessments', () => {
  const stale = item('stale', { profileDigest: 'old' });
  const partial = item('partial', { scoreKnown: 70, maxPossible: 90, unknown: ['cost'] });
  const incomplete = item('incomplete', { validation: { complete: false, missing: ['price'], invalid: [] } });
  const failed = { ...item('failed'), current_gate: { eligible: false, reason: 'failed' } };
  const unpaid = item('unpaid', { actualPayment: { status: 'unknown', reason: 'no proof', source_ids: [] } });
  assert.deepEqual(currentRanking(empty, ranking([item('x')])), []);
  assert.deepEqual(currentRanking(profile, { ...ranking([item('x')]), profile_revision: 0 }), []);
  assert.deepEqual(currentRanking(profile, ranking([stale, partial, incomplete, failed, unpaid])), []);
  assert.match(formatAssessmentScore(partial.owner_assessment), /未知/);
});

test('never invent more than five results; preserve server order', () => {
  const records = ['c', 'b', 'a', 'd', 'e', 'f'].map(id => item(id));
  assert.deepEqual(currentRanking(profile, ranking(records)).map(c => c.case_id), ['c', 'b', 'a', 'd', 'e']);
  assert.equal(formatAssessmentScore(assessment), '90');
});

test('untrusted links are restricted to ordinary http(s) and no URL credentials', () => {
  assert.equal(publicLink('https://example.invalid/source'), 'https://example.invalid/source');
  for (const value of ['javascript:alert(1)', 'data:text/html,oops', 'https://name:pass@example.invalid', '//example.invalid', null]) {
    assert.equal(publicLink(value), null);
  }
});

test('recorded integer cents render as currency, negative cashflows not rounded away', () => {
  assert.equal(fenText(12345), '¥123.45');
  assert.equal(fenText(-123), '-¥1.23');
  assert.equal(fenText(null), '未知');
  assert.equal(fenText(1.2), '未知');
  assert.equal(fenRange([100, 123]), '¥1.00–¥1.23');
});

test('trade form requires each real cost and two owner confirmations, no blanks turned into zero', () => {
  assert.equal(parseYuan(''), null);
  assert.equal(parseYuan('1.01'), 101);
  assert.equal(parseYuan('0'), 0);
  assert.equal(parseYuan('1.001'), null);
  const draft = { ...blankTrade(), orderKey: 'synthetic-order', caseId: 'synthetic-case',
    receiptRef: 'synthetic-voucher', settledDate: '2026-01-01', received: '4.56',
    ownerConfirmed: true, allCostsIncluded: true };
  assert.throws(() => tradeBody(draft, '2026-01-02'), /未知/);
  const costs = { purchaseFen: '1.20', logisticsFen: '0', platformFen: '0', refundFen: '4.56', afterSalesFen: '0',
    marketingFen: '0.01', fixedAllocationFen: '0.01', taxFen: '0.01', otherFen: '0' };
  assert.throws(() => tradeBody({ ...draft, costs, allCostsIncluded: false }, '2026-01-02'), /确认/);
  for (const key of ['marketingFen', 'fixedAllocationFen', 'taxFen'] as const) {
    assert.throws(() => tradeBody({ ...draft, costs: { ...costs, [key]: '' } }, '2026-01-02'), /未知/);
  }
  assert.throws(() => tradeBody({ ...draft, costs, settledDate: '2026-01-03' }, '2026-01-02'), /日期/);
  assert.throws(() => tradeBody({ ...draft, costs, receiptRef: 'synthetic private receipt!' }, '2026-01-02'), /匿名/);
  const body = tradeBody({ ...draft, costs }, '2026-01-02');
  assert.equal(body.expectedRevision, 0);
  assert.equal(body.receivedFen, 456);
  assert.equal(body.costs.purchaseFen, 120);
  assert.equal(Object.keys(body.costs).length, 9);
  assert.equal(body.receivedFen - Object.values(body.costs).reduce((a, b) => a + b, 0), -123);
});
