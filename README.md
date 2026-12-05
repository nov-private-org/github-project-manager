# repo-board · GitHub 仓库看板

超轻量的个人 GitHub 仓库看板。**本地零存储**——所有数据实时通过 `gh` CLI 读写 GitHub，GitHub 本身就是数据库。

## 特性

- **全量盘点**：个人仓库 + 所有组织仓库（自动遍历 `user/orgs`），公/私/fork/组织统计
- **开发分支摘要**：每行自动显示「最新推送分支 + 时间」「近 3 月最活跃分支 + 提交次数」（GraphQL 单发查询，页内内存缓存，4 路并发后台加载）
- **写回 GitHub**：
  - 用途描述 → 直接写仓库 `description`
  - 标记（核心/观望/弃置/完结）+ 自定义标签 → 写仓库 `topics`（GitHub 原生，不支持中文）
- **乐观更新**：所有写操作点击后立即生效（不等接口），后台并发写回；失败自动回滚并进 🔔 通知中心
- **批量操作**：勾选/全选（跟随筛选）→ 批量打标、批量加标签、批量归档、批量删除（需输入「确认删除」）
- **筛选**：未梳理/各标记/只看私仓/未归档/已归档 + 搜索（名称/描述/标签）
- **分支详情**：展开任意仓库的全部分支，含每支最近提交时间与提交信息，agent 噪声分支自动折叠
- **健壮性**：代理抖动自动重试 3 次，错误红色横幅显著提示

## 使用

```bash
bash start.sh    # 启动后访问 http://127.0.0.1:8935
```

要求：已登录的 `gh` CLI（`gh auth login`）、Node.js（零 npm 依赖）。

## 架构

```
浏览器 ←→ server.js（~130行，零依赖透传）←→ gh api ←→ GitHub
```

- `GET  /api/repos`       仓库列表（个人+组织，实时）
- `GET  /api/branches`    单仓库分支+提交统计（GraphQL）
- `POST /api/description` 写回 description
- `POST /api/topics`      写回 topics
- `POST /api/archive`     归档/取消归档
- `POST /api/delete`      删除仓库（不可逆）
