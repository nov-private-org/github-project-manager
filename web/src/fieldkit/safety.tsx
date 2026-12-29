import { useState } from "react";
import { copy, download } from "./utils";

const checks = [
  [
    "对方要求提供验证码、共享屏幕或安装远程控制软件？",
    "立即停止操作，勿透露验证码。若已授权控制，断开连接，用另一台可信设备联系银行并检查账户。",
  ],
  [
    "对方要求脱离平台，扫码、点陌生链接或转到私人账户？",
    "自行打开官方应用，从订单页核对支付路径，不使用对方给的链接或二维码。",
  ],
  [
    "收款人、金额或订单与约定不符，或临时换了账户？",
    "核对订单、合同和收款主体。用原先可信的联系方式向商家确认变更。",
  ],
  [
    "对方催促付款、要求保密，或要先交解冻费、退款保证金？",
    "暂停付款。自行从平台帮助中心询问费用与退款规则，拒绝为追回款项继续转账。",
  ],
  [
    "商品成色、服务交付、验收或退款条款还有疑问？",
    "在平台内写清成色、交付范围、验收和退款条件，留存约定。",
  ],
] as const;
type Answer = "是" | "否" | "不清楚";
type Answers = Partial<Record<number, Answer>>;
const after =
  "如有疑点，立即拨打银行卡背面官方电话或通过银行官方应用申请紧急止付、查询能否撤回，同时从平台订单页申诉。保存订单、聊天和支付凭证，涉嫌诈骗请尽快向当地警方报案。不要再付追款费，款项未必能追回。";
const verify =
  "独立核实请自行打开官方应用或拨打银行卡背面的电话，不使用对方提供的客服号码或链接。";
const limit = "清单无法判定交易安全，也无法验证对方身份。";
export function reviewTrade(paid: boolean, answers: Answers) {
  const rows = checks.map(([question, action], i) => ({
    question,
    action,
    answer: answers[i] ?? "未作答",
  }));
  const pending = rows.filter((r) => r.answer !== "否");
  const alerts = rows.filter((r) => r.answer === "是").length;
  const missing = rows.filter((r) => r.answer === "未作答").length;
  const title = paid
    ? alerts
      ? "已汇款且有警示，立即联系银行和平台"
      : "已汇款，请核对订单与收款方"
    : alerts
      ? "暂停付款，先处理警示"
      : pending.length
        ? "先别付款，仍有事项待核实"
        : "本表未发现明确警示，仍需独立核实";
  const summary =
    "警示 " +
    alerts +
    " 项 · 不清楚 " +
    (pending.length - alerts - missing) +
    " 项 · 未作答 " +
    missing +
    " 项";
  const report = [
    "交易自查 · " + title,
    summary,
    paid ? after : "",
    verify,
    limit,
    ...rows.map((r) => "〔" + r.answer + "〕" + r.question + "\n" + r.action),
  ]
    .filter(Boolean)
    .join("\n\n");
  return { pending, title, summary, report };
}
export default function Safety() {
  const [paid, setPaid] = useState(false);
  const [answers, setAnswers] = useState<Answers>({});
  const [note, setNote] = useState("");
  const result = reviewTrade(paid, answers);
  function reset(sample: boolean) {
    setAnswers(
      sample ? { 0: "否", 1: "是", 2: "不清楚", 3: "是", 4: "否" } : {},
    );
    setPaid(false);
    setNote("");
  }
  return (
    <>
      <section className="panel">
        <h2>交易进行到哪一步？</h2>
        <p className="muted">
          网购、二手交易和服务付款都可用。免费本地自查，无需提供账号、金额或聊天记录。
        </p>
        <div className="actions">
          {["付款前", "已汇款"].map((label, i) => (
            <button
              key={label}
              aria-pressed={paid === Boolean(i)}
              className={paid === Boolean(i) ? "" : "secondary"}
              onClick={() => {
                setPaid(Boolean(i));
                setNote("");
              }}
            >
              {label}
            </button>
          ))}
        </div>
        {paid ? (
          <p role="alert" className="error">
            {after}
          </p>
        ) : (
          <p className="error">
            被索要验证码、要求共享屏幕或转账解冻时，立即停止操作。
          </p>
        )}
        <p>{verify}</p>
      </section>
      <section className="panel">
        <div className="actions">
          <button className="secondary" onClick={() => reset(true)}>
            加载二手交易示例
          </button>
          <button className="secondary" onClick={() => reset(false)}>
            清空
          </button>
        </div>
        {checks.map(([question], i) => (
          <div role="group" key={question} aria-label={question}>
            <p>
              {i + 1}. {question}
            </p>
            <div className="actions" style={{ marginTop: 8 }}>
              {(["是", "否", "不清楚"] as const).map((value) => (
                <button
                  key={value}
                  style={{ flex: 1, padding: "8px 4px" }}
                  aria-pressed={answers[i] === value}
                  className={answers[i] === value ? "" : "secondary"}
                  onClick={() => {
                    setAnswers({
                      ...answers,
                      [i]: answers[i] === value ? undefined : value,
                    });
                    setNote("");
                  }}
                >
                  {value}
                </button>
              ))}
            </div>
          </div>
        ))}
      </section>
      <section className="panel">
        <div aria-live="polite">
          <h2>{result.title}</h2>
          <p>{result.summary}</p>
        </div>
        <p>{limit}</p>
        {result.pending.map((r) => (
          <div className="result" key={r.question}>
            <strong>
              {r.answer === "是" ? "警示" : r.answer} ·{" "}
              {checks.findIndex(([q]) => q === r.question) + 1} 题
            </strong>
            <p>{r.action}</p>
          </div>
        ))}
        <div className="actions">
          <button
            onClick={async () =>
              setNote(
                (await copy(result.report))
                  ? "已复制清单"
                  : "复制失败，请下载清单",
              )
            }
          >
            复制清单
          </button>
          <button
            className="secondary"
            onClick={() => download("交易自查.txt", result.report)}
          >
            下载清单
          </button>
        </div>
        <p role="status" className="muted">
          {note}
        </p>
      </section>
    </>
  );
}
