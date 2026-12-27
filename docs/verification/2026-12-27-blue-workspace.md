# 2026-12-27 蓝海工作台并入 GPM

## 使用

- [蓝海工作台](/blue) 与工作台、AI 快讯、创业雷达共用导航、账号、路由和生产构建。没有 iframe 套站，没有第二个后端端口。20 个工具按需加载。点击原任务中的「试用软件」可直接进入对应工具。软件的「执行详情」定位到执行监控中已配对的会话。
- [执行监控](/radar#runs)、[19 项成交复排](/blue#/ranking)、[20 个国家和地区](/blue#/markets)、[双人面试复盘](/blue#/practice)、[试单记录](/blue#/trials)、[技术口播](/drafts/tech) 均由 GPM 打开。口播稿可在同一标签页送到表达练习。转交的内容只留在内存，不拼进 URL。切到下一工具前，请保存需要保留的工作。
- [浏览器迁移](/blue#/transfer) 供旧地址已经保存过数据的用户使用。备份是明文，可能包含简历或作品，需妥善保管。先导出，再在目标浏览器核对项目后导入。仅处理本工作台白名单，不覆盖既有条目，不自动上传。现有 localStorage 跟浏览器、设备、主机、端口和协议有关。不会搬走旧地址的数据。临时录音、未保存编辑与进度日志不包含在备份中。
- 云端可使用 20 个浏览器界面，用户文件在前端读取。需要 PDFKit 或本机 SenseVoice 时使用 [Mac 本机 GPM](http://127.0.0.1:8935/blue)。文件只发给同源回环地址，禁止跨站、代理和非回环请求，不走数据库文件存储。单件 PDF 最多 16 MiB 和 300 页，录音最多 150 MiB、30 分钟。取消、完成或失败后删除本次临时文件。云端可改用文字、字幕。音频示例是自行编写的访谈教学短稿与合成朗读，未采用客户音频。此为自用工作台，未进行公开发行许可审核。

## 实现及验证

工作台放在 web/src/blue，与 GPM 同一 React 根和样式规范，共用 Vite 开发和生产构建。保留原有逐工具测试和技术组件，选择性复用 Lucide 0.562.0 所用图标路径，许可证保留在源码和 public/assets。没有增加 npm 包。PDF 与语音复用本机已安装的 Swift、FFmpeg 和同级 video-transcriber/companion 的离线环境，未新增模型下载、计费推理或自动启动任务。

- `cd web && npm run build`，`node scripts/check.js`。
- 在仓库根目录运行 `node --experimental-strip-types --test --test-concurrency=2 web/src/blue/apps/*/tests/*.test.mjs web/src/blue/tests/*.test.mjs`，146 项通过，包括 20 个模块、价格和成本敏感性、匿名复盘、试单、迁移及冲突回退。
- `node --test tests/blue-workspace.test.js tests/quest-detail.test.js tests/quest-ranking.test.js` 验证 20 个工具入口、19 项比较与原看板 ID、文件路由保护。运行服务器和数据库前务必确认是自己授权的工作台实例。
- Chrome 逐项打开全部 20 个工具，1536、1366、390、320 四档宽度没有水平溢出。实际经过原任务 → 软件 → 执行详情、技术口播 → 表达练习、模拟麦克风录音 → 转写 → 可编辑文字、双页中文 PDF → 文档整理 / 闪卡、示例音频 → 8 条字幕 → 确认转入隐私归档。测得 38.214 秒示例可跳转播放，迁移仅使用隔离测试收藏。首页五档桌面宽度每页 10 行，分页距底 82～98 像素，手机可滚动。
- 这是自用可操作版本。外部真实买家、收费和高增长结论不能由构建或自动化测试证明。没有代为发布内容、投递简历或向客户发消息。

## 公开实现调查

2026-12-27。GitHub 3 组 Vite 源仓资料有效，另核对官方构建指南。X 公开检索仅命中无关平台文章，同类直接案例 0。未用用户数据或代码检索。复用 GPM 已有单页路由与动态导入，避免另起应用壳、端口和跨站消息通道。引用仅作技术依据。

- <https://github.com/vitejs/vite/blob/main/docs/guide/build.md>
- <https://github.com/vitejs/vite/blob/main/docs/guide/features.md>
- <https://github.com/vitejs/vite/blob/main/docs/guide/backend-integration.md?plain=1>
- <https://vite.dev/guide/build.html>

- site:x.com integrate existing Vite react micro frontend app CSS isolation spa nested route multiple apps deployment single vite HTML entry iframe issues
- site:x.com Vite multi page app nested entry React monorepo CSS conflicts same origin localStorage
- site:github.com vite multi page app multiple entry points CSS isolation dynamic import existing app nested html relative base react vite vitejs vite examples
- site:github.com vite react nested applications host path from monorepo plugin merge same origin iframe css isolate modules hash routes
- site:vite.dev guide building multi page app relative base paths nested index.html vite build process.env.BASE_URL
- site:developer.mozilla.org browser storage origin data isolation localStorage iframe same origin permissions mediaDevices camera microphone

### 2026-12-27 · 试单提纲的演示链接

合并后从提纲导出的旧链接会丢失 /blue。现在保留当前站点的协议、主机及端口，固定指向 /blue#/app/ 对应工具，不携带账号信息、输入内容或查询参数。提纲标明演示工具限本人登录使用。技术资料仅供参考，沿用浏览器 URL 与现有 GPM 路由，无新增依赖。

- GitHub 有效资料 2 份，含 [HashRouter 的基路径问题](https://github.com/remix-run/react-router/issues/9800) 和 [Vite 的 base 设置](https://github.com/vitejs/vite/blob/main/docs/config/shared-options.md)。X 公开索引没有符合条件的开发帖，未核登录后搜索结果。
- site:x.com Vite React hash router deploy subpath export link base path wrong route
- site:x.com localStorage migration export import app origin browser port data localhost
- site:github.com vitejs vite hash router subpath base path location.hash wrong URL deployment link
- site:github.com react router hash router relative path subdirectory base basename href link issue
- 针对两类地址验证全部 20 份导出。Chrome 实际下载 1 份并读取其余 19 份导出内容，核对 63 条工具路径和全部材料链接，逐一打开 15 个不同工具并核对名字。未对外发送。软件测试 147 项通过。
