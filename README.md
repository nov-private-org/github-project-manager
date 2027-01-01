# repo-board · GitHub 仓库看板

超轻量的个人 GitHub 仓库看板。数据实时来自 GitHub，**登录用 GitHub Device Flow**（应用自己申请 8 位验证码，你到 github.com/login/device 输入），不复用本机 `gh` CLI 的登录态。

## 特性

- **[随手备稿](docs/随手备稿.md)** 支持手机记想法、电脑续编、五平台文案和素材复用。发布后可手动登记。
- **自己登录**：Device Flow 授权，token 存 `~/.repo-board/auth.json`（0600）；未登录时读不到任何仓库
- **全量盘点**：个人仓库 + 所有组织仓库，公/私/fork/组织统计
- **开发分支摘要**：每行显示「最新推送分支 + 时间」「近 3 月最活跃分支 + 提交次数」（GraphQL 单发查询，页内内存缓存，4 路并发）
- **圈子（纯本地）**：把仓库按自己的赛道/用途分组，多对多。**写在私有同步仓 repo-board-circles-sync（自动创建），多设备云端同步；本地 ~/.repo-board/circles.json 做缓存**；可按圈子筛选、一键批量拉取
- **批量克隆**：勾选或按圈子，把仓库克隆到指定本地目录（可顺便 `git pull` 更新已存在的）
- **AI 对话（右侧面板）**：对话经网关 → 网关调本机原生命令。模型只能调用**白名单操作**（列圈子、圈子增删改、按圈子 clone/pull、看本地状态），不能执行任意 shell
- **AI 建项目**：描述需求 → 模型生成项目文件 → 落盘 + `git init` → 你确认后才建仓并 push；可推到当前账号或你有权限的组织。模型只产出文件内容，不执行任何命令
- **多模型网关**：可同时启用多个免费额度模型，失败自动切换；API Key 只存本机，页面只显示末 4 位
- **写回 GitHub**：用途描述 → 仓库 `description`；标记（核心/观望/弃置/完结）+ 自定义标签 → 仓库 `topics`；批量归档、批量删除（需输入「确认删除」）

## 安装（免构建）

到 [Releases](../../releases) 下载对应平台的一键包，**全部内嵌 Node.js，零系统依赖**：

| 平台 | 包 | 用法 |
|---|---|---|
| macOS (Apple Silicon) | `repo-board-x.x.x-aarch64-apple-darwin.dmg` | 拖进 Applications，启动台双击 |
| Windows x64 | `repo-board-x.x.x-x86_64-pc-windows-msvc.zip` | 解压，双击 `start-repo-board.bat` |
| Linux x64 | `repo-board_x.x.x_amd64.deb` | `sudo dpkg -i` 后应用菜单/命令行 `repo-board` |
| Linux 免安装 | `repo-board-x.x.x-x86_64-unknown-linux-gnu.tar.gz` | 解压跑 `./start-repo-board.sh` |

GitHub 直连慢可用国内加速镜像（Cloudflare R2）：把下载链接换成 `https://pub-f38082e84b27478a8f0b6cb6865b0f20.r2.dev/<文件名>` 即可。

启动后浏览器自动打开 `http://127.0.0.1:8935`，按下面两步配置即可。

> 每个包旁边都有同名 `.sha256` 校验文件，`shasum -a 256 -c xxx.sha256` 可验证下载完整性。

## 使用（源码方式）

```bash
node server.js    # 启动后访问 http://127.0.0.1:8935
```

首次打开会要求填 **OAuth App Client ID**：

1. 到 <https://github.com/settings/developers> → **New OAuth App**
2. 勾选 **Enable Device Flow**（Authorization callback URL 随便填，如 `http://127.0.0.1:8935`）
3. 把 **Client ID**（形如 `Iv1.xxxx`，不是 secret）贴到页面，点「开始登录 GitHub」
4. 页面显示 8 位验证码 → 到 <https://github.com/login/device> 输入 → 授权完成后才显示仓库

