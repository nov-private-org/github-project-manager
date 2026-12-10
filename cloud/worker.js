/* ===== 想法管线 Worker：飞书事件入口 + Web 输入 API ===== */
import { classifyIdea, reviewIdea, reviewPrompt, parseReview, competitorScanPrompt, parseCompetitorScan, REVIEW_FIELDS } from './pipeline.js';
import { gatherEvidence } from './evidence.js';
import { fetchRepoIndex, createIssue, deleteIssue, closeIssue } from './github.js';
import { verifySignature, decryptEvent, tenantToken, replyCard, replyText, fsApi, draftCard, resultCard } from './feishu.js';
import { WEB_UI } from './webui.js';

function json(data, status = 200) {
  return new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json' } });
}

/* OpenAI 兼容协议调模型：逗号分隔的降级链，限流/失败自动换下一个（免费档限流是常态） */
export function llmCall(env) {
  /* 本地注入缝：本地宿主（repo-board）可注入 CLI 实现，云端永远走下面的 HTTP 路径 */
  if (env && typeof env._llmImpl === 'function') return env._llmImpl;
  const base = (env.LLM_BASE_URL || 'https://open.bigmodel.cn/api/paas/v4').replace(/\/$/, '');
  const chain = (env.LLM_MODEL || 'glm-4.5-flash,glm-4.5-air').split(',').map(s => s.trim()).filter(Boolean);
  return async messages => {
    let lastErr = '';
    const attempts = [];
    const wantStream = env && typeof env._onDelta === 'function';
    for (const model of chain) {
      try {
        const res = await fetch(base + '/chat/completions', {
          method: 'POST',
          signal: AbortSignal.timeout(180000),  /* 推理模型+评审大prompt常超60s,对齐server侧通用路径 */
          headers: { Authorization: 'Bearer ' + env.LLM_API_KEY, 'Content-Type': 'application/json' },
          body: JSON.stringify({ model, messages, temperature: 0.3, max_tokens: 8192, response_format: { type: 'json_object' }, enable_thinking: false, ...(wantStream ? { stream: true } : {}) }),  /* max_tokens显式拉满:评审JSON十几节,供应商默认输出上限会直接截断成无法解析 */
        });
        if (wantStream && res.body) {
          const reader = res.body.getReader();
          const dec = new TextDecoder();
          let buf = '', full = '';
          for (;;) {
            const { done, value } = await reader.read();
            if (done) break;
            buf += dec.decode(value, { stream: true });
            let idx;
            while ((idx = buf.indexOf('\n\n')) >= 0) {
              const ev = buf.slice(0, idx); buf = buf.slice(idx + 2);
              for (const line of ev.split('\n')) {
                if (!line.startsWith('data:')) continue;
                const data = line.slice(5).trim();
                if (!data || data === '[DONE]') continue;
                try {
                  const t = JSON.parse(data).choices?.[0]?.delta?.content;
                  if (t) { full += t; env._onDelta(t); }
                } catch {}
              }
            }
          }
          if (full) {
            env._llm = { model, attempts, fallback: attempts.length > 0 };
            return full;
          }
        } else {
          const d = await res.json().catch(() => null);
          const text = d && d.choices && d.choices[0] && d.choices[0].message && d.choices[0].message.content;
          if (text) {
            if (env) env._llm = { model, attempts, fallback: attempts.length > 0 };
            return text;
          }
          lastErr = model + ': ' + JSON.stringify(d).slice(0, 150);
        }
      } catch (e) { lastErr = model + ': ' + e.message; }
      attempts.push(model + '✗');
    }
    throw new Error('模型链全部失败 — ' + lastErr);
  };
}

export async function repoIndex(env) {
  const cached = await env.IDEA_KV.get('repo_index', 'json');
  if (cached && Date.now() - cached.at < 30 * 60e3) return cached.repos;
  const repos = await fetchRepoIndex(env.GITHUB_TOKEN);
  await env.IDEA_KV.put('repo_index', JSON.stringify({ at: Date.now(), repos }), { expirationTtl: 86400 });
  return repos;
}

