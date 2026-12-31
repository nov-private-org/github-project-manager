import { useEffect, useState } from 'react';
import { Alert, Button, Card, Checkbox, Empty, Input, InputNumber, Modal, Select, Space, Spin, Tag } from 'antd';
import { EditOutlined, ReloadOutlined } from '@ant-design/icons';
import { v2Req } from '../v2';
import {
  blankTrade, correctionBody, correctStatement, currentRanking, emptyStatement, fenRange, fenText, formatAssessmentScore,
  tradeBody, tradeCostLabels,
  kindLabels, ownerRules, publicLink, statementLabel, statementMode, statementValueText, valueText,
  type OwnerStatement, type OwnerTradeSummary, type OwnerValue, type ProfileEnvelope, type RankingEnvelope, type RankingItem, type TradeDraft,
} from '../ownerProfile';
import './OwnerProfilePanel.css';

const PROFILE = '/api/v2/owner/profile';
const fieldLabels: Record<string, string> = {
  productOrService: '具体商品或服务', payingCustomer: '实际付费对象', purchaseReason: '真实付费理由',
  marketPrice: '市场价（非成交证明）', supplierQuote: '供应报价（非实际支出）', fulfillmentCost: '履约成本',
  unitEconomics: '单笔经济账', acquisitionChannel: '获客渠道', competitorsAndAlternatives: '竞争与免费替代',
  firstOrderPlan: '首单方案', startupCapital: '实际创业预算', maxLoss: '最大止损',
  fitReasons: '适配原因', misfitReasons: '不适配原因',
};
const kindColors = { explicit: 'blue', observation: 'green', inference: 'orange', unknown: 'default' } as const;

function objectOf(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {};
}

function fieldValue(value: unknown): unknown {
  return objectOf(value).value;
}

function FactValue({ value }: { value: unknown }) {
  // A bounded plain-text rendering for structured economics; never render raw HTML.
  if (Array.isArray(value)) return value.length ? <ul>{value.slice(0, 50).map((v, i) =>
    <li key={i}><FactValue value={v} /></li>)}</ul> : <>未填写</>;
  if (value && typeof value === 'object') {
    const labels: Record<string, string> = {
      amount: '金额', currency: '币种', cny: '人民币', min: '下限', max: '上限', price: '价格',
      cost: '成本', revenue: '收入', net: '净额', fee: '费用', unit: '单位', detail: '说明',
      name: '名称', title: '标题', sku: 'SKU', product: '商品', description: '说明',
      totalCny: '合计（元）', costs: '分项成本', inventory: '库存', equipment: '设备', software: '软件',
      marketing: '获客投放', platform: '平台费用', shipping: '物流', refundReserve: '退货准备金', other: '其他',
      livingFundsExcluded: '排除生活保障资金', priceCny: '单价（元）', unitCostCny: '单笔全成本（元）',
      grossProfitCny: '单笔毛利（元）', expectedMonthlyNetCny: '预计月净利（元，非实际利润）',
      amountCny: '人民币金额', observedAt: '观测日期', priceType: '价格口径', supplier: '供应商',
      quoteType: '报价口径', shippingCny: '物流费（元）', platformFeesCny: '平台费（元）',
      afterSalesCny: '售后成本（元）', refundReserveCny: '退款准备金（元）',
      acquisitionCny: '获客成本（元）', otherCny: '其他成本（元）',
      monthlyUnits: '月销量假设', ongoingCostsCny: '持续成本（元）', hoursPerWeek: '每周工时',
      costCalculation: '成本计算', legalBasis: '合规依据', afterSalesPlan: '售后安排', refundPolicy: '退款政策',
      legality: '合规判断', afterSalesDefined: '售后义务明确', refundTermsDefined: '退款条件明确',
      steps: '步骤', channel: '渠道', deliverable: '交付物', acceptance: '验收',
      requiredPeople: '所需人数', requiredSkills: '所需技能', requiresEmployees: '依赖雇员',
      requiresFinancing: '依赖融资', days: '天数', action: '验证动作', passCondition: '通过条件',
      failCondition: '失败条件', paidOutcome: '实际付费结果', maxSpendCny: '最高验证支出（元）',
      proofType: '付款原证类型', paidAt: '付款日期', refundCheckedAt: '退款复查日期', refunded: '是否已退款',
      periodStart: '窗口开始', periodEnd: '窗口结束', paidOrderCount: '净付费订单数',
      repeatCustomerCount: '复购客户数', refundExcluded: '已排除退款', paymentSourceIds: '付款来源 ID',
    };
    const entries = Object.entries(objectOf(value)).filter(([key]) => Object.hasOwn(labels, key));
    return entries.length ? <dl className="op-kv">{entries.map(([key, val]) =>
      <div key={key}><dt>{labels[key]}</dt><dd><FactValue value={val} /></dd></div>)}</dl> : <>未提供可识别内容</>;
  }
  return <>{valueText(value)}</>;
}

