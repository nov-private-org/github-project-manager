'use strict';
// 创业雷达探索手册：把 Owner 的独立开发/实体+数字双赛道选品思路内置到 Agent 背景手册与 radar/plan，
// 只负责“去哪里找、怎么找、怎么分层汇报”，不降低 pilot 的真实成交证据门槛。

const SEASONAL_NODES = [
  {
    name: '618',
    when: '每年 5 月中旬—6 月 20 日（平台预售通常提前 2–4 周，需提前 30–60 天扫）',
    scenes: ['年中囤货', '家电换新', '家居收纳', '户外出行', '宠物用品', '母婴用品', '美妆个护', '小家电', '礼赠与组合装'],
    hints: ['618 必买清单', '618 囤货 回购', '618 销量 飙升', '618 平替 后悔', '618 礼盒 定制'],
  },
  {
    name: '双11',
    when: '每年 10 月中旬—11 月 11 日（提前 30–60 天扫，注意预售/尾款节奏）',
    scenes: ['大促囤货', '换季服饰', '家居日用', '数码配件', '宠物/母婴', '美妆个护', '食品饮料', '礼赠组合', '企业团购'],
    hints: ['双11 必买 清单', '双11 销量 订单', '双11 回购 后悔', '双11 礼盒 定制', '双11 平替 值得买'],
  },
  {
    name: '双12',
    when: '每年 11 月下旬—12 月 12 日（双11 后二次促单/礼赠/年末采购）',
    scenes: ['年末礼赠', '圣诞/元旦跨年', '家庭聚餐', '冬季保暖', '年货预热', '库存清仓', '小批量定制'],
    hints: ['双12 值得买', '双12 礼赠 推荐', '双12 销量', '双12 后悔 踩雷', '双12 跨年 装饰'],
  },
  {
    name: '春节',
    when: '按当年农历查官方公历日期，通常提前 30–60 天扫年货/送礼/返乡场景',
    scenes: ['年货礼盒', '春联/红包/氛围装饰', '返乡出行', '家庭聚会', '亲子/棋牌/桌游', '银发礼品', '地方特产', '宠物过年', '开工礼'],
    hints: ['春节 年货 必买', '春节 送礼 清单', '春节 装饰 氛围', '春节 礼盒 团购', '春节 返乡 神器', '春节 后悔 闲置'],
  },
  {
    name: '五一劳动节',
    when: '每年 4 月中旬—5 月 5 日（提前 30–45 天扫出行/户外/露营/本地服务）',
    scenes: ['旅行便携', '露营/野餐', '防晒防雨', '自驾出行', '亲子研学', '本地游玩', '家居家务', '婚礼/聚会'],
    hints: ['五一出游 神器', '五一 露营 装备', '五一 亲子 好物', '五一 本地 团购', '五一 销量 订单'],
  },
  {
    name: '端午节',
    when: '按当年农历查官方公历日期，提前 30–45 天扫礼赠/食品/活动/居家场景',
    scenes: ['粽子礼盒', '端午礼品/团购', '香囊/五彩绳/氛围装饰', '亲子手工/DIY', '户外龙舟/团建', '家乡特产'],
    hints: ['端午 礼盒 推荐', '端午 团购 定制', '端午 手工 DIY', '端午 装饰', '端午 回购 后悔'],
  },
  {
    name: '中秋节',
    when: '按当年农历查官方公历日期，提前 30–60 天扫礼赠/食品/团聚/企业采购场景',
    scenes: ['月饼礼盒', '中秋礼品/企业团购', '团圆聚餐', '灯笼/氛围装饰', '茶礼/酒水', '亲子手工', '地方特产'],
    hints: ['中秋 礼盒 团购', '中秋 送礼 清单', '中秋 灯笼 装饰', '中秋 定制 礼盒', '中秋 回购 后悔'],
  },
  {
    name: '国庆节',
    when: '每年 9 月上旬—10 月 7 日（提前 30–45 天扫出行/礼赠/婚庆/家装/本地服务）',
    scenes: ['长途旅行', '自驾/户外', '婚庆/聚会', '家装焕新', '亲子出游', '本地生活服务', '秋季换季', '礼赠伴手礼'],
    hints: ['国庆 出游 神器', '国庆 自驾 装备', '国庆 婚庆 好物', '国庆 伴手礼', '国庆 销量 订单'],
  },
];

