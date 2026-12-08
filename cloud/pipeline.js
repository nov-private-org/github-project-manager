/* ===== 想法管线（纯逻辑，无 Cloudflare 依赖，node 可直接单测）=====
   流程：想法文本 → 显式指定识别（硬指定必从/软提示喂模型）→ LLM 归类+起草完整规格 issue → 结构化结果 */

export function compactIndex(repos) {
  return repos.map(r => ({
    full_name: r.full_name,
    desc: String(r.description || '').slice(0, 120),
    topics: (r.topics || []).slice(0, 8),
    fork: !!r.fork, archived: !!r.archived,
  }));
}

/* 显式指定两级：硬指定（「用 x 想想」「@x」必从）+ 软提示（文中提到项目名，是强线索但模型做终判） */
export function explicitMention(text, repos) {
  const t = String(text || '');
  const tl = t.toLowerCase();
  const mentioned = [];
  let hard = null;
  for (const r of repos) {
    const name = r.full_name.split('/')[1].toLowerCase();
    const full = r.full_name.toLowerCase();
    const escName = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    if (!hard) {
      if (tl.includes('@' + name) || tl.includes('@' + full)) {
        hard = { repo: r.full_name, rest: t.replace(/@[\w./-]+/, '').trim(), how: '@' };
      } else {
        const m = t.match(new RegExp('^(?:用|让|以)[「\\s]*' + escName + '[」\\s]*(?:想想|思考|分析|来想|来思考|评估)'));
        if (m) hard = { repo: r.full_name, rest: t.slice(m[0].length).trim(), how: '用…想想' };
      }
    }
    if (tl.includes(name)) mentioned.push(r.full_name);
  }
  if (hard) hard.mentioned = mentioned;
  return hard ? hard : (mentioned.length ? { mentioned } : null);
}

export function classifyPrompt(idea, repos, hint, mentioned, skillCtx) {
  const index = compactIndex(repos).map(r =>
    `- ${r.full_name}${r.archived ? '（已归档）' : ''}${r.fork ? '（fork）' : ''}: ${r.desc || '（无描述）'}${r.topics.length ? ' [' + r.topics.join(',') + ']' : ''}`
  ).join('\n');
  const sys = `你是「想法归管员」。用户随时蹦出想法，你要判断这个想法最应该由哪个 GitHub 仓库（项目）接管，并起草一份**规格完整的 issue**。

规则：
1. 只能输出一个 JSON 对象，不要输出任何其他文字、不要 markdown 代码块
2. JSON 结构：{"target":"owner/name 或 null","confidence":0到1,"reason":"一句话中文理由","issue_title":"不超过60字的中文标题","issue_body":"见下","alternatives":["最多2个候选 owner/name"]}
3. 选 target 的依据：仓库描述和 topics 与想法的相关性。**宁可 null 也不要硬塞**——没有任何仓库真正沾边时 target 输出 null，confidence 给 0
4. issue_body 必须规格完整（这是给编码 agent 看的执行依据），用中文 markdown，包含这些小节：
   ## 背景与动机（这个想法解决什么问题、为什么值得做）
   ## 需求详述（具体要做什么，功能点逐条列清，不含糊）
   ## 验收标准（逐条可检验的 Done 定义）
   ## 约束与非目标（明确不做什么、技术约束）
   ## 参考与线索（如有）
   写不进去的信息不要编造；用户想法里没说的细节，用「（待确认）」标出，严禁脑补具体数值和选型
5. confidence 参考：明确对口 0.8-1.0，沾边但不确定 0.4-0.7，硬塞 < 0.3
6. 归档/纯 fork 仓库除非特别对口否则不选
${skillCtx ? '\n7. 用户指定了角色设定（见下方），起草 issue_body 时必须以该角色的专业视角和方法论来写，并在 issue_body 末尾追加一个「## 执行者须知」小节，原文注入角色设定内容\n\n角色设定：\n' + skillCtx : ''}`;
  let hintLine = '';
  if (hint) hintLine = '用户已显式指定项目：' + hint + '（target 必须用它，confidence 0.95）\n\n';
  else if (mentioned && mentioned.length) hintLine = '想法里明确提到了这些项目：' + mentioned.join('、') + '——target 大概率在其中，但你仍要按相关性做最终判断\n\n';
  const usr = `我的仓库列表：\n${index}\n\n${hintLine}想法内容：\n「${idea}」`;
  return [
    { role: 'system', content: sys },
    { role: 'user', content: usr },
  ];
}

