# 一稿多发

备稿中心的「自媒体收入账」在 /drafts/income。视频转文字日稿有成品后，可点「一稿多发」进入八平台审阅。直达链接在当天 C 稿 URL 后加 &review=eight。此处「已审阅」仅为内部状态，与原稿终审、发布器和定时任务隔离。

## 制作与入库
1. 本机读取当日 /api/drafts?line=video-transcriber&date=YYYY-MM-DD 的 draft.reviews.xiaohongshu。核对 index 为 2、已验证的原文、三张配图和实测记录。所有媒体保存在仓库外的私有工作目录。若无连续录像，明确标注截图讲解与合成配音。
2. 分别写横版完整演示、公众号带图步骤、原版小红书、头条横版与图文、百家号检索型问答与视频、抖音短版。先核实来源，避免推广承诺；封面以各端预览安全区为准。导出每份的 PNG 封面、三张正文插图或 H.264/AAC MP4 与讲解稿。每个素材不超过 64 MiB。
3. 在成品目录写 manifest.json。顶层 date 为上海日历日，source 为原 C 稿完整文字，hashes 为三张原稿图片的有序文件名数组（sha256.png）。items 为下表十条，字段 id、platform、title、body、guide（人工复核提示）、cover（PNG 文件名），图文另有 images（三个 PNG 文件名），视频另有 video（MP4 文件名）、script（口播稿）。文件名只用英数、减号和下划线。小红书原稿用标题、空行和正文拼回，封面即第一张配图。
4. 在项目根目录执行 `node draft-editions.js /绝对路径/成品目录`。工具从本机 8935 复核 C 稿与最近编辑，检查原始配图哈希，使用项目数据库事务写入。可向已有的六平台八份包追加两份海外稿，保留旧稿和审核状态。已有十份的日期拒绝覆盖。浏览器刷新日稿可回读。正文修改只作用于成品副本，会重回待审。重新编辑视频或图片仍需单独制作。

| id | platform | 格式 |
|---|---|---|
| bili | B站 | 视频 |
| wechat | 公众号 | 图文 |
| xhs | 小红书 | 图文 |
| toutiao | 今日头条 | 图文 |
| toutiaoVideo | 今日头条 | 视频 |
| baijia | 百家号 | 图文 |
| baijiaVideo | 百家号 | 视频 |
| douyin | 抖音 | 视频 |
| youtube | YouTube | 横版视频、英文说明和封面，建议压入英文字幕 |
| x | X | 短帖和三图，标题只作内部识别 |

## 统一评论中心

入口 /drafts?review=comments。手工导入按平台和原帖粘贴两列，或将多个平台导出内容转换为 JSON 数组。每条包含 platform（与上表完全一致）、author、content、link（HTTPS 原帖或评论链接）。每批最多 100 条，导入前去除凭据及个人敏感信息。相同平台、作者、链接和正文去重。使用本地规则初分与拟答。保存、标记处理、恢复与复制均不发送。未接平台自动同步，不以空列表推断账号没有评论。

检查使用 `node --test scripts/draft-editions.test.mjs`，构建后运行 `node scripts/edition-review.cjs`。