function Provenance({ field }: { field: unknown }) {
  const obj = objectOf(field);
  const ids = Array.isArray(obj.source_ids) ? obj.source_ids.filter(x => typeof x === 'string') : [];
  return <small className="op-provenance">来源：{ids.length ? ids.join('、') : '未知'}；定位：{valueText(obj.locator)}</small>;
}

function SourceEvidence({ evidence }: { evidence: unknown }) {
  const rows = Array.isArray(evidence) ? evidence : [];
  return rows.length ? <ul className="op-evidence">{rows.map((raw, i) => {
    const e = objectOf(raw);
    const href = publicLink(e.url);
    return <li key={i}>
      <div><Tag>{({ official: '官方', third_party: '第三方', self_report: '自述', inference: '推断' } as Record<string, string>)[String(e.kind)] || '未知类型'}</Tag>{valueText(e.id)} · {valueText(e.observedAt)}</div>
      {href ? <a href={href} target="_blank" rel="noopener noreferrer">打开原始证据</a> : <span>原始链接：未知或不可安全打开</span>}
      <small>访问范围：{valueText(e.access)} · 许可：{valueText(e.permission)} · 定位：{valueText(e.locator)}</small>
    </li>;
  })}</ul> : <p className="op-muted">暂无可核原始来源；不视为实际购买。</p>;
}

