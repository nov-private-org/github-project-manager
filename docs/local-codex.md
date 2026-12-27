# 从任务看板启动本机 Codex

在本机打开 [任务看板](http://127.0.0.1:8935/radar#quests)，点「编辑任务」，或勾选主线和支线后点「逐条确认」。每条都能改任务名、要求、交付物、验收标准和前缀（默认 T0，可选 T1–T4 或输入最多 24 字符）。「仅保存」不改变审批状态。「批准入池」仍供其他 Agent 领取。

选择启动后，服务在同一事务里保存、批准待审项、检查依赖并领取。每项单独创建“前缀 任务名”会话，按确认顺序串行执行，在任务详情查看会话和结果。云端可编辑，只有同源本机页面能启动。请先核对内容，确认后会发送给已登录的 ChatGPT Codex，最终回复会写回 GPM。请勿填写密钥。

本机 Node 服务需保持运行，使用相邻 competitor-flow 目录作为蓝海工作流根目录。每次启动新建 app-server，使用工作区写入沙箱，不自动授权交互请求。每轮开始前读取 Codex 额度，未核实或任一已返回窗口剩余不超过一半时停止。该检查无法保证单轮用量。每个执行回合最长两小时，排队与执行期间每 15 分钟续约。失败时搁置，服务退出则等待租约回收。重试前检查原会话和工作区。取消不会回滚已写文件。结果始终待人工验收。

## 2026-12-27 查证与验证

- GitHub 搜索 codex app-server thread/name/set thread/start issue kanban，有效 2 项。[官方实现与协议](https://github.com/openai/codex/blob/main/codex-rs/app-server/README.md)及[长驻进程升级后命名失败反馈](https://github.com/openai/codex/issues/39440)。采用已有 CLI 和内置 stdio，每次创建独立进程，避免常驻进程版本滞后。对照[官方文档](https://developers.openai.com/codex/app-server/)和本机 CLI 导出的协议，无新增依赖。
- X 与 twitter.com 公开索引分别检索 codex app server kanban thread start、codex kanban parallel agents。有效原帖 0 条，[聚合页](https://x.com/i/trending/2032062746297340162)未计入，未覆盖登录态内容。
- 隔离 CODEX_HOME 真实创建并改名，thread/read 核对。临时 PostgreSQL 表验证编辑、过期版本、风险、依赖回滚和待验收。Chrome 拦截接口验证逐条编辑。node --test tests/local-codex.test.js tests/route-access.test.js 验证权限、额度、模拟串行、失败搁置。不含真实模型生成、桌面侧栏刷新或跨设备取消验证。
