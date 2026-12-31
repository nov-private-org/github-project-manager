'use strict';
const classify = require('./classify');
/* 灵感模块自动聚类：纯函数特征/相似度/贪心聚类 + Postgres 持久化（增量 & 强制重聚类）。
   轻量零外部依赖，中文用 2-gram、英文/数字 token、URL 域名/路径 token，适配 512M/1.5C 限制。 */
const { randomUUID } = require('node:crypto');

const PRIMARY_WINDOW_HOURS = 72;        // 72 小时内高优先合并
const HARD_WINDOW_HOURS = 336;          // 跨天最多回看 14 天，且需关键词高度重合/同 URL
const IMAGE_ADJACENT_MINUTES = 15;      // 图片消息与相邻文本优先归入同模块
const MIN_SHARED_KEYWORDS = 2;          // 共享有效关键词阈值
const JACCARD_THRESHOLD = 0.34;         // 关键词 Jaccard 阈值
const CROSS_WINDOW_MIN_SHARED = 3;      // 跨 72h 需至少 3 个共享关键词
const CROSS_WINDOW_JACCARD = 0.5;       // 跨 72h Jaccard 阈值
const MAX_MODULE_KEYWORDS = 8;
const MAX_CLUSTER_SIZE = 24;      // 单模块成员上限，防止长对话链式合并吞掉整个收件箱

const STOP_WORDS = new Set([
  'the', 'and', 'for', 'that', 'this', 'with', 'you', 'are', 'not', 'but', 'have', 'from', 'they', 'will', 'can', 'was', 'were', 'has', 'had', 'its', 'our', 'your', 'their', 'about', 'into', 'than', 'then', 'them', 'there', 'here', 'what', 'when', 'where', 'which', 'who', 'why', 'how', 'all', 'any', 'one', 'two', 'more', 'most', 'some', 'such', 'only', 'also', 'just', 'like', 'get', 'got', 'make', 'made', 'use', 'used', 'using', 'http', 'https', 'www', 'com', 'cn', 'html', 'htm', 'php', 'index', 'video', 'watch', 'status', 'post', 'true', 'false', 'null', 'undefined',
]);
const STOP_BIGRAMS = new Set([
  '这个', '那个', '就是', '我们', '他们', '你们', '一个', '什么', '可以', '因为', '所以', '但是', '然后', '如果', '没有', '自己', '觉得', '其实', '或者', '还是', '不是', '这种', '那种', '怎么', '可能', '已经', '现在', '时候', '东西', '事情', '一样', '知道', '一下', '一些', '这里', '那里', '这些', '那些', '只是', '比较', '非常', '真的', '而且', '不过', '虽然', '以及', '关于', '对于', '通过', '进行', '需要', '应该', '能够', '很多', '太多', '大家', '每个', '所有', '还有', '比如', '例如', '的话', '来说', '起来', '出来', '下来', '上来', '过去', '以后', '之前', '之后', '开始', '最后', '第一', '第二', '一点', '有点', '感觉', '认为', '看到', '听到', '说实', '实说', '就是说', '也就是', '是因为', '所以说', '可是', '于是', '接着', '同时', '另外', '此外', '因此', '从而', '并且', '而是', '只有', '只要', '除非', '即使', '哪怕', '尽管', '无论', '不管', '假如', '要是', '万一', '一旦', '由于', '为了', '至于', '根据', '按照', '经过', '随着', '作为', '成为', '叫做', '所谓', '一般', '通常', '往往', '常常', '经常', '总是', '一直', '曾经', '刚刚', '马上', '立刻', '目前', '如今', '今天', '明天', '昨天', '今年', '去年', '明年', '地方', '时间', '问题', '情况', '方面', '方式', '方法', '部分', '内容', '人们', '别人', '她们', '它们', '这样', '都是', '为什么', '不知道', '我觉得', '可以', '图片', '消息', '文件',
]);

function toMs(value) {
  if (typeof value === 'number') return value < 1e11 ? value * 1000 : value;
  const n = Date.parse(value);
  return Number.isFinite(n) ? n : 0;
}

function normalizeUrl(raw) {
  try {
    const u = new URL(String(raw));
    if (!/^https?:$/.test(u.protocol)) return null;
    const host = u.hostname.toLowerCase().replace(/^www\./, '');
    let pathname = u.pathname.replace(/\/+$/, '');
    return `${host}${pathname}${u.search || ''}`;
  } catch { return null; }
}

