import { test } from "node:test";
import assert from "node:assert/strict";
import { liveMetrics as m, liveReview } from "../src/fieldkit/live";
test("时长折算与百分点变化", () => {
  const a = m(["60", "1200", "180", "48", "4320"]);
  const b = m(["90", "1500", "255", "45", "4050"]);
  const r = liveReview(a, b);
  assert.equal(b.hour, 2700);
  assert.deepEqual(r.rows[7], ["成交转化率", "4%", "3%", "-1 个百分点"]);
  assert.match(r.text, /优先检查成交转化/);
  assert.match(r.text, /下一场实验/);
});
test("零观看不虚构转化", () => {
  const a = m(["10", "0", "0", "0", "0"]);
  assert.equal(a.conversion, null);
  assert.doesNotMatch(liveReview(a, a).text, /NaN|Infinity/);
  assert.match(liveReview(a, a).focus, /基线/);
});
test("拒绝不完整或矛盾数据", () => {
  for (const s of [
    "0 1 0 0 0",
    "1 0 1 0 0",
    "1 2 0 3 0",
    "1 1 0 0 1",
    "1 1 1 1 -1",
    "1 1 1 1 1.001",
    "1 1.2 0 0 0",
    "1 2",
  ])
    assert.throws(() => m(s.split(" ")));
});
test("互动下降和每小时成交额实验", () => {
  const a = m(["10", "10", "2", "1", "1.99"]);
  const b = m(["10", "10", "1", "1", "2"]);
  assert.match(liveReview(a, b).focus, /互动/);
  assert.match(liveReview(b, a).focus, /每小时/);
});