function RankingCard({ item, priority }: { item: RankingItem; priority: boolean }) {
  const score = item.owner_assessment;
  const fields = objectOf(score.fields);
  const facts = objectOf(score.facts);
  const firstOrder = fieldValue(facts.firstOrder);
  const validation = objectOf(fieldValue(facts.validation));
  const sourceRows = score.evidence;
  const paidStatus = score.actualPayment?.status === 'supported' ? '结构化实付凭证（待人工核证）' :
    score.actualPayment?.status === 'ineligible' ? '不可作为净实付' : '实付未知';
  return <Card size="small" className="op-candidate" title={item.title} extra={<Tag color={priority ? 'blue' : 'default'}>
    {priority ? '优先核验' : '其他候选'}</Tag>}>
    <Space wrap><Tag>适配分：{formatAssessmentScore(score)}</Tag><Tag>结构已筛选，真实性待人工核验</Tag></Space>
    <p className="op-muted">画像 r{score.profileRevision ?? '未知'} · 不等同于真实成交、盈利或立项。</p>
    <dl className="op-kv op-order-plan">
      <div><dt>谁付钱</dt><dd><FactValue value={fieldValue(fields.payingCustomer)} /><Provenance field={fields.payingCustomer} /></dd></div>
      <div><dt>为什么付款</dt><dd><FactValue value={fieldValue(fields.purchaseReason)} /><Provenance field={fields.purchaseReason} /></dd></div>
      <div><dt>具体首单步骤</dt><dd><FactValue value={firstOrder ?? fieldValue(fields.firstOrderPlan)} /><Provenance field={facts.firstOrder ?? fields.firstOrderPlan} /></dd></div>
      <div><dt>验证与淘汰条件</dt><dd><FactValue value={Object.keys(validation).length ? validation : null} /><Provenance field={facts.validation} /></dd></div>
      <div><dt>实际付费证据</dt><dd><Tag>{paidStatus}</Tag><p>{score.actualPayment?.reason || '未提供付款复核结果'}</p>
        <FactValue value={fieldValue(facts.actualPayment)} /><Provenance field={facts.actualPayment} /></dd></div>
      <div><dt>同 SKU 净支付双窗</dt><dd>
        {item.net_windows?.length === 2 ? <ul>{item.net_windows.map(w => <li key={w.start}>
          {w.start} 至 {w.end} · 实付 {valueText(w.paid_count)} / 退款 {valueText(w.refund_count)} / 未计退款的取消 {valueText(w.cancelled_count)} / 净单 {valueText(w.net_count)}
          <small className="op-provenance">统计截止 {valueText(w.cutoff)} · 来源 {valueText(w.source_id)} · {valueText(w.locator)}</small>
        </li>)}</ul> : '未知'}
        <p>类目净单基准：{valueText(item.net_benchmark?.count)}</p>
        <small className="op-provenance">基准来源：{valueText(item.net_benchmark?.source_id)} · {valueText(item.net_benchmark?.locator)}</small>
      </dd></div>
    </dl>
    <details className="op-details">
      <summary>展开全部证据、成本和评分依据</summary>
      <dl className="op-kv">
        {Object.entries(fieldLabels).map(([key, label]) => <div key={key}>
          <dt>{label}</dt><dd><FactValue value={fieldValue(fields[key])} /><Provenance field={fields[key]} /></dd>
        </div>)}
        {Object.entries({ startupBudget: '创业预算明细', repeatPayment: '实际复购证据', operations: '经营与售后成本' }).map(([key,label]) =>
          <div key={key}><dt>{label}</dt><dd><FactValue value={fieldValue(facts[key])} /><Provenance field={facts[key]} /></dd></div>)}
      </dl>
      <h4>来源与证据（非系统实付验证）</h4>
      <SourceEvidence evidence={sourceRows} />
      <h4>匹配检查</h4>
      {score.checks?.length ? <ul className="op-checks">{score.checks.map((check, i) =>
        <li key={i}><Tag color={check.status === 'pass' ? 'green' : check.status === 'fail' ? 'red' : 'default'}>
          {check.status === 'pass' ? '通过' : check.status === 'fail' ? '未通过' : '未知'}
        </Tag>{check.reason}</li>)}</ul> : <p>未知</p>}
      <h4>评分维度</h4>
      {score.dimensions?.length ? <ul className="op-checks">{score.dimensions.map((dim, i) =>
        <li key={i}>{dim.id}：{dim.score == null ? '未知' : dim.score} / {dim.weight} · {dim.reason}</li>)}</ul> : <p>未知</p>}
      <p>原始门槛：{item.current_gate?.reason || '未知'}</p>
      {!score.validation?.complete && <p>验证缺口：{valueText(score.validation?.missing)}；无效项：{valueText(score.validation?.invalid)}</p>}
      {score.notice && <p className="op-muted">{score.notice}</p>}
    </details>
    <Button href={'/radar?module=' + encodeURIComponent(item.module_id) + '#radar'}>查看原雷达点子</Button>
  </Card>;
}