/* 从模型输出里稳健抠出 JSON */
export function parseClassify(text) {
  if (!text) return null;
  let s = String(text).trim();
  const fence = s.match(/```(?:json)?\s*([\s\S]*?)```/);
  if (fence) s = fence[1].trim();
  const a = s.indexOf('{'), b = s.lastIndexOf('}');
  if (a < 0 || b <= a) return null;
  try {
    const d = JSON.parse(s.slice(a, b + 1));
    if (typeof d !== 'object' || d === null) return null;
    return {
      target: typeof d.target === 'string' ? d.target : null,
      confidence: typeof d.confidence === 'number' ? d.confidence : 0,
      reason: String(d.reason || ''),
      issue_title: String(d.issue_title || '').slice(0, 120),
      issue_body: String(d.issue_body || ''),
      alternatives: Array.isArray(d.alternatives) ? d.alternatives.filter(x => typeof x === 'string').slice(0, 2) : [],
    };
  } catch { return null; }
}

/* ===== 立项评审闸门：评审在规格之前，模型起草评审卡，人拍板做/不做/缩范围 =====
   模板即 prompt。纪律：模型没有证据的字段必须标「待验证」，严禁编造数据。 */

export const REVIEW_FIELDS = [
  ['claim', '一句话主张'],
  ['positioning', '目标定性（产品/资产/混合）'],
  ['market', '市场朝向（国内/海外/两头）'],
  ['pain', '痛点与需求证据'],
  ['competition', '市场与竞品'],
  ['ceiling', '收入天花板（做成后月收入量级）'],
  ['audience', '人群与替代路径'],
  ['scope', 'v0 做什么/不做什么'],
  ['architecture', '技术架构评估'],
  ['workload', '工作量评估（人天）'],
  ['cycle', '周期评估（含备案审核等外部等待）'],
  ['monetization', '资质与收款'],
  ['distribution', '分发与获客'],
  ['kill', '成功指标与止损线'],
  ['risks', '最大不确定项'],
];

/* 证据增强第一阶段：让模型仅凭记忆列出竞品候选名单（小输出、快），名字将用于联网取证 */
export function competitorScanPrompt(idea) {
  const sys = `你是竞品侦察兵。用户有一个产品想法，你仅凭自己的知识列出这个想法所在赛道的竞品候选名单。
规则：
1. 只能输出一个 JSON 对象：{"category":"赛道一句话","competitors":["竞品名1","竞品名2","竞品名3"]}
2. competitors 列 3-5 个你确信真实存在的产品名（用官方名，中英文都行），按知名度排序，一个都不要编
3. 不确定是否存在的一律不写，宁缺毋滥；一个都想不出来就输出空数组
4. 不要输出任何其他文字`;
  return [
    { role: 'system', content: sys },
    { role: 'user', content: '产品想法：\n「' + idea + '」' },
  ];
}

export function parseCompetitorScan(text) {
  if (!text) return null;
  let s = String(text).trim();
  const fence = s.match(/```(?:json)?\s*([\s\S]*?)```/);
  if (fence) s = fence[1].trim();
  const a = s.indexOf('{'), b = s.lastIndexOf('}');
  if (a < 0 || b <= a) return null;
  try {
    const d = JSON.parse(s.slice(a, b + 1));
    const comps = Array.isArray(d.competitors) ? d.competitors.filter(x => typeof x === 'string' && x.trim()).slice(0, 5) : [];
    return { category: String(d.category || ''), competitors: comps };
  } catch { return null; }
}