/* 想法处理主流程：分类 → 存草稿 → 回卡片 */
export async function processIdea(env, ideaText, skillCtx, replyFn) {
  try {
    const repos = await repoIndex(env);
    const r = await classifyIdea(ideaText, repos, llmCall(env), skillCtx);
    if (!r.ok) { await replyFn('text', '想法分类失败：' + r.error); return; }
    if (!r.issue_title) { await replyFn('text', '这个想法我没法整理出可执行的内容，能再说具体一点吗？'); return; }
    const id = crypto.randomUUID().slice(0, 8);
    await env.IDEA_KV.put('draft_' + id, JSON.stringify({
      idea: r.idea, target: r.target, confidence: r.confidence, reason: r.reason,
      issue_title: r.issue_title, issue_body: r.issue_body, alternatives: r.alternatives, ts: Date.now(),
    }), { expirationTtl: 86400 });
    await replyFn('card', draftCard({
      id, idea: r.idea, target: r.target, confidence: r.confidence, reason: r.reason,
      issue_title: r.issue_title, issue_body: r.issue_body, alternatives: r.alternatives,
    }));
  } catch (e) {
    try { await replyFn('text', '管线出错：' + e.message); } catch {}
  }
}

/* ===== 立项评审闸门：评审卡起草、通过转规格、缩范围重评 =====
   评审卡只存本地 KV（labkv.json 落盘在 ~/.repo-board/），不进仓库；
   「通过」之后才走既有 classifyIdea 起草规格——闸门守的是建仓/建 issue 之前的判断。 */

export function reviewCard({ id, idea, target, confidence, reason, verdict, fields }) {
  const lines = REVIEW_FIELDS.map(([k, label]) => {
    const v = fields[k] || '';
    return `**${label}**\n${v || '（空）'}`;
  }).join('\n\n');
  return {
    header: { template: verdict === '不做' ? 'red' : verdict === '做' ? 'green' : 'blue', title: { tag: 'plain_text', content: '📋 立项评审卡 · 模型建议：' + verdict } },
    elements: [
      { tag: 'markdown', content: `💡 **想法**：${idea}\n\n🎯 **接管项目**：${target || '（新项目，无对口仓库）'} · 置信度 ${Math.round((confidence || 0) * 100)}%${reason ? '\n🤖 ' + reason : ''}` },
      { tag: 'hr' },
      { tag: 'markdown', content: lines },
      { tag: 'hr' },
      { tag: 'markdown', content: '⚖️ 拍板在你：通过后才会起草规格 issue；缩范围会把你的裁剪指令回喂重评。' },
      {
        tag: 'action',
        actions: [
          { tag: 'button', text: { tag: 'plain_text', content: '✅ 通过 · 起草规格' }, type: 'primary', value: { a: 'rv_pass', id } },
          { tag: 'button', text: { tag: 'plain_text', content: '✂️ 缩范围 · 重评' }, type: 'default', value: { a: 'rv_narrow', id } },
          { tag: 'button', text: { tag: 'plain_text', content: '🗑 不做' }, type: 'danger', value: { a: 'rv_drop', id } },
        ],
      },
    ],
  };
}

/* 评审模式主流程：想法 → 评审卡草稿 → 回卡等人拍板 */
export async function processReview(env, ideaText, replyFn) {
  try {
    const repos = await repoIndex(env);
    /* 三阶段证据增强评审：①模型凭记忆列竞品候选 → ②Bing+直连联网取证 → ③证据注入起草 */
    let evidence = '';
    try {
      /* 扫描阶段不流式（JSON 中间态不该进 UI）：用屏蔽 _onDelta 的 env 副本 */
      const scanEnv = Object.assign({}, env, { _onDelta: null });
      const scanRaw = await llmCall(scanEnv)(competitorScanPrompt(ideaText));
      const scan = parseCompetitorScan(scanRaw);
      if (scan && (scan.competitors.length || scan.category)) {
        await replyFn('text', '🔍 联网取证中：' + (scan.competitors.join('、') || scan.category) + '（约 10-20 秒）…');
        const g = await gatherEvidence(scan);
        if (g.evidence) evidence = g.evidence;
      }
    } catch { /* 取证失败静默降级为纯记忆评审 */ }
    const r = await reviewIdea(ideaText, repos, llmCall(env), evidence);
    if (!r.ok) { await replyFn('text', '评审起草失败：' + r.error); return; }
    const id = crypto.randomUUID().slice(0, 8);
    const rec = {
      idea: r.idea, target: r.target, confidence: r.confidence, reason: r.reason, verdict: r.verdict,
      fields: Object.fromEntries(REVIEW_FIELDS.map(([k]) => [k, r[k] || ''])), ts: Date.now(),
      evidence: evidence ? evidence.slice(0, 6000) : '',
    };
    await env.IDEA_KV.put('review_' + id, JSON.stringify(rec), { expirationTtl: 86400 });
    await replyFn('card', reviewCard({ id, ...rec }));
  } catch (e) {
    try { await replyFn('text', '评审管线出错：' + e.message); } catch {}
  }
}

