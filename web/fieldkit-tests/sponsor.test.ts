import { test } from "node:test";
import assert from "node:assert/strict";
import { sponsorRecords, summarizeDeals as calc, type Deal } from "../src/fieldkit/sponsor";
const first: Deal = {
  brand: "ABC",
  project: "A1",
  quote: "500",
  signed: "100",
  paid: "100",
  refund: "0",
  cost: "10",
  work: "2",
  talk: "1",
};
test("报价和未收款不计入现金，未成交投入计入小时回报", () => {
  const r = calc([
    first,
    { ...first, project: "A2", signed: "0", paid: "0" },
    { ...first, project: "A3", paid: "0" },
  ]);
  assert.equal(r.net, 10000);
  assert.equal(r.repeats, 0);
  assert.equal(r.total.due, 10000);
  assert.match(r.text, /小时回报 ¥7.78/);
  assert.match(r.text, /仅报价/);
  assert.match(r.text, /签约未收/);
});
test("复购按同品牌不同有效项目判定，部分回款与全退款分开", () => {
  const partial = {
    ...first,
    brand: " ａbc ",
    project: "A2",
    paid: "40",
    refund: "20",
  };
  assert.equal(calc([first, partial]).repeats, 1);
  assert.equal(calc([first, { ...partial, brand: "其他" }]).repeats, 0);
  assert.equal(calc([first, { ...partial, refund: "40" }]).repeats, 0);
  assert.throws(() => calc([first, { ...partial, project: "a1 " }]), /重复/);
});
test("超收与待收分别统计，金额精确到分", () => {
  const r = calc([
    { ...first, paid: "99.90" },
    { ...first, project: "A2", paid: "100.20" },
  ]);
  assert.equal(r.total.due, 10);
  assert.equal(r.total.over, 20);
  assert.equal(r.net, 20010);
  assert.match(r.text, /超收待核/);
});
test("零工时、负净收益和非法输入", () => {
  const r = calc([{ ...first, work: "0", talk: "0", cost: "120" }]);
  assert.equal(r.margin, -2000);
  assert.match(r.text, /未计算/);
  assert.doesNotMatch(r.text, /NaN|Infinity/);
  for (const d of [
    { brand: " " },
    { project: "" },
    { signed: "0" },
    { refund: "101" },
    { cost: "-1" },
    { work: "2.003" },
    { talk: "NaN" },
    { paid: "" },
  ])
    assert.throws(() => calc([{ ...first, ...d }]));
});
test("拒绝不可见字符造成重复计收或误判复购，备份沿用相同规则", () => {
  const duplicate = { ...first, project: "A1\u200b" };
  assert.throws(
    () => calc([first, duplicate]),
    /第 2 条的项目编号或名称含不可见字符/,
  );
  assert.throws(
    () => sponsorRecords([first, duplicate]),
    /第 2 条的项目编号或名称含不可见字符/,
  );
  assert.throws(
    () => sponsorRecords([{ ...first, brand: "\ufeffABC" }]),
    /品牌含不可见字符/,
  );
});
