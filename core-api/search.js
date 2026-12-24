'use strict';
const classify = require('./classify');

/* 全局搜索：关键词 + AI 意图识别，统一覆盖灵感模块、飞书灵感箱、视频归档、GitHub 仓库 */
function createSearch({ pool, listRepos, videoIndex, chatWithFallback, parseJsonLoose }) {
  const cache = new Map();

  async function collect() {
    const [mods, insps, repos] = await Promise.all([
      pool.query(`SELECT id, title, summary, direction, category, status, keywords
                  FROM idea_modules WHERE status <> 'dismissed' ORDER BY updated_at DESC LIMIT 500`),
      pool.query(`SELECT id, title, summary, kind, module_id, source_created_at, triage_status
                  FROM inspirations ORDER BY source_created_at DESC LIMIT 500`),
      Promise.resolve().then(() => listRepos(false)).catch(() => []),
    ]);
    const videos = [...videoIndex().values()].slice(0, 500).map(v => ({
      id: v.item?.id || '', title: v.item?.title || '', preview: v.preview || '', day: v.day || '', url: v.item?.url || '',
    })).filter(v => v.id);
    return {
      modules: mods.rows,
      inspirations: insps.rows,
      videos,
      repos: (Array.isArray(repos) ? repos : []).map(r => ({
        id: r.full_name, title: r.full_name, full_name: r.full_name, name: r.name,
        description: r.description || '', topics: r.topics || [], html_url: `https://github.com/${r.full_name}`,
      })),
    };
  }

  function rank(tokens, categories, sources) {
    const cats = new Set(categories || []);
    const score = (text, cat) => classify.score(text, tokens) + (cat && cats.has(cat) ? 12 : 0);
    const clean = ({ _s, ...rest }) => ({ ...rest, score: _s });
    const cut = (arr, n) => arr.map(x => ({ ...x, _s: score(
      [x.title, x.summary, x.preview, x.description, x.direction, x.category, (x.topics || []).join(' '), (x.keywords || []).join(' ')].join(' '),
      x.direction && x.category ? `${x.direction} / ${x.category}` : ''
    ) }))
      .filter(x => x._s > 0).sort((a, b) => b._s - a._s).slice(0, n).map(clean);
    return {
      modules: cut(sources.modules, 8),
      inspirations: cut(sources.inspirations, 8),
      videos: cut(sources.videos, 6),
      repos: cut(sources.repos, 6),
    };
  }

  const taxonomyText = classify.DIRECTIONS.map(d => `${d}：${classify.CATEGORIES[d].join('、')}`).join('\n');

  async function recognize(q, sources) {
    const dist = new Map();
    for (const m of sources.modules) {
      const key = `${m.direction} / ${m.category}`;
      dist.set(key, (dist.get(key) || 0) + 1);
    }
    const distText = [...dist.entries()].sort((a, b) => b[1] - a[1]).slice(0, 24)
      .map(([k, n]) => `${k}(${n})`).join('；');
    const prompt = [
      '你是 GPM 灵感分类助手。用户会用自然语言描述一个想法或想找的东西。',
      '请根据意图识别，从下面的分类体系里挑出最贴切的方向与细分分类，并给出用于检索的关键词。',
      '分类体系：', taxonomyText,
      '当前已有模块分类分布：' + (distText || '暂无'),
      '只输出纯 JSON，不要 Markdown 或解释，格式：',
      '{"direction":"做产品|做自媒体|了解世界|待定","category":"二级分类","categories":["方向 / 二级"],"keywords":["关键词"],"note":"一句话说明"}',
      `用户想法：${q}`,
    ].join('\n');
    const out = await chatWithFallback([{ role: 'user', content: prompt }], { maxTokens: 600, temperature: 0.1 });
    const d = parseJsonLoose(out.text);
    if (!d || typeof d !== 'object') throw new Error('模型未返回有效 JSON');
    const direction = classify.DIRECTIONS.includes(d.direction) ? d.direction : '待定';
    const category = classify.CATEGORIES[direction]?.includes(d.category) ? d.category : classify.CATEGORIES[direction][0];
    const categories = [...new Set((Array.isArray(d.categories) ? d.categories : [])
      .map(s => String(s || '').trim()).filter(s => classify.ALL_CATEGORIES.includes(s)))].slice(0, 6);
    if (!categories.length && category !== '未分类') categories.push(`${direction} / ${category}`);
    const keywords = [...new Set((Array.isArray(d.keywords) ? d.keywords : [])
      .map(s => String(s || '').trim().slice(0, 40)).filter(Boolean))].slice(0, 12);
    return {
      direction, category, categories, keywords,
      note: String(d.note || '').slice(0, 200),
      provider: out.provider, model: out.model,
    };
  }

  async function search(body = {}) {
    const q = String(body.q || '').trim().slice(0, 500);
    if (!q) { const e = new Error('请输入要搜索的内容'); e.status = 400; throw e; }
    const mode = body.mode === 'keyword' ? 'keyword' : 'ai';
    const hit = cache.get(q + '|' + mode);
    if (hit && Date.now() - hit.at < 5 * 60 * 1000) return hit.data;

    const sources = await collect();
    let intent = null, aiError = '';
    let categories = [];
    let tokens = classify.tokens(q);
    if (mode === 'ai') {
      try {
        intent = await recognize(q, sources);
        categories = intent.categories;
        const extra = intent.keywords.flatMap(k => classify.tokens(k));
        tokens = [...new Set([...tokens, ...extra])];
      } catch (e) {
        aiError = e.message || 'AI 识别失败，已改用关键词检索';
      }
    }
    const results = rank(tokens, categories, sources);
    const countByCat = new Map();
    for (const m of sources.modules) {
      const key = `${m.direction} / ${m.category}`;
      countByCat.set(key, (countByCat.get(key) || 0) + 1);
    }
    const suggested = (categories.length ? categories : [...new Set(results.modules.slice(0, 6).map(m => `${m.direction} / ${m.category}`))])
      .filter(c => classify.ALL_CATEGORIES.includes(c))
      .map(c => ({ label: c, count: countByCat.get(c) || 0 }));
    const data = { q, mode, intent, categories: suggested, results, aiError };
    cache.set(q + '|' + mode, { at: Date.now(), data });
    if (cache.size > 100) for (const [k, v] of cache) if (Date.now() - v.at > 5 * 60 * 1000) cache.delete(k);
    return data;
  }

  return { search, collect, taxonomy: { directions: classify.DIRECTIONS, categories: classify.CATEGORIES } };
}

module.exports = { createSearch };
