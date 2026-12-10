# AGENTS.md

## 第一约定：随身笔记

**开始任何工作前先读 `随身笔记.md`** - 里面有项目定位、当前状态、决策记录（含为什么）、待办和想法。
每次完成调研、验证、决策或产生想法后，必须追加到随身笔记对应章节并带日期。追加式，不删历史。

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
