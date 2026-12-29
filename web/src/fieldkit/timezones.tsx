import { useState } from "react";
import { download, copy } from "./utils";

const zones = {
  "America/Los_Angeles": "美西（洛杉矶）",
  "America/New_York": "美东（纽约）",
  "Asia/Shanghai": "北京",
  "Asia/Tokyo": "东京",
  "Europe/London": "伦敦",
  "Europe/Berlin": "柏林",
  "Asia/Kolkata": "印度",
  UTC: "UTC",
} as const;
type Zone = keyof typeof zones;
const kinds = {
  next: "只说了明天",
  day: "只给出日期",
  exact: "明确时刻",
  by: "最晚时刻",
} as const;
export type Spec = {
  name: string;
  date: string;
  time: string;
  from: Zone;
  mode: keyof typeof kinds;
};
const empty: Spec = {
  name: "",
  date: "",
  time: "",
  from: "America/Los_Angeles",
  mode: "next",
};
export const exampleTime: Spec = {
  ...empty,
  name: "Codex · Tibo 回复示例",
  date: "2026-12-28",
};
const MINUTE = 60000;
const DAY = 1440 * MINUTE;
const cache = new Map<Zone, Intl.DateTimeFormat>();
function parts(ms: number, zone: Zone) {
  let fmt = cache.get(zone);
  if (!fmt) {
    if (!Object.hasOwn(zones, zone)) throw Error("请选择有效时区。");
    fmt = new Intl.DateTimeFormat("en-CA", {
      timeZone: zone,
      calendar: "iso8601",
      numberingSystem: "latn",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    });
    cache.set(zone, fmt);
  }
  const c = Object.fromEntries(
    fmt.formatToParts(new Date(ms)).map((x) => [x.type, x.value]),
  );
  return c.year + "-" + c.month + "-" + c.day + "T" + c.hour + ":" + c.minute;
}
function utc(s: string) {
  if (!/^\d{4}-\d{2}-\d{2}T(?:[01]\d|2[0-3]):[0-5]\d$/.test(s))
    throw Error("请填写有效日期和时刻。");
  const ms = Date.parse(s + ":00Z");
  if (!Number.isFinite(ms) || new Date(ms).toISOString().slice(0, 16) !== s)
    throw Error("请检查日期和时刻。");
  return ms;
}
function pad(n: number) {
  return String(n).padStart(2, "0");
}
function inZone(t: number, zone: Zone) {
  const local = parts(t, zone);
  const offset = (utc(local) - t) / MINUTE;
  return (
    local.replace("T", " ") +
    " (UTC" +
    (offset >= 0 ? "+" : "−") +
    pad(Math.floor(Math.abs(offset) / 60)) +
    ":" +
    pad(Math.abs(offset) % 60) +
    ")"
  );
}
// Enumerate the offsets around the target date. Checking the round trip rejects both a skipped minute and a repeated minute.
function instant(wall: string, zone: Zone) {
  const local = utc(wall);
  const offsets = new Set(
    [-DAY, 0, DAY].map(
      (shift) => utc(parts(local + shift, zone)) - (local + shift),
    ),
  );
  const candidates = [...offsets]
    .map((off) => local - off)
    .filter((ms) => parts(ms, zone) === wall);
  if (!candidates.length)
    throw Error("当地因夏令时跳过了这个时刻。请核对公告，或用 UTC 输入。");
  if (candidates.length !== 1)
    throw Error("这个时刻在当地出现了两次。请确认 UTC 偏移并改用 UTC 输入。");
  return candidates[0];
}
export function convertWindow(spec: Spec, to: Zone) {
  if (!spec.name.trim() || spec.name.length > 60 || /[\r\n]/.test(spec.name))
    throw Error("请输入工具简称，限 60 字。");
  if (!/^(?:20\d\d)-\d\d-\d\d$/.test(spec.date))
    throw Error("请填写 2000 至 2099 年的有效日期。");
  if (!Object.hasOwn(kinds, spec.mode)) throw Error("请确认公告的时间精度。");
  const date = utc(spec.date + "T00:00");
  const dayOnly = spec.mode === "day" || spec.mode === "next";
  const localDay = (n: number) =>
    new Date(date + n * DAY).toISOString().slice(0, 10);
  const shift = spec.mode === "next" ? 1 : 0;
  const start = instant(
    dayOnly ? localDay(shift) + "T00:00" : spec.date + "T" + spec.time,
    spec.from,
  );
  const end = dayOnly
    ? instant(localDay(shift + 1) + "T00:00", spec.from)
    : start;
  const source =
    zones[spec.from] +
    " " +
    (spec.mode === "next"
      ? spec.date + " 发帖，假定“明天”指当地 " + localDay(1)
      : dayOnly
        ? spec.date
        : inZone(start, spec.from));
  const result = dayOnly
    ? inZone(start, to) + " 至 " + inZone(end, to) + " 前"
    : (spec.mode === "by" ? "最晚 " : "") + inZone(start, to);
  const note = dayOnly
    ? "按当地自然日换算，结束时刻不含在内。公告未确定具体时间。"
    : spec.mode === "by"
      ? "最晚时刻仅是上界，可能更早。"
      : "请核对公告原文与适用的账号范围。";
  const text = [
    spec.name.trim() + " · " + kinds[spec.mode],
    source,
    zones[to] + "时间",
    result,
    note,
  ].join("\n");
  return { start, end, text };
}
function zoneOptions() {
  return (Object.keys(zones) as Zone[]).map((z) => (
    <option value={z} key={z}>
      {zones[z]}
    </option>
  ));
}
const notice = "仅作时区换算。未读取账号、额度或到账状态，不会发送提醒。";
export default function Timezones() {
  const [spec, setSpec] = useState(empty);
  const [to, target] = useState<Zone>("Asia/Shanghai");
  const [items, store] = useState<Spec[]>([]);
  const [noticeText, say] = useState("");
  const [demo, example] = useState(false);
  function edit(change: Partial<Spec>) {
    setSpec({ ...spec, ...change });
    say("");
    example(false);
  }
  const dayOnly = spec.mode === "next" || spec.mode === "day";
  const list = items
    .map((item) => ({ ...convertWindow(item, to), item }))
    .sort((a, b) => a.start - b.start);
  let current: string;
  let valid = false;
  try {
    current = convertWindow(spec, to).text;
    valid = true;
  } catch (e) {
    current = (e as Error).message;
  }
  const report = () => [...list.map((r) => r.text), notice].join("\n\n");
  return (
    <>
      <section className="panel">
        <h2>按公告原意换算</h2>
        <p className="muted">
          {notice} 只写了「明天」时，先确认发帖人使用的当地日期和时区。
        </p>
        <div className="actions">
          <button
            onClick={() => {
              setSpec(exampleTime);
              target("Asia/Shanghai");
              example(true);
              say("");
            }}
          >
            看 Tibo 回复示例
          </button>
          <button className="secondary" onClick={() => edit(empty)}>
            清空输入
          </button>
        </div>
        {demo && (
          <div className="result">
            <p>“We will reset again tomorrow”</p>
            <p>
              原回复发布于北京时间 2026 年 12 月 29 日
              08:58。假设按美西时间解读，发帖日期为 12 月 28
              日。该回复没有给出几点，上一条公告的 4pm PST 不适用于这次。
            </p>
            <p>
              <a
                target="_blank"
                rel="noreferrer noopener"
                href="https://x.com/thsottiaux/status/2137714741552595054"
              >
                查看原回复 ↗
              </a>
            </p>
          </div>
        )}
        <label>
          工具简称
          <input
            value={spec.name}
            maxLength={60}
            placeholder="例如，编程助手"
            onChange={(e) => edit({ name: e.target.value })}
          />
        </label>
        <div className="grid">
          <label>
            公告怎么说
            <select
              value={spec.mode}
              onChange={(e) => edit({ mode: e.target.value as Spec["mode"] })}
            >
              {(Object.keys(kinds) as Spec["mode"][]).map((k) => (
                <option key={k} value={k}>
                  {kinds[k]}
                </option>
              ))}
            </select>
          </label>
          <label>
            公告使用的时区
            <select
              value={spec.from}
              onChange={(e) => edit({ from: e.target.value as Zone })}
            >
              {zoneOptions()}
            </select>
          </label>
          <label>
            {spec.mode === "next"
              ? "发帖日（按公告时区）"
              : "公告所指的当地日期"}
            <input
              type="date"
              value={spec.date}
              min="2000-01-01"
              max="2099-12-31"
              onChange={(e) => edit({ date: e.target.value })}
            />
          </label>
          {!dayOnly && (
            <label>
              公告时刻
              <input
                type="time"
                value={spec.time}
                onChange={(e) => edit({ time: e.target.value })}
              />
            </label>
          )}
          <label>
            统一换算到
            <select
              value={to}
              onChange={(e) => {
                target(e.target.value as Zone);
                say("");
              }}
            >
              {zoneOptions()}
            </select>
          </label>
        </div>
        <p className={valid ? "result" : "muted"} role="status">
          {current}
        </p>
        <button
          disabled={!valid || items.length >= 20}
          onClick={() => {
            const cleaned = {
              ...spec,
              name: spec.name.trim(),
              time: dayOnly ? "" : spec.time,
            };
            if (
              items.some((i) => JSON.stringify(i) === JSON.stringify(cleaned))
            ) {
              say("清单中已有这一项。");
              return;
            }
            store([...items, cleaned]);
            say("已加入清单。");
          }}
        >
          加入对照清单
        </button>
        {noticeText && <p role="status">{noticeText}</p>}
      </section>
      <section className="panel">
        <h2>重置时间对照 · {items.length} / 20</h2>
        <p className="muted">
          按日期起点或给出的时刻排列。对照清单仅留在本页，请在离开前下载。时区按设备内置规则计算。
        </p>
        {list.map(({ text, item }) => (
          <div className="result" key={JSON.stringify(item)}>
            <p>{text}</p>
            <button
              className="secondary"
              style={{ marginTop: 10 }}
              onClick={() => {
                store(items.filter((i) => i !== item));
                say("");
              }}
            >
              移除 {item.name}
            </button>
          </div>
        ))}
        {items.length > 0 && (
          <div className="actions">
            <button onClick={() => download("重置时间对照.txt", report())}>
              下载对照清单
            </button>
            <button
              className="secondary"
              onClick={async () =>
                say(
                  (await copy(report()))
                    ? "已复制清单。"
                    : "复制失败，可改用下载。",
                )
              }
            >
              复制时间清单
            </button>
          </div>
        )}
      </section>
    </>
  );
}
