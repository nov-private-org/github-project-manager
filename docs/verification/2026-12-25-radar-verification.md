# 2026-12-25 创业雷达入箱与基础回归验证记录

分支：`verify/radar-inbox-20261225`（基于 `origin/main` `221dffd` + PR #7 `d8c6f15`，未合并、未部署）
范围：PR #7 独立审核箱 + 基础功能隔离回归 + PC/移动 H5 浏览器回归 + 蓝海雷达三阶段真实产物桥接。

## 1. 本地真实测试矩阵

| 项目 | 命令 / 方式 | 结果 |
| --- | --- | --- |
| 静态检查 | `node scripts/check.js` | 通过 |
| 案例档回归 | `node --test tests/case-radar.test.js` | 10/10 通过 |
| 雷达入箱 PGlite SQL+HTTP | `GPM_RADAR_TEST_PGLITE=... node --test tests/radar-inbox.test.js` | 3/3 通过 |
| 雷达流水线桥接 | `GPM_RADAR_TEST_PGLITE=... node --test tests/radar-pipeline.test.js` | 3/3 通过 |
| 基础功能隔离回归（临时 Postgres + 临时 HOME + 合成飞书 sqlite + server.js 子进程） | `node --test tests/regression-isolated.test.js` | 3/3 通过（含并发/越权/失败重试/计数口径） |
| 既有 core 回归 | `core-batch1` / `core-batch2` / `ai-organize` / `server-v2-integration` / `agent-prompt` | 5+6+7+2+2 全通过 |
| 前端类型检查 | `cd web && npx tsc -b` | 通过（exit 0） |
| 前端构建 | `cd web && npx vite build` | 通过（仅既有 chunk >500KB 警告） |
| PC + 移动浏览器回归 | 隔离 server + Chromium（1440×900 / 390×844），含独立手机入口 `/m`；见 `/home/ckb/文档/wins/gpm-radar-verify-artifacts/20261225-browser/` 与 `/tmp/radar-browser-results.json` | 50/50 通过 |
| 真实蓝海链路（离线真实产物） | general-scan `aggregate`、pain-radar `verify projects/fitness/project.json`、competitor-flow `validate_case.py cases` | 通过；产物见 `/home/ckb/文档/wins/gpm-radar-verify-artifacts/20261225-fitness/` |

## 2. 失败日志与修复

1. **`tests/core-batch2.test.js` 模块恢复断言失败**：实际 `collected`，旧断言期望 `unprocessed`。根因：commit `158215a` 有意改为恢复模块只还原被联动丢弃的 `dismissed`，不重置用户单独收藏的 `collected`，但旧测试未同步。已更新断言并补 `dismissed` 恢复用例，行为与提交说明一致。
2. **移动端窄屏灵感模块工具栏点击被拦截（旧桌面页适配路径）**：390px 下 AntD Tabs「更多」按钮/吸顶头部覆盖 `.qm-filters` 下拉，真实无法点选来源筛选。修复 `web/src/components/InspirationHub.css` 移动端断点：Tab 行与工具栏分两行、隐藏无用的 nav-more、工具栏允许换行、分类横向滚动。
3. **移动端窄屏任务看板横向溢出（旧桌面页适配路径）**：390px 下待审批 AntD Table 把布局撑到 442px。修复 `web/src/components/Quests.tsx` 给所有 Table 加 `scroll={{ x: 'max-content' }}`，页面宽度回到 390px，表格容器内滚动。
4. **新增独立手机入口 `/m`**（不再依赖桌面页响应式适配）：单独一套精简页面，右上角菜单收纳「创业雷达待审 / 待审批任务 / 灵感模块 / 创业案例」与桌面端功能入口；手机端可直接完成雷达人工审核、任务审批等核心动作。已通过 390×844 真实 Chromium 回归（含菜单、详情、操作、无横向溢出）。
5. **雷达入箱测试补充**：新增并发幂等（真实 Postgres）、伪造 eligible、过期阻断、AI 整理隔离、人工复核保留、Owner 确认后仅待审批草稿等隔离 HTTP 用例；全部通过。

## 3. 真实蓝海链路产物（诚实结论：0 条合格 pilot）

- 本地已 clone 三个同级工具仓（不在 GPM 仓库内）：`general-scan@2dd3527`、`pain-radar@148ddfa`、`competitor-flow@334c14a`。
- 实际执行：`general-scan aggregate`（健康健身 426 清洗样本，机会分 7.2%）；`pain-radar verify projects/fitness/project.json`（raw=749 cleaned=607，回归一致）；`competitor-flow validate_case.py cases`（73 事实行通过）。
- 各阶段产物、原始文件 sha256、URL 数量、真实 explain 案例与机会说明见 `/home/ckb/文档/wins/gpm-radar-verify-artifacts/20261225-fitness/`。
- 因缺少「近期在售同 SKU 连续两期平台实际订单/销量 + 来源类目基准」，真实案例按纪律仅保留 explain，不进入 radar inbox；隔离归档验证显示 `/api/v2/research/cases` 可保存、radar inbox 拒绝非 pilot（HTTP 400），0 模块 0 任务。
- 合格 pilot 的「一候选一独立模块、默认未处理非项目、0 任务」仅在隔离合成测试中验证，不向生产灌数据。

## 4. 上线前待确认项（未执行）

- 未合并 PR #7、未 push 到 main、未部署、未签发真实 radar Token、未修改生产数据。
- 合并/部署后需由 Owner 在 Token 管理手工签发专用 `radar:read` + `radar:write` Token（每 Agent 一份，可独立回查/吊销；历史验证时为专用 Token，新版允许同一 Token 按 Owner 选择与普通 scopes 组合，权限不自动扩大）。
- 入口与路由：电脑端 `/ideas#modules`（来源筛选「创业雷达」人工审核）、`/pools#case-radar`（案例档）；手机独立入口 `/m`（右上角菜单切换栏目）；专用接口 `GET /api/v2/radar/plan?topic=...`、`POST /api/v2/radar/inbox`、`GET /api/v2/radar/inbox/:case_id`。
- 回滚：代码回滚到部署前 commit / 备份包；数据迁移仅新增 `radar_private`、`radar_case_id`、`radar_inbox` 表与索引，不删除既有数据；测试全程使用隔离数据库与临时 HOME。
