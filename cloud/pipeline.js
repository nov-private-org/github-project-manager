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
