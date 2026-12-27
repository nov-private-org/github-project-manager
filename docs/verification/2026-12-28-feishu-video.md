# 飞书视频归档断点核验 · 2026-12-28（北京时间）

## 范围与复现

对账范围从 12 月 23 日 20:06:41 至 12 月 28 日 00:02:12。线上视频归档 39 条，飞书来源 27 条，最新归档 20:06:35。总结调用 133 条，最新 20:06:41。按原消息抽取、规范化并去重，28 条抖音、11 条 B 站，另有 1 条 X 状态链接未核实含视频。小红书分享短链 4 个未核实，不进入自动视频队列。原始链接只在受保护工作台显示，未复制到代码或文档。

- Mac 可见的 25 条候选均以「视频待补证」写入摘要，不能证明有原文。其余 15 条只有云端收到了。Mac 用户授权状态为缺失。云端采集在运行，但视频接管只读取截至 12 月 24 日 20:38:42 的快照，待办为零。云端收件同步此前只合并展示。
- 对同一条 B 站视频实测，平台字幕 17,184 字，3.826 秒，归档从 39 到 40，总结调用仍为 133。抖音元信息能解析，语音阶段失败。私有任务调用公网模式下明确禁用的转写入口，空载复测返回 403。保留该限制，复用已安装的服务端离线模块。相同抖音样本截取 12 秒，输出 71 字、3 段，含下载约 15 秒。该样本未测字准确率。
- 00:42:44 又收到 1 条抖音。上线前在云端只读跑新筛选逻辑，命中 40 条公开作品链接。未发起第三方总结、付费回退、飞书回发或外部模型试跑。字幕和本机离线语音不走模型网关，网关余额、估算轮次不适用。

## 处理规则

复用既有账号绑定、30 秒接管和串行视频队列。首次按已校验的电脑快照确定起点，后续从持久化记录沿用；无快照首次以最近一天为限。只读已绑定收件库的原始消息，只自动处理公开 B 站和抖音链接。原始消息与补证不重复入列，已有原文按作品 ID 复用。失败后 5 分钟、30 分钟退避，累计三次后暂停。视频归档以真实入库时间排序，飞书处理记录按收件时间。使用记录下方保留真实总结调用，图文、无语音、失败与转写分开标示。

## 复用依据

12 月 28 日检索 GitHub，范围含 pg-boss singleton retries、BullMQ deduplication failed job、yt-dlp subtitles archive failure、sherpa-onnx SenseVoice VAD，采用 5 份有效资料。

- [BullMQ 去重](https://github.com/taskforcesh/bullmq/blob/master/docs/gitbook/guide/jobs/deduplication.md)、[失败重试](https://github.com/taskforcesh/bullmq/blob/master/docs/gitbook/guide/retrying-failing-jobs.md)、[pg-boss 队列](https://github.com/timgit/pg-boss/blob/master/docs/api/queues.md)用于核对重复提交、单例和有限重试。复用现有存储，未引入额外服务。
- [yt-dlp 字幕失败案例](https://github.com/yt-dlp/yt-dlp/issues/13831)用于区分作品可读与字幕可用，未使用其下载工具。[SenseVoice 与 VAD 示例](https://gist.github.com/am009/b85cd06576f896080fe53b28673503b5)用于对照离线分段方案。生产复用现有离线实现。
- X 站内检索 [queue deduplication retry failed jobs](https://x.com/search?q=queue%20deduplication%20retry%20failed%20jobs&src=typed_query) 访问异常，补查 x.com、twitter.com 公开索引的 transcription queue、webhook retry、sherpa-onnx sensevoice，无可核验原帖，计 0 条。没有据此推断业内情况。

## 上线前检查

Node 相关测试 62 项、Python 离线测试 3 项通过。核对了旧快照、原消息重复投递、占位摘要、失败退避、账号隔离、重启、原文复用、CDN 校验、静音和临时文件清理。两条早于云端流程切换的旧测试分别对齐已有快照回报与云端纯转写分支。静态检查、前端构建、隔离数据库启动与鉴权状态、浏览器 1280 和 390 像素两种宽度通过。页面用模拟数据核对，只验证呈现、筛选和跳转，不作为生产转写证据。
