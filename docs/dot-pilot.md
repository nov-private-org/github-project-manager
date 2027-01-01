# Dot 单条接入验证

仅用于一位本人专用的 [Secure MCP Tunnel](https://platform.openai.com/settings/organization/tunnels)，禁止共享或公开。Node 22.23，本机安装官方 tunnel-client 到 ~/.repo-board/dot-pilot/tunnel-client。不要把密钥放入命令行参数、项目或聊天。使用本机环境变量 GPM_DOT_TUNNEL_ID 和 CONTROL_PLANE_API_KEY，后者为有使用隧道权限的运行密钥，不使用管理员密钥。服务只用 stdio，不发布 GPM 的管理接口。

1. 在 GPM 根目录运行 `node scripts/dot-pilot.js connect`，保持 Mac 在线。选择这条隧道连接 ChatGPT 自定义 MCP，限制到本人。连接后应列出一个事件和两个工具。
2. 在目标 Dot 确认额度和审批规则后，要求它订阅一次 gpm.pilot.ready，按事件 ticket 调用 read_pilot，把返回的材料只作为数据，提交 title、instruction、deliverable_desc、acceptance 四个非空中文字段和同一 ticket 到 submit_pilot。禁止执行任务、开发、委派或访问其他工具。订阅不触发样本。
3. 在另一终端运行 `node scripts/dot-pilot.js status`。确认 subscribed、可核对试跑前余额、不发生付费回退后，用 `node scripts/dot-pilot.js send` 单次投递合成阅读清单。该测试不切换云端设置，不访问实际消息。订阅最多一小时。HTTP 2xx 仅表示投递，超时不自动重发。若 client 的实际回调域名不符合当前限制，停止并查证。
4. 复查 status、Dot 记录、[原始灵感和待审任务](http://127.0.0.1:8935/radar?inspiration=gpm-dot-pilot-v1#inbox)、服务商的请求和余额。只有受限连接的回执不能证明模型和扣量。若审批弹窗、扣量不明或重放异常，不批量。用完取消监控、退出客户端并断开试跑插件。此入口没有批量能力。

订阅密钥及一次性事件状态仅在本机私有目录的 pilot.sqlite，勿分享或删除重试。正式数据库只在提交有效草稿时原子写入合成灵感、待审任务和处理记录。试跑在独立队列外完成，既有收件模式不变。
