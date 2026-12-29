import { useRef, useState } from "react";
import { copy, download } from "./utils";

const scenes = {
  进度同步: {
    intro: ["同步一下进度", "跟您说一下目前的进展", "向您汇报项目进展"],
    hint: "把已完成、待确认和预估分开，避免把预估写成结果。",
    facts: "首页已经完成，付款页还在等接口文档",
    ask: "能否确认接口文档的负责人？",
    next: "建议先评审首页",
  },
  拒绝加需求: {
    intro: [
      "这次暂不接新增需求",
      "这次恐怕没法把新增需求一起做",
      "本次无法纳入新增需求",
    ],
    hint: "确认自己有权拒绝，说明范围边界，别替团队承诺下一期排期。",
    facts: "本轮范围只包含登录和注册，新增报表需要单独评估",
    ask: "请确认是否保留原定范围",
    next: "建议把报表单独列出来讨论",
  },
  延期协商: {
    intro: [
      "想商量一下延期",
      "想跟您商量一下，能否把交付时间往后调？",
      "申请协商调整交付时间",
    ],
    hint: "延期需要双方确认。核对原定时间和影响，未确认的新日期请写成提议。",
    facts: "测试环境还没有恢复，最后一轮验收无法开始",
    ask: "能否在环境恢复后一起重新确认交付时间？",
    next: "建议先核对已通过的测试项",
  },
  催反馈: {
    intro: ["想跟进一下反馈", "想请您抽空给个反馈", "想向您确认反馈进展"],
    hint: "核实对方已收到材料，说明需要哪项决定，避免把沉默当作同意。",
    facts: "报价单已发到项目群，数量和单价两栏还需核对",
    ask: "请告诉我这两栏是否需要修改",
    next: "如有调整，直接标注在表格里即可",
  },
};
type Scene = keyof typeof scenes;
const tones = ["简洁", "委婉", "正式"] as const;
type Tone = (typeof tones)[number];
export type ReplyInput = {
  scene: Scene;
  recipient: string;
  facts: string;
  ask: string;
  next: string;
};
const blank: ReplyInput = {
  scene: "进度同步",
  recipient: "",
  facts: "",
  ask: "",
  next: "",
};
function sentence(value: string) {
  const s = value.trim();
  return !s || /[。！？!?…；;.]$/u.test(s) ? s : s + "。";
}
export function buildReplies(input: ReplyInput): {
  error: string;
  drafts: Record<Tone, string>;
} {
  const { scene, recipient, facts, ask, next } = input;
  const who = recipient.trim().replace(/[，,:：。！!\s]+$/u, "");
  const invalid = (s: string) => !/[\p{L}\p{N}]/u.test(s);
  const error = invalid(who)
    ? "请填写对方称呼。"
    : invalid(facts)
      ? "请填写已知事实。"
      : invalid(ask)
        ? "请写出希望对方如何回复。"
        : next.trim() && invalid(next)
          ? "请补全下一步或留空。"
          : "";
  const make = (index: number) => {
    if (error) return "";
    const hello = who + ["，", "，您好！", "，您好。\n"][index];
    const intro = sentence(scenes[scene].intro[index]);
    const end = ["", "谢谢！", "感谢您的时间。"][index];
    return [hello + intro + sentence(facts), sentence(ask), sentence(next), end]
      .filter(Boolean)
      .join(index === 2 ? "\n" : "");
  };
  return { error, drafts: { 简洁: make(0), 委婉: make(1), 正式: make(2) } };
}
export function replyWarnings(scene: Scene, text: string) {
  const warnings = [scenes[scene].hint];
  if (
    /[今明后][天早晚]|[上下]午|中午|本周|下周|(?:周|星期)[一二三四五六日天]|[零一二三四五六七八九十两]{1,3}(?:点|月|号|时)|\d+[月日号点时]|\d+[:：/-]\d+/.test(
      text,
    )
  )
    warnings.push("有时间表述，请核对具体日期、时区和期限。");
  if (
    /保证|一定|承诺|没问题|务必|包在我身上|肯定|我会|我们会|准时|确保|绝不|按时交付|如期完成|说到做到/.test(
      text,
    )
  )
    warnings.push("有较强承诺，请确认权限和可兑现性。");
  if (/1[3-9]\d{9}|@|机密|密码|密钥|https?:\/\//i.test(text))
    warnings.push("可能含联系方式、链接或内部信息，请核实接收范围。");
  if (/待填|待补|[Xx]{2,}|某某|\{[^}]*\}|【[^】]*】/.test(text))
    warnings.push("可能有占位内容，发出前请替换。");
  return warnings;
}