const TRACKS = [
  {
    key: '实体商品 / 硬件 / 本地服务',
    where: ['淘宝/天猫/京东/拼多多/抖音电商的商品页、销量/评价/问大家、类目榜单、直播与商城', '小红书/抖音/B站/微博的种草、教程、避坑、求同款/求链接/求团购评论区', '闲鱼的求购/出租/代拍/转卖/加价/绝版与定制需求', '1688 等供应链侧的成本、起订量、同款供给与红海程度', '美团/大众点评/抖音团购/小红书同城的本地服务与节假日排队线索'],
    signals: ['“求链接/求同款/哪里买/有没有平替/求推荐/求团购/求定制”', '“回购/买了又买/后悔/踩雷/闲置/出二手/断货/补货/加价”', '节前搜索/评价/晒单快速增长，节后是否还有复购或周期性需求', '实体履约、渠道、服务或数据壁垒，是否难被纯 AI 替代'],
    caution: '节日可能只是情绪性/一次性需求；必须看真实连续销量/订单与节后留存/复购/退货/闲置信号，不能拿热度、点赞、挂售数、累计销量当成交证据。本地服务若没有平台可核成交/订单，只能放观察池 explain/pass。',
  },
  {
    key: '数字软件 / 服务 / 内容工具',
    where: ['X/Twitter 上独立开发者、小工具/AI builder、build in public 的发布/抱怨/求替代/定价讨论', 'Product Hunt、Indie Hackers、HN、Reddit、TrustMRR、IdeaBrowser、1dea.io、StartupIdeasDB、BigIdeasDB、Trend Seeker 的新品、收入自报、付费抱怨与替代需求', '抖音/小红书/B站/闲鱼上的教程、模板、插件、代做服务、求教程/求工具/求自动化', 'V2EX、SMZDM、Chiphell、知乎/公众号等中文真实使用体验、续费/后悔/替代/平替讨论'],
    signals: ['“求一个能 XX 的工具/模板/插件/自动化/脚本/代做”', '“现有工具太贵/太难用/不支持 XX/续费后悔/求替代”', '海外独立开发者的 launch、MRR 里程碑、build in public、涨价/砍功能后的抱怨', '模板、预设、Chrome 插件、Notion/Figma/剪映/AI 工作流小工具、垂直行业小 SaaS、内容/课程配套工具'],
    caution: 'X/Indie Hackers/Product Hunt 上的 MRR、收入晒图、愿望、点赞都是自报或线索，不能直接当成交证据；需找平台可读/独立支付/应用商店/审计或真实订单，找不到就 explain/pass 放观察池，不入箱。不要照抄别人的产品，要验证人群/场景/付费意愿与自己的 1–3 人交付边界。',
  },
];

