# 蓝海产品排行与会话分发 · 2026-12-27

[产品排行](https://gpm.quads.ltd/blue)和[执行监控](https://gpm.quads.ltd/blue#/runs)共用 GPM 登录和部署。原来的案例、试单、技术口播和迁移可从更多打开。旧收藏不再展示，已有本地数据保留。20 个产品用原始任务 ID 和产品名关联，变更排序不改变会话编号。

## 三项数字

- 首年乐观单月毛收入，取 12 个月内最高的完整付费单位数乘单价。按次不累计，订阅按上月活跃数扣流失后加当月新增。按每人每月 120 小时扣基础工时，再除以单位服务工时向下取整作为容量上限。
- 从开工到第一笔客户实际净到账。无账单显示基准情景的首款月份，最快和最慢假设在详情。首款可能始终不来。软件和人工收款分开标注。混排时估算月按 30 天换算。
- 同一峰值月的现金预算等于固定预算加流水乘以变动成本率。一次性启动金和个人工时分列，公开云价格仅作对照。当前本机功能可不新增云费用。实际成本按手录月份合并服务器、API 和其他，表内估算按元取整，实付保留到分。

情景由原 139 项三档测算及后续补测的任务参数映射而来。20 款的数值和出处见 [产品数据](../../web/src/blue/src/opportunities.json)，合计 52 个不同的公开链接。地区按机构、实际使用、商店或案例识别。美国学区有一笔 4.99 美元的电子贺卡商户记录，中国校方采购摘要有 249 元转写会员。公司全球收入不能作为产品本地销量。没有自有账单和订单的核验，尚不能据此建议扩大投入。仅考虑小范围验证定向简历的人工服务，人工成交不外推软件。公开网页检索范围包括企业客户案例、采购、校园使用、厂商定价和应用商店评价，未覆盖私域订单或真实拉新成本。

账目按产品保存在当前浏览器的 bol:actuals:v1，可选择导出、迁移。每项限一条首款与一份月账摘要。信息不完整时不替换估算。旧试单没有产品编号和起始日，不自动归属。

## 分发与停止

一句话按原产品名、固定会话编号、常用别名、分句及共同条件本地拆分。输入“岗位雷达按猎头去重，简历工坊导出 PDF”可先预览两条。可改写、移除、补选。匹配不到或有歧义时交给用户核对。未确认不写入队列，未使用额外模型做意图解析。规则无法覆盖所有口语。停止动作仍走原有单独确认。

- 仅登录的工作台所有者可以同源提交。服务端核对配对清单、终态轮次、心跳、现有待办和批次。任务按会话处理，同批各会话可分别成功或阻塞。等待时可撤回，抢占时清除当前派单记录里的任务原文，状态接口只返回元数据。Codex 会话及其交付报告按原机制保留。
- 本机复核线程 ID、标题、工作目录、上一轮、已有排队消息以及已登录的 Codex 账户所有可用额度窗口。到达保留线不投递，额度不可确认也不投递。写入只走原会话队列，不恢复会话、不改写日志、不操作输入框。回执核对独立派单 ID。仅收到排队确认时不算已执行。
- 空闲但未被桌面载入，或上轮中断后暂停的会话可能不会自动消费队列。默认 90 秒内未开工由在线本机尝试撤回。写入不明时只核对，不自动重发。本机掉线期间无法保证及时撤回或强制停止。运行中使用原有 15 分钟、80 次工具调用、50% 额度保护，受读数滞后与本机停止权限限制。原有停止操作可能切换 Codex 窗口。

## 技术检索与复用

2026-12-27 使用通用描述搜索 X/Twitter 公开索引、GitHub 实现和反馈、Apple 与 OpenAI 官方资料。可用 GitHub 样本 9 个，官方文档 2 处。X 公开索引未取得可核实原帖，未查登录后内容。未复制第三方代码。复用 GPM React、Ant Design、既有账号与会话监控、PostgreSQL 以及本机官方 CLI 队列。现成财务工具没有这些产品的开工和服务工时。采用具名规则配合确认预览。辅助功能切换目标对焦点敏感，已排除键盘和输入框方案。跨进程恢复会话会遇到写入冲突，已通过两个独立 app-server 的隔离用例确认官方队列可以传递消息。

- [桌面写入冲突](https://github.com/openai/codex/issues/37450)
- [SaaS 收入成本情景](https://github.com/king-of-the-grackles/saas-business-model-tool)
- [Home Assistant 意图匹配](https://github.com/home-assistant/core/blob/dev/homeassistant/components/conversation/default_agent.py)
- [macOS 文本操作示例](https://github.com/nikiomori/Pretype/blob/main/Sources/Pretype/AXText.swift)
- [向桌面已有会话发消息](https://github.com/openai/codex/issues/54683)
- [支持队列的公开讨论](https://github.com/openai/codex/discussions/46797)
- [未载入会话不会消费队列](https://github.com/openai/codex/issues/44491)
- [暂停自动投递的状态](https://github.com/openai/codex/issues/56914)
- [Codex 官方队列用例](https://github.com/openai/codex/blob/main/codex-rs/app-server/tests/suite/v2/thread_queue.rs)
- [Apple 辅助功能属性](https://developer.apple.com/documentation/applicationservices/kaxvalueattribute)
- [OpenAI app-server 文档](https://developers.openai.com/codex/app-server/)

### 实际检索词

- `site:x.com codex app server multiple threads dispatch tasks turn start local desktop same chat issues`
- `site:x.com natural language routing multi task dispatcher agents approval confirmation preview commands`
- `site:github.com/openai/codex app server thread resume turn start same desktop concurrent turns thread lock status embedded client`
- `site:github.com user feedback codex app server multiple threads dispatch tasks web UI turn start desktop concurrent session`
- `site:x.com SaaS first paying customer time costs hosting monthly revenue calculator prelaunch dashboard sales validation audience geography`
- `site:x.com indie software bootstrapped first paying customer how many days conversion sales funnel`
- `site:github.com SaaS revenue financial model expenses cash flow churn assumptions forecasting business calculator open source monthly`
- `site:github.com command natural language dispatch intent router split multi intent deterministic alias disambiguation multiple commands confirmation preview`
- `site:developers.openai.com codex app server thread resume turn start interrupt live threads desktop same session app server`
- `site:developers.openai.com codex CLI exec resume existing thread id noninteractive resume json usage app server`
- `site:x.com mac accessibility electron AXSelectedText AXValue contenteditable set input AXPress automation send composer`
- `site:x.com codex desktop local Mac accessibility automation composer typing existing thread`
- `site:github.com AXSelectedText Swift accessibility macOS AXValue Electron Chrome contenteditable textarea insert text AXPress Apple Accessibility issues`
- `site:github.com macOS accessibility Swift AXUIElement AXSelectedText set value contentEditable mac desktop insertText no clipboard AXTextArea`
- `site:developer.apple.com kAXSelectedTextAttribute kAXValueAttribute AXUIElementSetAttributeValue AXPressAction AXUIElementIsAttributeSettable Swift macOS`
- `site:github.com intent detection multiple intent command slot parsing matching aliases allowlist multi intent javascript deterministic routing tests`
- `site:developers.openai.com codex desktop app app server unix socket attach existing app turn same thread writer control other clients`
- `site:github.com/openai/codex app-server proxy unix:// app server default exposed socket Desktop active writer turn start same thread macOS app`
- `site:github.com/openai/codex app-server thread active writer supported resume cli desktop fork thread background turns macos app external clients open thread concurrently send message codex app MCP tools`
- `site:developers.openai.com/codex app server thread fork resume unix desktop connect to running session turn/start`
- `site:developers.openai.com/codex codex://threads/ deeplink existing thread prompt start conversation codex app desktop sending message without focus`
- `site:github.com/openai/codex "thread/append" active writer limit fork started thread new message app-server Codex Desktop concurrent UI lock active writers`
- `site:x.com codex cli desktop resume "active writer" thread mac app server fork supported clients thread same thread`
- `site:github.com/openai/codex "codex queue" active writer app-server queue resume polling takes idle thread queue local daemon messages cli session manually`
- `site:github.com/openai/codex thread queue background polling queued message open desktop codex queue deliver cross process local writer transport queue expire`
- `site:developers.openai.com codex queue --thread --message CLI --resume`
- `site:github.com/openai/codex "queue" CLI "queued message" --resume thread writer idle guard app-server dispatch polling queue source code`
- `site:x.com "codex queue" "--thread" codex CLI inter agent pending message when idle desktop`

## 检查

- 单元测试包括 20 个原任务的对应关系、首款与月账、订阅续费和容量、拆单、同源所有者、低额度、数据库并发占用、撤回和超时。数据库验证只写临时表。
- 本机 CLI 0.180.0-alpha.5.1 生成实验协议。用隔离的 HOME 和 CODEX_HOME，两个独立 app-server，只允许临时本机 HTTP 回环响应模拟，未配置登录凭据。第一进程创建一个用例线程，第二进程用 GPM 的 processOne 注入模拟余额和测试身份，真实调用 thread/queue/add。原会话共完成两轮，队列余 0，GPM 回读到同一任务编号。另一用例核过专属撤回。此验证不代表 20 个生产会话均已实际接单。
- Chrome 隔离上下文逐一试开、返回 20 个产品，核过排序、国家筛选、实收与实付保存和刷新、产品直达正确会话以及旧入口切换。1440×900、1366×768、1280×720、800×820、600×750、390×844、360×736 可见十行，320×640 可滚动。表格底距均超过 64 像素。确认页验证了 50% 禁止派发以及模拟充足时三改二、单批次、两条不同任务，未向真实会话发送。

## 2026-12-27 修正 · 默认按性价比排序

原版默认按月流水单列降序。现在综合排序采用（首年乐观月收入上限 − 同规模月现金成本）÷ 开工到首笔软件付款的月数。便于比较现金结余和等待时间，没有满分，也不能当作回报率或净利润。一次投入、劳动成本、达量概率和市场证据不计入这三项，需另查。先按未四舍五入的结果降序，再按更短首款时间、更低现金成本、原编号排序。月收入未覆盖成本的靠后，按亏损额从小到大排，等待更久不会因此加分。点表头仍可单项排序，点「性价比优先」恢复组合顺序。

实收按每 30 天向上取整，不足一月按一月，人工首款保留但不影响软件排序。未确认与峰值可比的账单单独标注，避免将试用期的低成本套给峰值客户量。旧账不默认认作峰值。换月份需要重新标明。无实账时声声探、知识闪卡、简历工坊居前三。时光贺卡由收入第 2 降至综合第 7。沿用原有三档销量假设，真实订单及费用未核定。口径改变不构成商业立项。

技术检索于 2026-12-27 完成。GitHub 5 条有效资料，包括[价值与成本排序](https://github.com/arafatomer66/jira-for-developers/blob/main/08-project-management/03-building-the-plan-epics-stories.md)、[价值与工作量矩阵](https://github.com/SENTHAMILAN27/Strategic-Prioritization-Matrix-Tool)、[初始排序](https://github.com/TanStack/table/blob/main/docs/framework/octane/guide/sorting.md)、[表头无障碍](https://github.com/mgifford/ACCESSIBILITY.md/blob/main/examples/TABLES_ACCESSIBILITY_BEST_PRACTICES.md)及[数据更新丢失排序的反馈](https://github.com/TanStack/table/issues/1949)。X/Twitter 公开索引未取得可引用的直接样本，未查登录态内容。复用现有 React 表格和排序状态。已有排序方法的分子、分母与本任务不同，这里只参考交互、边界与测试思路，三项计算为专用比较规则。

- `site:x.com SaaS feature prioritization cost of delay divided by duration value effort WSJF cash profitability`
- `site:twitter.com prioritize product ideas first revenue cost duration effort value ranking bootstrapped founders`
- `site:github.com WSJF cost of delay divided by duration ranking backlog prioritization examples zero size tests issues`
- `site:github.com profitability idea prioritization calculator impact effort sort prioritization free rank cost in time`
- `site:github.com table aria-sort numeric sorting accessible buttons example columnheader W3C sorting`
- `site:github.com TanStack table sort default initialState sorting reset sorting state issues`

验证涵盖 20 行的计算、三项分别改变、同日首款、人工单、低开销试用期、可比账单、亏损与同分。Chrome 从收入排序切回综合排序，查验分页、搜索、三项数字、实付保存刷新和从详情进入原会话。常用电脑和手机首屏十行，320×640 支持内滚。静态检查、前端构建和 156 项用例通过。
