import test from "node:test";
import assert from "node:assert/strict";
import { courseKey, compareCourses, curriculumReport } from "../src/fieldkit/curricula";
test("章节标识、大小写、空白及重复行", () => {
  const r = compareCourses(
    "\n第一章：构图\r\n02. 构图\r第3节 ＨＤＲ   实践",
    "01、构图\nLesson 2: hdr 实践",
  );
  assert.equal(r.shared.length, 2);
  assert.equal(r.shared[0].a.line, 2);
  assert.deepEqual(r.shared[0].a.repeats, [3]);
  assert.match(curriculumReport(r), /重复行 3/);
});
test("保留年份、版本、符号和标题中的数字", () => {
  for (const s of [
    "2025 年实务",
    "3.14",
    "3d 打印",
    "c++",
    "chapter 1a",
    "第一个例子",
  ])
    assert.equal(courseKey(s), s);
  const r = compareCourses("3d\nc++\n构图", "2d\nc#\n构图实践");
  assert.equal(r.shared.length, 0);
  assert.equal(r.onlyA.length, 3);
  assert.equal(r.onlyB.length, 3);
});
test("关键词字面包含，去重后分母，未命中与证据", () => {
  const r = compareCourses(
    "C++入门\nＣ＋＋入门\n构图",
    "构图\n剪辑",
    "C++，c++；剪辑\n夜景",
  );
  assert.equal(r.coverage.length, 3);
  assert.equal(r.coverage[0].a.total, 1);
  assert.equal(r.coverage[1].b.samples[0].line, 2);
  assert.equal(r.coverage[2].b.total, 0);
  assert.equal(r.keywordSummary, "关键词覆盖　甲 1/3 · 乙 1/3");
});
test("拒绝空白、只有章节号、超长和无效关键词", () => {
  for (const input of [
    "",
    "  ",
    "第一章：",
    "x".repeat(501),
    "a\n".repeat(10001),
    "a".repeat(250001),
  ])
    assert.throws(() => compareCourses(input, "b"));
  for (const query of [
    "，",
    "a".repeat(51),
    Array.from({ length: 31 }, (_, i) => i).join(","),
  ])
    assert.throws(() => compareCourses("a", "b", query));
});
test("万条长目录对比保留完整导出和有限关键词示例", () => {
  const s = Array.from({ length: 10000 }, (_, i) => "练习" + i).join("\n");
  const r = compareCourses(s, s, "练习");
  assert.equal(r.shared.length, 10000);
  assert.equal(r.coverage[0].a.samples.length, 3);
  assert.match(curriculumReport(r), /第 10000 行「练习9999」/);
});
test("章节前缀不得误合并课堂等原词", () => {
  const result = compareCourses(
    "第一课堂教学设计",
    "第二课堂教学设计",
    "第二课堂",
  );
  assert.equal(result.shared.length, 0);
  assert.equal(result.coverage[0].b.total, 1);
  for (const s of [
    "第1课教学",
    "第三课时安排",
    "第一章概述",
    "chapter 1.2 练习",
  ])
    assert.equal(courseKey(s), s);
  for (const s of [
    "第1课时：练习",
    "第一讲—练习",
    "第二章 练习",
    "Lesson 1. 练习",
    "02、练习",
  ])
    assert.equal(courseKey(s), "练习");
  for (const s of ["第1节", "Chapter 1", "第三课时"])
    assert.throws(() => compareCourses(s, "练习"), /只有编号/);
});
