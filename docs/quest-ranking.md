# 任务看板排行 · 2026-12-27

“全部”合并当前审批状态的主线和支线。每页 10 项。默认按首年模拟结余除以总工时降序，偏好排除项后置，无估算项不排名。切换结余、工时或原优先分可单独比较。搜索任务、项目、篇章或复筛结论，筛选后名次从 1 开始。评分调研只更新原优先分，不更新模拟。排序不改变审批和执行顺序。

数据来自 competitor-flow 2026-12-26 五项尽调后重排的正常档及 12-27 复筛，44 项按任务 ID 关联，结余未扣本人薪酬和税。调整任务范围后需复核快照。其余任务不根据标题推测收益。小游戏、单机和轻量 3D 可进入评估，未以大中型制作假设覆盖旧估值。

同日公开检索 X / Twitter 的 antd table compact scroll height react，索引无有效原帖，不覆盖登录区。GitHub 检索 ant-design table scroll y pagination height sticky header resize，采用 [Table 文档](https://github.com/ant-design/ant-design/blob/master/components/table/index.en-US.md)及[空数据列宽问题](https://github.com/ant-design/ant-design/issues/53915)两项参考。复用仓库已有 AntD，单一滚动容器，翻页控件独立。Browser plugin not available，使用本机 Playwright 与 Chrome 复核。

## 2026-12-27 · 补测与表头排序

默认全部状态，原有待审批和已审批可分别查看。按排名排列时优先比较每小时结余并把偏好排除项后置，直接点击元/小时按数值比较全部。搜索和换列排序保留当前主支线、审批范围内的原排名。8 个数据列均可反转，任务和复筛按中文排序，状态按流程，空值双向置底。操作和勾选为控件。旧优先分属于原任务，不代表新产品可行性。

本日从 99 项拆出 30 个产品假设，17 个合并到关联方向，52 个为案例、选题、核查或业务边界问题。新旧共 74 项可比较。无实测时不计为市场验证。旧 44 项不变。新增参数为情景假设，来源链接只用于同类产品对照。

quest-products.json 以任务 ID 关联，inputs 顺序为单价、启动、月固定含推广、贡献率百分数、月流失百分数（0 表示按次）、月基础小时、每单或户月小时、首次收款月份、每月新增量。保守推迟两个月且新增减半向下取整，乐观提前一个月且新增翻倍。12 个月均扣固定费，启动费一次扣除，月初支付固定费用后取最大缺口，月末收款。本人时薪与税未扣。复用此假设时须重估客源和交付成本。

公开检索 X 和 Twitter 的 Ant Design table sorting controlled sortOrder pagination，有效原帖 0，不含登录区。GitHub 同词，参考 [受控排序](https://github.com/ant-design/ant-design/blob/master/components/table/index.en-US.md) 与 [分页处理](https://github.com/ant-design/ant-design/blob/master/components/table/InternalTable.tsx) 两处。使用已有 AntD 的表头操作，先对完整结果排序再切页。

## 2026-12-27 · 抽屉延迟

点击后先使用当前行数据，后台一次查询取得依赖、模块、事件与灵感。切换或关闭中止旧请求，操作区等待详情确认。故障可在抽屉内重试。X 公开索引查 react drawer opening slow network loading 无有效原帖，GitHub 查 ant-design drawer loading skeleton，参考 [Drawer 打开时抖动反馈](https://github.com/ant-design/ant-design/issues/53474) 1 项，沿用已有组件。实测本机旧接口单次 2372ms，合并后直查服务 311ms，链路不同，仅作诊断。Playwright 强制延迟1800ms时，标题和详情两次到内容可见分别78和33ms，旧响应隔离及重试通过。
