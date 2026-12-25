# 2026-12-25 创业雷达探索手册增强

- 新增 `core-api/radar-playbook.js`：实体商品/硬件/本地服务 + 数字软件/服务/内容工具双赛道；八大消费节点 618、双11、双12、春节、五一劳动节、端午节、中秋节、国庆节（农历按当年官方公历，提前 30–60 天）；平台检索映射（淘宝/天猫/京东/拼多多/抖音电商、小红书/抖音/B站、闲鱼、1688、X/Twitter、Product Hunt、Indie Hackers、HN、Reddit、TrustMRR、V2EX、SMZDM、Chiphell、本地生活）；pilot 与观察池 explain/pass 分层输出。
- `core-api/agent-instructions.js` 升至 `2026-12-25.v2` 并嵌入探索手册；`core-api/case-radar.js` 与 `core-api/radar-inbox.js` 的 `plan` 增加 618/双11/双12/春节/五一/端午/中秋/国庆、京东、1688、实体/数字检索词与 playbook 字段/提示词。
- 保持只读雷达 Token 的 plan 不出现 POST radar/inbox 指引；不改变市场门槛、权限矩阵、数据合同。
- 验证：`node scripts/check.js`；相关回归 38/38 通过（含新增探索手册断言与 PR10 隔离验收）。

## v3 通用迁移框架修订
- 用户反馈：“例子不是题库答案”，不能固定实体/SaaS 两种解法。改为 B1 底层公式 + 7 问拆解 + 证据阶梯 L0–L3；迁移示例扩为实体/硬件/本地服务、SaaS/工具/插件、自媒体/内容/IP/知识付费、专业服务/定制交付、平台生态/跨境；消费节点降为电商时机示例之一，其他赛道按行业时机；要求每次汇报前附“本次赛道拆解”并在观察池说明证据层级与缺口；无合格 pilot 也给至少 5 个候选。
- `agent-instructions` 版本 `2026-12-25.v3`；不改变权限矩阵、市场门槛与数据合同；38/38 回归通过。
