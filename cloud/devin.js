/* ===== Devin：高推理 agent 派发，issue 规格作为执行依据产出 PR ===== */

export function devinConfigured(env) {
  return !!(env.DEVIN_API_KEY && env.DEVIN_ORG_ID);
}

export async function dispatchPr(env, repo, issue, ideaText) {
  const prompt = `仓库：${repo}

请根据下面这份 issue 规格，在这个仓库里完成实现并提交 Pull Request。

## 原始想法
${ideaText}

## Issue 规格
${issue.body}

要求：
- 严格按「验收标准」逐条实现，「约束与非目标」里禁止的事情不要做
- issue 里标注「（待确认）」的点，选最简单合理的默认值推进，并在 PR 描述里列出你做了什么选择
- PR 描述里引用这份 issue 的要点；完成后不要自己合并`;
  const res = await fetch(`https://api.devin.ai/v3/organizations/${env.DEVIN_ORG_ID}/sessions`, {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + env.DEVIN_API_KEY, 'Content-Type': 'application/json' },
    body: JSON.stringify({ prompt, title: `[想法] ${issue.title}`.slice(0, 120) }),
  });
  const d = await res.json().catch(() => null);
  if (!res.ok) throw new Error('Devin 派发失败：' + JSON.stringify(d).slice(0, 300));
  return d;
}
