import { test } from "node:test";
import assert from "node:assert/strict";
import { redact } from "../src/fieldkit/privacy.tsx";

test("同一号码与邮箱使用稳定编号，保留原始换行", () => {
  assert.equal(
    redact(
      "１３８００００００００\n+86 138-0000-0000，13900000000！A+b@web.cn a+B@web.cn",
    ).output,
    "【手机1】\n【手机1】，【手机2】！【邮箱1】 【邮箱1】",
  );
});
test("身份证、银行卡、旧证件都被遮盖", () => {
  assert.equal(
    redact("11000019900101000x，6200 0000 0000 0000，110000900101000").output,
    "【身份证1】，【疑似银行卡1】，【身份证2】",
  );
});
test("自定义词按字面处理，重叠时不泄露尾部，不再次匹配代号", () => {
  assert.equal(
    redact("陈小李、陈、C++、陈、13800000000", "陈、陈小、小李、C++、手机、138")
      .output,
    "【重叠1】、【自定义1】、【自定义2】、【自定义1】、【手机1】",
  );
});
test("手机号在邮件内由邮件覆盖，预存代号不复用", () => {
  assert.equal(
    redact("【邮箱1】 13800000000@example.org").output,
    "【邮箱1】 【邮箱2】",
  );
});
test("超长内容拒绝处理而非截断", () => {
  assert.equal(redact("甲".repeat(30001)).output, "");
  assert.ok(redact("甲", "甲".repeat(81)).error);
});
test("空格分隔的两个手机不合并为一个长号码", () => {
  assert.equal(redact("13800000000 13800000000").output, "【手机1】 【手机1】");
});
test("多种横向分隔和国际前缀保留同一手机代号", () => {
  for (const sep of [
    "  ",
    "\u00a0",
    "\u202f",
    "　",
    "-",
    "‑",
    "–",
    "—",
    "－",
    " - ",
    "\t",
  ]) {
    const grouped = ["138", "0000", "0000"].join(sep);
    assert.equal(
      redact("13800000000 和 " + grouped + "，+86" + sep + grouped).output,
      "【手机1】 和 【手机1】，【手机1】",
    );
  }
});
test("不拼接跨行数字和相邻手机号", () => {
  assert.equal(
    redact("138 0000\n0000\n138  0000  0000  13900000000\n56").output,
    "138 0000\n0000\n【手机1】  【手机2】\n56",
  );
});