function tokenizeText(text) {
  const out = new Set();
  const s = String(text || '').toLowerCase();
  if (!s) return out;
  for (const m of s.matchAll(/[a-z][a-z0-9_-]{1,}/g)) {
    const w = m[0];
    if (w.length >= 2 && w.length <= 40 && !STOP_WORDS.has(w)) out.add(w);
  }
  for (const run of s.match(/[\u4e00-\u9fff]+/g) || []) {
    for (let i = 0; i + 1 < run.length; i++) {
      const bg = run.slice(i, i + 2);
      if (!STOP_BIGRAMS.has(bg)) out.add(bg);
    }
  }
  return out;
}

function extractFeatures(item) {
  const text = [item.title, item.summary, item.detail].filter(Boolean).join('\n');
  const meaningfulText = text.replace(/\[(?:图片|文件|文字)消息\]/g, ' ').trim();
  const keywords = tokenizeText(meaningfulText);
  let rawUrls = item.urls;
  if (typeof rawUrls === 'string') { try { rawUrls = JSON.parse(rawUrls); } catch { rawUrls = []; } }
  if (!Array.isArray(rawUrls)) rawUrls = [];
  const urls = [...new Set(rawUrls.map(normalizeUrl).filter(Boolean))];
  const domains = new Set();
  const pathTokens = new Set();
  for (const u of urls) {
    const [host, ...rest] = u.split('/');
    domains.add(host);
    for (const seg of rest.join('/').split(/[^a-z0-9\u4e00-\u9fff]+/i)) {
      const t = seg.toLowerCase();
      if (t.length >= 2 && !STOP_WORDS.has(t)) pathTokens.add(t);
    }
  }
  let attachments = item.attachments;
  if (typeof attachments === 'string') { try { attachments = JSON.parse(attachments); } catch { attachments = []; } }
  if (!Array.isArray(attachments)) attachments = [];
  const kind = String(item.kind || 'text');
  const isImage = kind === 'image' || kind === 'file' || attachments.length > 0;
  return {
    id: item.id, at: toMs(item.source_created_at || item.at), kind, isImage,
    hasText: meaningfulText.length > 0, urls, urlSet: new Set(urls), domains, pathTokens, keywords,
    raw: item,
  };
}

function similarity(a, b) {
  const sharedKeywords = [];
  for (const k of a.keywords) if (b.keywords.has(k)) sharedKeywords.push(k);
  const union = a.keywords.size + b.keywords.size - sharedKeywords.length;
  const jaccard = union > 0 ? sharedKeywords.length / union : 0;
  const sharedUrls = a.urls.filter(u => b.urlSet.has(u));
  const sameDomains = [...a.domains].filter(d => b.domains.has(d));
  const sharedPath = [...a.pathTokens].filter(t => b.pathTokens.has(t));
  const hours = Math.abs(a.at - b.at) / 3600000;
  const imageAdjacent = ((a.isImage && b.hasText) || (b.isImage && a.hasText)) && hours <= IMAGE_ADJACENT_MINUTES / 60;
  let merge = false, reason = '';
  if (imageAdjacent) { merge = true; reason = 'image_adjacent'; }
  else if (sharedUrls.length > 0 && hours <= HARD_WINDOW_HOURS) { merge = true; reason = 'url_overlap'; }
  else if (hours <= PRIMARY_WINDOW_HOURS) {
    if (sharedKeywords.length >= MIN_SHARED_KEYWORDS) { merge = true; reason = 'keywords'; }
    else if (sharedKeywords.length >= 1 && jaccard >= JACCARD_THRESHOLD) { merge = true; reason = 'jaccard'; }
    else if (sameDomains.length > 0 && (sharedKeywords.length >= 1 || sharedPath.length >= 1)) { merge = true; reason = 'same_domain'; }
  } else if (hours <= HARD_WINDOW_HOURS) {
    if (sharedKeywords.length >= CROSS_WINDOW_MIN_SHARED || (sharedKeywords.length >= 1 && jaccard >= CROSS_WINDOW_JACCARD)) { merge = true; reason = 'cross_day_keywords'; }
    else if (sameDomains.length > 0 && sharedPath.length >= 1 && sharedKeywords.length >= 2) { merge = true; reason = 'cross_day_domain'; }
  }
  return {
    merge, reason, hours: Math.round(hours * 100) / 100, sharedKeywords, jaccard: Math.round(jaccard * 1000) / 1000,
    sharedUrls, sameDomains, sharedPath,
    score: sharedKeywords.length * 2 + sharedUrls.length * 8 + jaccard * 3 + (reason === 'image_adjacent' ? 1 : 0),
  };
}

