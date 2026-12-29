import { test } from "node:test";
import assert from "node:assert/strict";
import { buildReplies, replyWarnings, type ReplyInput } from "../src/fieldkit/reply.tsx";
const sample: ReplyInput = {
  scene: "进度同步",
  recipient: "王姐",
  facts: "草图已画完",
  ask: "能否核对配色？",
  next: "建议先看首页",
};
for (const scene of ["进度同步", "拒绝加需求", "延期协商", "催反馈"] as const) {
  test(scene + "三种语气均包含全部明示内容，不虚构期限", () => {
    const { error, drafts } = buildReplies({ ...sample, scene });
    assert.equal(error, "");
    assert.equal(new Set(Object.values(drafts)).size, 3);
    for (const draft of Object.values(drafts)) {
      for (const s of [sample.recipient, sample.facts, sample.ask, sample.next])
        assert.ok(draft.includes(s));
      assert.doesNotMatch(
        draft,
        /undefined|明天|本周|下周|我会|保证|承诺|\d|？。/,
      );
      assert.ok(replyWarnings(scene, draft).length);
    }
  });
}
test("必填项为空或仅有标点时不生成", () => {
  for (const key of ["recipient", "facts", "ask"]) {
    const { error, drafts } = buildReplies({ ...sample, [key]: " ，。 " });
    assert.ok(error);
    assert.ok(Object.values(drafts).every((d) => !d));
  }
});
test("留空下一步不添加承诺，保留用户输入的时间和条件", () => {
  const { drafts } = buildReplies({
    ...sample,
    next: "  ",
    ask: "如果周三前通过，能否周四验收？",
  });
  assert.equal(
    drafts.简洁,
    "王姐，同步一下进度。草图已画完。如果周三前通过，能否周四验收？",
  );
});
test("核对当前编辑内容的时间、承诺、内部信息与占位符", () => {
  assert.equal(replyWarnings("催反馈", "明天一定发给某某，含机密").length, 5);
  assert.equal(replyWarnings("催反馈", "请核对配色。").length, 1);
});
test("中文时点和绝不延期同时触发两类提醒", () => {
  const warnings = replyWarnings("进度同步", "今晚六点前交付，绝不延期。").join(
    "",
  );
  assert.match(warnings, /时间表述/);
  assert.match(warnings, /较强承诺/);
  for (const text of ["六点前交付", "明早发你", "星期五再议"])
    assert.match(replyWarnings("催反馈", text).join(""), /时间表述/);
});
