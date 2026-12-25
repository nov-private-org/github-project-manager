# 2026-12-25 GPM 外部 Agent 长期背景手册

- 新增 `core-api/agent-instructions.js` 与 `GET /api/v2/agent/instructions`（任意有效 Token 可读，按 Token scopes 动态裁剪；`?workflow=distill|radar|all`）。
- 手册内置：工作流 A 飞书原生收件箱→灵感模块自动蒸馏（触发统计、POST /api/v2/modules/ai-organize 服务端 Prompt v2 三阶段链+旧版回退、禁止并发/造数据、整理后质量抽查与 group 小修边界、汇报模板）；工作流 B 创业雷达（radar/plan 取证计划、公开来源与真实成交门槛、blue_ocean 结构、radar/inbox 提交与回查、人工审核/不建任务边界）；工作流 C 模块拆解；工作流 D 任务执行；安全与不可信资料红线。
- Token 弹窗接入提示词（`web/src/components/agentPrompt.ts`）顶部增加“先 GET /api/v2/agent/instructions 作为长期背景”，并说明后续 Owner 只需说“跑蒸馏/跑雷达”，无需重复复制；`docs/agent/SKILL.md` 增加第 0 节。
- 权限：`core-api/access.js` 登记 `agent.instructions`（任一有效 scope 放行，纯雷达 Token 也可读，但仍不能进入普通路由）；`tests/route-access.test.js` 同步 64 组合穷举。
- 验证：`node scripts/check.js`；37/37（agent-prompt 6、agent-instructions 3、agent-instructions-http 1、route-access 3?、ai-organize/v2、case-radar、pr10-acceptance 全过）含 PGlite HTTP 隔离测试，无生产数据读写。

- 追加：支持 Owner 说「两个都跑/全跑」→ 手册新增固定顺序章节（先完整工作流 A，再工作流 B，最后合并汇报，互不替代/不越权）；`?workflow=both` 兼容为全部。
