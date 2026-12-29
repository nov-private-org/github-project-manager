import { useRef, useState } from "react";
import { download } from "./utils";

type Kind = "hiring" | "sponsor";
const labels = { hiring: "招聘投放", sponsor: "商单回款" };
const limit = 2_000_000;
const recordLimit = 1000;
type Payload<Row> = { records: Row[]; demo: boolean };
type Validator<Row> = (data: unknown[]) => Row[];

export function encodeLedger<Row>(kind: Kind, records: Row[], demo: boolean) {
  const raw = JSON.stringify(
    { format: "Fieldkit", version: 1, kind, demo, records },
    null,
    2,
  );
  if (
    records.length < 1 ||
    records.length > recordLimit ||
    new TextEncoder().encode(raw).length > limit
  )
    throw Error("记录为空或过大，最多 1000 条、2 MB。");
  return raw;
}

export function readLedger<Row>(
  raw: string,
  kind: Kind,
  validate: Validator<Row>,
): Payload<Row> {
  if (new TextEncoder().encode(raw).length > limit)
    throw Error("备份文件上限为 2 MB。");
  let payload;
  try {
    payload = JSON.parse(raw);
  } catch {
    throw Error("文件不是有效的 JSON 备份。");
  }
  if (
    !payload ||
    Object.keys(payload).length !== 5 ||
    payload.format !== "Fieldkit" ||
    payload.version !== 1 ||
    payload.kind !== kind ||
    typeof payload.demo !== "boolean" ||
    !Array.isArray(payload.records) ||
    payload.records.length < 1 ||
    payload.records.length > recordLimit
  ) {
    throw Error(
      "请使用「" + labels[kind] + "」导出的备份文件，限 1 至 1000 条记录。",
    );
  }
  const records = validate(payload.records);
  return { records, demo: payload.demo };
}

// Reading a file stages a preview only. Applying it requires a deliberate second action.
export function Ledger<Row>({
  kind,
  records,
  demo,
  disabled,
  validate,
  restore,
}: Payload<Row> & {
  kind: Kind;
  disabled: boolean;
  validate: Validator<Row>;
  restore: (rows: Row[], demo: boolean) => void;
}) {
  const [pending, stage] = useState<Payload<Row> | null>(null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const picker = useRef<HTMLInputElement>(null);
  const name = labels[kind];
  function clear() {
    setNotice("");
    setError("");
    stage(null);
  }
  return (
    <details className="ledger">
      <summary>备份与续填</summary>
      <p className="muted">
        可下载本地 JSON
        备份，改天导入后接着录。文件包含所有已保存明细，未加密，请妥善保管。页面不会自动保存。
      </p>
      <input
        hidden
        style={{ display: "none" }}
        type="file"
        accept=".json,application/json"
        ref={picker}
        aria-label="选择备份文件"
        disabled={busy || disabled}
        onChange={async (e) => {
          const file = e.currentTarget.files?.[0];
          e.currentTarget.value = "";
          if (!file) return;
          setBusy(true);
          clear();
          try {
            if (file.size > limit) throw Error("备份文件上限为 2 MB。");
            const content = new TextDecoder("utf-8", { fatal: true }).decode(
              await file.arrayBuffer(),
            );
            stage(readLedger(content, kind, validate));
          } catch (err) {
            setError(
              err instanceof TypeError
                ? "无法读取文件编码，请使用原始备份。"
                : (err as Error).message,
            );
          } finally {
            setBusy(false);
          }
        }}
      />
      <div className="actions">
        <button
          type="button"
          className="secondary"
          disabled={disabled || busy || !records.length}
          onClick={() => {
            clear();
            try {
              download(
                (demo ? "示例-" : "") + name + "-备份.json",
                encodeLedger(kind, records, demo),
                "application/json",
              );
            } catch (err) {
              setError((err as Error).message);
            }
          }}
        >
          下载备份
        </button>
        <button
          type="button"
          className="secondary"
          disabled={disabled || busy}
          onClick={() => picker.current?.click()}
        >
          {busy ? "读取中…" : "导入备份"}
        </button>
      </div>
      {disabled && <p className="muted">请先完成或取消当前编辑。</p>}
      {pending && (
        <div className="result">
          <p>
            将载入 {pending.records.length} 条{pending.demo ? "示例" : ""}
            记录，替换本页现有的 {records.length} 条。需要时请先备份。
          </p>
          <div className="actions">
            <button
              type="button"
              disabled={disabled || busy}
              onClick={() => {
                restore(pending.records, pending.demo);
                clear();
                setNotice(
                  "已载入 " + pending.records.length + " 条记录，请核对汇总。",
                );
              }}
            >
              确认载入
            </button>
            <button type="button" className="secondary" onClick={clear}>
              放弃导入
            </button>
          </div>
        </div>
      )}
      {error && (
        <p role="alert" className="error">
          {error}
        </p>
      )}
      {notice && <p role="status">{notice}</p>}
    </details>
  );
}
