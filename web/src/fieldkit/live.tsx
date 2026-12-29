import { useState } from "react";
import { download, copy } from "./utils";

const fields = [
  "时长（分钟）",
  "观看人数",
  "互动人数",
  "成交人数",
  "成交金额（元）",
];
const example = [
  ["60", "1200", "180", "48", "4320"],
  ["90", "1500", "255", "45", "4050"],
];
const empty = () => fields.map(() => "");
export function liveMetrics(input: string[]) {
  const numbers = fields.map((name, i) => {
    const raw = input[i]?.trim() ?? "";
    if (!raw) throw Error("请填写" + name);
    const valid = i === 4 ? /^\d+(\.\d{1,2})?$/ : /^\d+$/;
    if (!valid.test(raw) || Number(raw) > 999999999)
      throw Error(
        name +
          "请输入不超过 999999999 的非负" +
          (i === 4 ? "金额，最多两位小数" : "整数"),
      );
    return Number(raw);
  });
  const [minutes, views, reactions, buyers, revenue] = numbers;
  if (!minutes) throw Error("时长至少为 1 分钟");
  if (reactions > views || buyers > views)
    throw Error("互动人数和成交人数均不能超过观看人数");
  if (!buyers && revenue > 0) throw Error("有成交金额时请核对成交人数");
  return {
    ...{ minutes, views, reactions, buyers, revenue },
    hour: (revenue * 60) / minutes,
    engagement: views ? (reactions / views) * 100 : null,
    conversion: views ? (buyers / views) * 100 : null,
  };
}
function fmt(n: number) {
  return Number(n.toFixed(2)).toLocaleString("zh-CN", {
    maximumFractionDigits: 2,
  });
}
export function liveReview(
  a: ReturnType<typeof liveMetrics>,
  b: ReturnType<typeof liveMetrics>,
) {
  const metrics = [
    ...fields.map(
      (name, i) =>
        [
          name,
          [a.minutes, a.views, a.reactions, a.buyers, a.revenue][i],
          [b.minutes, b.views, b.reactions, b.buyers, b.revenue][i],
        ] as const,
    ),
    ["每小时成交额（元）", a.hour, b.hour],
    ["互动率", a.engagement, b.engagement],
    ["成交转化率", a.conversion, b.conversion],
  ] as const;
  const rows = metrics.map(([label, x, y], i) => {
    const show = (n: number | null) =>
      n === null ? "—" : fmt(n) + (i >= 6 ? "%" : "");
    const delta = x === null || y === null ? null : Number((y - x).toFixed(2));
    return [
      label,
      show(x),
      show(y),
      delta === null
        ? "—"
        : (delta > 0 ? "+" : "") + fmt(delta) + (i >= 6 ? " 个百分点" : ""),
    ];
  });
  const [focus, script, test] =
    !b.views || !a.views
      ? [
          "缺少有效观看基线",
          "刚进来的朋友，能听清声音吗？今天先给大家看实物。",
          "核对开播状态和观看统计。用相同时段和时长补录一场有观看的直播，再比较转化。",
        ]
      : !b.buyers || b.conversion! < a.conversion!
        ? [
            "优先检查成交转化",
            "还在犹豫的朋友，我先讲清楚这款适合谁，再用实物演示，最后一起核对到手价。",
            "只把适用人群与到手价提前到前 30 秒。对比本场转化率 " +
              fmt(b.conversion!) +
              "%，同时看每小时成交额是否下降。",
          ]
        : !b.reactions || b.engagement! < a.engagement!
          ? [
              "优先检查互动",
              "你更关心价格还是使用效果？把问题打在评论里，我先讲大家最关心的。",
              "只在开场加一次二选一提问。对比本场互动率 " +
                fmt(b.engagement!) +
                "%，同时看转化率是否下降。",
            ]
          : [
              "测试每小时成交额",
              "我用一分钟演示最常见的使用场景，大家可以对照自己的需求选。",
              "只把首轮演示缩短到一分钟。对比本场每小时成交额 " +
                fmt(b.hour) +
                " 元，同时看转化率是否下降。",
            ];
  const note =
    "互动率、成交转化率分别用互动人数、成交人数除以观看人数。无观看时用「—」表示。差值按原始数据计算，结果保留至多两位小数。";
  const plan =
    "尽量保持商品、价格、投流和开播时段一致。" + test + " 单场变化仅作线索。";
  const text = [
    "直播复盘",
    "指标 / 上场 / 本场 / 本场减上场",
    ...rows.map((row) => row.join(" / ")),
    note,
    "",
    focus,
    "参考话术",
    script,
    "下一场实验",
    plan,
  ].join("\n");
  return { rows, focus, script, plan, note, text };
}

