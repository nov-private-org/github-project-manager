# 外部灵感蒸馏：完整来源模式

旧请求仍兼容。更新后的 Agent 手册优先明确使用：

- GET /api/v2/modules/distill?ready_only=1
- POST /api/v2/modules/distill，body 中带同一 snapshot_id、ready_only:true，以及实际选中索引恰好各一次。即使遗漏 ready_only，服务器也会对 ready-* 快照强制完整覆盖。模型仍使用调用者自己的资源，不额外触发服务端模型。

## 来源质量条件

原文为实际文字，不以标题、复制链接、附近聊天、自动生成摘要或标题预览代替。有媒体时须有已核的原文和摘要收据：既有视频归档的 sourceHash/noteHash，或同步上游同时取得真实 transcript 和独立 summary 后生成的双哈希记录。纯图文作者正文按实际正文收据处理，不冒充音频转写。图片/文件需已经有可读的识别或文件文本。无法判断、重复音节、无正文或无有效摘要，均留待核。收据真实性属于既有采集归档边界，不表示事实或商业结论必然真实。历史摘要缺原文收据时应先同步来源，不猜测。只有收据还不够，须能从已关联原归档/上游 media 取出确切正文和独立摘要，且两者哈希一致；否则整个旧簇留待处理。原归档只调用原有 owner 限定的只读 history.get；没有更新、转写、网络抓取或模型调用。图文正文使用收据对应的实际正文，不以 excerpt 代替。图片/文件以现有可读提取文本为准，不声称读过原附件。旧 importer 达到30000字截断边界、无完整性标记的文本待重新同步。

## 完整来源分页
- `transcript` 明确为预览；`items.text` 是至多900个 Unicode 码点的保存原文。若 `full_source_required=true`，对该 index 的每个 `source_parts[].part` 逐页取 `GET /api/v2/modules/distill/source?snapshot_id=...&index=0&source_version=...&part=0&offset=0&limit=8000`。参数只能从当前调用者自己的选中快照生成，不能指定归档文件/视频ID/账户。
- `offset`、`chars`、`limit` 都是 Unicode 码点，获取 `next_offset` 直到 null；拼接并校验每 part 完整 SHA256。最多12000码点/页；每字段最多1MiB，单批默认页数估计不超过600，快照原始记录内存上限8MiB，组容量不足则整簇延期，组本身过大则明确 hold。此接口不输出归档无关字段、令牌、路径和用量，不接受跳页、越界、跨 token、过期或已变更快照。
- 提交前全页递送是服务端强制门禁；少一页整笔409 SOURCE_READ_INCOMPLETE，不自动补救、不改变任何归属。提交事务再次核既有来源哈希；拿不到全文、原归档或独立摘要时不计完成。短纯文字在输入中已经全部递送，无需额外请求。递送回执在 HTTP 响应 finish 后登记，仅说明服务端返回字符，不是已阅读/理解或模型准确度证明。旧全量接口兼容，不能作为绕过新模式的办法。

## 事务与回读

返回 selected_count、pending_count、held（id、原 module_id、原因代码）、deferred（批次容量原因），三者区分。涉及已有未处理自动组时，只有整个组的素材均可读且能装入本批才选择，任何缺项则整组不动；手工/雷达/技术、有任务、已人工评估的模块都不纳入严格模式。400条上限按完整组分批。扫描若超过10000条明确拒绝本批，不作部分成功。

严格快照限30分钟、绑定认证主体、服务实例、索引顺序、原文/媒体/来源/归属/旧模块版本。提交前逐索引检查；不自动修复遗漏、重复或越界索引。锁旧模块及完整成员并重验内容、关联和资格；任意变更或备份故障整笔拒绝，不留下部分分组。不改缺源项的状态、重试标记或原模块。旧接口兼容其既有行为，请不要使用旧模式来绕开缺源检查。

成功返回选中条数、实际归入条数、解除旧簇个数、index_repaired:0，以及取样时 snapshot_pending_count/held/deferred 供报告；不是飞书所有条目已完成。下一批用新的GET，以最新状态判断。

## 无外部模型测试

`GPM_RADAR_TEST_PGLITE=/path/to/pglite node --test tests/distill-ready.test.js tests/ai-organize.test.js tests/radar-inbox.test.js`
