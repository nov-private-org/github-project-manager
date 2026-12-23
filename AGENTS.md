# AGENTS.md

## 第一约定：随身笔记

**开始任何工作前先读 `随身笔记.md`** - 里面有项目定位、当前状态、决策记录（含为什么）、待办和想法。
每次完成调研、验证、决策或产生想法后，必须追加到随身笔记对应章节并带日期。追加式，不删历史。

## 功能模块交付（2026-12-20）

每完成一个功能模块，默认先运行相关检查和测试，检查差异，只提交本模块的代码、测试与配套文档，随即推送到当前分支的对应远端分支。推送后核对远端提交号并报告结果。排除密钥、个人笔记、采集原始数据、缓存和无关改动。若验证或推送失败，保留改动并说明阻塞，禁止强推。

## 中后台 UI / 交互选型工作流（2026-12-23 用户钦定）

改 UI / 交互时**不要凭感觉手搓样式**，默认走社区高认可度的 `ui-ux-pro-max` 技能包（52.9 万+安装、16.8 万★，本地零依赖检索库，含 194 种产品画像与 App Shell 模板模式）：

1. **技能位置**：`~/.agents/skills/ui-ux-pro-max/`（Pi 全局已装；若缺失先运行 `npx skills add nextlevelbuilder/ui-ux-pro-max-skill@ui-ux-pro-max -g -y -a pi`）。检索脚本：`python3 ~/.agents/skills/ui-ux-pro-max/scripts/search.py`。
2. **用户只给一句需求即可**：Agent 自行分析需求与项目模块的产品类别（GPM = AI 工作流自动化 / 研发运营中后台，骨架方向 = `App Shell (Sidebar + Filterable Data Table + Detail Panel)`），不向用户抛一串审美选择题。
3. **先读已持久化基准**：`design-system/repo-board/MASTER.md`（及 `tokens.json` / `tokens.css`）；若 `design-system/repo-board/pages/<page>.md` 存在则优先于 MASTER。缺组件/交互细节时补查 `python3 .../search.py "<关键词>" --domain product|ux|style --stack react`。
4. **禁止擅自换脸**：日常改页面只在 MASTER 基准上做增量，不重跑 `--design-system` 覆盖 MASTER，绝不擅自加 `--force`。只有用户明确说「换视觉风格/重新挑模板」时，才给 2–3 个候选方向让用户拍板后再持久化。
5. **落地保持 React + AntD**：把 MASTER 的骨架、色板、密度、交互规范映射到现有 `ConfigProvider` token 与 AntD 组件；不擅自引入 Tailwind、shadcn、GSAP 等额外依赖，不在运行时外链 Google Fonts；动效用 CSS transition/transform 并遵守 `prefers-reduced-motion`。

## 验证

- `node scripts/check.js` 必须通过（server 语法、前端脚本语法、关键能力标记、本地文件忽略规则）
- 改启动/服务逻辑后：`bash start.sh` 可启动且 `curl -H 'x-repo-board: 1' http://127.0.0.1:8935/api/auth/status` 返回 JSON

## 约定

- 零 npm 依赖；Node.js 内置模块能解决的不要加包
- 不复用本机 `gh` 登录态；用户必须走 Device Flow 自己授权
- token、模型 Key、圈子、待推送项目状态只写 `~/.repo-board/`，不进仓库
- AI 能力必须走白名单工具；删除仓库只能由用户亲手点按钮，不能让模型直接执行
- 模型网关默认不花钱：免费额度开关与免费模型清单缺一不可

## 部署纪律（用户钦定，最高优先级工作流）

**每次本地改完代码，立刻执行完整三步，不允许"先放着"**：
1. `git commit` + `git push` 推送到远端仓库
2. `bash scripts/deploy.sh` 同步到云服务器并重启（线上永远跑最新代码）
3. 验证 https://gpm.quads.ltd 返回 200（脚本自带验证）

云端 = `ubuntu@110.42.226.78`（SSH 密钥登录），systemd 服务名 `repo-board`，
nginx 反代 `127.0.0.1:8935`，访问账密在服务器 `~/.repo-board/settings.json`。
密钥/token 永远不进仓库、不进 rsync——它们只在服务器 `~/.repo-board/`。
