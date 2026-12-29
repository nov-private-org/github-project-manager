import { Ledger } from "./ledger";
import { useState } from "react";
import { copy, download } from "./utils";

const labels = {
  quote: "报价",
  signed: "签约金额",
  paid: "累计实收",
  refund: "累计退款",
  cost: "直接成本",
  work: "制作工时",
  talk: "沟通工时",
};
type Field = keyof typeof labels;
const fields = Object.keys(labels) as Field[];
export type Deal = { brand: string; project: string } & Record<Field, string>;
const blank: Deal = {
  brand: "",
  project: "",
  quote: "0",
  signed: "0",
  paid: "0",
  refund: "0",
  cost: "0",
  work: "0",
  talk: "0",
};
const examples: Deal[] = [
  {
    ...blank,
    brand: "示例云",
    project: "容器入门视频",
    quote: "3200",
    signed: "3000",
    paid: "3000",
    cost: "400",
    work: "8",
    talk: "2",
  },
  {
    ...blank,
    brand: "示例云",
    project: "部署直播",
    quote: "2500",
    signed: "2000",
    paid: "1200",
    refund: "200",
    cost: "160",
    work: "4",
    talk: "1",
  },
  {
    ...blank,
    brand: "样本编辑器",
    project: "插件测评",
    quote: "4800",
    talk: "1",
  },
  {
    ...blank,
    brand: "演示数据栈",
    project: "迁移教程",
    quote: "2200",
    signed: "2100",
    work: "3",
    talk: "1",
    cost: "80",
  },
];
const key = (s: string) =>
  s.normalize("NFKC").trim().replace(/\s+/g, " ").toLowerCase();
const fmt = (value: number) => (value / 100).toFixed(2);
const yuan = (value: number) => "¥" + fmt(value);
const hourly = (margin: number, h: number) =>
  h === 0
    ? "未计算"
    : yuan(Math.sign(margin) * Math.round((Math.abs(margin) * 100) / h)) +
      "/小时";
const note =
  "每个品牌的同一项目只录一次，分期收款更新累计值。项目净回款＝实收－退款。净回款大于零即计为回款项目，含部分回款。至少两个不同回款项目才计品牌复购。签约填退款调整后的应结总额，差额＝签约－净回款。小时回报＝（净回款－直接成本）÷ 全部制作和沟通工时，包含未成交投入，未扣税费和固定开支。";