export function reviewPrompt(idea, repos, evidence) {
  const index = compactIndex(repos).map(r =>
    `- ${r.full_name}${r.archived ? '（已归档）' : ''}${r.fork ? '（fork）' : ''}: ${r.desc || '（无描述）'}`
  ).join('\n');
  const sys = `你是「立项评审官」。用户有一个产品想法，你要起草一份**立项评审卡**。评审卡不是杀手也不是吹捧文，是定价器：把热情折算成投入上限、止损线和待验证清单。结论只有三种：做 / 不做 / 缩范围做。

规则：
1. 只能输出一个 JSON 对象，不要输出任何其他文字、不要 markdown 代码块
2. JSON 结构：
{"target":"owner/name 或 null","confidence":0到1,"reason":"一句话中文理由","verdict":"做|不做|缩范围做","claim":"一句话主张","positioning":"产品|资产|混合","market":"...","pain":"...","competition":"...","ceiling":"...","audience":"...","scope":"...","architecture":"...","workload":"...","cycle":"...","monetization":"...","distribution":"...","kill":"...","risks":"..."}
3. target：如果这个想法该由列表里某个现有仓库接管就填它，是新产品/新项目就填 null
4. 各字段写法（写中文；competition/ceiling 两字段可以且应该写长，其余一两句话）：
   - claim：谁因为什么会换用这个产品，一句话。写不出有力主张时直说
   - positioning：以盈利为目标=产品；以演练/作品/信任为目标=资产
   - market：主战场选国内/海外/两头，必须明确选一个并说理由——它决定收款通道（国内虚拟支付/面包多 vs 海外 Stripe/Paddle/IAP）、合规成本（国内备案 2-4 周 vs 海外基本没有）、分发渠道（小红书/抖音 vs X/Product Hunt/SEO）
   - pain：痛点证据。没有采集过数据就写「待验证：需 pain-radar 专扫描」并指出该扫谁
   - competition：逐家列出 3-6 家主要竞品，每家一行写清五样：【定价与收费模式】【主打功能】【平台覆盖（国内/海外各支持什么）】【用户规模线索】【短板】。最后两行写：竞品共性模式是什么、我们的突破口在哪（我们能不能做、凭什么超过他们）。写不出具体竞品名字时必须直说「需要 competitor-flow 实查」，严禁编造产品名
   - ceiling：收入天花板——假设做成了，头部竞品每月大概收多少钱。逐家估：定价×用户规模代理（评论数/榜单/下载量档/注册数），给区间不给精确数，注明「社区估算无财报」。必须拆成本结构：订阅/按量/企业端各占多少，可变成本（API/算力/佣金）吃掉多少毛利。参照锚点：健身软件会员 ARPU 约 20 元/月（Keep 财报），工具订阅天花板普遍偏低，情绪价值定价权远高于工具价值；独立开发者 SaaS 单人天花板通常月营收几万到十几万人民币。没有可估的竞品就写「待验证：需 competitor-flow 做收入对标」
   - audience：谁现在用什么、凭什么换到你。答不上来必须直说「答不上来」
   - scope：v0 最小闭环做什么，明确不做什么
   - architecture：端与栈的选择建议，能复用什么
   - workload：单人最小闭环人天粗估，给出数字区间
   - cycle：从开工到用户能用上的日历时间，必须算上备案/审核等外部等待（个人小程序首次约 2-4 周，iOS 首次约 3-5 周，H5 当天）
   - monetization：个人主体能不能上架、能不能收钱、怎么收
   - distribution：冷启动获客路径。红海里这项权重最高
   - kill：具体可检验的成功指标和止损线，带时间盒
   - risks：最大的不确定项，一句话
5. 诚实纪律：没有证据的字段标「待验证」，严禁编造市场规模、收入、留存等具体数字。宁可满纸待验证，不要一条假数据
6. verdict 是你的建议，最终拍板在人。红海产品默认「缩范围做」，证据严重不足时「不做」
7. confidence 参考：明确对口现有仓库 0.8-1.0，新产品 null target 时按想法清晰度估`;
  const evBlock = evidence
    ? '\n\n【联网取证证据（几分钟前刚搜到的真实网页摘录，competition/ceiling 两字段必须基于这些证据写，定价、规模等事实以证据为准并注明来源名；证据里没有的仍标「待验证」，严禁用记忆补充具体数字）：】\n' + evidence
    : '\n\n【注意：本次未能联网取证，competition/ceiling 只许写格局性判断，具体定价/收入数字一律标「待验证：需 competitor-flow 实查」】';
  const usr = `我的现有仓库列表：\n${index}\n\n产品想法：\n「${idea}」` + evBlock;
  return [
    { role: 'system', content: sys },
    { role: 'user', content: usr },
  ];
}