要求：Node.js ≥ 18（用内置 `fetch`）、`git`。**不再需要 `gh` CLI**。

本地静态验证：

```bash
node scripts/check.js
```

## 架构

```
浏览器 ←→ server.js（零 npm 依赖）←→ api.github.com（你登录换来的 token）
                    ├→ git（本机 clone / pull / push）
                    └→ 模型网关（千帆 / 智谱 / 魔搭 / 硅基流动 … OpenAI 兼容接口）
```

本地状态全部在 `~/.repo-board/`（权限 0600，不进 git）：

| 文件 | 内容 |
|---|---|
| `auth.json` | GitHub access token + 登录名 |
| `settings.json` | OAuth Client ID、默认克隆目录、项目生成目录 |
| `models.json` | 模型供应商、API Key、模型列表 |
| `circles.json` | 圈子（本地分组标记） |
| `staged.json` | 已生成待推送的项目 |

### 接口

- 登录：`GET /api/auth/status`、`POST /api/auth/client`、`POST /api/auth/start`、`POST /api/auth/poll`、`POST /api/auth/logout`
- 看板：`GET /api/repos`、`GET /api/branches`、`POST /api/description`、`POST /api/topics`、`POST /api/archive`、`POST /api/delete`
- 克隆：`POST /api/clone`（返回 job id）、`GET /api/clone?job=`
- 圈子：`GET/POST/DELETE /api/circles`、`POST /api/circles/repos`
- 网关：`GET/POST /api/models`、`POST /api/models/test`、`POST /api/chat`、`POST /api/generate`
- 项目：`GET /api/projects`、`GET /api/projects/file`、`POST /api/projects/push`、`DELETE /api/projects`
- 设置：`POST /api/settings`

## 安全边界

- 不读取、不复用本机 `gh` 登录态；token 只能由你在浏览器里完成 Device Flow 授权后获得
- 所有 `/api/*` 必须带 `x-repo-board: 1` 头，且服务端不回 CORS 头 —— 任何其他网站都无法调用本机接口
- git 的 token 只通过环境变量传给 credential helper，不进 URL、不进 argv、不写进 `.git/config`
- AI 只能调用白名单工具，参数经正则与路径校验后用 `execFile`（不经过 shell）执行；模型生成的项目只写文件，路径禁止 `..`、绝对路径和 `.git`
- **模型网关默认不花钱**：必须同时满足「勾选只用免费额度」+「模型填在『允许调用的免费模型』清单里」才会被调用；清单外的模型（包括同一供应商的付费模型）一律拒绝；显式指定不可调用的供应商时直接报错，不会偷偷换成别的；每个供应商有每日调用上限（默认 100 次，超限直接拒绝）；遇到余额/额度类报错会自动停用该供应商并写明原因；「测试」按钮同样受这个限制
- 服务只监听 `127.0.0.1`

> 代码只能防止本应用乱调用，**无法知道某个模型是否计费**。真正的兜底请在各平台控制台设置消费限额/告警，或使用没有余额的子账号。

### 工作台订阅额度

首页和「系统 → 模型管理」共用服务端返回的 `subscription`。默认读取已有的 Codex 周额度。切换展示来源时，可让对应采集器在运行 GPM 的机器上更新 `~/.local/share/gpm-briefing/subscription.json`。以下为未接入读数时的示例。

```json
{"provider":"gemini","label":"Gemini","period":"日额度","reading":null}
```

有真实数据时，`reading` 包含已用百分比 `used`（0 到 100）、采集时间 `at`、重置时间 `reset`（均为 Unix 秒）及核验标记 `verified`。可在顶层增加公开的 HTTPS 核对链接 `usageUrl`，勿放入账号凭据。覆盖文件存在但缺少有效读数时，界面不会借用 Codex 余额。移除文件可恢复默认来源。此配置只控制展示，不更换推理模型或启动采集。
