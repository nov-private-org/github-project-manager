/* ===== 联网取证层：零配置（Bing 搜索 + 直连抓页）为评审卡收集竞品定价/规模证据 =====
   纪律：任何单点失败静默降级，绝不阻断评审主流程；全部并行+错峰，总耗时封顶 */
import { execFile } from 'node:child_process';

const UA = 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Safari/537.36';

function curl(url, timeoutMs) {
  return new Promise(resolve => {
    let child;
    try {
      child = execFile('curl', ['-sL', '-A', UA, '--max-time', String(Math.ceil(timeoutMs / 1000)), url],
        { timeout: timeoutMs + 4000, maxBuffer: 2 * 1024 * 1024 },
        (err, stdout) => resolve(err ? null : (stdout || null)));
      child.on('error', () => resolve(null));
    } catch { resolve(null); }
  });
}

/* HTML → 纯文本（去 script/style/标签，折叠空白） */
export function stripHtml(s) {
  if (!s) return '';
  let t = String(s)
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]+>/g, ' ');
  t = t.replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&nbsp;/g, ' ');
  return t.replace(/\s+/g, ' ').trim();
}

/* Bing 搜索：返回 [{title, snippet, url}]，失败返回 [] */
export async function bingSearch(query, { n = 5, timeoutMs = 20000 } = {}) {
  const html = await curl('https://www.bing.com/search?q=' + encodeURIComponent(query) + '&mkt=zh-CN', timeoutMs);
  if (!html) return [];
  const items = html.match(/<li class="b_algo"[\s\S]*?<\/li>/g) || [];
  const clean = x => stripHtml(x).slice(0, 300);
  const out = [];
  for (const it of items.slice(0, n)) {
    const h2 = it.match(/<h2>([\s\S]*?)<\/h2>/);
    const href = it.match(/<h2><a[^>]*href="([^"]+)"/);
    const cap = it.match(/<p[^>]*>([\s\S]*?)<\/p>/);
    out.push({
      title: clean(h2 ? h2[1] : ''),
      url: href ? href[1] : '',
      snippet: clean(cap ? cap[1] : ''),
    });
  }
  return out.filter(r => r.title);
}

/* 直连抓页 → 截断纯文本。只抓 http(s) 直链，跳过 bing 跳转壳 */
export async function fetchPageText(url, { timeoutMs = 15000, maxChars = 1400 } = {}) {
  if (!/^https?:\/\//.test(url) || url.includes('bing.com/')) return null;
  const html = await curl(url, timeoutMs);
  if (!html || html.length < 400) return null;
  const text = stripHtml(html);
  return text.length > 200 ? text.slice(0, maxChars) : null;
}

const sleep = ms => new Promise(r => setTimeout(r, ms));

/* 为一组竞品并行取证：
   每家 = 1 次 Bing 定价搜索（摘要）+ 直连抓首个直链结果（正文）
   外加 1 次赛道级搜索（ roundup 文章常能发现模型不知道的竞品） */
export async function gatherEvidence(scan, opts = {}) {
  const names = ((scan && scan.competitors) || []).slice(0, 4);
  const category = (scan && scan.category) || '';
  if (!names.length && !category) return { evidence: '', hits: [] };
  const jobs = [];

  names.forEach((name, i) => {
    jobs.push((async () => {
      await sleep(i * 350); /* 错峰，防 Bing 风控 */
      const results = await bingSearch(`${name} 定价 价格 订阅 收费`, opts);
      if (!results.length) return null;
      const snippetText = results.slice(0, 4).map(r => `- ${r.title}：${r.snippet}`).join('\n');
      let pageText = null;
      const direct = results.find(r => r.url && /^https?:\/\//.test(r.url) && !r.url.includes('bing.com'));
      if (direct) pageText = await fetchPageText(direct.url);
      return `### ${name}\n搜索摘要：\n${snippetText}${pageText ? `\n抓取页面（${direct.url}）：\n${pageText}` : ''}`;
    })());
  });

  if (category) {
    jobs.push((async () => {
      await sleep(names.length * 350);
      const results = await bingSearch(`${category} 竞品 对比 哪个好 推荐`, { n: 4 });
      if (!results.length) return null;
      return `### 赛道全景（${category}）\n` + results.map(r => `- ${r.title}：${r.snippet}`).join('\n');
    })());
  }

  const parts = (await Promise.all(jobs)).filter(Boolean);
  if (!parts.length) return { evidence: '', hits: [] };
  return { evidence: parts.join('\n\n'), hits: names };
}
