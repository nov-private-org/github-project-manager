import { test } from "node:test";
import assert from "node:assert/strict";
import { noiseSummary as sum, importNoise } from "../src/fieldkit/noise";
const row = {
  date: "2026-05-12",
  start: "23:40",
  end: "00:20",
  category: "说话或音乐",
  impact: "难以入睡",
  note: "示例",
};
test("跨午夜、嵌套、部分重叠、相邻时段按并集分日", () => {
  const other = { ...row, date: "2026-05-13", start: "00:10", end: "00:30" };
  const result = sum([
    other,
    row,
    { ...other, start: "00:12", end: "00:16" },
    { ...other, start: "00:30", end: "00:45" },
  ]);
  assert.equal(result.covered, 65);
  assert.equal(result.raw, 79);
  assert.deepEqual(result.daily, [
    "2026-05-12　20 分钟",
    "2026-05-13　45 分钟",
  ]);
  assert.match(result.text, /次日/);
  assert.equal(sum([{ ...row, end: "00:00" }]).daily.length, 1);
});
test("备份可恢复、重复导入幂等、冲突拒绝", () => {
  const data = sum([row]);
  assert.deepEqual(importNoise(data.backup, []), [row]);
  assert.deepEqual(importNoise(data.backup, [row]), [row]);
  assert.throws(
    () => importNoise(data.backup, [{ ...row, note: "其他" }]),
    /冲突/,
  );
  assert.throws(() => sum([row, row]), /重复/);
});
test("拒绝非法日期、空段、未知枚举、超长或多余字段", () => {
  for (const bad of [
    { date: "2026-02-29" },
    { start: "25:00" },
    { end: row.start },
    { impact: "" },
    { category: "陌生" },
    { note: "文".repeat(181) },
    { address: "不应出现" },
  ])
    assert.throws(() => sum([{ ...row, ...bad }]));
});
test("严格限制备份格式、大小和数量", () => {
  for (const text of [
    "[]",
    "x",
    "{}",
    "噪".repeat(350000),
    JSON.stringify({ format: "noise-diary-v1", records: Array(301).fill(row) }),
  ])
    assert.throws(() => importNoise(text, []));
});