function TradeRecorder({ onSaved }: { onSaved: () => void }) {
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState<TradeDraft>(blankTrade);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState(false);
  const today = new Date().toISOString().slice(0, 10);
  let body: ReturnType<typeof tradeBody> | null = null;
  let missing = '';
  try { body = tradeBody(draft, today); }
  catch (e) { missing = e instanceof Error ? e.message : '请完成表单'; }
  const setText = (key: 'orderKey' | 'caseId' | 'settledDate' | 'receiptRef' | 'received', value: string) =>
    setDraft(prior => ({ ...prior, [key]: value }));
  async function submit() {
    if (!body || busy) return;
    setBusy(true); setError(''); setNotice(false);
    try {
      const receipt = await v2Req<{ revision: number; orderKey: string; receivedFen: number; netFen: number }>(
        '/api/v2/owner/trades', { method: 'POST', body });
      if (receipt?.revision !== 1 || receipt.orderKey !== body.orderKey || receipt.receivedFen !== body.receivedFen ||
          receipt.netFen !== body.receivedFen - Object.values(body.costs).reduce((a, n) => a + n, 0))
        throw new Error('未获有效版本回执');
      setNotice(true); setDraft(blankTrade()); setOpen(false); onSaved();
    } catch {
      setError('未获登记确认。若订单或凭据已记录，请核对原记录，不要更换标识重复提交。草稿保留。');
    } finally { setBusy(false); }
  }
  const textInput = (key: 'orderKey' | 'caseId' | 'receiptRef', label: string, placeholder: string) =>
    <label>{label}<Input aria-label={label} value={draft[key]} autoComplete="off" maxLength={120}
      placeholder={placeholder} disabled={busy} onChange={e => setText(key, e.target.value)} /></label>;
  return <>
    {notice && <Alert showIcon type="success" title="已收到实际结算登记回执，正在刷新摘要。" />}
    <div><Button aria-label="登记实际结算" onClick={() => { setOpen(true); setNotice(false); setError(''); }}>登记实际结算</Button></div>
    <Modal open={open} title="登记一笔已经完成的结算" okText="本人确认登记" cancelText="取消"
      confirmLoading={busy} closable={!busy} maskClosable={!busy} keyboard={!busy}
      onCancel={() => { if (!busy) setOpen(false); }}
      okButtonProps={{ disabled: !body, 'aria-label': '本人确认登记' }}
      cancelButtonProps={{ disabled: busy, 'aria-label': '取消结算登记' }} onOk={() => void submit()}>
      <div className="op-form">
        <Alert showIcon type="warning" title="这里只登记已到账且全成本已确认的真实结算。不会支付、创建订单或联系客户。"
          description="标识和凭据引用使用你自己保存的匿名代号；不要填写姓名、手机号、地址、银行卡、真实支付订单号、截图或私密凭据。" />
        {textInput('orderKey', '匿名稳定订单标识', '例如 order-local-001（仅匿名代号）')}
        {textInput('caseId', '关联案例标识', '现有雷达 case_id')}
        {textInput('receiptRef', '匿名结算凭据引用', '例如 voucher-local-001（非原始凭据）')}
        <label>实际结算日期<Input type="date" aria-label="实际结算日期" max={today} disabled={busy}
          value={draft.settledDate} onChange={e => setText('settledDate', e.target.value)} /></label>
        <label>退款前实际已收款（元）<Input inputMode="decimal" aria-label="退款前实际已收款（元）" disabled={busy}
          value={draft.received} placeholder="必须已到账" onChange={e => setText('received', e.target.value)} /></label>
        <div className="op-costs">
          {(Object.keys(tradeCostLabels) as (keyof typeof tradeCostLabels)[]).map(key => <label key={key}>
            {tradeCostLabels[key]}（元）<Input inputMode="decimal" aria-label={tradeCostLabels[key] + '（元）'} disabled={busy}
              value={draft.costs[key]} placeholder="未知留空；确认无成本填0" onChange={e =>
                setDraft(prior => ({ ...prior, costs: { ...prior.costs, [key]: e.target.value } }))} />
          </label>)}
        </div>
        <Checkbox checked={draft.ownerConfirmed} disabled={busy}
          onChange={e => setDraft(prior => ({ ...prior, ownerConfirmed: e.target.checked }))}>本人确认已收到款项、结算日期及匿名凭据引用真实</Checkbox>
        <Checkbox checked={draft.allCostsIncluded} disabled={busy}
          onChange={e => setDraft(prior => ({ ...prior, allCostsIncluded: e.target.checked }))}>本人确认采购、物流、平台、退款、售后、获客、固定费用分摊、税费及其他全部实际成本</Checkbox>
        {body ? <p>输入预览（未登记）：净现金流 {fenText(body.receivedFen - Object.values(body.costs).reduce((a, v) => a + v, 0))}</p> :
          <p className="op-muted">{missing}</p>}
        {error && <Alert type="error" showIcon title={error} />}
      </div>
    </Modal>
  </>;
}