export function summarizeDeals(list: Deal[]) {
  if (list.length > 1000) throw Error("单次最多分析 1000 个项目");
  const brands = new Map<
    string,
    { name: string; projects: Set<string>; count: number; net: number }
  >();
  const total = {
    quote: 0,
    signed: 0,
    paid: 0,
    refund: 0,
    cost: 0,
    work: 0,
    talk: 0,
    due: 0,
    over: 0,
  };
  const rows = list.map((d, i) => {
    for (const field of ["brand", "project"] as const) {
      if (
        /[\p{Cc}\p{Cf}\p{Zl}\p{Zp}\u00A0\u2000-\u200A\u202F\u205F\u3000]/u.test(
          d[field],
        )
      ) {
        const label = field === "brand" ? "品牌" : "项目编号或名称";
        throw Error(
          `第 ${i + 1} 条的${label}含不可见字符或特殊空格，请核对并重新输入。`,
        );
      }
    }
    const brand = d.brand.trim(),
      project = d.project.trim();
    if (!key(brand) || !key(project) || /[\r\n]/.test(brand + project))
      throw Error("请填写品牌和项目编号或名称，每项限一行");
    const item = brands.get(key(brand)) ?? {
      name: brand,
      projects: new Set<string>(),
      count: 0,
      net: 0,
    };
    if (item.projects.has(key(project)))
      throw Error("同品牌项目重复，请编辑原记录合并分期回款");
    item.projects.add(key(project));
    brands.set(key(brand), item);
    const n = {} as Record<Field, number>;
    for (const f of fields) {
      const raw = d[f].trim();
      if (!/^\d{1,9}(\.\d{1,2})?$/.test(raw))
        throw Error(labels[f] + "请填非负数，整数部分最多九位，小数最多两位");
      n[f] = Math.round(Number(raw) * 100);
      total[f] += n[f];
    }
    if (n.refund > n.paid) throw Error("退款不能超过累计实收");
    if (!n.signed && n.paid > n.refund)
      throw Error("存在净回款，请先填写对应的签约金额");
    const net = n.paid - n.refund,
      gap = n.signed - net,
      margin = net - n.cost,
      h = n.work + n.talk;
    const status =
      n.paid && !net
        ? "已全退"
        : !n.signed
          ? n.quote
            ? "仅报价"
            : "洽谈中"
          : !net
            ? "签约未收"
            : gap > 0
              ? "部分回款"
              : gap < 0
                ? "超收待核"
                : "已结清";
    if (net > 0) item.count++;
    item.net += net;
    total.due += Math.max(0, gap);
    total.over += Math.max(0, -gap);
    const risks = [
      gap > 0 ? "核对应结日和尾款" : "",
      gap < 0 ? "核对超收或漏记的合同变更" : "",
      !h ? "未填工时，小时回报可能偏高" : "",
      margin < 0 ? "当前现金未覆盖成本" : "",
      n.refund ? "有退款，请复核调整后应结额" : "",
    ].filter(Boolean);
    const text = [
      `${i + 1}. ${brand} · ${project}（${status}）`,
      fields
        .map(
          (f) =>
            labels[f] +
            (f === "work" || f === "talk" ? fmt(n[f]) + "小时" : yuan(n[f])),
        )
        .join("，"),
      `净回款 ${yuan(net)}，结算差额 ${yuan(gap)}，扣成本后 ${yuan(margin)}，小时回报 ${hourly(margin, h)}`,
      ...risks,
    ].join("\n");
    return { brand, project, status, net, gap, margin, h, risks, text };
  });
  const net = total.paid - total.refund,
    margin = net - total.cost,
    h = total.work + total.talk;
  const groups = Array.from(brands.values());
  const repeats = groups.filter((x) => x.count >= 2).length;
  const overview = [
    `净回款 ${yuan(net)} · 扣成本后 ${yuan(margin)}`,
    `实收 ${yuan(total.paid)}，退款 ${yuan(total.refund)}，成本 ${yuan(total.cost)}`,
    `报价 ${yuan(total.quote)}，签约 ${yuan(total.signed)}`,
    `待收 ${yuan(total.due)}，超收 ${yuan(total.over)}（逐项计算）`,
    `制作 ${fmt(total.work)} 小时，沟通 ${fmt(total.talk)} 小时`,
    `小时回报 ${hourly(margin, h)}`,
    `复购品牌 ${repeats} 个 / 有回款品牌 ${groups.filter((x) => x.count).length} 个`,
    ...groups.map(
      (x) =>
        `${x.name} · ${x.count} 个回款项目 · ${yuan(x.net)} · ${x.count >= 2 ? "已复购" : x.count ? "仅一单" : "未回款"}`,
    ),
    ...(rows.some((r) => !r.h) ? ["存在零工时项目，请核对总投入。"] : []),
  ].join("\n");
  return {
    rows,
    total,
    net,
    margin,
    repeats,
    overview,
    text: ["商单现金复盘", overview, note, ...rows.map((r) => r.text)].join(
      "\n\n",
    ),
  };
}
export function sponsorRecords(input: unknown[]): Deal[] {
  const names = Object.keys(blank);
  if (
    !input.every(
      (item) =>
        item &&
        typeof item === "object" &&
        !Array.isArray(item) &&
        Object.keys(item).length === names.length &&
        names.every((k) => {
          const value = (item as Record<string, unknown>)[k];
          return (
            Object.hasOwn(item, k) &&
            typeof value === "string" &&
            value.length <= (k === "project" ? 100 : k === "brand" ? 80 : 16)
          );
        }),
    )
  )
    throw Error("商单明细格式错误，未替换原有数据。");
  summarizeDeals(input as Deal[]);
  return input as Deal[];
}

