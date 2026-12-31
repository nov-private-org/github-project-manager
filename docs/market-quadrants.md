# 红蓝海象限｜产品与验收

在创业雷达的「灵感模块」「创业点子」「任务看板」默认打开象限，可切回原列表。手机 /m 菜单有同名入口，任务看板默认展示所有主支线，原审批列表依然只允许审批待审草稿。三个入口共用一套事实：同一模块的人工修订在灵感与创业点子均可回读。

- 横轴市场饱和度从低至高；纵轴为**人民币年营收天花板**，不是净利、时薪、ROI、历史成交或稳定收入。两个分界默认为50分和60万元/年，是可调整的对照标准，不是市场事实。两个半区分别采用线性刻度；分界和轴端都标出数值。
- 左上 II 低竞争高营收，优先核验；左下 III 低竞争低营收；右上 I 高竞争高营收；右下 IV 高竞争低营收。在门槛线上按高侧归类。放大后可用触摸或滚动平移、点击聚类择条、查看证据并进入原详情。
- 情景年度数据只有在明确币种、年度字段及乘法公式吻合时才作为低置信**假设**；只在有依据且明确营收口径时才将月额乘12。未填写或历史哨兵0不作真零，不把净收益、现金或项目总分当坐标。历史蓝/红竞争判断保留原文与来源，但没有定量证据就不赋20/80等分数。已确认的人工零值可以展示。
- 任务与灵感仅在显式关联且同一业务时才继承，并注明来源；多个口径不取最大，不将同一项目下所有任务一概套上估值。纯技术资讯/内部事务可单列不适用，缺维度单列待评；各行仍可打开，不伪造空图的散点。点开「有年营收假设，待核市场饱和度」可直达部分证据。
- 原详情保留原有人工审批、做/不做、溯源等操作；查看、放大、筛选不会审批任务或调用模型。全局阈值和单条评估仅由现有 owner 会话向 `/api/v2/owner/market-quadrant` 读写。保存携带版本，冲突保留输入、显示错误；点刷新后重读再修改。接口不可用时仍展示基础证据，并提示修订缺失，允许回原列表。每条修订有理由、置信度和来源；人工落点要有 HTTPS 依据和双轴。
- 相同主键保留当前人工修订，写表不改原商业数据。不在客户端本地持久化主人评估，不产生外部请求来抓取来源。外部证据是可选的打开链接，非程序指令。

## 本机验收（不连生产）
前端要求 Node 24 和本仓现有依赖。构建后即可用已安装的 Playwright、Chromium 执行无外网浏览器检查。测试 API 所有数据是合成夹具，不能当生产市场证据。

```sh
node --test web/src/marketQuadrant.test.mjs tests/market-quadrant.test.js
node scripts/check.js
(cd web && npm run build)
CHROMIUM_BIN=/path/to/chromium python3 scripts/test-market-quadrant-browser.py
```

每个宽度（1363、390、320）检查 3 个桌面/响应式入口和 3 个原生手机入口：四区、聚类选择、来源详情、缩放与滚动、原详情、主/支分线、审批资格、人工修订和阈值保存后的回读，以及主人接口不可用的降级路径。数据库/API 的授权、并发和完整性由独立的 SQL/HTTP 集成测试验证。

## 自动 AI 条件估算（不触发付费模型）

新增商业模块/外部雷达模块/主支线任务的数据库行本身即是持久队列。首次评估及语义输入变化通过 anti-join 进入队列；普通审批、租约、更新时间、优先级变化不改变输入版本。任务或模块如经主人保存修订，永久由人工记录优先。纯资料或内部事务可由 AI 标记不适用，仍可人工纠正。

外部受限代理用自身模型消费 GET /api/v2/market-quadrant/queue（kind=module&source=daily|radar，或 kind=quest，limit<=100；可选 id 定点领取）。新增后无需等待另外一次人工操作；长期指令在原流程加入队列消费步骤。若外部模型不可用，保留 pending，不启动付费模型。普通模块需要 quest:write 加普通读权限；任务 quest:read+quest:write；雷达模块 radar:read+radar:write 且必须为该 Token 自己提交的入箱记录；原 owner 会话可处理全量，混合 Token 也不得跨提交者。只返回原有访问权限可读的业务输入，内容视为不可信数据。

POST /api/v2/market-quadrant/estimate 写单条估算（kind、id、input_version、expectedRevision、status、basis、sources、confidence、formula、dimensions、missing_dimensions 及 saturation/saturation_low/saturation_high、annual/annual_low/annual_high）。只允许 estimated/not_applicable。dimensions 固定为 direct_competitors/leader_coverage/substitutes/acquisition_crowding，各取0/6/12.5/19/25；未知12.5列入 missing_dimensions，区间按未知各0–25计算。年度区间用人民币元，留公式和假设，禁止冒充实收。纯内部依据和未知维度只允许低置信；服务器绑定本记录 ID 和语义版本。完全相同提交重复返回原版本；不同修改须CAS。估算与人工保存分表，既有人工记录必然占优。owner GET /api/v2/owner/market-quadrant 附 estimates 和按实体类型的 estimation_summary。空心/虚线点表示未人工审核的AI估算；同一灵感在两个入口共享一个估算。
