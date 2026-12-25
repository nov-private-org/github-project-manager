# 创业雷达 · 专用入箱（候选待人工审）

与日常飞书灵感、任务草稿分开。由 Owner 在 Token 管理中手工签发一个 Token，可同时勾选日常读/拆解/执行以及 radar:read、radar:write；「拆解 + 创业雷达」预设只是预选项，可任意增减。系统只授予勾选的权限，不给旧 Token 自动扩权；旧 quest:write 不授予入箱权限。只带 Authorization: Bearer，不带 Cookie。严禁把 Token 放在 URL、提交内容或仓库中。

- GET /api/v2/radar/plan?topic=...：市场取证计划和案例结构（radar:read）。返回专用入箱结构；只有 radar:read 的 Token 无权调用旧研究归档接口；混用时仍由普通 scope 及私有资料规则独立控制。公开线索来源不限于抖音、B站、小红书、闲鱼、淘宝，也覆盖 X/Twitter、Product Hunt、Indie Hackers、Reddit、HN、IdeaBrowser、1dea.io、StartupIdeasDB、BigIdeasDB、Trend Seeker、V2EX、什么值得买 SMZDM、Chiphell 与公开销量榜；重点检索消费者真实推荐、买后后悔、回购、值得付费、替代品和长期使用体验（英文 worth paying for / would buy again / regret buying）。这些只是线索，不改变市场门槛对成交来源的限制，必须反查原帖/官方产品与独立支付来源，不能拿热度、累计销量、MRR、宣传收入代替连续实际订单。同帖内同一作者的多次发言（如 V2EX t/1267197 的 #1/#14/#41）只算同一位买家的一次自述，不按多条累计人数；只给替代建议的回复（如 #33）不算买家也不算订单；没有平台可核成交时为 0 已核订单，只能留 explain/pass，不能计为合格 pilot。只走合法公开读取，429 尊重 Retry-After，不绕登录墙/验证码，不自动联系作者或买家。
- POST /api/v2/radar/inbox（radar:write）：只填 case 完整研究案例（与研究归档 schema 一致），或 case_id（已有案例，读取最新观察）；二选一。另外必填稳定 idempotency_key 和 blue_ocean。仅当前取证计划明确返回 supports_observation=true 且带对应结构才可提交 explain；必须传 observation:{evidence_level:'L0'|'L1'|'L2',gaps:['具体待核实缺口']}，case.next_check 写下一步；pilot 不传 observation，pass 不提交。仅 radar:write 无法确认该取证计划，因此只提交合格 pilot；写入回执不返回完整证据；须同时选 radar:read 才能回查。
- GET /api/v2/radar/inbox/:case_id（radar:read）：仅提交该候选的同一 Token 或 Owner 可回读完整证据、模块ID、当前审核状态；跨 Token 重复候选返回冲突，不泄漏其他候选证据。每个座席保持自己的固定 Token，包含该座席实际需要的所有 scope。
- 200：inserted 或 duplicate_no_overwrite（见 submission_status）；400：结构/门槛不符；403：权限不符；409：来源、案例 ID、SKU、请求键或已存在证据冲突；404：无此记录或无回读权限。禁止绕过登录、限流或验证码。


- 探索手册（2026-12-25）：`GET /api/v2/radar/plan` 与 `GET /api/v2/agent/instructions` 现在同时返回通用发现框架（人群×场景/时机×痛点×替代品×付费力×供给壁垒×证据阶梯），迁移示例覆盖实体/硬件/本地服务、SaaS/工具/插件、自媒体/内容/IP/知识付费、专业服务/定制交付、平台生态/跨境，并明确“示例不是白名单、任何新赛道都用同一公式迁移”；消费节点（618/双11/双12/春节/五一/端午/中秋/国庆）作为电商时机示例（农历节日按当年官方日历提前 30–60 天扫）；附平台检索模板、pilot 与观察池分层。该手册只扩大发现面，不降低 pilot 硬门槛；无合格 pilot 也必须汇报至少 5 个观察池候选及证据缺口，不能只回 0。

