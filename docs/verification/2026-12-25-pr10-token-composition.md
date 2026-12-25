# 2026-12-25 PR #10 本地验收记录（单 Token 权限组合 + 雷达消费者线索）

分支：`verify/pr10-agent-token-20261225`（基于 PR #10 head `71306006d96c1be8714744a5c9051476b68809ec`，未合并 main、未部署、未改线上数据或生产 Token）。
全部测试使用隔离数据库（内存 PGlite / 临时目录）与合成样本，不接触生产库、真实 Token 或外网。

## 1. 本地真实测试矩阵（最终结果）

| 项目 | 命令 / 方式 | 结果 |
| --- | --- | --- |
| 静态检查（含路由权限矩阵登记检查） | `node scripts/check.js` | 通过 |
| 提示词 + 案例门槛 + 路由权限矩阵 | `node --test tests/agent-prompt.test.mjs tests/case-radar.test.js tests/route-access.test.js` | 17/17 通过 |
| PGlite 入箱 / 流水线 / PR10 验收回归 | `GPM_RADAR_TEST_PGLITE=... node --test tests/radar-inbox.test.js tests/radar-pipeline.test.js tests/pr10-acceptance.test.js` | 11/11 通过 |
| AI 整理隔离 | `node --test tests/ai-organize.test.js` | 7/7 通过 |
| 前端类型检查 / 构建 | `cd web && npx tsc -b && npx vite build` | 通过（仅既有 chunk >500KB 警告） |
| 官方 Token UI 回归 | `GPM_TEST_CHROMIUM=... python tests/agent-token-ui.py` | 通过（一次 POST、5 项勾选、提示词含真实合成 Token、390px 弹窗无溢出） |
| PC 全栈浏览器验收（真 core-api + 真 dist） | `GPM_RADAR_TEST_PGLITE=... GPM_PR10_SHOTS=... python tests/pr10-browser-e2e.py` | 15/15 通过，无控制台/页面错误 |
| core-batch1/2、server-v2-integration | 依赖 `/usr/lib/postgresql/14/bin/initdb`（Linux） | 本机 macOS 无该系统 Postgres，未在本机重跑（非本次改动范围；PGlite 已覆盖本 PR 的 SQL/HTTP 路径） |

## 2. 发现的问题与修复

1. **消费者线索负例口径未固化（真实缺口）**：`case-radar.plan` / `radar-inbox.plan` 虽新增了 V2EX、什么值得买、Chiphell、Reddit、HN 查询，但没有写明「同帖同一作者多楼层只算一位买家」「替代建议不算买家/订单」「零已核订单只能 explain/pass」。
   - 修复：`core-api/case-radar.js` 指令 1、`core-api/radar-inbox.js` 指令 6、`docs/agent/radar-inbox.md` 明确该口径；`tests/pr10-acceptance.test.js` 用 V2EX `t/1267197` 负例（#1/#14/#41 同作者 + #33 替代建议 + 0 平台订单）验证只能是 explain、不能 pilot/入箱。
   - 结构层面 V2EX 等论坛仍不是 `platformHost`，无法作为在售平台证据或已核销量来源。
2. **权限规则散落在各路由 if 中，是这个模块反复出错的根因**：历史上先有「radar Token 全局排斥其他接口」，后有移除全局排斥后 `taxonomy` 漏检和只写 Token 回读完整证据。
   - 修复（结构）：新增 `core-api/access.js` 作为 `/api/v2` 路由权限矩阵（ownerOnly 或 anyOf/allOf scope），`http.js` 在路由分发前统一默认拒绝；未登记路径 404、错误方法 405。
   - 修复（静态检查）：`scripts/check.js` 校验 `http.js` 的 `/api/v2` 路由字面量必须都已在 `access.js` 登记。
   - 修复（自动化）：`tests/route-access.test.js` 穷举 2^6=64 个 scope 子集 × 全部路由的放行/拒绝，并验证单个混合 Token 可访问全部业务路由（防止全局排斥回归）。
3. 测试脚本自身的 3 处断言修正（非产品缺陷）：`/api/v2/triage` 需 POST 才校验 scope；无日聚类时 daily 模块数应为 0；未审核雷达对普通 Token 返回 403（Owner 门禁 409 用于降级后的建草稿阻断）。

## 3. 旧版错误复现（证明新机制有效）

在 PR #10 之前代码（`875eca7`，独立临时 worktree）上运行同一 `tests/pr10-acceptance.test.js`：3/5 失败（混合 Token 被 400 拒绝导致同一 Bearer 无法访问两类接口；雷达入箱/普通接口组合不可用；V2EX 负例口径缺失）；新代码上 5/5 通过。

## 4. HTTP 状态与回读证据（隔离 PGlite）

- 混合 Token（6 scopes 一次签发，重复项去重）：`GET /api/v2/stats` 200、`GET /api/v2/modules` 200、`GET /api/v2/quests` 200、`GET /api/v2/taxonomy` 200、`GET /api/v2/radar/plan` 200、`POST /api/v2/radar/inbox` 200（`status=unprocessed`、`is_project=false`、0 quests）、`GET /api/v2/radar/inbox/:case_id` 200。
- 普通 Token 调雷达路由 403；纯雷达 Token 调 stats/modules/quests/triage/taxonomy/research/inspirations 全部 403；只读 Token 提交 403；只写 Token 回读 403，提交回执仅 `{ok,submission_status,case_id,module_id,status,review_required}` 无 payload/current_gate；未知 scope 400；撤销/过期后 401；Token 调 owner 接口 403。
- 幂等/冲突：重复请求与 3 并发均 `duplicate_no_overwrite` 且同一 `module_id`；`radar_inbox` / `idea_modules` / `inspirations` 各 1 条，`quests` 0；同原帖或同卖家 SKU 冲突 409。
- 未审核旁路：混合 Token `modules?source=all|radar|daily`、模块详情/成员灵感/旧研究列表/观察记录/导入、triage（dismiss/collect_only/create_quests）、classify、project_kind、status 均不可见或 403/404/409。
- 人工门禁：Owner 仅设项目（未已处理）或仅设已处理（未确认项目）时 Agent 建草稿 403；两者齐备后建草稿 200 且仅 `pending_approval`，Token 自批 403、审批前 claim 409；Owner 批准后可 claim 200。Owner 追加降级观察后 `current_gate.eligible=false`，已处理模块建草稿 409，0 任务。
- 统计口径：Owner `raw.total=1 / modules.total=1 / radar.total=1 / quests.total=0`；混合 Token `raw.total=1`、`modules` 不含未审雷达、无 `radar` 字段。

## 5. 截图与未完成项

- PC 截图（1440×900，真实隔离全栈）：`/Users/cloud_prg/Doubao/chats/2026-12-25/new-chat-9/gpm-pr10-artifacts/screenshots/`
  - `pc-01-token-created.png` / `pc-01-token-dialog.png`：混合 6 项授权一次提交、实际授权回显、提示词；
  - `pc-02-radar-review.png`：雷达待审模块（非项目、0 任务、结构门禁提示）；
  - `pc-03-radar-processed.png`：Owner 确认项目并标为已处理。
- 手机端：用户确认暂缓手机端体验（内部自用工具优先电脑端），本次未新增手机验收；既有 `tests/agent-token-ui.py` 的 390px 弹窗无溢出用例仍通过。
- 未做（按约束）：未合并 main、未 push 主分支、未部署、未修改线上数据/支付配置、未签发真实 Token。
- 回滚：本分支改动为新增 `core-api/access.js` 与测试/文档，不涉及数据库迁移；回滚到 `7130600` 即可，业务数据无变更。