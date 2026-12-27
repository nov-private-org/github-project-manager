# 欲望雷达接入创业雷达和任务看板 · 2026-12-28

[进入欲望雷达](https://gpm.quads.ltd/radar?view=desire#radar) · [有替代仍买](https://gpm.quads.ltd/radar?view=desire&scope=%E6%9C%AC%E4%BA%BA%E5%AF%B9%E7%85%A7#radar) · [看板中的关联任务](https://gpm.quads.ltd/radar?market=desire#quests)

## 入口和边界

- 原来的四个一级标签与默认任务看板保留。创业雷达内可切换「创业点子」和「欲望雷达」。看板工具栏有同一入口。
- 观察记录按发言 ID 去重。行为、证据类别、选中项、搜索词都可以随网址打开。选中的产品同时展示相反立场的记录，跳转到反例后可用浏览器后退恢复筛选。
- 「有替代仍买」属于付费自述的子集，只计同一个人提到免费、试过低价或已有工具，又说自己付钱的记录。不能把各筛选项数量相加。未核验流水，不能据此推算市场规模或修改收益排名。
- 数据来自 2026-12-27 已复核档案。14 款产品或数字商品，35 条记录，21 条付费自述（含 9 条有替代仍买）、11 条反例、3 条旁证。载入这些记录使用的 52 个去重网址。原研究的其他参考、个人笔记和采集内容没有进入本模块。未重新抓取、未调用模型。
- 同一证据可以手动关联多个任务，一项任务也能挂多条证据。任务详情可查看观察、替代选择、原文和同产品对照。创业点子里的关联任务可点进同一详情。只在有关系时显示标记，不按关键词自动配对。
- 只有网页管理会话可读写证据库。已有任务的关联可以解除，任务本身和审批状态保留。由观察发起的验证任务需人工审批和验收，创建来源保持绑定。重复点击复用已有关系。操作写入任务事件。没有批量建任务、自动领取或启动执行。

## 更新档案

先按 competitor-flow 的 `docs/desire-radar.md` 做原文复核。在 GPM 仓库内运行以下命令，输入为已复核的研究 JSON。第一步只保留展示字段与引用到的公开链接，在受控目录检查输出后再写入目标工作台。数据库使用现有 `core-api/db.js` 配置，先执行常规迁移。重复导入相同记录不变，编号冲突且内容不一致时整批回滚。导入时不删除此前记录。

```sh
node scripts/import-desire.js --prepare < "$REVIEWED_REPORT" > "$REVIEWED_PROJECTION"
node scripts/import-desire.js --apply < "$REVIEWED_PROJECTION"
```

## 社区对照与复用决定

2026-12-28 开发前只用公开通用词检索。GitHub 有效样本 4 个，参考交互和故障复现，沿用现有 React、Ant Design、History API、PostgreSQL 和权限矩阵，无第三方代码或依赖引入。

- GitHub 检索 `product feedback customer insights link issues ideas board`、`feedback link existing issues duplicates roadmap`。[Ventus](https://github.com/ventus-software-solutions/ventus-inapp-feedback/blob/main/README.md) 将反馈关联到工作项并留痕。[Essal](https://github.com/aminecodes/Essal-Roadmaps) 展示反馈归并及筛选。这里使用明确的发言 ID 和人工关联，避免把相似反馈误算成两笔付款。
- GitHub 检索 `URL tabs search params back button filters react router issues`。[kiip-study #47](https://github.com/sturdystablestalwart/kiip-study/issues/47) 描述刷新后筛选丢失，[preserve-search-params](https://github.com/seasonedcc/preserve-search-params) 展示跨页面保留筛选。用查询参数复现选择，逐字搜索替换当前历史项。
- [X 站内搜索](https://x.com/search?q=product%20insights%20feedback%20linked%20issues&src=typed_query) 未取得可读帖子。补查公开网页索引 `site:x.com "Customer Requests" Linear feedback issues` 和 `site:twitter.com product discovery feedback link issues`，有效原帖 0。未覆盖登录后的 X 搜索，不能据此判断用户需求。

## 验收

- 临时 PostgreSQL 16 重放 35 条，第二次新增 0。单条 4 路并发只生成 1 个待审批任务。接口覆盖权限、来源校验、冲突回滚、手工绑定、解绑、审批和追溯。相关 14 组 Node 测试共 68 项通过，含隔离 PostgreSQL 和 PGlite。静态检查、TypeScript 和 Vite 构建通过。
- 无头 Chrome 配合隔离数据库，实测看板入口、视图切换、按行为及替代筛选、反例往返、刷新、草稿、两端关联、解除关联、看板证据过滤和空结果恢复。普通及减少动效模式均测过。窗口宽度覆盖 375、390、768、844、1024、1280、1440 像素。未连接真实 GitHub 用户，未测试真机和其他浏览器。所有写入任务的验证只在隔离库内执行。