export function parseReview(text) {
  if (!text) return null;
  let s = String(text).trim();
  const fence = s.match(/```(?:json)?\s*([\s\S]*?)```/);
  if (fence) s = fence[1].trim();
  const a = s.indexOf('{'), b = s.lastIndexOf('}');
  if (a < 0 || b <= a) return null;
  try {
    const d = JSON.parse(s.slice(a, b + 1));
    if (typeof d !== 'object' || d === null) return null;
    const out = {
      target: typeof d.target === 'string' ? d.target : null,
      confidence: typeof d.confidence === 'number' ? d.confidence : 0,
      reason: String(d.reason || ''),
      verdict: ['做', '不做', '缩范围做'].includes(d.verdict) ? d.verdict : '缩范围做',
    };
    for (const [k] of REVIEW_FIELDS) out[k] = String(d[k] || '');
    if (!out.claim && !out.pain) return null;
    return out;
  } catch { return null; }
}

/* 编排：与 classifyIdea 同构——LLM 起草，解析失败给一次自我修复机会，target 防幻觉校验 */
export async function reviewIdea(ideaText, repos, llmCall, evidence) {
  const msgs = reviewPrompt(ideaText, repos, evidence);
  let raw = await llmCall(msgs);
  let parsed = parseReview(raw);
  if (!parsed) {
    const retryMsgs = [...msgs,
      { role: 'assistant', content: String(raw || '').slice(0, 2000) },
      { role: 'user', content: '你的输出不符合要求。现在只输出那个 JSON 对象本身，不要任何其他文字、不要代码块标记。' }];
    raw = await llmCall(retryMsgs);
    parsed = parseReview(raw);
  }
  if (!parsed) return { ok: false, error: '模型输出无法解析', raw: String(raw || '').slice(0, 400) };
  const names = new Set(repos.map(r => r.full_name));
  if (parsed.target && !names.has(parsed.target)) {
    const low = parsed.target.toLowerCase();
    const real = repos.find(r => r.full_name.toLowerCase() === low);
    parsed.target = real ? real.full_name : null;
    if (!parsed.target) parsed.confidence = Math.min(parsed.confidence, 0.2);
  }
  return { ok: true, idea: ideaText, ...parsed };
}

/* 编排：显式优先，LLM 兜底，解析失败给模型一次自我修复机会 */
export async function classifyIdea(ideaText, repos, llmCall, skillCtx) {
  const hit = explicitMention(ideaText, repos);
  const hardRepo = hit && hit.repo ? hit.repo : null;
  const mentioned = hit && hit.mentioned ? hit.mentioned : [];
  const effectiveIdea = hit && hit.rest ? hit.rest : ideaText;
  const msgs = classifyPrompt(effectiveIdea, repos, hardRepo, mentioned, skillCtx);
  let raw = await llmCall(msgs);
  let parsed = parseClassify(raw);
  if (!parsed) {
    const retryMsgs = [...msgs,
      { role: 'assistant', content: String(raw || '').slice(0, 2000) },
      { role: 'user', content: '你的输出不符合要求。现在只输出那个 JSON 对象本身，不要任何其他文字、不要代码块标记。' }];
    raw = await llmCall(retryMsgs);
    parsed = parseClassify(raw);
  }
  if (!parsed) return { ok: false, error: '模型输出无法解析', raw: String(raw || '').slice(0, 400) };
  if (hardRepo) parsed.target = hardRepo;
  /* 校验 target 必须真在列表里，防模型幻觉编仓库名 */
  const names = new Set(repos.map(r => r.full_name));
  if (parsed.target && !names.has(parsed.target)) {
    const low = parsed.target.toLowerCase();
    const real = repos.find(r => r.full_name.toLowerCase() === low);
    parsed.target = real ? real.full_name : null;
    if (!parsed.target) parsed.confidence = Math.min(parsed.confidence, 0.2);
  }
  parsed.alternatives = parsed.alternatives.filter(x => names.has(x) && x !== parsed.target);
  return { ok: true, idea: effectiveIdea, explicit: hardRepo, ...parsed };
}