const PLAYBOOK_SECTIONS = [
  {
    title: 'B1. 先选赛道：实体商品/硬件/本地服务 + 数字软件/服务/内容工具两条都扫',
    lines: [
      'Owner 是独立开发者，期望不只做纯软件，也接受实体商品/硬件/本地服务；每次雷达至少两条赛道各扫一遍，不要只盯 AI/SaaS。',
      ...TRACKS.flatMap(t => [
        `【${t.key}】去哪里找：${t.where.join('；')}。`,
        `信号：${t.signals.join('；')}。`,
        `边界：${t.caution}`,
      ]),
    ],
  },
  {
    title: 'B2. 消费节点日历（按当前日期查官方日历，提前扫描）',
    lines: [
      '固定关注消费大节：618、双11、双12、春节、五一劳动节、端午节、中秋节、国庆节。春节/端午/中秋是农历节日，必须按当年官方公历日期计算，不要凭印象写日期。',
      '节奏：节前 30–60 天扫选品/备货/礼赠/团购/场景痛点；节中看真实销量/订单/评价；节后看复购/退货/二手转卖/闲置/是否只是脉冲；把可周期复用的品和一次性噱头分开。',
      ...SEASONAL_NODES.map(n => `- ${n.name}（${n.when}）：重点场景 ${n.scenes.join('、')}；检索词示例 ${n.hints.map(h => '“' + h + '”').join('、')}。`),
      '除大节外，也可顺带扫换季、开学、毕业、婚礼季、旅游季、宠物/母婴/银发/户外等周期场景，但必须有近期在售和可核销量。',
    ],
  },
  {
    title: 'B3. 检索动作模板（每个赛道至少 3 个来源，优先近 30 天一手页面）',
    lines: [
      '平台电商：`<节点/场景> <品类> 销量 订单 在售 回购 差评 后悔 平替`；看商品页/评价/问大家/类目榜，记录日期、SKU、卖家、期间。',
      '内容社区：`<节点/场景> <品类> 求推荐 求链接 求同款 求教程 求替代 避坑 真实体验`；评论区高频“求 XX”按同一需求聚类，不把多条评论当多个成交买家。',
      '闲鱼：`<品类> 求购 代拍 出租 回收 转让 加价 定制`；区分真实成交与仅挂售/引流，不能把挂售数量当销量。',
      '海外/数字：`site:x.com <topic> launched worth paying alternative`；`site:producthunt.com <topic> pricing reviews`；`site:indiehackers.com <topic> revenue worth paying`；`site:reddit.com <topic> worth paying for would buy again regret buying`；`site:news.ycombinator.com <topic> Ask HN paid software`。',
      '中文数字/工具：`site:v2ex.com/t <topic> 推荐 值得付费 替代 续费 后悔`；`site:smzdm.com <topic> 值不值 回购`；`site:chiphell.com <topic> 体验 购买`；`抖音/小红书/B站/闲鱼 <主题> 教程 模板 插件 自动化 代做`。',
      '每个候选至少做 3 步反查：原帖/原始内容 → 在售/官方/支付/平台销量或订单 → 普通样本/替代品/失败对照；没有反查结果不能升级为合格 pilot。',
    ],
  },
  {
    title: 'B4. 分层输出：入箱 pilot 与观察池 explain/pass 严格分开',
    lines: [
      'pilot：通过全部硬门槛（近期在售、两段连续等长销售周期、有来源类目基准且最低/最高 ≥70%、低 AI 替代风险、精确短摘录与 locator），才可提交雷达入箱（仅拥有 radar:write 时按步骤 5 提交；仅 radar:read 只研究和回查，不提交）。',
      'explain：有真实需求/强信号但还缺证据（缺在售、缺两段连续销量/订单、缺类目基准、缺 AI 风险资料、缺独立来源）；绝不入箱，写清缺哪一项、下一步 48 小时怎么补证、预估验证成本。',
      'pass：伪需求、纯热度、明显红海/一次性节日噱头、无壁垒、高风险或无法合法获取证据；写一句为什么不跟。',
      '汇报时给 Owner 一张观察池（至少 5 个不同赛道/节点的候选，即使都不够 pilot 也列出来）：赛道、节点窗口、平台/原帖链接、需求信号、当前证据等级、缺的证据、建议下一步；再单列已入箱 pilot（case_id/module_id）。无新合格 pilot 就如实说 0，但不能只回一句 0 而不给观察池。',
      '证据真实性永远优先于数量：不编造销量/评论/收入/日期，不把自报 MRR、点赞、累计销量、挂售数、单条爆款当连续订单；结构门禁通过不等于真实交易审计。',
    ],
  },
];

function playbookLines() {
  const out = [];
  for (const section of PLAYBOOK_SECTIONS) {
    out.push('### ' + section.title);
    for (const line of section.lines) out.push(line);
  }
  return out;
}

function playbookText() {
  return playbookLines().join('\n');
}

function discoveryQueries(topic) {
  const t = String(topic || '').trim() || '实体商品 服务 数字产品';
  const nodes = SEASONAL_NODES.map(n => n.name);
  const out = [];
  for (const n of nodes) out.push(`${n} ${t} 销量 订单 在售 推荐 回购 后悔 平替`);
  out.push(
    `${t} 实体商品 节日 礼赠 团购 囤货 复购 销量`,
    `${t} 实体 小家电 家居 宠物 母婴 户外 收纳 定制 销量 订单`,
    `site:goofish.com ${t} 求购 出租 代拍 转让 回收 定制`,
    `site:xiaohongshu.com ${t} 求同款 求链接 求推荐 避坑 真实体验`,
    `site:douyin.com ${t} 同款 推荐 教程 避坑 后悔`,
    `site:taobao.com ${t} 在售 销量 评价 回购`,
    `site:jd.com ${t} 销量 评价 回购 在售`,
    `site:1688.com ${t} 同款 批发 起订量 成本`,
    `site:x.com ${t} launched build in public worth paying alternative`,
    `site:producthunt.com ${t} launched pricing reviews alternative`,
    `site:indiehackers.com ${t} revenue worth paying regret`,
    `site:reddit.com ${t} worth paying for would buy again alternative to`,
    `site:v2ex.com/t ${t} 求推荐 求替代 续费 后悔 值得付费`,
    `site:smzdm.com ${t} 值不值 回购 后悔`,
    `site:chiphell.com ${t} 使用体验 购买 后悔 复购`
  );
  return [...new Set(out)];
}

module.exports = { SEASONAL_NODES, TRACKS, PLAYBOOK_SECTIONS, playbookLines, playbookText, discoveryQueries };
