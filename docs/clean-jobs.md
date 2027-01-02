# 纯净招聘 · GPM 内部样品 · 2026-12-28

从工作台「纯净招聘」或 [试用链接](https://gpm.quads.ltd/?view=jobs) 进入。想法是让求职者一次按城市、技能、办公方式和机构找工作，核对原始职位后，用免费简历模板准备投递。

## 已核对的样本

范围是 2026-12-28 [V2EX 内推帖](https://www.v2ex.com/t/1268181#reply0) 列出的渣打银行广州 31 条和天津 47 条。逐条打开 78 个不同的企业官网链接。77 条可解析职位编号、职级、地点、办公方式和起止日，按编号去重后广州 30、天津 47。广州 67406 没读到完整职位详情，排除。未统计人数，未把内推人的联系方式或个人承诺写进岗位。Band 4 最高、8 最低仅按本帖范围理解。原始链接保存在每条记录的 url 字段。

按北京时间过滤起止日，日期内仍可能被提前撤回。每个职位只展示官网正文提及的部分技能词，匹配词不等于任职资格。英文职位名与职级取自官网，跨国职位只展示本次两座城市中的工作地点。样本未自动刷新，未覆盖全国。官网直投和内推是不同渠道，按原帖说明，自投后可能无法再内推。

## 权限和产品边界

- 官网快照、企业直聘和猎头分开。官方页面不能证明 HR 活跃。后两类目前没有接入发布者，测试数据不进入页面。直聘和猎头均要求已核验身份和可用的活跃时间，满 14 天隐藏。后续真实账号需由服务端核验身份与活动记录，并在查询时执行下架规则。
- 简历文字仅在当前页面内存中处理，支持两种版式、打印为 PDF、按技能词重排。仅收藏的职位编号存入本地浏览器。未接收投递、未接入模型、没有对外宣传或投流。
- [MyBMI 中文站](https://mybmi.amlun.com/zh) 是体重日记 App 介绍页和 BMI 试算器。实测网页版两组文本框和滑杆，参考其快速调整和即时反馈。本站使用自己的纸飞机插画与简历版式，没有复用对方图片、品牌或代码，未测试原生 App。
- 公开运营前需核对招聘服务资质、信息审核、来源使用权限及简历个人信息处理。见人社部《网络招聘服务管理规定》[第九条](https://www.mohrss.gov.cn/xxgk2020/gzk/gz/202112/P020211229518511385731.pdf#page=3)。公开可见不能直接推导出可批量转载或免许可经营。

## 保留的方向

全国多来源职位去重、屏蔽机构、猎头身份披露、HR 活跃追踪和免费可视化简历。用户提出抖音与 B 站展示真实筛选过程，未投放。后续竞品与痛点调研分别记录求职者找到有效岗位所需时间、投递后响应情况和付费成本。这里仅记录产品设想与样品验证，不含投资判断。

## 2026-12-28 修订 · 先说需求，或直接给简历

首页不展示来源帖子、默认结果、职级或城市表单。输入一句要求回车，或直接粘贴简历、导入 DOCX、TXT、MD。可以再用一句话缩小简历匹配范围。PDF 需复制正文。简历在本页内存中处理，查看官网不会附带简历，也不会向企业自动发送申请。

浏览器用本地词表识别城市、岗位方向、技能、办公方式和排除项。岗位方向以标题为依据，技能看标题及已提取词。薪资、加班等缺失信息单独提示，不能判为满足。只展示当前库中可匹配的记录，简历模式要求至少一个方向或技能重合，按重合项数排序。柱条是相关结果条数，不是录取概率。简历可以先用来匹配，找到目标后再做版式并导出。

局限是本地词表不能覆盖所有说法，复杂组合可能漏识别。数据范围沿用上述快照，没有接入全网检索。没有调用大模型、外发简历或自动投递。

## 2026-12-28 私人双端试用与商用核查（更新上述样品范围）

同一登录工作台内切换招聘方与求职者。企业登记、内推和大厂标签由发布者自报，猎头单独标识。发布或确认后展示 14 天。简历匹配在浏览器进行，只有确认站内投递才保存称呼与简历正文到工作台数据库，撤回删除该申请。外部岗位跳原站。未开放独立企业账号、公开发布或自动投递。

本次检查公开说明、接口文档与条款中有关商用、复制、转载及采集的范围。初次本地读取 7 个企业职位板 859 条、社区 43 条，另有渣打 77 条历史快照。记录数不代表在招数。以下 9 个来源均未找到覆盖本产品的商业转载许可，未查到合同或作者逐条授权。未覆盖小红书、微信、脉脉及其他国家的本地法律审查。

|来源与核查入口|核查结果|
|---|---|
|[V2EX](https://v2ex.com/about)|订阅可读，未确认平台能转授权各作者正文|
|[渣打](https://www.sc.com/en/global-careers/experienced-hire/hiring-process/faqs/)|申请说明未授予聚合分发权，内推帖也不能替银行授权|
|[MongoDB](https://www.mongodb.com/legal/terms-of-use)、[Riot](https://www.riotgames.com/en/terms-of-service)、[Duolingo](https://www.duolingo.com/terms)、[Reddit](https://redditinc.com/policies/user-agreement)|通用网站或产品条款适用范围各异，不能据此推定职位板获准转载|
|[Agoda](https://careersatagoda.com/privacy-statement/)、[Airbnb](https://careers.airbnb.com/)、[Stripe](https://stripe.com/legal/publishing)|招聘隐私说明、招聘入口或产品发布规则未确认此项许可|

上述七家职位板通过 [Greenhouse](https://docs.greenhouse.io/job-board.html) 读取。公开 GET 是访问方式。核查时要区分职位事实、原创描述和批量数据利用。依据[著作权法第二十六、三十五条](https://fjca.miit.gov.cn/zwgk/zcwj/wjfb/art/2020/art_3fd5e3c5e6624d95af229036f95e20d3.html)，受保护表达通常需许可，报刊转载条款不能直接套用到招聘网站。另查[最高法数据案例](https://www.court.gov.cn/zixun/xiangqing/474431.html)及[五部门招聘通知](https://www.cac.gov.cn/2026-01/15/c_1770207718756257.htm)。公开运营还需核查资质、账号和来源标注。

服务端只认部署机 CONF_DIR 同级的 CONF_DIR-jobs/clean-jobs-grants.json 数组。运营者核对授权方权利、平台条款、地域、期限、可用字段及用途后才可录入。每条含 holder、evidence（可追溯凭据）、reviewed 为 true、from 和 until（ISO 起含止不含）。scope 为 collect 时 subject 是来源键，commercial-display 时是来源键加冒号和精确岗位 ID（站内用 internal）。分开审批，刷新页面重查。没有凭据时不发采集请求，已存记录仅在私人界面核查。授权标签不构成投广告或第三方再分发许可。

## 2026-12-28 竞品对照后接入的两家职位源

沿用已有 9 个外部来源的权限。以下是新增的两个接口，首轮实测的来源许可仅覆盖按条款在自营产品展示。此前 9 个来源的核查结论不变。

|来源|采用的接入方式|保留的限制|
|---|---|---|
|[Himalayas 第 113 条](https://himalayas.app/terms)及[API](https://himalayas.app/api)|公开免密接口，可用于自营应用商业展示。按中国、美国和不限地区取样。中国和美国后端各最多 3 页，另取中国最新、全球最新各 1 页|使用原样 applicationLink，标明可点击来源，到期下架。不得向其他聚合站转供，不生成招聘结构化数据。按需查询原站状态，404 或 410 隐藏，网络故障不标已关闭|
|[Jobicy 公平使用条款及商业使用问答](https://jobicy.com/jobs-rss-feed)|公开免密接口，可用于商业项目。最近 7 天的最新职位和美国后端各最多 100 条，逐批核对状态|不传任何密钥，不使用付费的原始 ATS 地址。显示来源并回链 Jobicy。只显示返回 active 的记录|

访问找工作页有到期缓存才更新，不常驻轮询。两家均在服务端按固定条件取样，简历与用户搜索词不交给职位源。每个查询成功后复用一小时，失败后五分钟内不重复拉取，限流按 Retry-After 且至少一小时退避。仅连接固定域名，禁止重定向，详情核验只接受当前缓存内 ID。独立保存在部署机的 CONF_DIR-jobs/clean-jobs-public.json。旧记录超过六小时或达到截止时刻即隐藏。

授权来源按源内永久标识去重，跨网站没有相同凭据时不合并。名单的国家条件与全球远程分开。多地区职位可进入多个国家筛选，人数不能相加。来源未限制地区不等于无需签约资格。薪资不换算币种或月薪。正文只取技能和待核对的居住地、时段、许可、到岗提示，提示本身不判断申请资格。状态只表示读取当时的源站结果。站内仍按发布者确认后的 14 天有效期展示。

[试用](https://gpm.quads.ltd/?view=jobs)可直接搜“国内远程后端”“美国远程后端，薪资透明”或“全球远程”。点击原链接不计投递，自己标记后的外站跟踪仅保存在本浏览器，删除记录不会撤销外部申请。站内和外站分开统计。

对照[职先机](https://jobs.ultraai.site/sources)、[Indeed](https://docs.indeed.com/job-sync-xml/xml-feed)、[Teal](https://www.tealhq.com/tools/job-tracker)及[千里策](https://www.v2ex.com/t/1262909)。详细检索、抽样、价格、反例及判决保留在 competitor-flow 的 docs/1228/clean-jobs-sourcing.md。无公开注册、投放或外发简历。

### 2026-12-28 按相关性补漏

将初版按时间排序的美国后端样本与 [Himalayas 相关性检索](https://himalayas.app/jobs/api/search?q=backend&country=US&exclude_worldwide=true&sort=relevant) 对照，现有采样未覆盖原站前十条。增加相关性首屏和中国区前端两页，继续按源内职位标识去重。按“近 7 天”“过去两周”“最近 30 天”“今日更新”筛选时，使用来源的发布或更新日期，按北京时间自然日含当天。刷新不会把旧岗位排成新发布。仅看允许商业展示的来源可打开[已筛选的私人工作台](https://gpm.quads.ltd/?view=jobs&scope=licensed)。该筛选用于内部核查，不能替代服务端对外发布控制。

## 2026-12-29 · 私人五城开发岗与简历

[GPM 纯净招聘](https://gpm.quads.ltd/?view=jobs)默认显示「优先看」。服务端独立定时更新，首次进入显示本次通过复核的数量，此后提示这台浏览器里新入选的编号。新入选不代表新发布。没有外部消息或自动申请。旧工具保留在[原版](https://gpm.quads.ltd/?view=jobs&mode=classic)。本页仅限个人登录工作台，未开放商用展示。

### 怎样筛选和核验

- 北京、上海、广州、深圳、杭州，以官网注明的工作地点为准。一个多地岗位可出现在多座城市。按发布方职位编号去重，标题相同但有独立编号的岗位可能代表不同编制。方向依据标题和开发职责，可多选归类。排除标题明确的猎头、外包、非研发、实习等。无法从标题保证实际签约主体或识别全部外包。
- 有日期的岗位需在北京时间近 14 个自然日内发布或更新。优先看还要求近 6 小时列表和单岗回查的编号、标题、城市一致，且无明确过期或停招信号。已知首发已满 30 天或有长期重复记录的降到全部线索。刷新日期本身不会把原有岗位变成新岗。14 天和 30 天是经验阈值，未用真实招聘回复率训练或校准。
- 只有官网列表、无日期、详情暂时读不到、超出优先时限的进「全部线索」。明确关闭、到截止时间、从完整新列表消失，或列表超过 24 小时未成功读到，均从当前结果移除。未查全时，旧页的未重读条目降级，禁止以缺页判定停招。官网有记录仍可能冻结编制，无法确认企业是否阅读或处理了简历。
- 操作时点开岗位重核，单岗缓存 5 分钟。服务启动时及每 5 分钟检查一次到期时间，打开工作台和岗位页只读快照。成功来源间隔 1 小时，手动更新至少间隔 30 分钟，失败来源 15 分钟后重试，限流按返回时间延后。每个源顺序分页，通用上限 60 页，蚂蚁上限 80 页，每轮分页最多 4 分钟，网易遇页间重叠才用另一种分页补查一次。每个来源每轮最多复核 60 条近期候选，连续两次无法判断或超过 3 分钟即停止该来源的自动复核。未完成的不进入优先看。
- 采集只用固定来源和公开职位字段。回查小红书用官网职位原名，其他站用原始编号。无登录态、求职输入和简历外发。仅保存筛选字段和简短职责片段，原文和申请均回企业官网。服务端缓存写在配置目录同级的独立 jobs 目录，不跟随代码发布。

### 当日核对范围

下表为北京时间 12 月 29 日早晨本地实测。官网总数含其他城市和非开发岗，不能当作推荐数量。采样会变化，以界面显示的读取时间和筛选依据为准。

| 官网 | 不同编号 / 官网总数 | 回查依据 |
| --- | ---: | --- |
| [腾讯](https://careers.tencent.com/search.html) | 1893 / 1893 | 列表有效标识及同编号详情 |
| [网易](https://hr.163.com/job-list.html?workType=0) | 1895 / 1895 | 社招、招聘人数及同编号详情 |
| [美团](https://zhaopin.meituan.com/web/social) | 2831 / 2831 | 社招状态、截止日期及详情首发时间 |
| [蚂蚁集团](https://talent.antgroup.com/) | 1202 / 1204 | 同编号详情。两种分页均差 2 个编号，可能漏岗 |
| [小红书](https://job.xiaohongshu.com/social) | 874 / 874 | 用官网标题重查，要求原编号及招聘中状态 |
| [携程](https://job.ctrip.com/#/experienced/jobList) | 377 / 377 | 按官网投递编号回查职位 |

另查 12 个官网页面，未能取得可靠日期的只列线索。来源包括 [YouNavi](https://younavi.me/careers)、[授客 AI](https://www.soke.cn/careers)、[MemoryLake](https://www.memorylake.ai/zh/careers)、[光启无界](https://lumicross.ai/zh/careers)、[飞派科技](https://www.flypai.com/jobs.html)、[杰诺科技](https://jienor.com/join/)、[DTNS.OS](https://www.dtns.top/join.html)、[EverMind](https://evermind.ai/zh/careers)、[LiblibAI](https://www.liblib.art/us/joinus)、[风铃 AI](https://wbellai.com/careers)、[具影智能](https://www.joiningsim.com/pages/careers/frontend-engineer.html)、[优码云](https://www.umayun.com/careers)。

共 688 条五城开发岗线索，210 条近期岗位回查一致，其中 20 条已知首发满 30 天，余下 190 条进入优先看。例如[美团券平台岗位](https://zhaopin.meituan.com/web/position/detail?highlightType=social&jobUnionId=4104208400)显示 12 月 28 日刷新，详情首发为 1 月 15 日。无证据证明其已经停招。[百度](https://talent.baidu.com/jobs/list?recruitType=SOCIAL)本轮返回未授权，[小米](https://hr.xiaomi.com/)的公开查询拒绝请求，京东的筛选结果未能可靠复现。未覆盖字节、阿里各业务线、需要登录的站点和全网中小企业。不能估算全网召回率。

### 简历与同步

[我的简历](https://gpm.quads.ltd/?view=jobs&tab=resume)可导入 Simple Resume 或简历工坊备份，DOCX、TXT、Markdown 以正文方式导入。针对岗位复制基础简历，重排已有经历，缺少的技能只提醒。可点预览文字改动、备份单份 JSON 或打印为 PDF。浏览器本地存储版本、收藏、投递进度及入选历史。同一设备上不同域名的数据也不互通。跳到官网不记录投递，投完再手动标记。

Simple Resume 以同级 simple-resume 目录的编辑器为准。Vite 开发监听组件、样式、两个图标、类型、迁移和字段路径工具，共 7 个文件。构建前再同步，运行 `node scripts/sync-simple-resume.mjs --check` 可对照。独立检出缺少上游时使用仓内已同步的组件。新增应用依赖、跨库接口变动需重新适配并验证。线上版本随 GPM 正常构建发布更新，单独发布 Simple Resume 不会热替换线上资源。用户数据、账户、设置与模型请求不复制。

### 实现参考与反例

2026-12-29 在 GitHub 搜索 “careers Tencent job board China portal API” “社招 官网 分页 职位” “job board stale ghost jobs status reposted” “local resume tailoring version PDF”。复核 9 个直接相关实现。[Hiring-Radar](https://github.com/simonlin1212/Hiring-Radar)、[AILabsWatch](https://github.com/iFurySt/AILabsWatch/blob/main/docs/references/chinese-ai-labs-jobs.md)、[career-ops-ui](https://github.com/Fighter90/career-ops-ui/blob/main/server/lib/sources/tencent.mjs)、[job-pro](https://github.com/HA7CH/job-pro/tree/main/cli/src)、[JobHunt-CLI](https://github.com/Enzoding/JobHunt-CLI/tree/main/src/sites)用于核对公开来源和分页差异。[SignalCheck](https://github.com/jonokane/signalcheck)、[jobs](https://github.com/galason/jobs/blob/main/docs/agents/job-lifecycle.md)用于查证页面可达但已关闭、分页截断的反例，另参考 [Google 的过期职位处理](https://developers.google.com/search/docs/appearance/structured-data/job-posting)。[Reactive Resume](https://github.com/reactive-resume/reactive-resume)、[Rizzume](https://github.com/katpadi/rizzume)用于比较简历版本和导出。直接复用自有简历工坊和 Simple Resume，公开仓库只参考方法，自行实现固定的只读来源和核验逻辑，未安装其依赖。

X 公开索引及站点检索覆盖“[僵尸岗位 反复刷新](https://x.com/search?q=%E5%83%B5%E5%B0%B8%E5%B2%97%E4%BD%8D%20%E5%88%B7%E6%96%B0)” “job board stale postings” “resume tailoring per job”，有效原帖 0，未覆盖登录后内容。没有把搜索缺失当成没有需求或同行。未试投、未联络招聘方，未调用第三方推理。

### 2026-12-29 首屏与后台更新

云端 GPM 服务启动后按来源检查到期时间，无需打开浏览器。采集过程中仍可浏览已有列表。只有主动选择岗位、打开单岗深链或手动复核才按需查详情。保留原有六小时核验期限、过期隐藏与限流规则。登录工作台首页空闲时预读岗位，直达时并行读取代码和快照。列表在同一页面会话内保留五分钟，三十秒内复用，前台每五分钟读取服务器快照。其他列表（快讯、备稿、收件箱、雷达、任务）在页面切换时复用一分钟以内的内存数据，不做跨账号持久化。

参考检索 GitHub 与 X / Twitter 公开索引，关键词 SWR stale while revalidate cache prefetch react、vercel swr cache preload deduplication stale。有效样本 [SWR 发布说明](https://github.com/vercel/swr/releases) 1 项，X 公开索引 0 条可核验原帖，未覆盖登录内容。借鉴提前读取、并发复用和缓存回显，在现有请求层实现，不增加依赖。

### 2026-12-31：独立找工作入口

- 主导航及手机版菜单进入 `/jobs`；`/jobs/`、原 `/?view=jobs` 兼容，简历/投递记录/详情可独立刷新与前后退。`/jobs?scope=licensed` 仍使用原授权公开远程来源，`/jobs?mode=classic` 保留原版工具。不扩大服务端来源许可，不新增采集商、后台任务或自动投递。
- 原五城官网筛选之外，可按来源明确薪资、经验、办公方式、来源、首发/更新日期筛选。数值薪资下限只接受明确人民币/月及可确定下限；没有可靠币种、周期、日期或经验的结果标未知，不从采集时间推断发布日期。
- 可手工导入 JSON 数组（或仅含 `jobs` 数组的对象），1–300 条、每文件不超 256 KiB。字段白名单：`title,company,url` 必填；`city,pay,experience,work,sourceName,skills,roles,publishedAt,updatedAt,deadline` 选填。日期为 YYYY-MM-DD，技能和方向为字符串数组。URL 必须是公开 HTTPS 域名形式、不含凭证/端口/内部地址；校验 DNS 字面格式、根尾点及内网后缀，并统一检查查询和 hash 参数中的常见签名、令牌及联系字段（包括百分号编码别名）。不做 DNS 解析，仍未验证真实域名、任意不透明私密参数或岗位有效性；请只提供公开岗位链接，GPM 不访问导入的任意网址。仅按原来源链接（忽略广告参数）+公司+岗位+城市完全匹配去重；不合并不同职位编号。导入记录只存本浏览器独立键，永远不进入官网优先看、官网覆盖或服务端采集缓存；不会修改已有简历及投递记录。清空需手动确认。
- 本地验收：`node --test tests/city-jobs.test.js tests/cleanjobs.test.js tests/job-feeds.test.js tests/jobs-entry.test.js`，以及 `node scripts/check.js`、`cd web && npm run build`。实际服务器/浏览器使用一次性合成缓存/PG：设置 `GPM_TEST_PG_BIN`（initdb/pg_ctl 路径所在目录）、`GPM_TEST_PSQL`（psql 绝对路径）、必要时 `GPM_TEST_PG_LIB`，`GPM_TEST_PLAYWRIGHT` 和 `CHROMIUM_BIN` 为本机可执行 Playwright/Chromium，再运行 `node tests/jobs-route-harness.cjs`。只监听 loopback，清除实际凭据、拒绝外部网络；不使用生产数据。测试保留合成日志以便排错。
- 单独源验证（非合成验收）：2026-12-31 09:03:26 UTC，Himalayas 官方公开 API 的原有中国前端搜索固定通道返回 HTTP 200，分页回包 20 条，响应自报总数 29，现有 parser 保留 20 条符合源记录基本条件。参见 [官方 API 条款和用法](https://himalayas.app/api)、[官方服务条款](https://himalayas.app/terms)。这并不验证各岗位的最新开放状态、工资、身份或是否能投递；未获取招聘方额外确认。详细样例打印因原脚本引用了 downstream 字段失败，未作为独立逐岗位验证。

### 2027-01-02 · [招聘市场](https://gpm.quads.ltd/jobs?tab=market)

在找工作里选择方向，看国内外占比、正文补充识别数、常见技能和 GPM 已核验的相关岗位。统计是离线快照，岗位列表使用现有城市缓存。列表的更新按钮不会重算快照。未把训练集当作可投职位，无简历依赖、原文入库或额外运行时采集。

- 2027-01-02 北京时间复用 city-sources.js 的社招列表范围与分页格式，覆盖[美团](https://zhaopin.meituan.com/)、[网易](https://hr.163.com/)、[蚂蚁](https://talent.antgroup.com/)、[小红书](https://job.xiaohongshu.com/)、[携程](https://job.ctrip.com/)。不按 GPM 既有方向预筛，先按内地城市、来源编号、职责及要求字段留 6,564 条。携程用合并字段，腾讯列表缺单独任职要求未纳入。再去重和筛选，开发岗 898 条。不是全国或三家综合平台正文普查。
- Greenhouse 53 个企业公开列表使用 content=true，企业名和各自地址在页面来源区。按招聘系统内部编号合并，过滤缺少地点、中国及部分相关地名，余 13,483 条，同法筛出开发岗 1,748 条。以海外科技公司为主，远程及多地岗位归属可能不准。前一日 [CodeMind](https://jobs.codemind.site/career-insights/market) 检索的 2026-12-30 全球汇总另列，不能作为海外正文样本的分母。
- [中文学历要求语料](https://huggingface.co/datasets/wangzihaogithub/job-educational-parser-dataset-08-0-0805) 2025-08 版，Apache-2.0。仅取 default 下 train、validation、test 三个 CSV，SHA-256 与仓库文件元数据一致。共读 265,897 条，去重非空 223,892 条，开发岗 16,960 条。不含可核实的全国地点与统一招聘日期，不并入当日样本。未用学历标注做岗位技能判断。
- 标题筛职业，正文至少 80 字符并含编程证据，排除明显的销售、运营、测试等。按公司、标题和规范化正文去重，历史集无公司字段。对官网同雇主至少重复 5 次且覆盖两成记录的长句降噪。正文提到不等于主要职责，可能包括加分项、协作与工具使用。全栈优先，方向可重叠。未归入六类的开发岗计入分母。未做抽样权重校正或独立标注精度验证。
- 企业类型沿用 01-01 独立样本，检索软件工程师、软件开发、开发工程师及城市变体。BOSS 直聘与智联直接访问遇验证，使用近期公开索引。猎聘读公开列表。仅智联字段统计所有制，不把企业名称推断为所有制。[独角兽名单](https://resource.emagecompany.com/world/2026hurununicorn.html)按 2026 年上榜时品牌核对。国聘和 Apple 中国定向结果不进分母。

离线重算使用 python3 scripts/job_market.py 本地快照目录 YYYY-MM-DD 输出 JSON，核对后更新 web/src/jobs/market.json。输入只读，包含三份按分区重命名的 CSV、cn-来源键-页码（mt/ne/ant/red/trip）原始 JSON、jd-企业标识 Greenhouse JSON，均不提交。原始数据不在服务器上。历史公告和发布状态变化后，不能靠日期回溯重建相同快照。

验证使用 python3 -B scripts/test_job_market.py 与构建后的 node tests/job-market-browser.cjs。检索 GitHub “job description skills extraction job market dashboard” 和 “grouped bar chart job market skills comparison”，参考 [SkillNER](https://github.com/AnasAito/SkillNER) 和 [Basic Job Market Dashboard](https://github.com/Abhis129/Basic-Job-Market-Dashboard) 两个项目的规则抽取、图表筛选方式。为复用现有招聘页与中英文分类，不引入额外模型或图表依赖。X 公开索引搜 job skills extraction job description dashboard 和 China recruitment dataset，无有效原帖，未覆盖登录内容。

## 2027-01-02 投递池

[投递池](/jobs?tab=targets) 使用工作台登录和已有 clean-jobs POST（op 为 targets）。独立读取部署目录外的 localDir/job-targets.json。仅返回人工筛查后的岗位摘要和统计。没有快照时返回空列表。只读，不发申请，不改收藏、简历、投递记录或官网缓存。非自动刷新。列表链接可能随时间变动，页面标出列表索引。广告月薪下限分档，额外薪数不参与分档。未披露薪资不推算。多地只计一个城市，同一招聘页可关联不同岗位。

- 2027-01-02 GitHub 检索 job board salary filters job tracker issues，参考 [Job Boards Scanner](https://github.com/policani/job-boards-scanner) 1 个项目的薪资、地点与描述证据分离做法。复用已有 React 导航和接口，无需引入外部采集器。X 搜索 job tracker salary filter 与 AI native full stack hiring，公开索引无可验证相关讨论。补查 [V2EX 全栈技术栈讨论](https://v2ex.com/t/1246444)、[Agent 全栈招聘](https://www.v2ex.com/t/1248181) 和 [HN 招聘串](https://news.ycombinator.com/item?id=49922569)。未形成可量化的职业地位排序。
- 广州、深圳以高级前端、React、偏前端全栈、AI Native、Agent、架构、视频和可视化为检索词。BOSS 65 个可读列表页和搜索摘要含重复岗位，入池 40 条含上轮 1 条，均为挂牌线索。[广州示例](https://m.zhipin.com/zhaopin/804c3d0b441bbe8f03J529S0GA~~/)和[深圳示例](https://www.zhipin.com/zhaopin/fec2d5e80aaab8c51nJz2N24GQ~~/)。[猎聘](https://www.liepin.com/city-sz/zpwebgaojiqianduankaifagongchengshi03/) 13 个含职位卡的列表文件，12 条初筛详情遇验证码。[智联](https://m.zhaopin.com/jobs/CC144280140J40941611008.htm) 34 个不同页面地址，含隐藏薪资、异地与能力错配，猎聘和智联本轮均无新增入池。未覆盖登录专属岗位或所有中小企业。
- 企业官网按 city-sources 的六个源分页，源内编号去重 8882 条（不限城市和职能）。广深初筛 39 条含前端、全栈、Web 开发、React 或 Vue 等关键词的岗位，含误命中和排除项，岗位要求按关键词多标签计数。腾讯补查 20 个详情。例见[腾讯](https://careers.tencent.com/jobdesc.html?postId=2124799769984548864)、[网易](https://hr.163.com/job-detail.html?id=73896)、[小红书](https://job.xiaohongshu.com/social/position?positionId=23495)。该快照不计入招聘市场总量。薪资、签约方和后端要求需要复核。

## 2027-01-02 招聘市场分面筛选

[招聘市场](/jobs?tab=market) 同行取并集，跨行取交集，每行计数排除自身的选择，关键词作用于所有行。参数随链接保留。原市场图表移至[统计对比](/jobs?tab=analysis)。桌面导航嵌入找工作，窄屏复用同一路由。

登录接口 catalog 从 localDir/job-catalog.json 只读三平台分析样本，部署目录外存储。2027-01-01 的 BOSS 直聘 302、猎聘 57、智联 180 按原记录保留。2027-01-02 对照 BOSS 和智联 45 个公开列表页，按来源链接、职位与公司匹配 290 条，并利用猎聘已有职位卡补充行业、人数。共 308 条有规模、295 条有行业。示例见 [BOSS](https://www.zhipin.com/zhaopin/93100ed20591d7260nB_0tW_Fw~~/)、[智联](https://www.zhaopin.com/zhaopin/6c931c987c6d4587aa04afa94b41ff7a/)、[猎聘](https://www.liepin.com/)。未披露单列。方向来自标题及匹配到的摘要，行业可多选，第三方发布和外包信号区分。官网采用现有已核验快照，不跨平台推算唯一岗位数。市场研究样本不写入个人投递池。

GitHub 检索 algolia instantsearch refinement list disjunctive faceting counts，参考 [Algolia 动态分面](https://github.com/algolia/dynamic-faceting-instant-search-guide) 1 个项目。X 检索 faceted search filters UX counts multi select，公开索引有效反馈 0 条。沿用现有路由和本地计数，未接外部搜索服务。
