import { useState } from "react";
import { download } from "./utils";

const types = [
  "脚步或拖动",
  "说话或音乐",
  "装修或施工",
  "设备运转",
  "交通",
  "动物叫声",
  "其他或不确定",
];
const impacts = [
  "听到但未中断活动",
  "难以入睡",
  "被吵醒",
  "影响工作或学习",
  "影响交谈或休息",
  "其他",
];
export type Noise = {
  date: string;
  start: string;
  end: string;
  category: string;
  impact: string;
  note: string;
};
const blank: Noise = {
  date: "",
  start: "",
  end: "",
  category: "",
  impact: "",
  note: "",
};
const demo: Noise[] = [
  {
    date: "2026-05-12",
    start: "23:40",
    end: "00:20",
    category: types[1],
    impact: impacts[1],
    note: "虚构示例，关窗后仍能听到音乐。",
  },
  {
    date: "2026-05-13",
    start: "00:10",
    end: "00:30",
    category: types[0],
    impact: impacts[1],
    note: "虚构示例，断续拖动声。",
  },
  {
    date: "2026-05-13",
    start: "08:00",
    end: "08:15",
    category: types[2],
    impact: impacts[3],
    note: "虚构示例，暂停阅读。",
  },
];
const limit = 300,
  maxBytes = 1024 * 1024;