export default function Live() {
  const [data, setData] = useState([empty(), empty()]);
  const [error, setError] = useState("");
  const [report, setReport] = useState<ReturnType<typeof liveReview>>();
  const [status, setStatus] = useState("");
  function change(next: string[][]) {
    setData(next);
    setError("");
    setReport(undefined);
    setStatus("");
  }
  function run() {
    let which = "上场";
    try {
      const a = liveMetrics(data[0]);
      which = "本场";
      setReport(liveReview(a, liveMetrics(data[1])));
      setError("");
      setStatus("");
    } catch (e) {
      setError(which + "：" + (e as Error).message);
    }
  }
  return (
    <>
      <form
        className="panel"
        onSubmit={(e) => {
          e.preventDefault();
          run();
        }}
      >
        <div className="actions">
          <button
            type="button"
            className="secondary"
            onClick={() => change(example)}
          >
            填入示例
          </button>
          <button
            type="button"
            className="secondary"
            onClick={() => change([empty(), empty()])}
          >
            清空
          </button>
        </div>
        <p className="muted">
          两场都用去重人数。互动填人数，别填点赞次数。没有成交请填 0。
        </p>
        <div className="grid">
          {data.map((session, i) => (
            <div key={i}>
              <h2>{i ? "本场" : "上场"}</h2>
              {fields.map((field, j) => (
                <label key={field}>
                  {field}
                  <input
                    aria-label={(i ? "本场" : "上场") + field}
                    inputMode={j === 4 ? "decimal" : "numeric"}
                    placeholder={example[i][j]}
                    value={session[j]}
                    onChange={(e) =>
                      change(
                        data.map((s, k) =>
                          i === k
                            ? s.map((v, l) => (l === j ? e.target.value : v))
                            : s,
                        ),
                      )
                    }
                  />
                </label>
              ))}
            </div>
          ))}
        </div>
        {error && (
          <p role="alert" className="error">
            {error}
          </p>
        )}
        <div className="actions">
          <button>生成复盘</button>
        </div>
      </form>
      {report && (
        <section className="panel" aria-live="polite">
          <h2>{report.focus}</h2>
          <div style={{ overflowX: "auto" }}>
            <table
              style={{
                width: "100%",
                textAlign: "right",
                fontVariantNumeric: "tabular-nums",
                fontSize: 14,
                borderSpacing: "5px 10px",
              }}
            >
              <thead>
                <tr>
                  <th style={{ textAlign: "left" }}>指标</th>
                  <th>上场</th>
                  <th>本场</th>
                  <th>变化</th>
                </tr>
              </thead>
              <tbody>
                {report.rows.map(([name, ...cells]) => (
                  <tr key={name}>
                    <th scope="row" style={{ textAlign: "left", minWidth: 65 }}>
                      {name}
                    </th>
                    {cells.map((c, i) => (
                      <td key={i}>{c}</td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="muted">{report.note}</p>
          <h3>参考话术</h3>
          <p className="result">{report.script}</p>
          <h3>下一场实验</h3>
          <p>{report.plan}</p>
          <div className="actions">
            <button
              onClick={async () =>
                setStatus(
                  (await copy(report.text)) ? "已复制" : "复制失败，请下载文本",
                )
              }
            >
              复制复盘
            </button>
            <button
              className="secondary"
              onClick={() => download("直播复盘.txt", report.text)}
            >
              下载文本
            </button>
          </div>
          {status && <p role="status">{status}</p>}
        </section>
      )}
    </>
  );
}