/* 通过：评审结论注入想法上下文，走既有规格起草，返回普通草稿卡 */
export async function reviewPass(env, id, skillCtx) {
  const rec = await env.IDEA_KV.get('review_' + id, 'json');
  if (!rec) return null;
  const summary = REVIEW_FIELDS.map(([k, label]) => `- ${label}：${rec.fields[k] || '（空）'}`).join('\n');
  const augmented = rec.idea + '\n\n【立项评审结论（人已通过），起草规格时必须遵守其中的范围与约束：】\n' + summary;
  const repos = await repoIndex(env);
  const r = await classifyIdea(augmented, repos, llmCall(env), skillCtx);
  if (!r.ok) return null;
  await env.IDEA_KV.put('draft_' + id, JSON.stringify({
    idea: rec.idea, target: r.target, confidence: r.confidence, reason: r.reason,
    issue_title: r.issue_title, issue_body: r.issue_body, alternatives: r.alternatives, ts: Date.now(),
  }), { expirationTtl: 86400 });
  await env.IDEA_KV.put('reviewdone_' + id, JSON.stringify({ ...rec, outcome: 'pass', ts: Date.now() }), { expirationTtl: 7 * 86400 });
  await env.IDEA_KV.delete('review_' + id);
  return draftCard({
    id, idea: rec.idea, target: r.target, confidence: r.confidence, reason: r.reason,
    issue_title: r.issue_title, issue_body: r.issue_body, alternatives: r.alternatives,
  });
}

/* 缩范围重评：把人的裁剪指令拼进想法重跑评审，返回新评审卡 */
export async function reviewNarrow(env, id, note) {
  const rec = await env.IDEA_KV.get('review_' + id, 'json');
  if (!rec) return null;
  const repos = await repoIndex(env);
  const narrowed = rec.idea + '\n\n【裁剪指令（上一轮评审建议：' + rec.verdict + '）】' + String(note || '').trim() + '\n按裁剪后的范围重新评审。';
  const r = await reviewIdea(narrowed, repos, llmCall(env), rec.evidence || '');
  if (!r.ok) return null;
  const fields = Object.fromEntries(REVIEW_FIELDS.map(([k]) => [k, r[k] || '']));
  await env.IDEA_KV.put('review_' + id, JSON.stringify({
    idea: rec.idea, target: r.target, confidence: r.confidence, reason: r.reason, verdict: r.verdict, fields, ts: Date.now(),
  }), { expirationTtl: 86400 });
  return reviewCard({ id, idea: rec.idea, target: r.target, confidence: r.confidence, reason: r.reason, verdict: r.verdict, fields });
}