function TradeSummary({ summary, error, onSaved }: { summary: OwnerTradeSummary | null; error: boolean; onSaved: () => void }) {
  const validCount = !!summary && Number.isSafeInteger(summary.grossOrders) && summary.grossOrders >= 0 &&
    Number.isSafeInteger(summary.totalOrders) && summary.totalOrders >= 0 && summary.totalOrders <= summary.grossOrders;
  return <section className="op-section" aria-label="实际净现金流">
    <h3>实际净现金流 · 主人确认的结算记录</h3>
    {error ? <Alert type="warning" showIcon title="结算摘要读取失败，当前实际现金流未知。" /> :
      !summary ? <div className="op-loading"><Spin /> 正在读取实际结算摘要…</div> :
      <>
        {!validCount ?
          <Alert type="warning" title="未提供可核结算记录数" /> :
          summary.grossOrders === 0 ? <Empty description="暂无真实结算记录（0 条记录，不代表收入为零或已完成首单）。" /> :
          <>
            <div className="op-budget">
              <Card size="small" title="已记录净单数"><strong>{summary.totalOrders}</strong>
                <small>结算记录 {summary.grossOrders} 条 · 全退 {summary.grossOrders - summary.totalOrders} 条（不计入净单）</small></Card>
              <Card size="small" title="已记录结算净现金流"><strong>{fenText(summary.totalNetFen)}</strong>
                <small>含全退订单的实际成本与损失，不因净单为零而忽略损失。</small></Card>
              <Card size="small" title="首笔未全退结算"><strong>{summary.firstOrderRecorded ? '已记录' : '暂无净单'}</strong>
                <small>已结算不代表盈利，更不是稳定经营证明。</small></Card>
            </div>
            {summary.months?.length ? <div className="op-months">{summary.months.map(month =>
              <article className="op-statement" key={month.month}>
                <b>{month.month} · 记录月</b>
                <p>结算记录 {valueText(month.grossOrders)} · 净单 {valueText(month.orders)} · 正净额订单 {valueText(month.positiveOrders)}</p>
                <p>退款前收款 {fenText(month.receivedFen)} · 净现金流（含全退损失）{fenText(month.netFen)}</p>
              </article>)}</div> : <p className="op-muted">月度记录未知。</p>}
          </>}
        <div className="op-statement">
          <b>后续阶段目标（不是已到账收入）</b>
          <p>阶段二：每月订单 {valueText(summary.targets?.stage2?.monthlyOrders)} · 月净额 {fenRange(summary.targets?.stage2?.monthlyNetFen)}</p>
          <p>阶段三：月净额 {fenRange(summary.targets?.stage3?.monthlyNetFen)}</p>
        </div>
        {summary.notice && <p className="op-muted">{summary.notice}</p>}
      </>}
    <TradeRecorder onSaved={onSaved} />
  </section>;
}

