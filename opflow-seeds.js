/* 运营流程快照种子：纯数据生成，不依赖 npm；写入 GitHub 同步仓 graphs.json */
/* ===== 执行类别（谁来推动这个节点）=====
   human 必须你本人出面：设备/手机卡/实名账号/云服务器/邮箱/最终拍板，你不给材料链就停
   ai    技术实现 + 美术实现，AI 可独立推进到交付
   semi  运营/内容：你出创意与提示词，AI 出稿，你判断并亲手发布
   research 市场/竞品/供需/痛点调研：先拿到真实证据才有资格动手，没证据的决策一律不算数 */
const MODE = {
  /* A 资产与账号：只有你能买、能实名、能注册 */
  device: 'human', sims: 'human', cloud: 'human', platforms: 'human', repo: 'ai',
  /* B 账号孵化与内容：拆号是调研，出内容是 AI 台，发布与复盘是你 */
  position: 'semi', benchmark: 'research', assetstations: 'ai', incubate: 'semi',
  calendar: 'semi', capture: 'semi', contentreview: 'semi',
  /* C 验证规格与闸门：调研先拿到证据、规格 AI 起草、拍板只能你 */
  evidence: 'research', offer: 'semi', gate: 'human', prd: 'semi',
  uiux: 'ai', architecture: 'ai', metricsplan: 'semi',
  /* D 开发测试与支付：代码与美术全 AI，真机验收和内测必须你 */
  scaffold: 'ai', coreloop: 'ai', backend: 'ai', payment: 'semi',
  observe: 'ai', qa: 'human', hardening: 'ai', beta: 'human',
  /* E 发布与稳定：部署/压测/防御 AI 做，签名上架必须实名你 */
  deploy: 'ai', signing: 'human', scale: 'ai', abuse: 'ai', launchcheck: 'semi',
  /* F 增长变现：内容运营半自动，加码/高客单/退出只能你决定 */
  launchops: 'semi', northstar: 'semi', earlygate: 'human',
  midmoney: 'semi', highticket: 'human', replicate: 'human',
};
/* 橙类节点必须写清「你要亲手提供什么原材料」，否则这条链会静默卡住 */
const NEEDS = {
  device: '安卓机、iPhone、5060 Windows、国内云服务器',
  sims: '2 张手机卡（私人/业务分开）+ 实名',
  cloud: '域名、国内服务器（需备案）、业务邮箱',
  platforms: '身份证/执照实名、收款商户号、Apple 开发者账号（¥688/年）',
  gate: '你的 Go / No-Go 判断',
  qa: '安卓机 + iPhone 真机逐项点',
  beta: '10–30 个真实内测用户',
  signing: '签名证书、开发者账号、备案主体',
  earlygate: '你的加码 / 转向决定',
  highticket: '你亲自交付 + 退款规则',
  replicate: '你的放大 / 维持 / 关闭决定',
};
function opNode(x, y, title, phase, time, owner, output, sop, status, lane, order, mode, needs) {
  return { x, y, kind: 'step', title, phase, time, owner, output, sop, status: status || 'todo', note: '', lane, order, mode: mode || 'semi', needs: needs || '' };
}
function opEdge(from, to, label) { return { from, to, dir: 'fwd', label: label || '' }; }
function opGraph(title, product, start, nodes, edges) {
  return { meta: { type: 'process', schema: 2, title, product, start }, nodes, edges };
}
function laneY(lane) {
  return { A: 80, B: 280, C: 480, D: 680, E: 880, F: 1080 }[lane] || 80;
}
function laneName(lane) {
  return {
    A: 'A资产与账号',
    B: 'B账号孵化与内容',
    C: 'C验证规格与闸门',
    D: 'D开发测试与支付',
    E: 'E发布增量与稳定',
    F: 'F增长变现与规模化',
  }[lane] || lane;
}
function put(nodes, cfg, key, lane, col, order, title, phase, time, owner, output, sop, status) {
  nodes['step:' + cfg.id + '-' + key] = opNode(40 + col * 270, laneY(lane), title, phase, time, owner, output, sop, status, laneName(lane), order, MODE[key], NEEDS[key]);
}
function chain(cfg, keys, label) {
  return keys.slice(1).map((to, i) => opEdge('step:' + cfg.id + '-' + keys[i], 'step:' + cfg.id + '-' + to, label || ''));
}
function lifecycleGraph(cfg) {
  const nodes = {};
  const rows = [
    ['device', 'A', 0, 1, '设备矩阵', '资产', 'D0 上午', '你', '设备清单',
      '最低配置：主力开发机 1 台；5060/32G Windows 1 台做配音、渲染、视频；安卓机 1 台测 Android/小红书/抖音；iPhone 1 台测 iOS/Safari/支付；国内云服务器 1 台做备案/支付/主服务；海外服务器只做镜像或海外测试。前期不要多买设备。', 'doing'],
    ['sims', 'A', 1, 2, '手机卡与账号边界', '资产', 'D0 下午', '你', '账号资产表',
      '准备两张手机卡：卡 1 私人/老号，卡 2 业务专用。业务卡注册微信、公众号、小红书、抖音、B站、闲鱼、支付和开发者账号。前期每平台 1 个主账号 + 最多 1 个备份，不做批量养号/矩阵号。'],
    ['cloud', 'A', 2, 3, '云服务器/域名/安全基线', '资产', 'D1', '你', '可用服务器+安全清单',
      '买域名；国内服务器先备案再承接支付；SSH 禁用密码登录、只用密钥；防火墙只放 80/443；密码管理器 + 2FA；模型 Key/支付密钥/数据库密码只放本地或服务端密钥管理，永不进仓库。'],
    ['platforms', 'A', 3, 4, '平台与支付账号开通', '资产', 'D2-D3', '你', '平台账号台账',
      '开通微信/支付宝商户或个人小微过渡、公众号、Apple Developer、安卓/小程序账号。每个账号记录实名主体、绑定手机号、邮箱、2FA、费用、审核周期、备用邮箱。'],
    ['repo', 'A', 4, 5, '仓库权限与备份', '资产', 'D3', '你', '仓库/备份/恢复记录',
      '仓库默认私有、分支保护、最小权限；数据库每日备份，每周做一次恢复演练；备份至少异地一份；没有恢复演练的备份不算备份。'],

    ['position', 'B', 0, 6, '账号定位与承诺边界', '内容', 'D4 上午', '你', '一句话定位',
      `一句话说清：${cfg.audience}，痛点是什么，${cfg.promise}，以及不能承诺什么。昵称、简介、头像、首页置顶统一口径；不装专家，不承诺暴富/疗效/收益。`],
    ['benchmark', 'B', 1, 7, '拆解 20 个同类账号', '内容', 'D4-D5', 'AI+你', '竞品账号拆解表',
      '拆 20 个同类账号：第一条爆款钩子、更新频率、内容结构、评论区原话、变现方式、差评点。只抄结构，不抄文案；输出 3 个可复用内容模板。'],
    ['assetstations', 'B', 2, 8, 'self-media 资产生成台', '内容', 'D5', 'AI+你', '资产流水线清单',
      'self-media-plan 至少 6 台：pipeline 文案台、imagegen 生图台、voicegen 配音台、videogen/motion 动效视频台、assetstudio 3D 台、review 发布验收台。目标是一句话输入，产出标题、脚本、字幕、配音、分镜、图文、成片。缺哪台补哪台，但不要因此停发内容。'],
    ['incubate', 'B', 3, 9, '14 天账号孵化', '内容', 'D6-D19', '你', '14天发布记录',
      '账号孵化 14 天，不是互赞买粉。D1 完善资料并发「为什么做」；D2 痛点场景；D3 现有方案/竞品对比；D4 15-30 秒产品 Demo；D5 用户原话/评论区问题；D6 真实失败或卡点；D7 一周复盘；D8 第二个痛点场景；D9 使用教程；D10 前后对比/节省时间；D11 集中答疑；D12 用户案例或内测原话；D13 更新日志；D14 招募内测/预售。每天 1 条同人群内容，回复评论；每天 20 分钟正常浏览/收藏/评论目标人群内容。'],
    ['calendar', 'B', 4, 10, '内容日历与母版模板', '内容', 'D6 起滚动', 'AI+你', '14天内容日历',
      `内容比例：痛点 40%、${cfg.contentProof} 30%、过程记录 20%、结果/案例 10%。每条只一个 CTA；先生成 14 天日历，再按周滚动，不每天临时想选题。`],
    ['capture', 'B', 5, 11, '承接页与私域入口', '内容', 'D10-D14', '你', '落地页/公众号/社群入口',
      '公众号或网页只做承接：产品是什么、怎么用、收费规则、FAQ、联系方式。外部平台第一转化目标是试用/下载/预约，不是关注公众号；私域只做售后和深度案例。'],
    ['contentreview', 'B', 6, 12, '内容数据复盘', '内容', '每周', '你', '继续/改版/停发判断',
      '每周只看完播率、收藏、评论、私信、点击/注册。判断是人群错、钩子错、演示不清，还是承接页断裂；连续 3 条有效才加大同模板产量。'],

    ['evidence', 'C', 0, 13, '痛点证据与竞品拆解', '验证', 'D4-D8 并行', 'AI+你', '30条原话+10竞品',
      '收集 30 条目标用户原话和 10 个竞品/替代品拆解；每条痛点必须有链接、截图或日期。重点看用户现在怎么忍、付过什么钱、为什么不满。'],
    ['offer', 'C', 1, 14, '报价与付费意愿测试', '验证', 'D8-D10', '你', '报价页/预售或询单证据',
      '做落地页、闲鱼链接或预售页，写清价格、交付、退款、边界。目标是验证真实付费意愿；不刷单、不伪造订单、不用虚假稀缺。'],
    ['gate', 'C', 2, 15, '开发闸门 Go/No-Go', '验证', 'D10', '你', '做/不做/缩范围做',
      `开发闸门：${cfg.earlyGate}。达不到就缩范围、换人群或停止；没有 go 不写产品代码。`],
    ['prd', 'C', 3, 16, 'PRD 与范围裁剪', '规格', 'D11', 'AI起草+你审', 'PRD/规格 issue',
      'PRD 只写目标用户、核心场景、核心闭环、非目标、验收标准、数据埋点、风控边界。第一版砍到 2-4 周能交付，凡是不影响首次付费的功能都后置。'],
    ['uiux', 'C', 4, 17, 'UI 信息架构与关键状态', '规格', 'D11-D12', '你+AI', '低保真原型',
      '画信息架构、关键页面和核心操作路径；必须覆盖空态、加载、失败、弱网、支付取消、支付失败、退款中、无权限。先低保真验证路径，不先追视觉炫技。'],
    ['architecture', 'C', 5, 18, '架构/数据/威胁模型', '规格', 'D12', '你+AI', '架构图+数据流图',
      `画客户端、API、数据库、队列、对象存储、支付、第三方服务边界；标出数据流向、密钥位置、单点故障、成本驱动。${cfg.dataRisk}。`],
    ['metricsplan', 'C', 6, 19, '里程碑与指标设计', '规格', 'D13', '你', 'MVP/内测/公测里程碑',
      '排 MVP、内测、公测、正式发布里程碑；定义激活、留存、付费、退款、故障五类指标。先把事件埋点设计好，否则上线后无法判断。'],

    ['scaffold', 'D', 0, 20, '工程脚手架与 CI', '开发', 'D14', '你+AI', '可运行空壳',
      '建仓库结构、分支、环境变量模板、CI 检查、预览环境。所有 secret 用环境变量/本地配置注入；仓库里只放 .example，不放真实密钥。'],
    ['coreloop', 'D', 1, 21, '核心闭环开发', '开发', 'D14-D18', '你+AI', '核心闭环可手工跑通',
      `先跑通核心闭环：${cfg.coreLoop}。宁可半人工，也不要先做边缘功能；每一步都要留下可演示证据。`],
    ['backend', 'D', 2, 22, '后端/数据库/权限', '开发', 'D15-D20', '你+AI', 'API+数据库+权限',
      '实现认证、数据库、权限、审计日志、速率限制。密码用 Argon2/bcrypt 加盐哈希，绝不存明文；会话有过期；管理员权限最小化。'],
    ['payment', 'D', 3, 23, '支付链路与权益开通', '开发', 'D18-D22', '你', '可支付/可退款链路',
      '订单号、支付回调、幂等、权益开通、退款、对账必须完整。所有支付状态机可回放：未支付、支付中、已支付、已取消、退款中、已退款、异常人工处理。'],
    ['observe', 'D', 4, 24, '日志/监控/成本仪表盘', '开发', 'D20-D22', '你+AI', '可观测面板',
      '接日志、错误追踪、核心指标、报警、第三方 API 成本仪表盘；为 transcription/AI/短信/支付等外部依赖设置限额、超时和降级。'],
    ['qa', 'D', 5, 25, '设备矩阵 QA', '测试', 'D21-D24', '你', 'QA清单',
      '用安卓机、iPhone、桌面浏览器逐项验收核心链路；覆盖弱网、空数据、重复点击、支付取消、支付失败、刷新中断、权限不足。'],
    ['hardening', 'D', 6, 26, '安全加固与防滥用', '测试', 'D22-D25', '你+AI', '安全验收清单',
      'HTTPS、严格 CORS/CSP、输入校验、SQL 参数化、XSS/CSRF 防护、上传类型/大小限制、登录暴力破解限速、支付回调验签、异常审计。服务器只暴露必要端口。'],
    ['beta', 'D', 7, 27, '10-30 人内测', '测试', 'D24-D27', '你', '内测反馈表',
      '找 10-30 个目标用户内测，记录激活路径、卡点、原话、付费/拒绝原因。不为虚荣指标改产品，只修阻断核心闭环的问题。'],

    ['deploy', 'E', 0, 28, '生产部署/备份/回滚', '发布', 'D25-D28', '你', '生产环境+回滚按钮',
      '部署生产环境、数据库迁移、健康检查、备份、回滚方案、SSL/CDN。首发只放小流量；每次发布必须先确认能回滚。'],
    ['signing', 'E', 1, 29, '签名/商店/热更新策略', '发布', 'D25-D30', '你', '签名证书+发布包',
      `按形态推进：${cfg.techShape}。iOS/Android 签名证书专人保管并离线备份；热更新只做内容、配置和服务端可控能力，不用热更新绕过商店审核或下发可执行代码。`],
    ['scale', 'E', 2, 30, '高并发与降级', '稳定', 'D28-D30', '你+AI', '压测报告+降级开关',
      '缓存热点、队列削峰、数据库索引、连接池、限流、超时、降级。压测核心接口；宁可排队/拒绝部分请求，也不能让数据库雪崩。'],
    ['abuse', 'E', 3, 31, '黑产与攻击防御', '稳定', 'D28 起持续', '你+AI', '风控规则+审计队列',
      '防爬虫、批量注册、撞库、恶意上传、支付欺诈、退款滥用、接口刷量。异常进入审计队列，不一开始就误伤正常用户。'],
    ['launchcheck', 'E', 4, 32, '上线合规检查', '发布', 'D30', '你', '上线检查表',
      '检查隐私政策、用户协议、客服、退款、备案、AI 内容标识、版权素材授权、应用商店截图、支付协议、回滚按钮。合规不过不上。'],

    ['launchops', 'F', 0, 33, '首发 30 天运营节奏', '增长', 'D30-D60', '你+AI', '30天运营台账',
      '每周 3 条内容、每天处理评论/私信、每周一次更新日志和用户案例。所有反馈进入痛点表；不要每天盯播放量情绪波动。'],
    ['northstar', 'F', 1, 34, '北极星指标与漏斗', '增长', '每周', '你', '漏斗周报',
      '北极星不要用粉丝数，用激活用户数/每周有效使用人数。漏斗看曝光→点击→访问→注册→激活→留存→付费→退款；每周只改一个最大断点。'],
    ['earlygate', 'F', 2, 35, '早期商业化门槛', '增长', 'D45 检查', '你', '加码/维持/转向判断',
      `早期加码门槛：${cfg.activationGate}。达不到先修激活/留存/报价，不进入重投放和复杂变现。`],
    ['midmoney', 'F', 3, 36, '中期变现：订阅/广告/商单', '变现', '达标后', '你', '中期变现方案',
      `中期门槛：${cfg.midGate}。优先订阅/内购/增值服务；广告和商单只接与目标人群匹配、能明确标注广告的合作。变现方式：${cfg.monetization}。`],
    ['highticket', 'F', 4, 37, '后期高客单交付（不割韭菜）', '变现', '规模化后', '你', '高客单产品/拒做清单',
      `后期可以做训练营、咨询、B端、授权或高阶服务，但门槛是：${cfg.highTicketGate}。禁止收益承诺、伪造案例、层级分销、洗脑式成交和割韭菜式收割；高价必须有真实交付、退款规则和可验证案例。`],
    ['replicate', 'F', 5, 38, '复制/放大/退出决策', '复盘', '每季度', '你', '放大/维持/转向/关闭',
      '把已验证流程模板化：哪些资产可复用、哪些必须重做、哪些不再碰。决定放大、维持、转向或关闭；不要为了沉没成本硬撑。'],
  ];
  for (const r of rows) put(nodes, cfg, r[0], r[1], r[2], r[3], r[4], r[5], r[6], r[7], r[8], r[9], r[10]);
  const K = key => 'step:' + cfg.id + '-' + key;
  const edges = [
    ...chain(cfg, ['device', 'sims', 'cloud', 'platforms', 'repo'], '资产就绪'),
    opEdge(K('repo'), K('position'), '账号资产可用'),
    ...chain(cfg, ['position', 'benchmark', 'assetstations', 'incubate', 'calendar', 'capture', 'contentreview'], '内容流水线'),
    opEdge(K('benchmark'), K('evidence'), '竞品线索'),
    opEdge(K('contentreview'), K('offer'), '真实反馈'),
    ...chain(cfg, ['evidence', 'offer', 'gate', 'prd', 'uiux', 'architecture', 'metricsplan'], '验证后立项'),
    opEdge(K('gate'), K('scaffold'), 'go 才开发'),
    opEdge(K('metricsplan'), K('coreloop'), '验收标准'),
    ...chain(cfg, ['scaffold', 'coreloop', 'backend', 'payment', 'observe', 'qa', 'hardening', 'beta'], '可交付'),
    opEdge(K('cloud'), K('backend'), '服务器/密钥'),
    opEdge(K('assetstations'), K('launchops'), '内容产能'),
    ...chain(cfg, ['beta', 'deploy', 'signing', 'scale', 'abuse', 'launchcheck'], '小流量上线'),
    opEdge(K('launchcheck'), K('launchops'), '允许首发'),
    ...chain(cfg, ['launchops', 'northstar', 'earlygate', 'midmoney', 'highticket', 'replicate'], '按门槛推进'),
    opEdge(K('observe'), K('northstar'), '数据埋点'),
    opEdge(K('scale'), K('launchops'), '稳定性保障'),
  ];
  return opGraph(cfg.title, cfg.product, cfg.start || '', nodes, edges);
}

