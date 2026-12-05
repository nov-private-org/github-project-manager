/* 本地实测：真实 GLM key + 真实 GitHub 仓库索引，验证想法分类质量 */
import { classifyIdea, explicitMention } from './pipeline.js';
import { fetchRepoIndex } from './github.js';
import fs from 'fs';

const models = JSON.parse(fs.readFileSync(process.env.HOME + '/.repo-board/models.json', 'utf8'));
const zhipu = models.providers.find(p => p.name === '魔搭');
const auth = JSON.parse(fs.readFileSync(process.env.HOME + '/.repo-board/auth.json', 'utf8'));

async function llmCall(messages) {
  const chain = ['Qwen/Qwen3.5-27B'];
  let lastErr = '';
  for (const model of chain) {
    try {
      const res = await fetch(zhipu.baseUrl + '/chat/completions', {
        method: 'POST',
        signal: AbortSignal.timeout(60000),
        headers: { Authorization: 'Bearer ' + zhipu.apiKey, 'Content-Type': 'application/json' },
        body: JSON.stringify({ model, messages, temperature: 0.3 }),
      });
      const d = await res.json();
      if (d.choices) {
        if (model !== chain[0]) console.log('    （主模型限流，降级到', model + '）');
        return d.choices[0].message.content;
      }
      lastErr = model + ': ' + (d.error ? d.error.message : '?');
    } catch (e) { lastErr = model + ': ' + e.message; }
  }
  throw new Error('全链路失败: ' + lastErr);
}

const cases = [
  '期货里面不是有个天才叫做傅海棠么，可以蒸馏他的思维做一个投资判断模块，他极其反对技术分析，对数字和分时k线的敏感度高于其他人',
  '给 pain-radar 加个竞品截图对比功能，能并排看几个竞品的页面',
  '做一个可以扫描本地磁盘找大文件然后清理的工具',
  '用 pure-sport 想想：能不能加一个月度训练量趋势图',
];

const repos = await fetchRepoIndex(auth.access_token);
console.log('仓库索引:', repos.length, '个\n');

for (const idea of cases) {
  const hit = explicitMention(idea, repos);
  console.log('━━━ 想法:', idea.slice(0, 40) + '…');
  console.log('    显式识别:', hit ? hit.repo + '（' + hit.how + '）' : '无');
  const r = await classifyIdea(idea, repos, llmCall);
  if (!r.ok) { console.log('    ✗ 失败:', r.error, '| raw:', (r.raw||'').slice(0,150)); continue; }
  console.log('    归类:', r.target, '| 置信度:', r.confidence, '|', r.reason);
  console.log('    候选:', (r.alternatives || []).join(', ') || '无');
  console.log('    issue标题:', r.issue_title);
  const secs = (r.issue_body.match(/^## /gm) || []).join(' ');
  console.log('    body小节:', secs || '(无小节!)', '| 长度:', r.issue_body.length);
  console.log('');
}