function minutes(s: string) {
  if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(s))
    throw Error("请按时、分填写起止时间");
  return Number(s.slice(0, 2)) * 60 + Number(s.slice(3));
}
function parse(row: unknown) {
  if (
    !row ||
    typeof row !== "object" ||
    Array.isArray(row) ||
    Object.keys(row).length !== 6 ||
    Object.keys(blank).some(
      (k) =>
        !Object.hasOwn(row, k) ||
        typeof (row as Record<string, unknown>)[k] !== "string",
    )
  )
    throw Error("每条记录需包含六个文本字段");
  const { date, start, end, category, impact, note } = row as Noise;
  const day = Date.parse(date + "T00:00:00Z");
  if (
    !/^\d{4}-\d\d-\d\d$/.test(date) ||
    !Number.isFinite(day) ||
    new Date(day).toISOString().slice(0, 10) !== date ||
    date < "0001-01-01" ||
    date > "9999-12-30"
  )
    throw Error("请填写有效开始日期");
  const s = minutes(start),
    e = minutes(end);
  if (s === e) throw Error("起止时间不能相同，超过一天请分段记录");
  if (!types.includes(category) || !impacts.includes(impact))
    throw Error("请选择类别与影响");
  if (
    note.length > 180 ||
    /[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/.test(note)
  )
    throw Error("备注限一行，最多 180 个字符");
  const from = day / 60000 + s,
    to = day / 60000 + e + (e < s ? 1440 : 0);
  return {
    record: { date, start, end, category, impact, note: note.trim() },
    from,
    to,
    id: [date, start, end, category].join("|"),
    next: e < s,
  };
}
export function noiseSummary(input: unknown[]) {
  if (input.length > limit) throw Error("最多保留 300 条记录");
  const rows = input.map(parse).sort((a, b) => a.from - b.from || a.to - b.to);
  const seen = new Set<string>();
  const days = new Map<string, number>();
  let covered = 0,
    raw = 0,
    until = -Infinity;
  for (const r of rows) {
    if (seen.has(r.id)) throw Error("同一时段已有相同类别，请勿重复添加");
    seen.add(r.id);
    raw += r.to - r.from;
    let t = Math.max(until, r.from);
    while (t < r.to) {
      const day = new Date(t * 60000).toISOString().slice(0, 10);
      const stop = Math.min(r.to, (Math.floor(t / 1440) + 1) * 1440);
      days.set(day, (days.get(day) ?? 0) + stop - t);
      covered += stop - t;
      t = stop;
    }
    until = Math.max(until, r.to);
  }
  const records = rows.map((x) => x.record);
  const summary = `${rows.length} 条记录 · 涉及 ${days.size} 天 · 去重后 ${covered} 分钟`;
  const detail = `原始时段合计 ${raw} 分钟，扣除重复覆盖 ${raw - covered} 分钟。`;
  const daily = [...days].map(([d, m]) => d + "　" + m + " 分钟");
  const entries = rows.map(({ record: r, next, from, to }) =>
    [
      `${r.date}　${r.start} 至 ${next ? "次日 " : ""}${r.end}（${to - from} 分钟）`,
      `${r.category} · ${r.impact}`,
      r.note,
    ]
      .filter(Boolean)
      .join("\n"),
  );
  const text = [
    "噪声日记 · 手工记录",
    "按填写的本地钟表时间分日，重叠时段只计算一次。仅供个人整理，未测量音量。",
    summary,
    detail,
    ...daily,
    "按开始时间排序",
    ...entries,
  ].join("\n\n");
  return {
    records,
    summary,
    detail,
    daily,
    entries,
    covered,
    raw,
    text,
    backup: JSON.stringify({ format: "noise-diary-v1", records }, null, 2),
  };
}
export function importNoise(text: string, existing: Noise[]) {
  if (new TextEncoder().encode(text).length > maxBytes)
    throw Error("文件超过 1 MiB");
  let data;
  try {
    data = JSON.parse(text);
  } catch {
    throw Error("请使用本工具下载的 JSON 备份");
  }
  if (
    data?.format !== "noise-diary-v1" ||
    !Array.isArray(data.records) ||
    !data.records.length ||
    Object.keys(data).length !== 2
  )
    throw Error("备份格式不符或没有记录");
  const incoming = noiseSummary(data.records).records;
  const merged = new Map(existing.map((x) => [parse(x).id, x]));
  for (const r of incoming) {
    const id = parse(r).id,
      prior = merged.get(id);
    if (prior && (prior.note !== r.note || prior.impact !== r.impact))
      throw Error("同一时段和类别的内容有冲突，未导入。请核对当前记录和备份。");
    merged.set(id, r);
  }
  return noiseSummary([...merged.values()]).records;
}

export default function NoiseDiary() {
  const [rows, setRows] = useState<Noise[]>([]);
  const [draft, setDraft] = useState(blank);
  const [error, setError] = useState("");
  const [status, setStatus] = useState("");
  const [busy, setBusy] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const [byForm, setByForm] = useState(false);
  const info = noiseSummary(rows);
  function commit(next: Noise[], message: string) {
    setByForm(false);
    setRows(next);
    setStatus(message);
    setError("");
    setConfirm(false);
  }
  function update(k: keyof Noise, v: string) {
    setDraft({ ...draft, [k]: v });
    setError("");
    setStatus("");
    setConfirm(false);
  }
  function fail(e: unknown) {
    setError((e as Error).message);
    setStatus("");
  }
  async function load(file: File) {
    setBusy(true);
    setByForm(false);
    try {
      if (!/\.json$/i.test(file.name) || file.size > maxBytes)
        throw Error("请选择 1 MiB 以内的 JSON 备份");
      const next = importNoise(await file.text(), rows);
      commit(
        next,
        "已合并，新增 " + (next.length - rows.length) + " 条，相同记录已跳过。",
      );
    } catch (e) {
      fail(e);
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <section className="panel">
        <p>
          只记录你听到的时段和主观影响。无需录音或地址，备注请避开姓名、门牌等信息。
        </p>
        <p className="muted">
          离开前下载备份，下次手动导入继续记录。文件为明文，请妥善保存。
        </p>
        <div className="actions">
          <button
            className="secondary"
            disabled={busy || rows.length > 0}
            onClick={() => commit(demo, "已载入虚构示例，正式记录前请清空。")}
          >
            填入示例
          </button>
          {confirm ? (
            <>
              <button
                onClick={() => {
                  commit([], "已清空");
                  setDraft(blank);
                }}
                disabled={busy}
              >
                确认清空
              </button>
              <button className="secondary" onClick={() => setConfirm(false)}>
                取消
              </button>
            </>
          ) : (
            <button
              className="secondary"
              disabled={busy}
              onClick={() => setConfirm(true)}
            >
              清空
            </button>
          )}
        </div>
        <label>
          导入备份并合并（JSON，最多 1 MiB、300 条）
          <input
            type="file"
            accept=".json,application/json"
            disabled={busy}
            onChange={(e) => {
              const f = e.target.files?.[0];
              e.target.value = "";
              if (f) void load(f);
            }}
          />
        </label>
        {!byForm && status && <p role="status">{status}</p>}
        {!byForm && error && (
          <p className="error" role="alert">
            {error}
          </p>
        )}
      </section>
      {rows.length > 0 && (
        <section className="panel">
          <h2>{info.summary}</h2>
          <p className="muted">{info.detail}</p>
          <div className="result">{info.daily.join("\n")}</div>
          <div className="actions">
            <button
              onClick={() =>
                download("噪声日记备份.json", info.backup, "application/json")
              }
            >
              下载备份
            </button>
            <button
              className="secondary"
              onClick={() => download("噪声日记.txt", info.text)}
            >
              下载整理文本
            </button>
          </div>
        </section>
      )}
      <form
        className="panel"
        onSubmit={(e) => {
          e.preventDefault();
          try {
            const next = noiseSummary([...rows, draft]);
            commit(next.records, "已添加。" + next.summary);
            setDraft({ ...blank, date: draft.date });
            setByForm(true);
          } catch (err) {
            setByForm(true);
            fail(err);
          }
        }}
      >
        <h2>记一段声音</h2>
        <label>
          开始日期
          <input
            type="date"
            value={draft.date}
            onChange={(e) => update("date", e.target.value)}
          />
        </label>
        <div className="grid">
          {(["start", "end"] as const).map((k) => (
            <label key={k}>
              {k === "start" ? "开始时间" : "结束时间"}
              <input
                type="time"
                value={draft[k]}
                onChange={(e) => update(k, e.target.value)}
              />
            </label>
          ))}
        </div>
        <p className="muted">
          {draft.end && draft.start && draft.end < draft.start
            ? "跨午夜，将按次日结束，分两天统计。"
            : "结束早于开始时视为次日。单条须少于 24 小时。"}
        </p>
        <div className="grid">
          {(["category", "impact"] as const).map((k) => (
            <label key={k}>
              {k === "category" ? "类别" : "影响"}
              <select
                value={draft[k]}
                onChange={(e) => update(k, e.target.value)}
              >
                <option value="">请选择</option>
                {(k === "category" ? types : impacts).map((v) => (
                  <option key={v}>{v}</option>
                ))}
              </select>
            </label>
          ))}
        </div>
        <label>
          文字备注（选填，最多 180 字）
          <input
            value={draft.note}
            maxLength={180}
            onChange={(e) => update("note", e.target.value)}
          />
        </label>
        <button disabled={busy}>添加记录</button>
        {byForm && error && (
          <p role="alert" className="error">
            {error}
          </p>
        )}
        {byForm && status && (
          <p role="status" className="muted">
            {status}
          </p>
        )}
      </form>
      {info.entries.map((entry, i) => (
        <section key={i} className="panel">
          <p style={{ whiteSpace: "pre-wrap" }}>{entry}</p>
          <button
            className="secondary"
            disabled={busy}
            onClick={() =>
              commit(
                rows.filter((_, j) => i !== j),
                "已删除一条记录",
              )
            }
          >
            删除
          </button>
        </section>
      ))}
    </>
  );
}
