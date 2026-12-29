import { test } from "node:test";
import assert from "node:assert/strict";
import { reviewTrade } from "../src/fieldkit/safety.tsx";
const no = { 0: "否", 1: "否", 2: "否", 3: "否", 4: "否" } as const;
test("漏答和不清楚不会按否处理", () => {
  const r = reviewTrade(false, { 1: "不清楚" });
  assert.equal(r.pending.length, 5);
  assert.match(r.summary, /不清楚 1 项 · 未作答 4 项/);
  assert.match(r.title, /先别付款/);
});
test("单项警示优先于未作答", () => {
  const r = reviewTrade(false, { 0: "是" });
  assert.match(r.title, /暂停付款/);
  assert.match(r.report, /另一台可信设备/);
});
test("全否仍需核实，导出保留每条核对事项", () => {
  const r = reviewTrade(false, no);
  assert.equal(r.pending.length, 0);
  assert.equal(r.report.match(/〔否〕/g)?.length, 5);
  assert.match(r.report, /无法判定交易安全/);
  assert.match(r.title, /独立核实/);
});
test("已汇款无论作答情况均提示止付、平台申诉、报警和追款风险", () => {
  for (const answers of [{}, no, { 1: "是" } as const]) {
    const r = reviewTrade(true, answers);
    assert.match(r.report, /止付.*申诉.*报案.*未必能追回/);
  }
});
