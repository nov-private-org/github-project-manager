# 创业雷达 · 专用入箱（候选待人工审）

与日常飞书灵感、任务草稿分开。由 Owner 在 Token 管理中选择「创业雷达 Agent（隔离权限）」手工签发，推荐同时给 radar:read、radar:write。不能与其他 scopes 混发；旧 quest:write 不授予入箱权限。只带 Authorization: Bearer，不带 Cookie。严禁把 Token 放在 URL、提交内容或仓库中。

- GET /api/v2/radar/plan?topic=...：市场取证计划和案例结构（radar:read）。返回专用入箱结构；雷达 Token 无权调用旧研究归档接口。公开线索来源不限于抖音、B站、小红书、闲鱼、淘宝，也覆盖 X/Twitter、Product Hunt、Indie Hackers、Reddit、HN、IdeaBrowser、1dea.io、StartupIdeasDB、BigIdeasDB、Trend Seeker、TrustMRR 与公开销量榜；这些只是线索，必须反查原帖/官方产品与独立支付来源，不能拿热度、累计销量、MRR、宣传收入代替连续实际订单。只走合法公开读取，429 尊重 Retry-After，不绕登录墙/验证码，不自动联系作者或买家。
- POST /api/v2/radar/inbox（radar:write）：只填 case 完整研究案例（与研究归档 schema 一致），或 case_id（已有案例，读取最新观察）；二选一。另外必填稳定 idempotency_key 和 blue_ocean。
- GET /api/v2/radar/inbox/:case_id（radar:read）：仅提交该候选的同一 Token 或 Owner 可回读完整证据、模块ID、当前审核状态；跨 Token 重复候选返回冲突，不泄漏其他候选证据。建议每个座席维持稳定的专用 Token。
- 200：inserted 或 duplicate_no_overwrite（见 submission_status）；400：结构/门槛不符；403：权限不符；409：来源、案例 ID、SKU、请求键或已存在证据冲突；404：无此记录或无回读权限。禁止绕过登录、限流或验证码。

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

服务端重新计算五项市场门槛；只接收 pilot。explain/pass 或旧的、过期、不可读、不同 SKU、无同期基准、销量不稳定、AI 替代风险不明的线索不能进入人工审核箱。真实来源可读性的声称和文字/数字的真实性仍需人工核实：结构检查不是财务审计，也不是销售保证。禁止捏造原帖或改写摘录以通过门槛。无新合格候选就不提交。

每个候选生成一条 kind=radar 的证据素材和一条独立 radar_case_id 模块，默认 unprocessed、非项目，创建任务数 0。重复不覆盖证据或审核状态。不同 case 若同来源/同卖家商品 SKU 冲突需人工核对；系统不会自动合并。普通或强制聚类、AI 分组、日常收件重试状态均排除雷达材料。未经 Owner 确认为项目并标为已处理，普通 Token 不得从通用模块/素材接口回读该候选；直接入箱新增的私有研究案例也不经旧研究接口暴露或追加。既有公开研究档的原权限不改变。网页灵感模块来源筛选选「创业雷达」；核读证据，决定不考虑 / 归档，或明确设置「项目·走蓝海」和「已处理」后再委托普通拆解 Agent 建草稿（仍须既有人工任务审批流程）。不得让雷达 Token 直接立项、创建/执行任务或批准自身提交。审核项目确认、审批转草稿前再检查当前最新观察与入箱快照；过期、降级或有实质变更时阻止，并在详情标出原因，不覆盖历史状态。

统计 raw 是日常消息口径；modules 为包含雷达的整体模块口径；radar 单列候选审核状态；quests 单列任务。按来源查模块：GET /api/v2/modules?source=radar 或 daily（仅已有灵感/任务读取权限或 Owner）；雷达 Token 本身无普通模块接口权限。

隔离验证（测试使用合成数据，不接生产）:
- node --test tests/case-radar.test.js
- GPM_RADAR_TEST_PGLITE=/path/to/@electric-sql/pglite node --test tests/radar-inbox.test.js
