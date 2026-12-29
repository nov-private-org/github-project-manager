import { useState } from "react";
import { download } from "./utils";

const example = [
  "第一章：认识光线\n第2课  构图基础\n03. 手机剪辑\n第4节 构图基础\n第5课 HDR 实践",
  "01、构图基础\n第二节：认识光线\n第3节 人像调色\n4. ｈｄｒ 实践",
  "构图，剪辑，人像，夜景",
];
const limit = 250000;
const rules =
  "逐行比较。只移除有空格或标点分隔的章节编号，例如「第一章：」「Lesson 2 」「01、」「1. 」。仅有编号的行请补充标题。统一全角英数标点、大小写和连续空白，保留正文标点。去重与共同项要求处理后标题完全一致；关键词按连续字面片段查找。";
const caution =
  "仅供内部选课。标题可能重名，关键词可能误中或漏掉同义表达。命中不代表讲解深度、质量或实际掌握程度。";
export function foldTitle(s: string) {
  return s
    .normalize("NFC")
    .replace(/[！-～]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 65248))
    .trim()
    .replace(/\s+/gu, " ")
    .toLowerCase();
}
export function courseKey(s: string) {
  const value = foldTitle(s);
  // Keep bare years, decimal numbers, version names and leading numbers in the title.
  return value
    .replace(
      /^(?:第 *[零〇一二三四五六七八九十百千万两0-9]+ *(?:课时|[章节讲课])|(?:chapter|lesson) +\d{1,4})(?=$|[ :、\-—]|\.(?!\d)) *(?:[:、\-—]|\.(?!\d))? */u,
      "",
    )
    .replace(/^(?:\d{1,3}、 *|\d{1,3}\.(?: +|$))/u, "")
    .trim();
}
type Entry = { key: string; raw: string; line: number; repeats: number[] };
function parseList(text: string, name: string) {
  if (text.length > limit) throw Error(`${name}超过 25 万字符，请分批比较。`);
  const byKey = new Map<string, Entry>();
  let count = 0;
  const lines = text.split(/\r\n?|\n/);
  for (let i = 0; i < lines.length; i++) {
    const raw = lines[i].trim();
    if (!raw) continue;
    if (++count > 10000) throw Error(`${name}最多支持一万条非空标题。`);
    if (raw.length > 500)
      throw Error(`${name}第 ${i + 1} 行超过 500 字，请每行只放一个标题。`);
    const key = courseKey(raw);
    if (!key) throw Error(`${name}第 ${i + 1} 行只有编号，请补充标题。`);
    const prev = byKey.get(key);
    if (prev) prev.repeats.push(i + 1);
    else byKey.set(key, { key, raw, line: i + 1, repeats: [] });
  }
  if (!byKey.size) throw Error(`请填写${name}，每行一个标题。`);
  return { byKey, count };
}
function findHits(list: Entry[], keyword: string) {
  let total = 0;
  const samples: Entry[] = [];
  for (const item of list)
    if (item.key.includes(keyword)) {
      total++;
      if (samples.length < 3) samples.push(item);
    }
  return { total, samples };
}
export function compareCourses(left: string, right: string, query = "") {
  const a = parseList(left, "目录甲"),
    b = parseList(right, "目录乙");
  if (query.length > 2000) throw Error("关键词输入最多 2000 字。");
  const words = [
    ...new Set(
      query
        .split(/[,，、;；\r\n]/u)
        .map(foldTitle)
        .filter(Boolean),
    ),
  ];
  if (query.trim() && !words.length)
    throw Error("请填写有效关键词，或清空关键词栏。");
  if (words.length > 30 || words.some((w) => w.length > 50))
    throw Error("最多填写 30 个不同关键词，每个不超过 50 字。");
  const A = [...a.byKey.values()],
    B = [...b.byKey.values()];
  const shared: { a: Entry; b: Entry }[] = [],
    onlyA: Entry[] = [];
  for (const item of A) {
    const other = b.byKey.get(item.key);
    if (other) shared.push({ a: item, b: other });
    else onlyA.push(item);
  }
  const onlyB = B.filter((item) => !a.byKey.has(item.key));
  const coverage = words.map((word) => ({
    word,
    a: findHits(A, word),
    b: findHits(B, word),
  }));
  return {
    summary: `甲 ${a.count} 行，去重后 ${A.length} 项 · 乙 ${b.count} 行，去重后 ${B.length} 项\n共同 ${shared.length} 项 · 仅甲 ${onlyA.length} 项 · 仅乙 ${onlyB.length} 项`,
    keywordSummary: words.length
      ? `关键词覆盖　甲 ${coverage.filter((x) => x.a.total).length}/${words.length} · 乙 ${coverage.filter((x) => x.b.total).length}/${words.length}`
      : "",
    shared,
    onlyA,
    onlyB,
    coverage,
  };
}
function ref(x: Entry) {
  return (
    `第 ${x.line} 行「${x.raw}」` +
    (x.repeats.length ? `（重复行 ${x.repeats.join("、")}）` : "")
  );
}
function hits(h: ReturnType<typeof findHits>) {
  return h.total
    ? `${h.total} 项 · ${h.samples.map((x) => `第 ${x.line} 行「${x.raw}」`).join("、")}${h.total > 3 ? " 等" : ""}`
    : "未命中";
}
export function sectionsOf(r: ReturnType<typeof compareCourses>) {
  return [
    ...(r.coverage.length
      ? [
          {
            title: "关键词依据（每侧最多列三例）",
            rows: r.coverage.map(
              (x) => `「${x.word}」\n甲　${hits(x.a)}\n乙　${hits(x.b)}`,
            ),
          },
        ]
      : []),
    {
      title: "共同标题",
      rows: r.shared.map(
        (x) => `匹配文本　${x.a.key}\n甲　${ref(x.a)}\n乙　${ref(x.b)}`,
      ),
    },
    { title: "仅甲有的标题", rows: r.onlyA.map((x) => ref(x)) },
    { title: "仅乙有的标题", rows: r.onlyB.map((x) => ref(x)) },
  ];
}
export function curriculumReport(r: ReturnType<typeof compareCourses>) {
  return [
    "课程目录对比",
    r.summary,
    r.keywordSummary,
    rules,
    caution,
    ...sectionsOf(r).map((s) => s.title + "\n" + (s.rows.join("\n\n") || "无")),
  ]
    .filter(Boolean)
    .join("\n\n");
}
function List({ title, rows }: { title: string; rows: string[] }) {
  const [page, setPage] = useState(0);
  const pages = Math.ceil(rows.length / 15);
  return (
    <section className="panel">
      <h3>
        {title} · {rows.length}
      </h3>
      {rows.slice(page * 15, page * 15 + 15).map((line, i) => (
        <p key={i} style={{ whiteSpace: "pre-wrap" }}>
          {line}
        </p>
      ))}
      {!rows.length && <p className="muted">无</p>}
      {pages > 1 && (
        <div className="actions">
          <button
            className="secondary"
            disabled={!page}
            onClick={() => setPage(page - 1)}
          >
            上一页
          </button>
          <span>
            {page + 1} / {pages}
          </span>
          <button
            className="secondary"
            disabled={page === pages - 1}
            onClick={() => setPage(page + 1)}
          >
            下一页
          </button>
        </div>
      )}
    </section>
  );
}
export default function Curricula() {
  const [values, setValues] = useState(["", "", ""]);
  const [result, setResult] = useState<ReturnType<
    typeof compareCourses
  > | null>(null);
  const [error, setError] = useState("");
  function replace(next: string[]) {
    setValues(next);
    setResult(null);
    setError("");
  }
  function field(i: number, label: string, placeholder: string) {
    return (
      <label>
        {label}
        <textarea
          rows={i === 2 ? 2 : 8}
          value={values[i]}
          placeholder={placeholder}
          onChange={(e) =>
            replace(values.map((v, k) => (k === i ? e.target.value : v)))
          }
        />
      </label>
    );
  }
  function run() {
    try {
      setResult(compareCourses(values[0], values[1], values[2]));
      setError("");
    } catch (e) {
      setResult(null);
      setError(e instanceof Error ? e.message : "请检查输入。");
    }
  }
  return (
    <>
      <section className="panel">
        <h2>对比两份自有目录</h2>
        <p className="muted">
          每行一个标题，每份最多一万行有效标题、25
          万字符。只在本页处理，离开前请下载结果。
        </p>
        <div className="actions">
          <button className="secondary" onClick={() => replace(example)}>
            载入虚构示例
          </button>
          <button className="secondary" onClick={() => replace(["", "", ""])}>
            清空
          </button>
        </div>
        <div className="grid">
          {field(0, "目录甲", "第一章：认识光线")}
          {field(1, "目录乙", "01、构图基础")}
        </div>
        {field(
          2,
          "所需关键词（选填，逗号或换行分隔，最多 30 个）",
          "构图，剪辑，夜景",
        )}
        <p className="muted">{rules}</p>
        <div className="actions">
          <button onClick={run}>对比目录</button>
          {result && (
            <button
              className="secondary"
              onClick={() =>
                download("课程目录对比.txt", curriculumReport(result))
              }
            >
              下载完整报告
            </button>
          )}
        </div>
        {error && (
          <p role="alert" className="error">
            {error}
          </p>
        )}
        {result && (
          <div className="result" role="status">
            {result.summary}
            {result.keywordSummary && "\n" + result.keywordSummary}
          </div>
        )}
        <p className="muted">{caution}</p>
      </section>
      {result && sectionsOf(result).map((s) => <List key={s.title} {...s} />)}
    </>
  );
}