export default function Sponsor() {
  const [example, markExample] = useState(false);
  const [list, setList] = useState<Deal[]>([]);
  const [draft, setDraft] = useState(blank);
  const [index, setIndex] = useState(-1);
  const [error, setError] = useState("");
  const [msg, setMsg] = useState("");
  const report = summarizeDeals(list);
  const text = (example ? "【虚构示例】\n" : "") + report.text;
  const dirty = index >= 0 || draft !== blank;
  function reset(next: Deal[], isExample = example) {
    markExample(isExample && next.length > 0);
    setList(next);
    setDraft(blank);
    setIndex(-1);
    setError("");
    setMsg("");
  }
  function update(field: keyof Deal, v: string) {
    setDraft({ ...draft, [field]: v });
    setError("");
    setMsg("");
  }
  function save() {
    const next =
      index < 0
        ? [...list, draft]
        : list.map((r, i) => (i === index ? draft : r));
    try {
      summarizeDeals(next);
      reset(next);
      setMsg("已更新本页汇总");
      requestAnimationFrame(() =>
        document.getElementById("sponsor-summary")?.scrollIntoView(),
      );
    } catch (e) {
      setError((e as Error).message);
    }
  }
  return (
    <>
      <section className="panel">
        <div className="actions">
          <button
            className="secondary"
            disabled={dirty || list.length > 0}
            onClick={() => reset(examples, true)}
          >
            填入示例
          </button>
          <button
            className="secondary"
            onClick={() => {
              if (
                (!list.length && !dirty) ||
                window.confirm("清除本页所有合作和草稿？")
              )
                reset([]);
            }}
          >
            清空
          </button>
        </div>
        <p className="muted">
          示例为模拟数据。清空后再录入真实项目。曝光和报价不计收入，金额单位为人民币元。
        </p>
        <details>
          <summary>计算规则与分期填法</summary>
          <p>{note}</p>
        </details>
        <Ledger
          kind="sponsor"
          records={list}
          demo={example}
          disabled={dirty}
          validate={sponsorRecords}
          restore={reset}
        />
        {list.length > 0 && (
          <>
            <h2 id="sponsor-summary">
              {example ? "示例 · " : ""}现金与续单 · {list.length} 项
            </h2>
            <p className="result">{report.overview}</p>
            {dirty ? (
              <p className="muted">
                汇总只含已保存的项目，保存或取消编辑后可导出。
              </p>
            ) : (
              <div className="actions">
                <button
                  onClick={async () =>
                    setMsg(
                      (await copy(text)) ? "已复制" : "复制失败，请下载报告",
                    )
                  }
                >
                  复制报告
                </button>
                <button
                  className="secondary"
                  onClick={() => download("商单现金复盘.txt", text)}
                >
                  下载报告
                </button>
              </div>
            )}
          </>
        )}
        {msg && <p role="status">{msg}</p>}
      </section>
      <form
        className="panel"
        onSubmit={(e) => {
          e.preventDefault();
          save();
        }}
      >
        <h2>{index < 0 ? "新增合作" : "编辑合作 " + (index + 1)}</h2>
        <p className="muted">
          分期请编辑原项目。签约填退款调整后的应结总额，实收填退款前累计到账。无金额或工时填
          0。
        </p>
        <div className="grid">
          <label>
            品牌
            <input
              id="sponsor-brand"
              value={draft.brand}
              maxLength={80}
              onChange={(e) => update("brand", e.target.value)}
            />
          </label>
          <label>
            项目编号或名称
            <input
              value={draft.project}
              maxLength={100}
              onChange={(e) => update("project", e.target.value)}
            />
          </label>
          {fields.map((f) => (
            <label key={f}>
              {labels[f]}（{f === "work" || f === "talk" ? "小时" : "元"}）
              <input
                inputMode="decimal"
                maxLength={16}
                value={draft[f]}
                onFocus={(e) => {
                  if (e.target.value === "0") e.target.select();
                }}
                onChange={(e) => update(f, e.target.value)}
              />
            </label>
          ))}
        </div>
        {error && (
          <p className="error" role="alert">
            {error}
          </p>
        )}
        <div className="actions">
          <button>{index < 0 ? "添加合作" : "保存修改"}</button>
          {dirty && (
            <button
              type="button"
              className="secondary"
              onClick={() => reset(list)}
            >
              取消
            </button>
          )}
        </div>
      </form>
      {report.rows.map((r, i) => (
        <section className="panel" key={i}>
          <h3>
            {r.brand} · {r.project}
          </h3>
          <p>
            {r.status} · 净回款 {yuan(r.net)} · 结算差额 {yuan(r.gap)}
          </p>
          <p>
            扣成本后 {yuan(r.margin)} · {hourly(r.margin, r.h)}
          </p>
          {r.risks.length > 0 && <p className="error">{r.risks.join("。")}</p>}
          <details>
            <summary>复核明细</summary>
            <p className="result">{r.text}</p>
          </details>
          <div className="actions">
            <button
              disabled={dirty}
              onClick={() => {
                setDraft(list[i]);
                setIndex(i);
                setMsg("");
                document.getElementById("sponsor-brand")?.focus();
              }}
            >
              编辑
            </button>
            <button
              className="secondary"
              disabled={dirty}
              onClick={() => {
                if (window.confirm("删除本条合作？"))
                  reset(list.filter((_, j) => i !== j));
              }}
            >
              删除
            </button>
          </div>
        </section>
      ))}
    </>
  );
}
