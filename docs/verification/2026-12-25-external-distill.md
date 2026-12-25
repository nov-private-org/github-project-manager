# 外部 Agent 蒸馏接口与并行工作流（2026-12-25）

## 问题
- 外部 Agent 调 `POST /api/v2/modules/ai-organize` 时，服务端串行执行 Prompt v2 的素材卡/分组/质检并调用模型网关，多次超过外部调用方 4 分钟超时；超时后回读统计与模块详情与上轮完全一致，不能算成功。
- 外部 Agent 自身已有可用模型，应由外部完成推理；GPM 只暴露输入/提交与校验落库接口。
- 两条工作流应可并行，避免 A 的超时阻塞雷达。

## 改动
- 新增 `GET /api/v2/modules/distill`：返回 `snapshot_id`、`count`、`taxonomy`、`transcript`、`items`（含 index/id/原文/图片识别/视频摘要/上下文）、`existing_modules`；内存快照 TTL 30 分钟（≤20 个）。
- 新增 `POST /api/v2/modules/distill`：外部 Agent 提交 `snapshot_id + groups + model`，服务端用 `planGroups` 校验（覆盖/无单条/自动合并单条/分类兜底）后 `applyGroups` 落库并备份；返回 `pipeline=external-v2`、`provider=external-agent`、`modules_created/items_assigned` 等。409 `STALE_SNAPSHOT`/`NO_CHANGE` 明确失败；重复提交同快照 409。
- `core-api/agent-instructions.js` 升 v4：工作流 A 改为外部蒸馏三步（GET 输入 → 自己跑 Prompt v2 A/B/C → POST 落库），明令禁止调用内置 `ai-organize`；要求成功必须 `modules_created/items_assigned > 0` 且回读与整理前不同，完全一致必须报失败；合并模式支持并行。
- 权限表新增 `modules.distill.input` / `modules.distill.submit`；不改雷达门槛、人工审核、Token 权限隔离。

## 验证
- `node scripts/check.js` 通过。
- `GPM_RADAR_TEST_PGLITE=... node --test tests/agent-prompt.test.mjs tests/agent-instructions.test.js tests/agent-instructions-http.test.js tests/route-access.test.js tests/ai-organize.test.js tests/ai-organize-v2.test.js tests/ai-organize-external.test.js tests/case-radar.test.js tests/pr10-acceptance.test.js`：39/39 通过。
- 新增 `tests/ai-organize-external.test.js` 覆盖 GET 快照 → POST 落库 → 统计/模块详情回读 → 重复提交 409 NO_CHANGE → 过期快照 409 STALE_SNAPSHOT。