const MASTER = {
  id: 'master',
  snapshot: 'SOP·全生命周期总图',
  title: '产品全生命周期总图',
  product: '任意产品',
  start: '',
  audience: '目标用户',
  promise: '交付一个可验证的小结果',
  contentProof: '真实痛点、真实演示、真实结果',
  coreLoop: '发现痛点 → 完成核心动作 → 得到可验证结果 → 愿意回来',
  techShape: '先 H5/Web/插件等最轻形态，验证后再做小程序/App',
  dataRisk: '个人信息与业务数据最小化采集',
  monetization: '订阅/内购、增值服务、广告、商单、B端授权',
  earlyGate: '30 条用户原话、10 个强意向/预约或 3 个付费试探，且核心交付可在 2-4 周内完成',
  activationGate: '100 个激活用户、7 日留存 ≥15%、10 个付费用户或月收入 ≥¥1000',
  midGate: '1000 个激活用户、月收入 ≥¥3000、退款率 <10%、至少 3 条内容持续带来有效点击',
  highTicketGate: '100 个付费用户、10 个可公开验证案例、退款率 <5%、交付流程已经标准化',
};
const PRODUCTS = [
  {
    id: 'pure',
    snapshot: 'SOP·pure-sport全流程',
    title: 'pure-sport 全生命周期 SOP',
    product: 'pure-sport',
    start: '2026-12-10',
    audience: '想开始力量训练但坚持不住、看不见进步的普通训练者',
    promise: '用最短路径记录重量、次数、组数，让进步可见',
    contentProof: '训练记录前后对比、30 秒产品录屏、真实训练复盘',
    coreLoop: '创建训练 → 记录重量/次数/组数 → 回看趋势 → 获得进步反馈',
    techShape: 'H5/PWA 先行；微信小程序或移动 App 等 H5 有量后再做',
    dataRisk: '训练与健康相关数据要最小化采集，不做疗效承诺',
    monetization: 'Pro 订阅、训练计划模板、教练/健身内容商单',
    earlyGate: '30 条训练者原话、10 个强意向/预约或 3 个付费试探，且记录闭环可在 2-4 周内完成',
    activationGate: '100 个激活用户、7 日留存 ≥20%、10 个付费用户或月收入 ≥¥1000',
    midGate: '1000 个激活用户、月收入 ≥¥3000、退款率 <10%、小红书/抖音每周稳定带来注册',
    highTicketGate: '100 个付费用户、30 个连续训练记录案例、退款率 <5%、有教练/训练营真实交付能力',
  },
  {
    id: 'vt',
    snapshot: 'SOP·video-transcriber全流程',
    title: 'video-transcriber 全生命周期 SOP',
    product: 'video-transcriber',
    start: '2026-12-10',
    audience: '需要把长视频、课程、访谈快速变成文字和笔记的学习者/创作者',
    promise: '把长视频可靠转成可搜索、可整理、可导出的文字笔记',
    contentProof: '真实转写前后对比、导出的笔记样本、节省时间的测算',
    coreLoop: '粘贴/导入视频 → 转写 → 提炼章节/笔记 → 导出或复制使用',
    techShape: '浏览器插件 + Web 服务先行；桌面客户端/移动端的投入等付费验证后再做',
    dataRisk: '视频内容和转写文本可能含版权与隐私，必须做删除、访问控制和版权边界',
    monetization: '按量包、订阅、Pro 导出、API/B端转写服务',
    earlyGate: '30 条学习者/创作者原话、10 个强意向/预约或 3 个付费试探，且转写闭环可在 2-4 周内完成',
    activationGate: '100 个激活用户、30 日留存 ≥20%、10 个付费用户或月收入 ≥¥1000',
    midGate: '1000 个激活用户、月收入 ≥¥3000、退款率 <10%、B站/小红书持续带来注册',
    highTicketGate: '100 个付费用户、10 个真实学习/创作案例、退款率 <5%、转写成本和质量已稳定',
  },
  {
    id: 'bx',
    snapshot: 'SOP·八仙产品全流程',
    title: '八仙产品全生命周期 SOP',
    product: '八仙/persona-game',
    start: '2026-12-10',
    audience: '对策略、游戏化推演或量化回测感兴趣，但缺方法和反馈的人',
    promise: '用游戏化/回测方式理解策略逻辑，不提供投资建议',
    contentProof: '真实回测过程、策略复盘、规则前后对比、失败案例',
    coreLoop: '选择策略/角色 → 跑回测或推演 → 看结果解释 → 调整规则再试',
    techShape: 'Web/H5 先行；若涉及实时行情或账户数据，先做只读和模拟，不碰代客操作',
    dataRisk: '若涉及行情/投资，只能做研究、娱乐或教育；不荐股、不带单、不承诺收益、不代客理财',
    monetization: 'Pro 回测额度、数据/模板订阅、教学工具、B端授权',
    earlyGate: '30 条目标用户原话、10 个强意向/预约或 3 个付费试探，且回测/推演闭环可在 2-4 周内完成',
    activationGate: '100 个激活用户、7 日留存 ≥15%、10 个付费用户或月收入 ≥¥1000',
    midGate: '1000 个激活用户、月收入 ≥¥3000、退款率 <10%、内容渠道持续带来有效注册',
    highTicketGate: '100 个付费用户、10 个可公开验证的策略学习案例、退款率 <5%、合规边界经专人复核',
  },
];
function opflowSeeds() {
  const out = {};
  for (const cfg of [MASTER, ...PRODUCTS]) out[cfg.snapshot] = lifecycleGraph(cfg);
  return out;
}
/* 旧快照没有 mode 字段时，server 用这份「节点键→类别」表兜底上色（不覆盖用户已存的 mode） */
function opflowModeMap() {
  const out = {};
  for (const cfg of [MASTER, ...PRODUCTS]) {
    for (const k of Object.keys(MODE)) out['step:' + cfg.id + '-' + k] = MODE[k];
  }
  return out;
}
/* 同上，橙类节点的「需你提供」清单兜底 */
function opflowNeedsMap() {
  const out = {};
  for (const cfg of [MASTER, ...PRODUCTS]) {
    for (const k of Object.keys(NEEDS)) out['step:' + cfg.id + '-' + k] = NEEDS[k];
  }
  return out;
}
module.exports = { opflowSeeds, opflowModeMap, opflowNeedsMap, MODE, NEEDS };
