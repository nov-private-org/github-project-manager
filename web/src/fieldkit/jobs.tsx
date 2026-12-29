import React, { useState } from "react";
import { copy, download } from "./utils";

export type Job = {
  title: string;
  url: string;
  deadline: string;
  route: string;
};
const blank = (): Job => ({
  title: "",
  url: "",
  deadline: "",
  route: "待确认",
});
function localDay() {
  const now = new Date();
  return new Date(now.getTime() - now.getTimezoneOffset() * 60000)
    .toISOString()
    .slice(0, 10);
}
function day(s: string) {
  const date = new Date(s + "T00:00:00Z");
  if (
    !/^\d{4}-\d{2}-\d{2}$/.test(s) ||
    !Number.isFinite(+date) ||
    date.toISOString().slice(0, 10) !== s
  )
    throw Error("日期无效，请检查年月日");
  return +date / 86400000;
}
export function jobKey(link: string) {
  if (!/^https?:\/\/[^/\s]/i.test(link.trim()) || /\s/.test(link.trim()))
    throw Error("请填写完整的 http 或 https 岗位链接");
  let u: URL;
  try {
    u = new URL(link.trim());
  } catch {
    throw Error("岗位链接无效");
  }
  if (u.username || u.password) throw Error("链接不能包含登录凭据");
  for (const key of Array.from(u.searchParams.keys()))
    if (/^(utm_.*|gclid|fbclid|msclkid)$/i.test(key))
      u.searchParams.delete(key);
  u.searchParams.sort();
  return u.host + u.pathname.replace(/\/$/, "") + u.search + u.hash;
}
export function reviewJobs(rows: Job[], date: string) {
  const today = day(date);
  const groups = new Map<string, number[]>();
  if (!rows.length) throw Error("请添加岗位");
  const checked = rows.map((row, i) => {
    try {
      const key = jobKey(row.url);
      const group = groups.get(key) ?? [];
      group.push(i + 1);
      groups.set(key, group);
      const days = row.deadline ? day(row.deadline) - today : null;
      const timing =
        days === null
          ? "截止日未知，请查官网"
          : days < 0
            ? "已过期"
            : days === 0
              ? "今天截止，核对具体时间与时区"
              : "距截止还有 " + days + " 天";
      const action = (
        {
          待确认: "先确认自投是否影响内推",
          计划内推: "等内推人确认后再投",
          可自投: "核对官网仍在招后自投",
          已自投: "避免重复投递，内推前说明已投",
          已内推: "跟进内推结果，避免再自投",
        } as Record<string, string>
      )[row.route];
      if (!action) throw Error("请选择投递渠道");
      return { row, group, days, timing, action };
    } catch (e) {
      throw Error("第 " + (i + 1) + " 条：" + (e as Error).message);
    }
  });
  const list = checked.map(({ row, group, days, timing, action }, i) => {
    const other = group[0] === i + 1 ? group[1] : group[0];
    const expired = days !== null && days < 0;
    return [
      String(i + 1) + ". " + (row.title.trim() || new URL(row.url).hostname),
      other ? "疑似与第 " + other + " 条重复，请合并核对" : "",
      [row.deadline, timing].filter(Boolean).join(" · "),
      row.route +
        " · " +
        (other
          ? "暂停投递，先核实同一岗位的投递和内推记录" +
            (expired ? "，并核对是否延期" : "")
          : expired
            ? "暂停投递，核对是否延期"
            : action),
      row.url.trim(),
    ]
      .filter(Boolean)
      .join("\n");
  });
  return (
    "投递核对单 · " +
    date +
    "\n共 " +
    rows.length +
    " 条，疑似重复 " +
    (rows.length - groups.size) +
    " 条\n仅按所填信息核对，未联网查询。\n\n" +
    list.join("\n\n")
  );
}
export default function Jobs() {
  const [rows, setRows] = useState<Job[]>([blank()]);
  const [date, setDate] = useState(localDay);
  const [notice, setNotice] = useState("");
  function change(next: Job[]) {
    setRows(next);
    setNotice("");
  }
  let report = "",
    error = "";
  try {
    report = reviewJobs(rows, date);
  } catch (e) {
    error = (e as Error).message;
  }
  const empty =
    rows.length === 1 && !rows[0].url && !rows[0].title && !rows[0].deadline;
  return (
    <React.Fragment>
      <section className="panel">
        <h2>投递前核对</h2>
        <p className="muted">
          粘贴岗位链接，手动填入官网截止日和投递渠道。仅本地检查，不会访问网站或代投。请勿粘贴含个人令牌的链接。
        </p>
        <label>
          核对日期
          <input
            type="date"
            value={date}
            onChange={(e) => {
              setDate(e.target.value);
              setNotice("");
            }}
          />
        </label>
        <div className="actions">
          <button
            type="button"
            className="secondary"
            onClick={() => {
              const example = {
                title: "示例银行 · 后端开发",
                url: "https://example.org/jobs/78",
                deadline: localDay(),
                route: "计划内推",
              };
              setDate(localDay());
              change([
                ...(empty ? [] : rows),
                example,
                {
                  ...example,
                  url: example.url + "?utm_source=group",
                  route: "待确认",
                },
              ]);
            }}
          >
            加入两条示例
          </button>
          <button
            type="button"
            className="secondary"
            onClick={() => {
              change([blank()]);
              setDate(localDay());
            }}
          >
            清空
          </button>
        </div>
      </section>
      {rows.map((r, i) => {
        function edit(p: Partial<Job>) {
          change(rows.map((v, j) => (i === j ? { ...v, ...p } : v)));
        }
        return (
          <section className="panel" key={i}>
            <h3>岗位 {i + 1}</h3>
            <label>
              岗位链接（必填）
              <input
                type="url"
                placeholder="https://…"
                value={r.url}
                onChange={(e) => edit({ url: e.target.value })}
              />
            </label>
            <label>
              公司及岗位名（选填）
              <input
                value={r.title}
                onChange={(e) => edit({ title: e.target.value })}
              />
            </label>
            <div className="grid">
              <label>
                截止日期（可留空）
                <input
                  type="date"
                  value={r.deadline}
                  onChange={(e) => edit({ deadline: e.target.value })}
                />
              </label>
              <label>
                投递渠道
                <select
                  value={r.route}
                  onChange={(e) => edit({ route: e.target.value })}
                >
                  {["待确认", "计划内推", "可自投", "已自投", "已内推"].map(
                    (s) => (
                      <option key={s}>{s}</option>
                    ),
                  )}
                </select>
              </label>
            </div>
            {rows.length > 1 && (
              <button
                type="button"
                className="secondary"
                onClick={() => change(rows.filter((_, j) => j !== i))}
              >
                移除岗位 {i + 1}
              </button>
            )}
          </section>
        );
      })}
      <section className="panel">
        <button type="button" onClick={() => change([...rows, blank()])}>
          ＋ 添加岗位
        </button>
        <p className="muted">
          忽略常见广告追踪参数，保留岗位编号、内推参数和页面片段。不同链接仍可能指向同一岗位。
        </p>
        {error && !empty && (
          <p role="alert" className="error">
            {error}
          </p>
        )}
        {report && (
          <>
            <div
              className="result"
              style={{ whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}
            >
              {report}
            </div>
            <div className="actions">
              <button
                type="button"
                onClick={async () =>
                  setNotice(
                    (await copy(report))
                      ? "核对单已复制"
                      : "复制失败，请长按结果选取文字",
                  )
                }
              >
                复制核对单
              </button>
              <button
                type="button"
                className="secondary"
                onClick={() => download("投递核对-" + date + ".txt", report)}
              >
                下载文本
              </button>
            </div>
            <p role="status">{notice}</p>
          </>
        )}
      </section>
    </React.Fragment>
  );
}