blue_ocean 字段：
- audience：有效付费受众与范围
- saturation：供给/饱和度和分母
- pain：具体真实需求
- competition：现成竞品和普通/失败对照
- trend：市场变化，未来 6–12 月 AI 替代与反证
- 上述每项必须含 claim、source_ids（同 case 中可读、非未来日期的来源 ID）、locator（出处位置）。
- cost：team_size 1–3、budget_cny 非负有限启动预算估算、plan（获客/交付/成本/能力边界）、evidence（同上证据结构）。
- validation：hours 1–48、action 实际验证动作、pass 可观察通过条件、fail 停止条件。
- 每条机会必须说明单人或 2–3 人工作室/小作坊的能力边界、获客方式、启动预算、交付方式、AI 替代风险、48 小时试单和止损条件（分别落在 cost.team_size/cost.plan/cost.budget_cny/trend/validation）。

服务端重新计算五项市场门槛；原 pilot 规则完全不变。缺证据的 explain 可作为待验证线索进入现有灵感模块（同一路由、同一表、同一来源筛选），证据级别 L0–L2 为提交者判断、并非平台核实；不能标为 L3 或合格 pilot。pass 不入箱。未知商品身份留空，不得伪造 SKU；原帖 URL、case ID、幂等键仍唯一，已知真实 SKU 仍唯一。真实来源可读性的声称和文字/数字的真实性仍需人工核实：结构检查不是财务审计，也不是销售保证。禁止捏造原帖或改写摘录以通过门槛。无有价值的新候选则不提交；合格数量与待验证数量分别报告。

每个候选生成一条 kind=radar 的证据素材和一条独立 radar_case_id 模块，默认 unprocessed、非项目，创建任务数 0。重复不覆盖证据或审核状态。不同 case 若同来源/同卖家商品 SKU 冲突需人工核对；系统不会自动合并。普通或强制聚类、AI 分组、日常收件重试状态均排除雷达材料。未经 Owner 确认为项目并标为已处理，普通 Token 不得从通用模块/素材接口回读该候选；直接入箱新增的私有研究案例也不经旧研究接口暴露或追加。既有公开研究档的原权限不改变。网页灵感模块来源筛选选「创业雷达」；核读证据，决定待验证线索继续核查 / 已处理（非项目） / 不考虑 / 归档；只有通过严格门槛的 pilot 能明确设置「项目·走蓝海」和「已处理」后再委托普通拆解 Agent 建草稿（仍须既有人工任务审批流程）。雷达权限本身不得立项、创建/执行任务或批准自身提交；即便同一 Token 另有普通权限，仍须 Owner 先人工审核，普通任务仍需独立审批。待验证候选不自动晋升或转任务；后续证据的 Owner 显式版本化复核及晋升另行设计，本版不绕开已有门禁也不覆盖原快照。审核项目确认、审批转草稿前再检查当前最新观察与入箱快照；过期、降级或有实质变更时阻止，并在详情标出原因，不覆盖历史状态。

统计 raw 是日常消息口径；modules 为包含雷达的整体模块口径；radar 单列候选审核状态及 pilot_submitted/observation_submitted（入箱类型计数，不代表当前可执行或已验证成交）；quests 单列任务。按来源查模块：GET /api/v2/modules?source=radar 或 daily（仅已有灵感/任务读取权限或 Owner）；仅雷达 scope 的 Token 无普通模块接口权限；混合 Token 按已选普通 scope 调用，不得借普通接口回读未审雷达。

隔离验证（测试使用合成数据，不接生产）:
- node --test tests/case-radar.test.js
- GPM_RADAR_TEST_PGLITE=/path/to/@electric-sql/pglite node --test tests/radar-inbox.test.js

- node --test tests/agent-prompt.test.mjs 及 GPM_RADAR_TEST_PGLITE=/path/to/@electric-sql/pglite node --test tests/radar-pipeline.test.js
- 先构建 web/dist，再在独立测试环境使用 GPM_TEST_CHROMIUM=/path/to/chromium python tests/agent-token-ui.py（Playwright；模拟 Token 响应，不接生产）。
