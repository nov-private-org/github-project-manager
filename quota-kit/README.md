# 个人额度工具

零运行时依赖。整个目录可复制到其他项目，不需要安装 GPM 或 React。浏览器电池和面板只读传入的数据，不访问网络。只把个人额度传给已鉴权的后台，客户页面只传该用户自己的用量。

## 网页接入

把 widget.js 放到项目的静态目录，页面中使用以下代码。每次有新数据时重新渲染。

```html
<div id="balance"></div>
<div id="panel"></div>
<script src="./widget.js"></script>
<script>
const item = {name:'今日免费次数', remaining:2, limit:3, detail:'今日还剩 2 条'};
document.querySelector('#balance').replaceChildren(QuotaKit.battery(item));
QuotaKit.panel(document.querySelector('#panel'), [item]);
</script>
```

remaining 与 limit 必须使用同一单位，未知时填 null，估算时传 estimate: true。没有固定容量的分钟钱包显示原值。项目可用自己的余额接口，不需要共享用户身份、管理员令牌或任何 API Key。

## 自用看板与命令

GPM 的 /admin/models?view=quota 和 /admin/vt?view=quota 需要站点登录。已具有服务器 SSH 权限的管理员可以在本机使用以下命令。

```sh
GPM_QUOTA_HOST=ssh-host-alias node my-quota.mjs --json
```

默认输出中文，--json 只返回适合管理员查看的摘要。其他后台可在服务器端定时读取并缓存结果，浏览器端用 QuotaKit.panel 展示。切勿把 SSH、GPM 管理接口或全账号数据暴露给访客。dashboard.mjs 的 summary 负责选择字段，widget.js 负责显示。VT 使用同一份 widget.js，发布前对比 companion/web/quota-widget.js 与此文件。

## 历史估算

Node.js 22 以上可使用 require('./usage-forecast').forecast(events, tokens, now)。events 是同账号、同模型、同单位的数组，字段包括匿名 id、毫秒时间 at、failed、limited、可选服务端恢复时间 reset 和 token 数 total。tokens 为 false 时按成功任务计量。无可靠限流样本时 reference 仅代表历史峰值，不能当作余额。heavyMinutes 仅在至少 5 次成功、跨度至少 1 分钟的限流样本中计算，按最近一次符合条件的负载推算距保留线的分钟数。清空、过期或计量有缺失时不应依赖预测自动付费。

doubao-native.js 仅读取 macOS 版豆包 CLI 已记录的事件。模型归属不明时仅计任务和 429，不与其他入口相加。其他系统或自建模型使用自己的事件适配器。