function StatementEditor({ row, busy, error, onSave, onClose, onRefresh }: {
  row: OwnerStatement; busy: boolean; error: string; onSave: (row: OwnerStatement) => void;
  onClose: () => void; onRefresh: () => void;
}) {
  const mode = statementMode(row);
  const [description, setDescription] = useState(row.statement);
  const [unknown, setUnknown] = useState(row.kind === 'unknown');
  const [value, setValue] = useState<OwnerValue>(row.value ?? null);
  const [range, setRange] = useState<(number | null)[]>(Array.isArray(row.value) && row.value.length === 2 &&
    row.value.every(v => typeof v === 'number') ? row.value as number[] : [null, null]);
  const [list, setList] = useState(mode === 'list' && Array.isArray(row.value) ? row.value.join('\n') : '');
  const [localError, setLocalError] = useState('');
  function submit() {
    try {
      const entries = list.split('\n').map(x => x.trim()).filter(Boolean);
      if (!unknown && mode === 'range' && range.some(x => x != null) && range.some(x => x == null)) {
        throw new Error('请同时填写上下限，或同时留空');
      }
      if (!unknown && row.kind === 'unknown' && description.trim() === row.statement && row.statement.endsWith('尚未确认')) {
        throw new Error('请填写本人确认的文字说明');
      }
      const prepared = mode === 'range' ? (range.every(x => x != null) ? range as number[] : null) :
        mode === 'list' ? (entries.length ? entries : null) : value;
      const correction = correctStatement(row, description, prepared, unknown, new Date().toISOString().slice(0, 10));
      setLocalError('');
      onSave(correction);
    } catch (e) {
      setLocalError(e instanceof Error ? e.message : '请检查输入');
    }
  }
  return <Modal open title={'主动纠正 · ' + statementLabel(row)} okText="确认并保存新版本" cancelText="取消"
    confirmLoading={busy} closable={!busy} maskClosable={!busy} keyboard={!busy}
    cancelButtonProps={{ disabled: busy, 'aria-label': '取消本次纠正' }} okButtonProps={{ 'aria-label': '确认并保存新版本' }}
    onCancel={onClose} onOk={submit}>
    <div className="op-form">
      <Alert showIcon type="info" title="只有你主动确认才会保存；未修改的条目原样保留。纠正后旧评分待重新评估。" />
      <label htmlFor="op-kind">确定性</label>
      <Select id="op-kind" aria-label="确定性" value={unknown ? 'unknown' : 'explicit'} disabled={busy}
        options={[{ value: 'explicit', label: '本人确认' }, { value: 'unknown', label: '未知／尚未确认' }]}
        onChange={x => setUnknown(x === 'unknown')} />
      <label htmlFor="op-statement">文字说明</label>
      <Input.TextArea id="op-statement" aria-label="文字说明" value={description} rows={3} maxLength={1000}
        disabled={busy} onChange={e => setDescription(e.target.value)} />
      {!unknown && <>
        <label htmlFor="op-value">可用于筛选的值（空白表示未提供，不当作零）</label>
        {mode === 'number' || mode === 'positiveInteger' ?
          <InputNumber id="op-value" aria-label="筛选数值" value={typeof value === 'number' ? value : null}
            min={mode === 'number' ? 0 : 1} precision={mode === 'positiveInteger' ? 0 : undefined}
            disabled={busy} onChange={setValue} /> :
          mode === 'range' ? <div className="op-range">
            <InputNumber id="op-value" aria-label="月净目标下限" min={0} value={range[0]} disabled={busy}
              onChange={n => setRange(r => [n, r[1]])} />
            <span>至</span><InputNumber aria-label="月净目标上限" min={0} value={range[1]} disabled={busy}
              onChange={n => setRange(r => [r[0], n])} />
          </div> :
          mode === 'boolean' ? <Select id="op-value" aria-label="筛选值" disabled={busy} allowClear
            value={typeof value === 'boolean' ? String(value) : undefined} placeholder="未提供"
            options={[{ value: 'true', label: '是' }, { value: 'false', label: '否' }]}
            onChange={v => setValue(v == null ? null : v === 'true')} /> :
          mode === 'list' ? <Input.TextArea id="op-value" aria-label="每行一项" value={list}
            rows={4} disabled={busy} placeholder="每行一项，未填写不代表已调查" onChange={e => setList(e.target.value)} /> :
          <Input id="op-value" aria-label="筛选文本" disabled={busy} placeholder="可留空" maxLength={800}
            value={typeof value === 'string' ? value : ''} onChange={e => setValue(e.target.value || null)} />}
      </>}
      {(localError || error) && <Alert type="error" title={localError || error} />}
      {error && <Button disabled={busy} onClick={onRefresh}>放弃本次修改并重新读取</Button>}
    </div>
  </Modal>;
}

