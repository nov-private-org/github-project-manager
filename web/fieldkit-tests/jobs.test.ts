import { test } from "node:test";
import assert from "node:assert/strict";
import { jobKey, reviewJobs } from "../src/fieldkit/jobs.tsx";
const row = {
  title: "开发",
  url: "https://EXAMPLE.org/jobs/?id=2&utm_source=x",
  deadline: "2026-01-01",
  route: "计划内推",
};
test("保留岗位编号和页面路由，忽略广告参数", () => {
  assert.equal(jobKey(row.url), jobKey("https://example.org/jobs?id=2"));
  assert.notEqual(jobKey(row.url), jobKey("https://example.org/jobs?id=3"));
  assert.notEqual(jobKey(row.url + "#a"), jobKey(row.url + "#b"));
  assert.match(reviewJobs([row, row], row.deadline), /与第 1 条重复/);
});
test("识别过期、当日、未来与未知日期及内推冲突", () => {
  assert.match(reviewJobs([row], "2026-01-02"), /已过期/);
  assert.match(
    reviewJobs([row], row.deadline),
    /今天截止.*\n计划内推 · 等内推人/,
  );
  assert.match(reviewJobs([row], "2025-12-31"), /还有 1 天/);
  assert.match(
    reviewJobs([{ ...row, deadline: "", route: "已自投" }], row.deadline),
    /截止日未知.*\n已自投 · 避免重复/,
  );
});
test("拒绝非法日期和不安全链接", () => {
  assert.throws(() =>
    reviewJobs([{ ...row, deadline: "2026-02-29" }], row.deadline),
  );
  for (const url of ["javascript:void(0)", "https://usr:pwd@example.org", ""])
    assert.throws(() => jobKey(url));
});
test("重复组首条也暂停投递，未重复岗位保留自投建议", () => {
  const direct = { ...row, route: "可自投" };
  for (const route of ["已内推", "待确认", "已自投"]) {
    const second = { ...row, url: "https://example.org/jobs?id=2", route };
    for (const group of [
      [direct, second],
      [second, direct],
      [direct, direct, second],
    ]) {
      const result = reviewJobs(group, row.deadline);
      assert.doesNotMatch(result, /仍在招后自投/);
      assert.equal(result.match(/暂停投递/g)?.length, group.length);
      assert.equal(result.match(/疑似与第/g)?.length, group.length);
    }
  }
  assert.match(reviewJobs([direct], row.deadline), /仍在招后自投/);
});
