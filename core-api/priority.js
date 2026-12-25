'use strict';
/* 任务优先级调研：收入天花板 × 做起来耗时 × 当前平台竞争适合度
   成熟框架映射（RICE/ICE 的精简版，适配一人公司）：
   - Reach/Impact → 月收入天花板（对数分档：¥500/5k/5w/50w/500w → 1..5，权重 50）
   - Effort      → 做起来耗时（≤1天/≤3天/≤1周/≤1月/更久 → 5..1，权重 30）
   - Confidence  → 当前适不适合做（平台搜索竞争密度，蓝海5/中等3/红海1，权重 20）
   无证据一律标 0 = 待调研，绝不编造收入或竞品数量。 */

const { execFile } = require('node:child_process');

const UA = 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Safari/537.36';

function stripHtml(s) {
  return String(s || '')
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&nbsp;/g, ' ')
    .replace(/\s+/g, ' ').trim();
}

function curl(url, timeoutMs = 12000) {
  return new Promise(resolve => {
    try {
      const child = execFile('curl', ['-sL', '-A', UA, '--max-time', String(Math.ceil(timeoutMs / 1000)), url],
        { timeout: timeoutMs + 3000, maxBuffer: 1024 * 1024 },
        (err, stdout) => resolve(err ? null : stdout || null));
      child.on('error', () => resolve(null));
    } catch { resolve(null); }
  });
}

/* 平台搜索：App Store 官方 iTunes Search API（真实供给数/定价/评分）+ 已知平台域名的 Bing 索引。
   过滤无关聚合站，避免泛搜出企查查/邮编之类垃圾结果。 */
async function platformSearch(keyword, { n = 8 } = {}) {
  const kw = String(keyword || '').trim().slice(0, 40);
  if (!kw) return [];
  const out = [];
  try {
    const url = 'https://itunes.apple.com/search?term=' + encodeURIComponent(kw) + '&country=cn&entity=software&limit=10';
    const raw = await curl(url, 10000);
    if (raw) {
      const data = JSON.parse(raw);
      const apps = Array.isArray(data.results) ? data.results : [];
      out.push({
        title: `App Store 搜索「${kw}」供给数 ${Number(data.resultCount) || 0}`,
        snippet: apps.slice(0, 6).map(a => `${a.trackName}（${a.sellerName || '独立开发者'}，${a.formattedPrice || '免费'}，评分 ${a.averageUserRating ? a.averageUserRating.toFixed(1) : '无'}）`).join('；'),
        url: 'https://apps.apple.com/cn/search?term=' + encodeURIComponent(kw),
      });
      for (const a of apps.slice(0, 4)) {
        if (a.trackViewUrl) out.push({ title: `App Store：${a.trackName}`, snippet: `开发者：${a.sellerName || ''}｜价格：${a.formattedPrice || ''}｜评分：${a.averageUserRating || '无'}｜${String(a.description || '').replace(/\s+/g, ' ').slice(0, 140)}`, url: a.trackViewUrl });
      }
    }
  } catch { /* iTunes 不可用时静默降级 */ }

  const GOOD = /apps\.apple\.com|xiaohongshu\.com|zhihu\.com|v2ex\.com|douyin\.com|bilibili\.com|taobao\.com|jd\.com/i;
  const queries = [
    `site:xiaohongshu.com "${kw}" 价格 OR 测评 OR 推荐`,
    `site:zhihu.com OR site:v2ex.com "${kw}" 竞品 OR 定价 OR 变现`,
  ];
  const results = await Promise.all(queries.map(async q => {
    const html = await curl('https://www.bing.com/search?q=' + encodeURIComponent(q) + '&mkt=zh-CN', 9000);
    if (!html) return [];
    return (html.match(/<li class="b_algo"[\s\S]*?<\/li>/g) || []).slice(0, 3).map(it => {
      const h2 = it.match(/<h2>([\s\S]*?)<\/h2>/);
      const href = it.match(/<h2><a[^>]*href="([^"]+)"/);
      const p = it.match(/<p[^>]*>([\s\S]*?)<\/p>/);
      return { title: stripHtml(h2 ? h2[1] : ''), snippet: stripHtml(p ? p[1] : '').slice(0, 240), url: href ? href[1] : '' };
    }).filter(x => (x.title || x.snippet) && GOOD.test(x.url) && kw.split(/\s+/).some(w => w.length >= 2 && (x.title + x.snippet).toLowerCase().includes(w.toLowerCase())));
  }));
  const seen = new Set(), merged = [];
  for (const x of [...out, ...results.flat()]) {
    const key = x.url || x.title;
    if (seen.has(key)) continue;
    seen.add(key); merged.push(x);
  }
  return merged.slice(0, n);
}