/* 卡片按钮动作 */
export async function handleCardAction(env, action, operatorName, deps = {}) {
  const mkIssue = deps.createIssue || createIssue;
  const delIssue = deps.deleteIssue || deleteIssue;
  const clsIssue = deps.closeIssue || closeIssue;
  const v = action.value || {};
  if (!v.id) return { toast: { type: 'warning', content: '卡片已过期' } };

  /* 立项评审动作：rv_pass/rv_narrow 都是慢 LLM 调用，走异步任务（同改派模式） */
  if (v.a === 'rv_drop') {
    const rec = await env.IDEA_KV.get('review_' + v.id, 'json');
    await env.IDEA_KV.delete('review_' + v.id);
    if (rec) await env.IDEA_KV.put('reviewdone_' + v.id, JSON.stringify({ ...rec, outcome: 'drop', ts: Date.now() }), { expirationTtl: 7 * 86400 });
    return { card: resultCard({ kind: 'drop', idea: rec ? rec.idea : '' }) };
  }
  if (v.a === 'rv_pass' || v.a === 'rv_narrow') {
    const rec = await env.IDEA_KV.get('review_' + v.id, 'json');
    if (!rec) return { toast: { type: 'warning', content: '评审卡已过期（24h），请重新发一遍想法' } };
    if (v.a === 'rv_narrow' && !String(v.note || '').trim()) {
      return { toast: { type: 'warning', content: '缩范围需要一句裁剪指令' } };
    }
    return { toast: { type: 'info', content: v.a === 'rv_pass' ? '已通过，起草规格中…' : '按裁剪重评中…', reviewJob: { id: v.id, kind: v.a, note: String(v.note || '').trim() } } };
  }

  const draft = await env.IDEA_KV.get('draft_' + v.id, 'json');
  if (!draft && v.a !== 'undo') return { toast: { type: 'warning', content: '草稿已过期（24h），请重新发一遍想法' } };

  if (v.a === 'drop') {
    await env.IDEA_KV.delete('draft_' + v.id);
    return { card: resultCard({ kind: 'drop', idea: draft.idea }) };
  }
  if (v.a === 'undo') {
    const rec = await env.IDEA_KV.get('undo_' + v.id, 'json');
    if (!rec) return { toast: { type: 'warning', content: '撤回窗口已过（6 小时），只能去 GitHub 手动关了' } };
    let hardDeleted = false;
    try {
      await delIssue(env.GITHUB_TOKEN, rec.repo, rec.issue_number);
      hardDeleted = true;
    } catch {
      try {
        await clsIssue(env.GITHUB_TOKEN, rec.repo, rec.issue_number, '想法管线：创建者撤回，此 issue 作废关闭。');
      } catch (e2) {
        return { card: resultCard({ kind: 'error', msg: '撤回失败：' + e2.message + '，请到 GitHub 手动处理 ' + rec.issue_url }) };
      }
    }
    await env.IDEA_KV.delete('undo_' + v.id);
    return { card: resultCard({ kind: 'undone', hardDeleted }) };
  }
  if (v.a === 'alt') {
    /* 改派：异步重新起草，先回执提示 */
    return { toast: { type: 'info', content: '改派 ' + v.repo + '，重新起草中…', reclassify: { id: v.id, repo: v.repo } } };
  }
  if (v.a === 'mk_issue') {
    const repo = v.repo || draft.target;
    if (!repo) return { toast: { type: 'warning', content: '没有目标项目' } };
    try {
      const body = draft.issue_body + `\n\n---\n> 💡 原始想法：${draft.idea}\n> 由想法管线自动创建${operatorName ? '，' + operatorName + ' 确认' : ''}`;
      const issue = await mkIssue(env.GITHUB_TOKEN, repo, draft.issue_title, body);
      await env.IDEA_KV.delete('draft_' + v.id);
      await env.IDEA_KV.put('undo_' + v.id, JSON.stringify({
        repo, issue_number: issue.number, issue_url: issue.html_url, ts: Date.now(),
      }), { expirationTtl: 6 * 3600 });
      return { card: resultCard({ kind: 'issue', idea: draft.idea, repo, issueUrl: issue.html_url, undoId: v.id }) };
    } catch (e) {
      return { card: resultCard({ kind: 'error', msg: '建 issue 失败：' + e.message + '（' + repo + '，检查 token 权限）' }) };
    }
  }
  return { toast: { type: 'warning', content: '未知动作' } };
}

/* 改派重起草：换指定项目重跑管线，返回新卡片（飞书场景由 reclassifyAndUpdate 负责 PUT 更新） */
export async function reclassify(env, id, forcedRepo) {
  const draft = await env.IDEA_KV.get('draft_' + id, 'json');
  if (!draft) return null;
  const repos = await repoIndex(env);
  const hit = repos.find(r => r.full_name === forcedRepo);
  if (!hit) return null;
  const r = await classifyIdea('用 ' + forcedRepo.split('/')[1] + ' 想想 ' + draft.idea, repos, llmCall(env));
  if (!r.ok) return null;
  await env.IDEA_KV.put('draft_' + id, JSON.stringify({
    idea: r.idea, target: forcedRepo, confidence: r.confidence, reason: r.reason,
    issue_title: r.issue_title, issue_body: r.issue_body, alternatives: draft.alternatives, ts: Date.now(),
  }), { expirationTtl: 86400 });
  return draftCard({
    id, idea: r.idea, target: forcedRepo, confidence: r.confidence, reason: r.reason,
    issue_title: r.issue_title, issue_body: r.issue_body, alternatives: draft.alternatives,
  });
}