export default function OwnerProfilePanel() {
  const [profile, setProfile] = useState<ProfileEnvelope | null>(null);
  const [ranking, setRanking] = useState<RankingEnvelope | null>(null);
  const [history, setHistory] = useState<ProfileEnvelope[] | null>(null);
  const [tradeSummary, setTradeSummary] = useState<OwnerTradeSummary | null>(null);
  const [rankingError, setRankingError] = useState(false);
  const [historyError, setHistoryError] = useState(false);
  const [tradeError, setTradeError] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);
  const [version, setVersion] = useState(0);
  const [editing, setEditing] = useState<OwnerStatement | null>(null);
  const [busy, setBusy] = useState(false);
  const [saveError, setSaveError] = useState('');
  const [notice, setNotice] = useState('');

  useEffect(() => {
    const controller = new AbortController();
    const signal = controller.signal;
    setLoading(true); setError(false); setRanking(null); setRankingError(false); setHistory(null); setHistoryError(false);
    setTradeSummary(null); setTradeError(false);
    void v2Req<ProfileEnvelope>(PROFILE, { signal }).then(data => {
      if (signal.aborted) return;
      setProfile(data);
      setLoading(false);
      if (data.profile) {
        void v2Req<RankingEnvelope>('/api/v2/owner/radar-ranking?limit=5', { signal })
          .then(r => { if (!signal.aborted) setRanking(r); })
          .catch(() => { if (!signal.aborted) setRankingError(true); });
      }
      void v2Req<{ items: ProfileEnvelope[] }>(PROFILE + '/history', { signal })
        .then(r => { if (!signal.aborted) setHistory(r.items || []); })
        .catch(() => { if (!signal.aborted) setHistoryError(true); });
      void v2Req<OwnerTradeSummary>('/api/v2/owner/trades/summary', { signal })
        .then(r => { if (!signal.aborted) setTradeSummary(r); })
        .catch(() => { if (!signal.aborted) setTradeError(true); });
    }).catch(() => { if (!signal.aborted) { setLoading(false); setProfile(null); setError(true); } });
    return () => controller.abort();
  }, [version]);

  const rows = profile?.profile?.statements || [];
  const selected = (id: string) => rows.find(r => r.id === id);
  const knownRows = ownerRules.map(rule => selected(rule.id) || emptyStatement(rule));
  const allRows = [...knownRows, ...rows.filter(row => !ownerRules.some(rule => rule.id === row.id))];
  const candidates = currentRanking(profile, ranking);

  async function save(corrected: OwnerStatement) {
    if (!profile || busy || loading) return;
    setBusy(true); setSaveError(''); setNotice('');
    try {
      const result = await v2Req<ProfileEnvelope>(PROFILE, { method: 'PUT', body: correctionBody(profile, corrected) });
      if (result?.revision !== profile.revision + 1 || !result.digest || !result.profile?.statements.some(row =>
          row.id === corrected.id && row.kind === corrected.kind && row.statement === corrected.statement &&
          JSON.stringify(row.value ?? null) === JSON.stringify(corrected.value ?? null))) throw new Error('保存未获有效版本回执');
      setProfile(result); setRanking(null); setEditing(null);
      setNotice('已保存新版本；旧画像评分不会沿用。');
      setVersion(v => v + 1);
    } catch (e) {
      setSaveError(e instanceof Error && /已被更新|重新读取|409/.test(e.message) ?
        '画像已被其他会话更新，未覆盖原记录。请重新读取后确认。' : '保存未获确认，原有修改保留。请检查后重试。');
    } finally {
      setBusy(false);
    }
  }

  return <section className="op-panel" aria-label="主人画像与个性化雷达">
    <header className="op-header">
      <div><h2>主人画像与个性化雷达</h2>
        <p>已确认事实、系统观察和推断分开。由你纠正，仅在最新版本上核验适配性。</p></div>
      <Button aria-label="重新读取" icon={<ReloadOutlined />} disabled={!!editing || busy || loading} onClick={() => setVersion(v => v + 1)}>重新读取</Button>
    </header>
    {notice && <Alert title={notice} type="success" showIcon />}
    {loading ? <div className="op-loading"><Spin /> 正在读取画像…</div> : error || !profile ?
      <Alert title="主人画像读取失败" description="无法确认当前版本，请重新读取；未显示任何默认个人信息。" type="error" showIcon /> :
      <>
        <div className="op-status">
          <Tag>格式 v{profile.version}</Tag><Tag>修订 r{profile.revision}</Tag>
          <span>{profile.digest ? '摘要 ' + profile.digest.slice(0, 12) + '…' : '尚未配置'}</span>
        </div>
        {!profile.profile && <Alert type="info" showIcon title="尚无主人画像" description="可以逐项添加本人确认的信息。未知项不会自动补全。" />}
        <div className="op-budget">
          <Card size="small" title="创业启动资金上限"><strong>{statementValueText(selected('maxStartupCny'))}</strong>
            <small>仅创业可用资金，不包含生活保障。</small></Card>
          <Card size="small" title="生活保障与创业预算"><strong>{statementValueText(selected('separateLivingReserve'))}</strong>
            <small>独立保障规则；并非储蓄金额，也不推算可花费余额。</small></Card>
          <Card size="small" title="每月净收益目标"><strong>{statementValueText(selected('monthlyNetTarget'))}</strong>
            <small>目标不等于已到账利润或收入。</small></Card>
        </div>
        <TradeSummary summary={tradeSummary} error={tradeError} onSaved={() => {
          setTradeSummary(null); setTradeError(false);
          void v2Req<OwnerTradeSummary>('/api/v2/owner/trades/summary')
            .then(setTradeSummary).catch(() => setTradeError(true));
        }} />
        <section className="op-section">
          <h3>画像事实 · 主人可逐项纠正</h3>
          <div className="op-statements">
            {allRows.map(row => <article className="op-statement" key={row.id}>
              <div className="op-row-heading"><b>{statementLabel(row)}</b><Tag color={kindColors[row.kind]}>{kindLabels[row.kind]}</Tag>
                <Button size="small" type="link" icon={<EditOutlined />} disabled={busy}
                  aria-label={'纠正' + statementLabel(row)} onClick={() => { setSaveError(''); setEditing(row); }}>
                  {selected(row.id) ? '纠正' : '添加'}
                </Button></div>
              <p>{row.statement}</p><p>筛选值：<b>{statementValueText(row)}</b></p>
              <small>来源：{valueText(row.source)} · 日期：{valueText(row.asOf)} · 置信度：{valueText(row.confidence)}</small>
            </article>)}
          </div>
        </section>
        <section className="op-section">
          <h3>个性化雷达 · 优先核验最多 3 项，总候选最多 5 项</h3>
          <p className="op-muted">仅展示最新画像版本且具有完整评分和原门槛的已入箱候选，不生成假数据、自动立项或付款。</p>
          {rankingError ? <Alert type="warning" showIcon title="个性化结果读取失败，不能判断是否有候选。" /> :
            !profile.profile ? <Empty description="先确认画像；暂无可排序结果" /> :
            !ranking ? <div className="op-loading"><Spin /> 正在读取真实个性化结果…</div> :
            <>
              {ranking.profile_digest !== profile.digest || ranking.profile_revision !== profile.revision ?
                <Alert type="warning" showIcon title="结果与当前画像版本不一致，暂不显示旧评分。" /> :
                <>
                  <p className="op-muted">未评估、未知或旧版本：{Number.isSafeInteger(ranking.unknown_count) ? ranking.unknown_count : '未知'} 项；评分未知，不参与确定排序。</p>
                  {Number.isSafeInteger(ranking.excluded_count) && <p className="op-muted">已归档或不考虑：{ranking.excluded_count} 项，维持原有状态。</p>}
                  {!candidates.length ? <Empty description="暂无满足当前门槛的已评估结果。没有数据，不代表没有市场。" /> :
                    <div className="op-candidates">{candidates.map((item, i) => <RankingCard key={item.case_id} item={item} priority={i < 3} />)}</div>}
                </>}
              {ranking.reason && <p className="op-muted">{ranking.reason}</p>}
            </>}
        </section>
        <section className="op-section">
          <details className="op-details">
            <summary>画像历史版本（只读）</summary>
            {historyError ? <p>历史读取失败，请重新读取。</p> : history === null ? <p>正在读取…</p> :
              history.length ? <ul className="op-checks">{history.map(h => <li key={h.revision}>v{h.version} · r{h.revision} · {valueText(h.createdAt)}</li>)}</ul> :
                <p>暂无历史版本。</p>}
          </details>
        </section>
      </>}
    {editing && <StatementEditor key={editing.id} row={editing} busy={busy} error={saveError}
      onSave={row => void save(row)} onClose={() => { if (!busy) setEditing(null); }}
      onRefresh={() => { if (!busy) { setEditing(null); setVersion(v => v + 1); } }} />}
  </section>;
}