function scoreOf(e) {
  const ceiling = Number(e && e.ceiling_monthly) || 0;
  const effort = Number(e && e.effort_days) || 0;
  const suit = Number(e && e.suitability) || 0;
  if (!ceiling || !effort || !suit) return 0; // 0 = 待调研
  const c = Math.max(1, Math.min(5, Math.log10(Math.max(50, ceiling) / 50)));
  const t = effort <= 1 ? 5 : effort <= 3 ? 4 : effort <= 7 ? 3 : effort <= 30 ? 2 : 1;
  const s = Math.max(1, Math.min(5, suit));
  return Math.round(c / 5 * 50 + t / 5 * 30 + s / 5 * 20);
}

function buildPrompt(quest, evidence) {
  const ev = evidence.length
    ? evidence.map((x, i) => `[${i}] ${x.title} | ${x.snippet} | ${x.url}`).join('\n')
    : '（本次平台搜索无可用结果，必须诚实标待验证，禁止编造）';
  return `你是独立开发者的立项评估员。按三个条件给下面这条任务打优先级分，不编造任何数字：

1. 收入天花板 ceiling_monthly：如果真做起来，一个月大概能拿多少（人民币数字，保守估；无成交/定价证据填 0 并写待验证）。
2. 做起来耗时 effort_days：从今天到能拿去验证/上架大概要几天（数字，1~180）。
3. 当前适不适合做 suitability：依据下方平台搜索结果判断做的人多不多——1=红海大厂/大量同质供给，3=中等有差异化空间，5=少人做/明显供给空缺；搜索无结果填 0 并写待验证。

任务：${quest.title}
项目：${quest.project}
执行指令：${String(quest.instruction || '').slice(0, 500)}
验收标准：${String(quest.acceptance || '').slice(0, 300)}

平台搜索证据：
${ev}

只输出纯 JSON：
{"ceiling_monthly":0,"effort_days":0,"suitability":0,"rationale":"一句话说明三档依据与最大不确定性","competition":"蓝海|中等|红海|待验证","evidence":["https://..."]}`;
}

async function evaluate({ pool, quest, chatWithFallback, parseJsonLoose, logger = console }) {
  const keyword = String(quest.title || '').replace(/^(验证|整理|拆解)/, '').replace(/[「」：:?？].*$/, '').trim().slice(0, 40) || quest.title;
  const evidence = await platformSearch(keyword);
  let out = {};
  let aiError = '';
  if (typeof chatWithFallback === 'function') {
    const prompt = buildPrompt(quest, evidence);
    let res = null;
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        res = await chatWithFallback([{ role: 'user', content: prompt }], {
          maxTokens: 900, temperature: 0, timeout: 90000, noThinking: true,
          providerId: 'modelscope', model: process.env.GPM_GROUP_MODEL || 'deepseek-ai/DeepSeek-V4.1-Flash-1017',
          strictProvider: true,
        });
        break;
      } catch (e) {
        // 服务刚启动时 dbstore 云端配置缓存可能短暂未就绪，退避重试一次
        if (attempt === 0 && /指定的供应商不可调用|没有可调用的模型/.test(String(e.message || e))) {
          await new Promise(r => setTimeout(r, 2000));
          continue;
        }
        aiError = String(e.message || e).slice(0, 160);
        break;
      }
    }
    const json = res && parseJsonLoose ? parseJsonLoose(res.text) : null;
    if (json && typeof json === 'object') out = json;
  }
  // 模型不可用时仍保留平台证据，按 App Store 供给数给一个保守竞争档位，不编造收入/耗时
  if (!out.suitability && evidence.length) {
    const countMatch = String(evidence[0].title || '').match(/供给数\s*(\d+)/);
    const count = countMatch ? Number(countMatch[1]) : 0;
    out.suitability = count >= 20 ? 1 : count >= 8 ? 3 : count > 0 ? 5 : 0;
    out.competition = count >= 20 ? '红海' : count >= 8 ? '中等' : count > 0 ? '蓝海' : '待验证';
    out.rationale = `模型暂不可用（${aiError || '未配置'}）：仅据 App Store 供给数 ${count} 判断竞争密度，收入天花板与耗时待验证。`;
  }
  const evalData = {
    ceiling_monthly: Math.max(0, Math.min(100000000, Number(out.ceiling_monthly) || 0)),
    effort_days: Math.max(0, Math.min(365, Number(out.effort_days) || 0)),
    suitability: Math.max(0, Math.min(5, Number(out.suitability) || 0)),
    competition: ['蓝海', '中等', '红海', '待验证'].includes(out.competition) ? out.competition : '待验证',
    rationale: String(out.rationale || '').slice(0, 300),
    evidence: (Array.isArray(out.evidence) ? out.evidence : evidence.map(x => x.url).filter(Boolean)).slice(0, 5),
    keyword,
    evaluated_at: new Date().toISOString(),
  };
  evalData.score = scoreOf(evalData);
  await pool.query(`UPDATE quests SET priority_eval=$2 WHERE id=$1`, [quest.id, JSON.stringify(evalData)]);
  logger?.log?.('[priority] 评估完成:', quest.id, evalData.score, JSON.stringify(evalData).slice(0, 160));
  return evalData;
}

module.exports = { scoreOf, platformSearch, buildPrompt, evaluate, stripHtml };