export default function Reply() {
  const [input, setInput] = useState(blank);
  const [snapshot, setSnapshot] = useState<ReplyInput | null>(null);
  const [tone, setTone] = useState<Tone>("简洁");
  const [edits, setEdits] = useState<Partial<Record<Tone, string>>>({});
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const preview = useRef<HTMLElement>(null);
  const info = scenes[input.scene];
  const base = snapshot ? buildReplies(snapshot).drafts : undefined;
  const draft = edits[tone] ?? base?.[tone] ?? "";
  const stale =
    snapshot &&
    Object.keys(input).some(
      (k) => input[k as keyof ReplyInput] !== snapshot[k as keyof ReplyInput],
    );
  const ready = !stale && !!draft.trim();
  const modified = Object.keys(edits).some(
    (k) => edits[k as Tone] !== base?.[k as Tone],
  );
  function update(patch: Partial<ReplyInput>) {
    setInput({ ...input, ...patch });
    setError("");
    setNotice("");
  }
  function reset(example: boolean) {
    if (modified && !window.confirm("会清除手动编辑的草稿，继续吗？")) return;
    if (
      example &&
      !modified &&
      [input.recipient, input.facts, input.ask, input.next].some(Boolean) &&
      !window.confirm("用当前场景的虚构示例替换输入？")
    )
      return;
    update(
      example
        ? {
            recipient: "李经理",
            facts: info.facts,
            ask: info.ask,
            next: info.next,
          }
        : blank,
    );
    setSnapshot(null);
    setEdits({});
    setTone("简洁");
  }
  function generate() {
    const problem = buildReplies(input).error;
    if (problem) {
      setError(problem);
      return;
    }
    if (
      stale &&
      modified &&
      !window.confirm("重新生成会覆盖三种语气下的修改，继续吗？")
    )
      return;
    if (!snapshot || stale) {
      setSnapshot(input);
      setEdits({});
      setNotice("");
    }
    requestAnimationFrame(() =>
      preview.current?.scrollIntoView({ block: "start" }),
    );
  }
  return (
    <>
      <section className="panel">
        <h2>写下要说的事</h2>
        <p className="muted">
          本地规则生成，不调用模型，不自动发送。请用可直接发出的句子，日期和承诺只写已确认的内容。
        </p>
        <div className="grid">
          <label>
            回复场景
            <select
              value={input.scene}
              onChange={(e) => update({ scene: e.target.value as Scene })}
            >
              {Object.keys(scenes).map((s) => (
                <option key={s}>{s}</option>
              ))}
            </select>
          </label>
          <label>
            对方称呼
            <input
              autoComplete="off"
              value={input.recipient}
              placeholder="例如 李经理"
              onChange={(e) => update({ recipient: e.target.value })}
            />
          </label>
        </div>
        <div className="actions">
          <button className="secondary" onClick={() => reset(true)}>
            加载当前场景示例
          </button>
          <button className="secondary" onClick={() => reset(false)}>
            清空全部
          </button>
        </div>
        <label>
          已知事实
          <textarea
            rows={3}
            placeholder={info.facts}
            value={input.facts}
            onChange={(e) => update({ facts: e.target.value })}
          />
        </label>
        <label>
          回复诉求
          <textarea
            rows={2}
            style={{ minHeight: 76 }}
            placeholder={info.ask}
            value={input.ask}
            onChange={(e) => update({ ask: e.target.value })}
          />
        </label>
        <label>
          下一步（选填）
          <textarea
            rows={2}
            style={{ minHeight: 76 }}
            placeholder={info.next}
            value={input.next}
            onChange={(e) => update({ next: e.target.value })}
          />
        </label>
        {error && (
          <p role="alert" className="error">
            {error}
          </p>
        )}
        <button onClick={generate}>
          {!snapshot ? "生成三版草稿" : stale ? "重新生成三版" : "查看草稿"}
        </button>
      </section>
      {snapshot && (
        <section className="panel" ref={preview}>
          <h2>{snapshot.scene} · 回复草稿</h2>
          {stale && (
            <p role="alert" className="error">
              输入已变更，当前仍是旧稿。请重新生成后再复制或下载。
            </p>
          )}
          <div className="actions">
            {tones.map((t) => (
              <button
                key={t}
                aria-pressed={tone === t}
                className={tone === t ? "" : "secondary"}
                onClick={() => {
                  setTone(t);
                  setNotice("");
                }}
              >
                {t}
              </button>
            ))}
          </div>
          <label>
            编辑{tone}版
            <textarea
              rows={Math.max(6, Math.min(14, Math.ceil(draft.length / 16) + 2))}
              value={draft}
              onChange={(e) => {
                setEdits({ ...edits, [tone]: e.target.value });
                setNotice("");
              }}
            />
          </label>
          <p className="muted">
            {draft.length} 字符 · 切换语气保留本页修改，离开页面后不保存。
          </p>
          {!draft.trim() && <p className="error">草稿为空，请填写后再导出。</p>}
          <h3>发送前核对</h3>
          <p className="muted">
            仅按常见关键词提醒，可能漏报或误报。请自行确认时间、承诺和可分享范围。
          </p>
          <ul style={{ paddingLeft: 20 }}>
            {replyWarnings(snapshot.scene, draft).map((w) => (
              <li key={w}>{w}</li>
            ))}
          </ul>
          <div className="actions">
            <button
              disabled={!ready}
              onClick={async () =>
                setNotice(
                  (await copy(draft))
                    ? "已复制当前草稿"
                    : "复制失败，请长按草稿选取文字",
                )
              }
            >
              复制草稿
            </button>
            <button
              className="secondary"
              disabled={!ready}
              onClick={() =>
                download(snapshot.scene + "-" + tone + ".txt", draft)
              }
            >
              下载文本
            </button>
          </div>
          <p role="status">{notice}</p>
        </section>
      )}
    </>
  );
}
