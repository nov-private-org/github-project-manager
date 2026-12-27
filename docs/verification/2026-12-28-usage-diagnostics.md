# 2026-12-28 · 文字通道的登录、用量和限流

线上灵感分组曾在两次成功响应后写入裸暂停标记。旧格式没有记录哪项读数触发判断。共享账户余额和单次请求日志的统计范围不同，无法把一段时间的差值归到某一笔。视频中继此前只请求转写，两个问题独立。

- 调用前单独检查登录、免费目录、用量是否完整、保留线和工作台次数上限。缺测时不继续向其他供应商发送。
- 调用后仅对读取失败重读一次账本。仍缺记录、周期或上限变化、余额变化、估算余量回升时保留暂停，给出原因及有限数字快照，保留该组成员。旧标记不猜测账号状态。重新启用仍走用户确认。
- 模型返回成功也可能未通过用量核对。请求日志保留真实返回状态，防止把消费记录漏掉。暂停记录不含原文、应答或凭据。

## 公开参考与边界

- GitHub 检索 `429 insufficient_quota rate_limit_exceeded retry` 和 `LiteLLM proxy error reference`，采纳 2 个样本。[重复重试问题](https://github.com/BerriAI/litellm/issues/32785)、[网关错误分类](https://github.com/BerriAI/litellm-docs/blob/main/docs/proxy/error_reference.md)。复用分开呈现故障原因的原则，沿用已有 Node 网关，未引入 SDK。
- X 检索 `API token quota credit balance 429 temporary rate limit dashboard delayed billing mismatch`。未取得可核实的原帖，补看 2 份平台资料，[请求限流](https://docs.x.com/fundamentals/rate-limits) 和 [账户积分](https://docs.x.com/x-api/getting-started/pricing)。仅用作界面分类对照，不能证明 WorkBuddy 的收费原因。
- 本地用模拟计量读数覆盖临时超时、连续读数缺失、估算上升、总量和余额变化、登录、保留线、429 和重复调用阻断。没有发送真实外部推理请求或解除既有暂停。
