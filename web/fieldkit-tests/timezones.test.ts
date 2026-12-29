import { test } from "node:test";
import assert from "node:assert/strict";
import { convertWindow, exampleTime, type Spec } from "../src/fieldkit/timezones";
const convert = (patch: Partial<Spec>) =>
  convertWindow({ ...exampleTime, ...patch }, "Asia/Shanghai");
test("美西当地明天只换算成日期窗口，不引用上一条公告具体时刻", () => {
  const result = convert({});
  assert.equal(
    new Date(result.start).toISOString(),
    "2026-12-29T08:00:00.000Z",
  );
  assert.equal(result.end - result.start, 24 * 3600000);
  assert.match(result.text, /2026-12-29 16:00 .*2026-12-30 16:00/);
  assert.doesNotMatch(result.text, /2026-12-30 08:00/);
});
test("仅日期可跨年，春秋两次时钟调整保持自然日", () => {
  assert.match(convert({ date: "2026-12-31" }).text, /2027-01-02 16:00/);
  for (const [date, h] of [
    ["2026-03-08", 23],
    ["2026-11-01", 25],
  ] as const) {
    const r = convert({ mode: "day", date });
    assert.equal((r.end - r.start) / 3600000, h);
  }
});
test("跳时与重复时刻不擅自解释，不接受不存在的日期", () => {
  for (const [date, time, expected] of [
    ["2026-03-08", "02:30", /跳过/],
    ["2026-11-01", "01:30", /两次/],
    ["2026-02-29", "12:30", /日期/],
    ["2026-07-25", "24:00", /时刻/],
  ] as const)
    assert.throws(() => convert({ mode: "exact", date, time }), expected);
  assert.throws(() => convert({ name: " " }), /简称/);
  assert.throws(() => convert({ from: "bad" as Spec["from"] }), /时区/);
});
test("明确时刻与最晚时间分开，半小时时区与夏令时转换正确", () => {
  const by = convert({ mode: "by", time: "16:00" });
  assert.match(by.text, /最晚 2026-12-29 08:00/);
  assert.match(
    convert({ mode: "exact", date: "2026-06-10", time: "16:00" }).text,
    /2026-06-11 07:00/,
  );
  const r = convertWindow(
    { ...exampleTime, mode: "exact", from: "UTC", time: "10:35" },
    "Asia/Kolkata",
  );
  assert.match(r.text, /2026-12-28 16:05 \(UTC\+05:30\)/);
  assert.equal(r.start, r.end);
});
