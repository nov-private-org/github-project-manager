# idea-pipe · 想法管线（Cloudflare Worker）

飞书群里 @机器人说想法 → AI 判断归哪个项目管 → 起草完整规格 issue → 卡片按钮确认 → 建 issue / 派 Devin 出 PR。

## 一次性部署

```bash
cd cloud
npm i -g wrangler   # 或 npx wrangler
wrangler login

# 1. 建 KV
wrangler kv namespace create IDEA_KV
# 把返回的 id 填进 wrangler.toml 的 TODO_FILL_KV_NAMESPACE_ID

# 2. 配密钥（逐个执行，粘贴值回车）
wrangler secret put FEISHU_APP_ID
wrangler secret put FEISHU_APP_SECRET
wrangler secret put FEISHU_VERIFICATION_TOKEN
wrangler secret put GITHUB_TOKEN        # repo 权限
wrangler secret put LLM_API_KEY         # 智谱/魔搭等 OpenAI 兼容端点的 key
wrangler secret put IDEA_API_TOKEN      # 自己定一个复杂串，Web 输入接口用
# 可选：
wrangler secret put FEISHU_ENCRYPT_KEY  # 配了就启用验签+解密（推荐）
wrangler secret put DEVIN_API_KEY       # 不配则卡片不显示「生成 PR」按钮
wrangler secret put DEVIN_ORG_ID

# 3. 模型端点：默认智谱 glm 链。用魔搭则改 wrangler.toml [vars]：
#    LLM_BASE_URL = "https://api-inference.modelscope.cn/v1"
#    LLM_MODEL = "Qwen/Qwen3.5-27B"
#    LLM_MODEL 支持逗号分隔降级链，限流自动换下一个

# 4. 部署
wrangler deploy
# 得到 https://idea-pipe.<你的子域>.workers.dev
```

## 飞书后台配置（open.feishu.cn）

1. 创建企业自建应用 → 启用机器人能力
2. 事件订阅 → 请求地址：`https://idea-pipe.<子域>.workers.dev/feishu/event`
3. 订阅事件：`im.message.receive_v1`（接收消息）+ 卡片回传交互 `card.action.trigger`
4. 权限：`im:message`、`im:message:send_as_bot`（回复消息）
5. 加密策略：建议配 Encrypt Key（更安全）；不配也能跑（Verification Token 校验）
6. 版本发布 → 把机器人拉进群

## 用法

- 群里 `@机器人 给 pain-radar 加个竞品截图对比` → 回卡片：归类+issue草稿+按钮
- 按钮：`✅ 仅建 issue` / `🚀 建 issue + 生成 PR`（配了 Devin 才显示）/ `🔀 改派候选` / `🗑 丢弃`
- 显式指定：`用 pain-radar 想想 xxx` 或想法里直接提项目名
- 没配 Devin 密钥时只生成 issue——规格本身就是完整的执行依据

## 本地单测管线（无需部署）

```bash
node test-pipeline.mjs   # 用本机 ~/.repo-board 的 key 和真实仓库索引实测分类质量
```
