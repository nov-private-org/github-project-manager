# 2026-12-25 飞书群聊灵感整理 Prompt v2 上线记录

- 分支/提交：main（在 `fefdb0f` 后新增提交），新增 `core-api/organize-prompts.js`，改造 `core-api/ai-organize.js`。
- 链路：`POST /api/v2/modules/ai-organize`（或网页「AI 智能整理」）→ Prompt A 素材解读卡（≤25条/批，逐条 speech_act/core/problem/solution/entities/quote/noise/confidence，缺卡自动补齐）→ Prompt B 意图分组+模块沉淀（≤60卡/批，按人群/场景+问题/机会分组、严禁单条、输出 title/summary/taxonomy/is_project/keywords/rationale/evidence_quotes/confidence，带正反例；跨批用 LLM 在候选主题上合并而非标题二元组硬并）→ Prompt C 质检修订（覆盖/单条/内聚/边界/噪音/证据/字段/置信度，输出最终 groups）。
- 兜底：任一阶段异常回退旧版单 prompt；质检失败保留 B 结果；`planGroups` 继续硬保证全局覆盖与无单条；整理前备份、事务、只动未处理非雷达素材、不删原始记录均不变。
- 验证：`node scripts/check.js`；`node --test tests/ai-organize.test.js tests/ai-organize-v2.test.js`；既有 PR10 回归全通过。测试为 mock 模型验证提示词契约、调用顺序、缺卡补齐、跨批 LLM 合并与编号覆盖。
- 说明：只更新代码与提示词，不向生产灌任何测试素材；线上首次真实运行需等你或 Agent 触发 AI 整理。
