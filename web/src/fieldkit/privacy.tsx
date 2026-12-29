import React, { useState, useMemo } from "react";
import { download, copy } from "./utils";

const example =
  "小陈：您好，我是林小雨，电话 138 0000 0000。\n客服：林小雨，补发确认函发到 rain@example.org 可以吗？\n小陈：可以，原手机号是 +86 13800000000。\n客服备注：示例证件 11000019900101000X，示例卡号 6200 0000 0000 0000。";

type Hit = { start: number; end: number; kind: string; key: string };
const fold = (s: string) =>
  s
    .replace(/[＂-～]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xfee0))
    .replace(/　/g, " ");

export function redact(source: string, custom = "") {
  const text = fold(source);
  const terms = [
    ...new Set(
      fold(custom)
        .split(/[\n,、;；]/)
        .map((x) => x.trim())
        .filter(Boolean),
    ),
  ];
  if (
    source.length > 30000 ||
    terms.length > 50 ||
    terms.some((x) => x.length > 80)
  ) {
    return {
      error: "每批最多 3 万字符、50 个自定义词，每个词最多 80 字。请分批处理。",
      output: "",
      count: 0,
      stats: {},
    };
  }
  const hits: Hit[] = [];
  function add(start: number, raw: string, kind: string, key = raw) {
    hits.push({ start, end: start + raw.length, kind, key });
  }
  for (const m of text.matchAll(
    /[\w.!#$%&'*+/=?^_\x60{|}~-]{1,100}@[a-z\d-]+(?:\.[a-z\d-]+)+/gi,
  )) {
    add(m.index, m[0], "邮箱", m[0].toLowerCase());
  }
  // 保留原文偏移，只归一化同一行内的空白与连接符，避免跨消息拼号。
  const numericText = text
    .replace(/[\p{Zs}\t]/gu, " ")
    .replace(/[‐‑‒–—−﹣]/g, "-");
  const mobile = /(?:\+?86[ -]*)?1[3-9]\d[ -]*\d{4}[ -]*\d{4}/.source;
  for (const m of numericText.matchAll(
    new RegExp("(?<!\\d)" + mobile + "(?!\\d)", "g"),
  )) {
    add(m.index, m[0], "手机", m[0].replace(/\D/g, "").slice(-11));
  }
  const mobileList = new RegExp("^" + mobile + "(?:[ -]+" + mobile + ")*$");
  for (const m of numericText.matchAll(
    /(?<!\d)\d(?:[ -]*\d){11,}(?:[ -]*[Xx])?(?!\d)/g,
  )) {
    if (mobileList.test(m[0])) continue;
    const key = m[0].replace(/[ -]/g, "").toUpperCase();
    const kind =
      /^\d{6}(?:19|20)\d{9}[\dX]$/.test(key) ||
      /^\d{8}(?:0[1-9]|1[0-2])(?:0[1-9]|[12]\d|3[01])\d{3}$/.test(key)
        ? "身份证"
        : key.length <= 19
          ? "疑似银行卡"
          : "长号码";
    add(m.index, m[0], kind, key);
  }
  const termsPattern = terms
    .sort((a, b) => b.length - a.length)
    .map((s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"))
    .join("|");
  if (termsPattern) {
    for (const m of text.matchAll(
      new RegExp("(?=(" + termsPattern + "))", "gu"),
    ))
      add(m.index, m[1], "自定义");
  }
  // 先合并原文中的交叠区间，防止替换后再次匹配代号，或只遮住部分号码。
  hits.sort((a, b) => a.start - b.start || b.end - a.end);
  const spans: Hit[] = [];
  for (const hit of hits) {
    const last = spans.at(-1);
    if (!last || hit.start >= last.end) spans.push(hit);
    else if (hit.end > last.end) {
      last.end = hit.end;
      last.kind = "重叠";
    }
  }
  const ids = new Map<string, string>();
  const serial = new Map<string, number>();
  const stats: Record<string, number> = {};
  const existing = new Set(text.match(/【[^【】\n]{1,20}】/g));
  let output = "",
    cursor = 0;
  for (const { start, end, kind, key } of spans) {
    const identity =
      kind + "|" + (kind === "重叠" ? text.slice(start, end) : key);
    if (!ids.has(identity)) {
      let n = serial.get(kind) ?? 0;
      do {
        n++;
      } while (existing.has("【" + kind + n + "】"));
      serial.set(kind, n);
      ids.set(identity, "【" + kind + n + "】");
    }
    stats[kind] = (stats[kind] ?? 0) + 1;
    output += source.slice(cursor, start) + ids.get(identity);
    cursor = end;
  }
  return {
    output: output + source.slice(cursor),
    count: spans.length,
    stats,
    error: "",
  };
}

export default function Privacy() {
  const [raw, setRaw] = useState("");
  const [rules, setRules] = useState("");
  const [checked, setChecked] = useState(false);
  const [notice, setNotice] = useState("");
  const result = useMemo(() => redact(raw, rules), [raw, rules]);
  function change(text: string, names: string) {
    setRaw(text);
    setRules(names);
    setChecked(false);
    setNotice("");
  }
  const ready = checked && result.count > 0;
  return (
    <React.Fragment>
      <section className="panel">
        <h2>聊天记录脱敏</h2>
        <p className="muted">
          仅在当前页面处理，不上传原文。请只粘贴获授权的内容。每批单独编号，同一信息使用相同代号。
        </p>
        <div className="actions">
          <button
            className="secondary"
            onClick={() => {
              if (!(raw || rules) || window.confirm("用虚构示例替换当前内容？"))
                change(example, "小陈、林小雨");
            }}
          >
            加载虚构示例
          </button>
          <button
            className="secondary"
            disabled={!raw && !rules}
            onClick={() => change("", "")}
          >
            清空全部
          </button>
        </div>
        <label>
          聊天原文
          <textarea
            rows={7}
            value={raw}
            spellCheck={false}
            autoComplete="off"
            placeholder="粘贴需要分享的对话"
            onChange={(e) => change(e.target.value, rules)}
          />
        </label>
        <label>
          补充姓名、地址、订单号等
          <textarea
            rows={2}
            value={rules}
            spellCheck={false}
            autoComplete="off"
            placeholder="每行一个，也可用顿号分隔"
            onChange={(e) => change(raw, e.target.value)}
          />
        </label>
        <p className="muted">
          自定义词精确匹配，重叠部分会合并。支持中国大陆手机号、邮箱、身份证和疑似银行卡号。长数字可能误判。
        </p>
      </section>
      <section className="panel">
        <h2>脱敏预览 · {result.count} 处</h2>
        {result.error ? (
          <p className="error" role="alert">
            {result.error}
          </p>
        ) : raw.trim() ? (
          <>
            <p className="muted">
              {Object.entries(result.stats)
                .map(([k, n]) => k + " " + n + " 处")
                .join(" · ") ||
                "未命中规则，暂不允许导出。可在上方补充自定义词。"}
            </p>
            <div
              className="result"
              style={{
                whiteSpace: "pre-wrap",
                overflowWrap: "anywhere",
                maxHeight: "50vh",
                overflowY: "auto",
              }}
            >
              {result.output}
            </div>
            <p>
              请逐行检查。昵称、住址、特殊格式号码和能推断身份的上下文可能仍有残留。复制后请注意剪贴板同步。
            </p>
            <label style={{ display: "flex", alignItems: "center", gap: 8 }}>
              <input
                type="checkbox"
                style={{ width: "auto" }}
                disabled={!result.count}
                checked={checked}
                onChange={(e) => setChecked(e.target.checked)}
              />
              我已核对预览，可以分享
            </label>
            <div className="actions">
              <button
                disabled={!ready}
                onClick={async () =>
                  setNotice(
                    (await copy(result.output))
                      ? "已复制脱敏文本"
                      : "复制失败，请长按预览手动复制",
                  )
                }
              >
                复制脱敏文本
              </button>
              <button
                disabled={!ready}
                className="secondary"
                onClick={() => download("脱敏记录.txt", result.output)}
              >
                下载文本
              </button>
            </div>
            <p role="status">{notice}</p>
          </>
        ) : (
          <p className="muted">输入原文或加载示例后，这里会显示替换结果。</p>
        )}
      </section>
    </React.Fragment>
  );
}