function fmtTime(at) {
  const d = new Date(at || Date.now());
  const p = n => String(n).padStart(2, '0');
  return `${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
}

function makeModuleMeta(items, features) {
  const feats = features || items.map(extractFeatures);
  let title = '';
  // 取信息量最大的实质文本（跳过纯图片占位），取前 24 字
  let bestText = '';
  for (const f of feats) {
    if (!f.hasText) continue;
    const text = String(f.raw.detail || f.raw.summary || f.raw.title || '').replace(/\s+/g, ' ').trim();
    const cleaned = text.replace(/^\[(?:图片|文件|文字)消息\]\s*/, '');
    if (cleaned.length > bestText.length) bestText = cleaned;
  }
  if (bestText) title = bestText.slice(0, 24);
  else {
    const at = Math.min(...feats.map(f => f.at || Date.now()));
    const hasImg = feats.some(f => f.isImage);
    title = `${hasImg ? '图片素材' : '素材'} ${fmtTime(at)}`;
  }
  let textCount = 0, imageCount = 0, linkCount = 0;
  for (const f of feats) {
    if (f.hasText) textCount++;
    if (f.isImage) imageCount++;
    if (f.urls.length > 0) linkCount++;
  }
  const firstSummary = feats.map(f => String(f.raw.summary || f.raw.detail || f.raw.title || '').replace(/\s+/g, ' ').trim()).find(Boolean) || '';
  const prefix = `共 ${feats.length} 条素材（文本 ${textCount} / 图片 ${imageCount} / 链接 ${linkCount}）`;
  const summary = `${prefix}：${firstSummary}`.slice(0, 200);
  const freq = new Map();
  for (const f of feats) for (const k of f.keywords) freq.set(k, (freq.get(k) || 0) + 1);
  const keywords = [...freq.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, MAX_MODULE_KEYWORDS).map(([k]) => k);
  return { title, summary, keywords };
}

function mergeKeywords(...lists) {
  const seen = new Set();
  const out = [];
  for (const list of lists) for (const k of (Array.isArray(list) ? list : [])) {
    if (typeof k === 'string' && k && !seen.has(k)) { seen.add(k); out.push(k); }
    if (out.length >= MAX_MODULE_KEYWORDS * 2) return out.slice(0, MAX_MODULE_KEYWORDS * 2);
  }
  return out.slice(0, MAX_MODULE_KEYWORDS * 2);
}

/* 纯函数：把一批素材聚成若干组（每条素材只进一个组）。
   两阶段：先按关键词/URL/时间窗口聚类文本素材；再把纯图片/文件素材挂到 15 分钟内最近文本簇，
   避免图片作为桥把两个不相关话题链成一个巨型模块；单模块成员上限 MAX_CLUSTER_SIZE。 */
function clusterItems(items) {
  const sorted = [...items].sort((a, b) => {
    const ta = toMs(a.source_created_at || a.at), tb = toMs(b.source_created_at || b.at);
    return ta - tb || String(a.id).localeCompare(String(b.id));
  });
  const textClusters = [];
  const imageOnly = [];
  for (const item of sorted) {
    const f = extractFeatures(item);
    if (!f.hasText && f.isImage) { imageOnly.push(f); continue; }
    let best = null, bestScore = -1;
    for (const c of textClusters) {
      if (c.items.length >= MAX_CLUSTER_SIZE) continue;
      let top = null;
      for (const cf of c.features) {
        const sim = similarity(f, cf);
        if (sim.merge && (!top || sim.score > top.score)) top = sim;
      }
      if (top && top.score > bestScore) { best = c; bestScore = top.score; }
    }
    if (best) { best.items.push(item); best.features.push(f); }
    else textClusters.push({ items: [item], features: [f] });
  }
  const imageClusters = [];
  for (const f of imageOnly) {
    let best = null, bestDt = Infinity;
    for (const c of textClusters) {
      if (c.items.length >= MAX_CLUSTER_SIZE) continue;
      for (const cf of c.features) {
        if (!cf.hasText) continue;
        const dt = Math.abs(cf.at - f.at);
        if (dt <= IMAGE_ADJACENT_MINUTES * 60000 && dt < bestDt) { best = c; bestDt = dt; }
      }
    }
    if (best) { best.items.push(f.raw); best.features.push(f); continue; }
    let ic = null, icDt = Infinity;
    for (const c of imageClusters) {
      if (c.items.length >= MAX_CLUSTER_SIZE) continue;
      for (const cf of c.features) {
        const dt = Math.abs(cf.at - f.at);
        if (dt <= IMAGE_ADJACENT_MINUTES * 60000 && dt < icDt) { ic = c; icDt = dt; }
      }
    }
    if (ic) { ic.items.push(f.raw); ic.features.push(f); }
    else imageClusters.push({ items: [f.raw], features: [f] });
  }
  return [...textClusters, ...imageClusters].map(c => ({ items: c.items, features: c.features, ...makeModuleMeta(c.items, c.features) }));
}

async function withTx(pool, fn) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const out = await fn(client);
    await client.query('COMMIT');
    return out;
  } catch (e) {
    await client.query('ROLLBACK').catch(() => {});
    throw e;
  } finally { client.release(); }
}

const INSP_COLS = `id, title, summary, detail, urls, kind, attachments, source_created_at`;

/* 增量聚类：只处理未归模块且未分拣的素材；优先并入已有 auto 未处理模块，匹配不上才新建模块 */
async function persistIncremental(pool, { maxItems = 200 } = {}) {
  return withTx(pool, async client => {
    await client.query(`SELECT pg_advisory_xact_lock(hashtext('gpm_module_cluster'))`);
    const newRows = (await client.query(
      `SELECT ${INSP_COLS} FROM inspirations WHERE module_id IS NULL AND triage_status='unprocessed' AND kind NOT IN ('radar','technology') ORDER BY source_created_at ASC, id ASC LIMIT $1`,
      [Math.min(500, Math.max(1, Number(maxItems) || 200))]
    )).rows;
    if (!newRows.length) return { modules_created: 0, modules_reused: 0, items_assigned: 0, items_total: 0 };

    const existing = (await client.query(
      `SELECT id, title, summary, keywords FROM idea_modules WHERE status='unprocessed' AND clustered_by='auto' AND radar_case_id IS NULL ORDER BY created_at ASC LIMIT 1000`
    )).rows;
    const modMap = new Map();
    if (existing.length) {
      const memberRows = (await client.query(
        `SELECT ${INSP_COLS}, module_id FROM inspirations WHERE module_id = ANY($1) ORDER BY source_created_at ASC`,
        [existing.map(m => m.id)]
      )).rows;
      for (const m of existing) modMap.set(m.id, { module: m, items: [], features: [] });
      for (const row of memberRows) {
        const em = modMap.get(row.module_id);
        if (em) { em.items.push(row); em.features.push(extractFeatures(row)); }
      }
    }

    const groups = clusterItems(newRows);
    let modulesCreated = 0, modulesReused = 0;
    for (const group of groups) {
      let best = null, bestScore = -1;
      for (const em of modMap.values()) {
        if (!em.features.length || em.items.length >= MAX_CLUSTER_SIZE) continue;
        let score = -1;
        for (const gf of group.features) for (const ef of em.features) {
          const sim = similarity(gf, ef);
          if (sim.merge && sim.score > score) score = sim.score;
        }
        if (score > bestScore) { bestScore = score; best = em; }
      }
      if (best) {
        for (const it of group.items) {
          await client.query(`UPDATE inspirations SET module_id=$2, updated_at=now() WHERE id=$1`, [it.id, best.module.id]);
          best.items.push(it);
          best.features.push(extractFeatures(it));
        }
        const meta = makeModuleMeta(best.items, best.features);
        const keywords = mergeKeywords(best.module.keywords, meta.keywords);
        await client.query(`UPDATE idea_modules SET summary=$2, keywords=$3, updated_at=now() WHERE id=$1`, [best.module.id, meta.summary, keywords]);
        modulesReused++;
      } else {
        const id = randomUUID();
        const c = classify.autoClassify(group.title + ' ' + group.summary + ' ' + (group.keywords || []).join(' '));
        await client.query(
          `INSERT INTO idea_modules (id, title, summary, status, keywords, clustered_by, direction, category, created_at, updated_at)
           VALUES ($1,$2,$3,'unprocessed',$4,'auto',$5,$6,now(),now())`,
          [id, group.title, group.summary, group.keywords, c.direction, c.category]
        );
        for (const it of group.items) {
          await client.query(`UPDATE inspirations SET module_id=$2, updated_at=now() WHERE id=$1`, [it.id, id]);
        }
        modulesCreated++;
      }
    }
    return { modules_created: modulesCreated, modules_reused: modulesReused, items_assigned: newRows.length, items_total: newRows.length };
  });
}

/* 强制重聚类：默认只重组 auto 且未处理、无任务/无成员任务关联的模块与游离未处理素材 */
async function reclusterAll(pool, { includeProcessed = false, includeManual = false } = {}) {
  return withTx(pool, async client => {
    await client.query(`SELECT pg_advisory_xact_lock(hashtext('gpm_module_cluster'))`);
    const eligible = (await client.query(
      `SELECT m.id FROM idea_modules m
       WHERE (m.status='unprocessed' OR ($1 AND m.status='processed'))
         AND m.radar_case_id IS NULL AND m.clustered_by<>'technology' AND ($2 OR m.clustered_by='auto')
         AND NOT EXISTS (SELECT 1 FROM inspirations i WHERE i.module_id=m.id AND i.kind='technology')
         AND NOT EXISTS (SELECT 1 FROM quests q WHERE q.module_id=m.id)
         AND NOT EXISTS (SELECT 1 FROM quest_inspirations qi JOIN inspirations i ON i.id=qi.inspiration_id WHERE i.module_id=m.id)
         AND NOT EXISTS (SELECT 1 FROM inspirations i WHERE i.module_id=m.id AND i.triage_status <> 'unprocessed')`,
      [!!includeProcessed, !!includeManual]
    )).rows.map(r => r.id);
    if (eligible.length) {
      await client.query(`UPDATE inspirations SET module_id=NULL, updated_at=now() WHERE module_id = ANY($1)`, [eligible]);
      await client.query(`DELETE FROM idea_modules WHERE id = ANY($1)`, [eligible]);
    }
    const freeRows = (await client.query(
      `SELECT ${INSP_COLS} FROM inspirations WHERE module_id IS NULL AND triage_status='unprocessed' AND kind NOT IN ('radar','technology') ORDER BY source_created_at ASC, id ASC LIMIT 5000`
    )).rows;
    const groups = clusterItems(freeRows);
    for (const group of groups) {
      const id = randomUUID();
      const c = classify.autoClassify(group.title + ' ' + group.summary + ' ' + (group.keywords || []).join(' '));
      await client.query(
        `INSERT INTO idea_modules (id, title, summary, status, keywords, clustered_by, direction, category, created_at, updated_at)
         VALUES ($1,$2,$3,'unprocessed',$4,'auto',$5,$6,now(),now())`,
        [id, group.title, group.summary, group.keywords, c.direction, c.category]
      );
      const ids = group.items.map(i => i.id);
      await client.query(`UPDATE inspirations SET module_id=$2, updated_at=now() WHERE id = ANY($1)`, [ids, id]);
    }
    return {
      ok: true, modules_created: groups.length, modules_reused: 0,
      items_assigned: freeRows.length, items_total: freeRows.length, dissolved_modules: eligible.length,
    };
  });
}

module.exports = {
  PRIMARY_WINDOW_HOURS, HARD_WINDOW_HOURS, IMAGE_ADJACENT_MINUTES, MIN_SHARED_KEYWORDS, MAX_CLUSTER_SIZE,
  JACCARD_THRESHOLD, CROSS_WINDOW_MIN_SHARED, CROSS_WINDOW_JACCARD,
  extractFeatures, similarity, clusterItems, makeModuleMeta, mergeKeywords,
  persistIncremental, reclusterAll,
};
