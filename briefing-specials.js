'use strict';
// Independent labels allow a release or a deal to be found across authors and feeds.
const rules = [
  ['提示词', /提示词|系统提示|指令模板|\bprompts?\b|system instructions?/i, '在灵感分组里用同一批脱敏笔记对比新旧提示词，看误分和人工修改能否减少。'],
  ['额度重置', /额度|配额|限额|重置(?!按钮|密码|设置)|\bquota\b|rate limits?|usage limits?|\bcredits?\b|\breset(s|ting)?\b(?! (?:button|password|settings))/i, '核对账号实际到账和重置周期，再安排批量整理，避免任务中途限流。'],
  ['薅羊毛', /薅羊毛|限免|限时|免费(?:试用|领|送|额度|算力|时长|体验|使用)|赠送|折扣|优惠|低价|特价|补贴|降价|[\d.]+\s*(?:折|倍率|元[\/／每]|元一小时)|送\s*(?:[¥￥$]\s*\d+|\d+\s*(?:额度|积分|小时|元|刀))|free (?:credits?|tier|trial|access)|\d+% off|discount|price cut/i, '先核对地区、资格、续费和到期价，再比较跑一轮任务能省多少。'],
  ['算力芯片', /[昇升]腾|\bascend\b|华为云|算力|显卡|芯片|\b(?:GPU|NPU|CUDA|ROCm|H100|H200|B200|A100)s?\b/i, '先查卡型、显存和框架兼容性，用同一模型比较每千次任务的成本和耗时。'],
  ['性能实测', /压测|跑分|基准测试|吞吐量|实测|\bbenchmarks?\b|\d[\d,.]*\s*tokens?\/s|(?:throughput|latency).{0,20}\d+(?:\.\d+)?\s*(?:ms|%|x\b)|\d+(?:\.\d+)?\s*ms\s+latency|(?:提速|加速|性能提升|延迟降低)\s*\d/i, '用相同数据和硬件复测，比较延迟、内存和费用，排除只在演示里成立的提升。'],
  ['前端', /前端|浏览器|网页|渲染|\b(?:react|vue|svelte|vite|css|typescript|javascript|frontend|front-end|next\.js|webgpu)\b/i, '先在快讯长列表试用，对比首次显示时间和滚动卡顿次数。'],
  ['后端', /后端|数据库|服务端|接口性能|\b(?:backend|back-end|node\.js|serverless|redis|mysql|postgres(?:ql)?|sqlite|docker|kubernetes|grpc|sql|fastapi)\b/i, '先在测试环境回放相同的快讯查询，比对慢请求耗时、错误率和内存。'],
  ['AI 应用', /智能体|大模型|推理|微调|向量检索|工作流|\b(?:agents?|rag|llms?|inference|vllm|ocr|mcp|skills?|ai)\b|codex|claude|gpt|deepseek|gemini|qwen|openai/i, '用一条已人工整理的灵感做对照，检查遗漏、耗时和实际用量。'],
];
const tips = [
  [/索引|慢查询|\bindexing\b|query plan/i,'在灵感搜索上对照执行计划和慢查询耗时，确认索引收益。'],
  [/缓存|\bcach(?:ing|e)\b/i,'对照快讯重复读取时间和更新延迟，确认加速后仍能及时看到新消息。'],
  [/打包|构建|\bvite\b|bundl(er|ing)/i,'在分支构建 GPM，比较产物大小、热更新耗时和首屏加载。'],
  [/ocr|文字识别/i,'用已有截图对照识别错字、漏行和耗时，判断是否值得替换现有 OCR。'],
  [/推理|vllm|inference/i,'用固定模型和输入比首字延迟、吞吐与峰值显存，判断能否降低整理成本。'],
];
// Only GPM-authored text can be copied as a prompt. Never interpolate feed text.
const recipes = [
  [/认知盲区|认知边界|尚未形成的兴趣/, '找一个被忽略的方向',
    '从我提供的近期笔记里，找一个与现有项目有关、但我很少讨论的方向。引用两处笔记说明关联，区分事实与推测，给出一个反例和一项今天能用现有资料完成的小实验。缺少证据就指出具体缺口。'],
  [/brownfield|legacy codebase|遗留代码|老项目/i, '读懂老项目',
    '只读检查当前仓库。从一个用户操作出发，沿入口、接口、数据存储和界面回显追踪完整路径。给出每一步的文件与函数、现有测试和一个最容易遗漏的边界条件。标出没有验证的环节，不改代码。'],
  [/版式|排版|layout ideas/i, '检查页面布局',
    '用桌面和手机两种宽度检查当前页面。按完成主要操作所需的顺序，指出最影响阅读或点击的三个问题。每条写明复现步骤、最小改动和验收方式，保持原有配色和组件库。'],
  [/模板|template|角色消息/i, '把指令整理成模板',
    '把我提供的任务说明整理成可复用的提示词。分开写固定目标、可替换输入、限制和输出格式。给出一个正常输入和一个信息缺失的例子，分别说明合格输出应包含什么。'],
];
const regression={title:'让同一个错误不再复发',
  text:'针对我刚指出的问题，先复现，再找到最早能检测到它的环节。补一条修复前会失败的回归测试，在授权范围内修复并运行相关检查。最后用测试结果说明原因、改动和仍未覆盖的风险。'};