async function reclassifyAndUpdate(env, id, forcedRepo, fsToken, messageId) {
  const card = await reclassify(env, id, forcedRepo);
  if (!card) return;
  try {
    await fsApi(fsToken, 'PUT', '/im/v1/messages/' + messageId, { msg_type: 'interactive', content: JSON.stringify(card) });
  } catch {}
}

export default {
  async fetch(req, env, ctx) {
    const url = new URL(req.url);

    if (url.pathname === '/health') {
      return json({ ok: true, service: 'idea-pipe' });
    }
    if (url.pathname === '/' && req.method === 'GET') {
      if ((req.headers.get('accept') || '').includes('text/html')) {
        return new Response(WEB_UI, { headers: { 'Content-Type': 'text/html; charset=utf-8' } });
      }
      return json({ ok: true, service: 'idea-pipe' });
    }

    /* Web 端想法输入（画布/看板将来用） */
    if (url.pathname === '/idea' && req.method === 'POST') {
      const body = await req.json().catch(() => null);
      if (!body || body.token !== env.IDEA_API_TOKEN) return json({ error: 'unauthorized' }, 401);
      if (!body.text || !String(body.text).trim()) return json({ error: 'text 为空' }, 400);
      try {
        const repos = await repoIndex(env);
        const r = await classifyIdea(String(body.text).trim(), repos, llmCall(env));
        if (r.ok) {
          const id = crypto.randomUUID().slice(0, 8);
          await env.IDEA_KV.put('draft_' + id, JSON.stringify({
            idea: r.idea, target: r.target, confidence: r.confidence, reason: r.reason,
            issue_title: r.issue_title, issue_body: r.issue_body, alternatives: r.alternatives, ts: Date.now(),
          }), { expirationTtl: 86400 });
          r.id = id;
        }
        return json(r);
      } catch (e) { return json({ error: e.message }, 500); }
    }

    /* Web 端卡片动作：建 issue / 丢弃 / 撤回 */
    if (url.pathname === '/idea/action' && req.method === 'POST') {
      const body = await req.json().catch(() => null);
      if (!body || body.token !== env.IDEA_API_TOKEN) return json({ error: 'unauthorized' }, 401);
      const id = String(body.id || '');
      if (!id) return json({ error: '缺少草稿 id' }, 400);
      if (body.a === 'undo') {
        const rec = await env.IDEA_KV.get('undo_' + id, 'json');
        if (!rec) return json({ error: '撤回窗口已过（6 小时），只能去 GitHub 手动关了' });
        try {
          await deleteIssue(env.GITHUB_TOKEN, rec.repo, rec.issue_number);
          await env.IDEA_KV.delete('undo_' + id);
          return json({ msg: '↩️ 已彻底删除那个 issue' });
        } catch {
          try {
            await closeIssue(env.GITHUB_TOKEN, rec.repo, rec.issue_number, '想法管线：创建者撤回，此 issue 作废关闭。');
            await env.IDEA_KV.delete('undo_' + id);
            return json({ msg: '↩️ 已撤回（token 无删除权限，issue 已关闭作废）' });
          } catch (e2) { return json({ error: '撤回失败：' + e2.message + '，请到 GitHub 手动处理 ' + rec.issue_url }); }
        }
      }
      const draft = await env.IDEA_KV.get('draft_' + id, 'json');
      if (!draft) return json({ error: '草稿已过期（24h），请重新发一遍想法' });
      if (body.a === 'drop') {
        await env.IDEA_KV.delete('draft_' + id);
        return json({ msg: '🗑 已丢弃，什么都没发生' });
      }
      if (body.a === 'mk_issue') {
        const repo = body.repo || draft.target;
        if (!repo) return json({ error: '没有目标项目' });
        try {
          const ibody = draft.issue_body + `\n\n---\n> 💡 原始想法：${draft.idea}\n> 由想法管线网页端创建`;
          const issue = await createIssue(env.GITHUB_TOKEN, repo, draft.issue_title, ibody);
          await env.IDEA_KV.delete('draft_' + id);
          await env.IDEA_KV.put('undo_' + id, JSON.stringify({
            repo, issue_number: issue.number, issue_url: issue.html_url, ts: Date.now(),
          }), { expirationTtl: 6 * 3600 });
          return json({ issueUrl: issue.html_url, undoId: id, repo });
        } catch (e) { return json({ error: '建 issue 失败：' + e.message + '（' + repo + '）' }); }
      }
      return json({ error: '未知动作' }, 400);
    }

    /* 飞书事件入口 */
    if (url.pathname === '/feishu/event' && req.method === 'POST') {
      const raw = await req.text();
      let payload = raw;
      /* 加密事件：先验签再解密 */
      if (env.FEISHU_ENCRYPT_KEY) {
        const okSig = await verifySignature(req, raw, env.FEISHU_ENCRYPT_KEY);
        if (!okSig) return json({ error: 'bad signature' }, 401);
        try {
          const wrap = JSON.parse(raw);
          if (wrap.encrypt) payload = await decryptEvent(env.FEISHU_ENCRYPT_KEY, wrap.encrypt);
        } catch (e) { return json({ error: 'decrypt failed' }, 400); }
      }
      let ev;
      try { ev = JSON.parse(payload); } catch { return json({ error: 'bad json' }, 400); }

      /* URL 验证握手 */
      if (ev.type === 'url_verification') return json({ challenge: ev.challenge });

      /* Verification Token 校验（未配加密时兜底） */
      if (!env.FEISHU_ENCRYPT_KEY && env.FEISHU_VERIFICATION_TOKEN) {
        const tk = ev.token || (ev.header && ev.header.token);
        if (tk !== env.FEISHU_VERIFICATION_TOKEN) return json({ error: 'bad token' }, 401);
      }

      /* 事件去重 */
      const evId = (ev.header && ev.header.event_id) || ev.uuid || '';
      if (evId) {
        if (await env.IDEA_KV.get('ev_' + evId)) return json({ ok: true, dedupe: true });
        await env.IDEA_KV.put('ev_' + evId, '1', { expirationTtl: 86400 });
      }

      const evType = (ev.header && ev.header.event_type) || ev.type || '';

      /* 消息事件：@机器人的文本 */
      if (evType === 'im.message.receive_v1') {
        const msg = ev.event && ev.event.message;
        if (!msg || msg.message_type !== 'text') return json({ ok: true, skip: 'not text' });
        let text = '';
        try { text = JSON.parse(msg.content).text || ''; } catch { return json({ ok: true, skip: 'bad content' }); }
        text = text.replace(/@_user_\d+/g, '').trim();
        if (!text) {
          ctx.waitUntil((async () => {
            try {
              const tk = await tenantToken(env, env.IDEA_KV);
              await replyText(tk, msg.message_id, '在群里 @我 直接说想法就行，比如：「给 pain-radar 加个竞品截图对比功能」。我会判断归哪个项目管，起草好 issue 给你确认。');
            } catch {}
          })());
          return json({ ok: true });
        }
        const messageId = msg.message_id;
        ctx.waitUntil((async () => {
          const tk = await tenantToken(env, env.IDEA_KV);
          await processIdea(env, text, async (kind, payload) => {
            if (kind === 'card') await replyCard(tk, messageId, payload);
            else await replyText(tk, messageId, payload);
          });
        })());
        return json({ ok: true });
      }

      /* 卡片按钮回调 */
      if (evType === 'card.action.trigger' || ev.action) {
        const action = ev.event ? (ev.event.action || {}) : (ev.action || {});
        const operatorName = ev.event && ev.event.operator ? (ev.event.operator.name || '') : '';
        const ret = await handleCardAction(env, action, operatorName);
        /* 改派需要后台重跑 */
        if (ret.toast && ret.toast.reclassify) {
          const rc = ret.toast.reclassify;
          const messageId = ev.event && ev.event.context ? ev.event.context.message_id : '';
          delete ret.toast.reclassify;
          if (messageId) {
            ctx.waitUntil((async () => {
              try {
                const tk = await tenantToken(env, env.IDEA_KV);
                await reclassifyAndUpdate(env, rc.id, rc.repo, tk, messageId);
              } catch {}
            })());
          }
        }
        return json(ret);
      }

      return json({ ok: true, skip: evType || 'unknown' });
    }

    return json({ error: 'not found' }, 404);
  },
};