function recipe(text,coaching){
  if(coaching)return regression;
  const hit=recipes.find(([pattern])=>pattern.test(text));
  if(hit)return {title:hit[1],text:hit[2]};
}
function deadline(text,at) {
  // Only anchor explicit offer windows to publication. Trial duration is not a cutoff.
  const relative=text.match(/(?:仅剩|还剩|未来|接下来|倒计时)\s*(\d{1,3})\s*小时|(?:next|ends? in)\s+(\d{1,3})\s*hours?\b/i);
  if(relative&&Number.isFinite(at))return at+Number(relative[1]||relative[2])*3600;
  const iso=text.match(/(?:截至|截止|结束于|until|ends? at)\s*[:：]?\s*(\d{4}-\d\d-\d\d[T ]\d\d:\d\d(?::\d\d)?)(Z|[+-]\d\d:\d\d|\s*北京时间)/i);
  if(!iso)return;
  const end=Date.parse(iso[1].replace(' ','T')+(iso[2].includes('北京时间')?'+08:00':iso[2]));
  if(Number.isFinite(end))return end/1000;
}
function detail(row,source){
  const clean=s=>(s||'').replace(/https?:\/\/\S+/g,' ').trim();
  const raw=clean(row.title), text=raw+' '+clean(row.zh);
  const tags=rules.filter(([name,re])=>re.test(text)||name===source.kind||
    (row.topics||[]).includes(name)).map(([name])=>name);
  if((source.kind==='AI'||row.topics?.includes('AI'))&&!tags.includes('AI 应用'))tags.push('AI 应用');
  function remove(label){
    const index=tags.indexOf(label);
    if(index>=0)tags.splice(index,1);
  }
  if(/口径|对不上|怎么收费|计算器|为什么扣/.test(text))remove('薅羊毛');
  if(/token[- ]id prompt|prompt (?:cache|caching|tokens?|length)|提示词缓存|提示词成本/i.test(raw)&&
    !/提示词模板|示例提示词|prompt template/i.test(raw))remove('提示词');
  if(/rust frontend|非前端/i.test(raw)&&!/(?:react|vue|css|浏览器)/i.test(raw))remove('前端');
  const coaching=/\bshift left\b/i.test(raw)&&/agent/i.test(raw);
  if(coaching&&!tags.includes('提示词'))tags.unshift('提示词');
  const offer=tags.includes('薅羊毛'), reset=tags.includes('额度重置');
  const promotion=/[【［\[](?:高级)?(?:推广|广告)[】］\]]|付费推广|sponsored post/i.test(raw)||
    offer&&/广告|充值|注册.*送|进群/.test(raw);
  const template=!promotion&&tags.includes('提示词')?recipe(text,coaching):undefined;
  const benefit=coaching?'把反复纠正的点改成提交前的检查。可直接说“把这次错误写成回归测试，修完先跑测试再交付”。':offer?rules[2][2]:
    template?'试用「'+template.title+'」，用自己的材料核对输出。':row.experiment||(!reset&&!tags.includes('提示词')&&tips.find(([re])=>re.test(text))?.[1])||
    rules.find(([name])=>tags.includes(name))?.[2];
  const chips=[...new Set(raw.match(/(?:[昇升]腾|Ascend)\s*(?:310|910|950|960)[A-Z0-9-]*|\b(?:H100|H200|B200|A100)\b/gi)||[])];
  const primary=rules.find(([name])=>tags.includes(name));
  const sentence=primary&&[clean(row.zh),raw].flatMap(str=>str.split(/(?<=[。！？])|(?<=[.!?])\s+|\n+/))
    .find(part=>primary[1].test(part)&&part.length>=8);
  const focus=coaching?'纠正 AI 后，让它把检查提前，避免下次再犯。':sentence&&Array.from(sentence).slice(0,125).join('')+(sentence.length>125?'…':'');
  const window=offer||reset?deadline(raw,row.at)??deadline(row.timingText||'',row.at):undefined;
  const evidence=offer?[promotion?'商家推广':'社区分享',!window&&row.timingText!==undefined?'订阅正文未列明可计算的截止时间':''].filter(Boolean).join(' · '):'';
  return {tags,benefit,chips,focus,evidence,promotion,template,deadline:window};
}
function canonical(url){
  return typeof url==='string'?url.replace(/^(https:\/\/www\.v2ex\.com\/t\/\d+)#reply\d+$/,'$1'):url;
}
function supplement(feed,extra,now){
  const sources=extra.flatMap(f=>f?.sources||[]).map(s=>({...s,
    rows:s.rows.filter(r=>r.at>=now-30*86400&&r.at<=now+60)}));
  if(!sources.length)return feed;
  const merged=new Map((feed?.sources||[]).map(s=>[s.name,s]));
  for(const s of sources){
    const prior=merged.get(s.name);
    if(!prior){merged.set(s.name,s);continue;}
    if(prior.origin!==s.origin)continue;
    const rows=new Map(prior.rows.map(row=>[canonical(row.url),row]));
    for(const row of s.rows)rows.set(canonical(row.url),{...rows.get(canonical(row.url)),...row});
    merged.set(s.name,{...prior,checked:Math.max(prior.checked||0,s.checked||0),
      rows:[...rows.values()].sort((a,b)=>b.at-a.at).slice(0,30)});
  }
  const ascend=extra.find(x=>x?.ascend)?.ascend;
  return {...(feed||{at:Math.max(...extra.map(x=>x?.at||0))}),ascend,sources:[...merged.values()]};
}
module.exports={detail,supplement,canonical};

// Display only. Never substitute a mirror for the owner's primary reading.
function withWeekly(feed, q, now) {
  if (feed?.quota || q?.verified !== true || !Number.isInteger(q.at) || q.at <= 0 ||
      q.at > now || !Number.isInteger(q.reset) || q.reset <= now || q.reset > q.at+604860 ||
      !Number.isFinite(q.used) || q.used < 0 || q.used > 100) return feed;
  const {plan,used,reset,at}=q;
  return {...(feed || {at,sources:[]}),quota:{plan,used,reset,at,verified:true}};
}
module.exports.withWeekly=withWeekly;

// Display-only subscription snapshot. Never relabel Codex readings as another provider.
function subscriptionCard(quota, override) {
  const text = value => typeof value === 'string' ? value.trim().slice(0, 90) : '';
  const source = override === undefined ? {
    provider: 'codex', label: text(quota?.plan) ? 'ChatGPT ' + text(quota.plan) : 'GPT 订阅',
    period: 'Codex 周额度', usageUrl: 'https://chatgpt.com/codex/settings/usage', reading: quota,
  } : override;
  const provider = text(source?.provider);
  const label = text(source?.label);
  if (!provider || !label) return null;
  const card = { provider, label, period: text(source.period) || '额度', reading: null };
  if (typeof source.usageUrl === 'string' && URL.canParse(source.usageUrl)) {
    const url = new URL(source.usageUrl);
    if (url.protocol === 'https:' && !url.username && !url.password) card.usageUrl = url.href;
  }
  const r = source.reading;
  if (r && Number.isFinite(r.used) && r.used >= 0 && r.used <= 100 &&
      Number.isSafeInteger(r.at) && r.at > 0 && Number.isSafeInteger(r.reset) &&
      r.reset > r.at && r.reset < 1e11) {
    card.reading = {used:r.used, at:r.at, reset:r.reset, verified:r.verified === true};
  }
  return card;
}
module.exports.subscriptionCard = subscriptionCard;
