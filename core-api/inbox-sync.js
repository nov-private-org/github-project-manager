'use strict';
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { randomUUID } = require('node:crypto');
const cluster = require('./cluster');

const DEFAULT_INBOX_DB = '/home/ubuntu/.local/share/competitor-flow/inbox/inbox.sqlite3';
const KIND_LABEL = { text: '文字', image: '图片', post: '富文本', file: '文件', video: '视频', video_followup: '视频链接', image_followup: '补充图片' };
const MAX_SYNC_ROWS = 2000; // 每次全量对账最近 2000 条（远大于当前 ~400 条），彻底避免游标窗口漏历史
const MIME = { '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png', '.webp': 'image/webp' };

function toMs(created) {
  const n = Number(created);
  if (!Number.isFinite(n) || n <= 0) return Date.now();
  return n < 1e11 ? Math.round(n * 1000) : Math.round(n);
}

function openReadOnlySqlite(dbPath) {
  const { DatabaseSync } = require('node:sqlite');
  const db = new DatabaseSync(dbPath, { readOnly: true });
  try {
    db.exec('PRAGMA busy_timeout=3000;');
  } catch (e) {
    db.close();
    throw e;
  }
  return db;
}

function listAttachmentIndex(inboxDir) {
  const map = new Map();
  let files = [];
  try { files = fs.readdirSync(inboxDir); } catch { return map; }
  for (const f of files) {
    if (/^[a-f0-9]{24}\.(jpg|jpeg|png|webp)$/i.test(f)) map.set(f.slice(0, 24).toLowerCase(), f);
  }
  return map;
}

function clipClean(s, n) {
  return String(s || '').replace(/\s+/g, ' ').trim().slice(0, n);
}

function extractEvidenceSection(markdown) {
  const s = String(markdown || '').trim();
  if (!s) return '';
  const i = s.indexOf('素材证据');
  if (i < 0) return clipClean(s, 600);
  const rest = s.slice(i + 4);
  const m = rest.match(/\n\s*(?:待验证问题|下一步|我的想法)/);
  return clipClean(m ? rest.slice(0, m.index) : rest, 700);
}

/* 从上游 sqlite 读取 GPM 原同步忽略的三类高价值上下文：
   1) media 表：已抓取的视频标题、字幕全文与 STAR 摘要；
   2) digests 表：上游 Worker 对截图逐张识别 + 观点蒸馏的结果；
   3) 回复关系 reply 与邻近短句上下文（解释“我都看腻了”这类短句在说什么）。 */
function buildEnrichIndex(db) {
  const digests = new Map();
  try {
    for (const r of db.prepare('SELECT id, title, lesson, markdown FROM digests').all()) digests.set(r.id, r);
  } catch { /* 无 digests 表（如云端纯采集库）时跳过 */ }

  const media = new Map();
  try {
    for (const r of db.prepare('SELECT url, detail FROM media').all()) {
      try { media.set(r.url, JSON.parse(r.detail || '{}')); } catch {}
    }
  } catch { /* 无 media 表 */ }

  const allQ = [];
  try {
    for (const r of db.prepare('SELECT id, created, payload, digest FROM queue ORDER BY created ASC, id ASC').all()) {
      let p = {}; try { p = JSON.parse(r.payload || '{}'); } catch {}
      const ms = Number(r.created) > 1e11 ? Number(r.created) : Number(r.created) * 1000;
      allQ.push({ id: String(r.id), created: ms, payload: p, digest: r.digest });
    }
  } catch {}
  const byId = new Map(allQ.map(x => [x.id, x]));
  const withText = allQ.filter(x => String(x.payload.text || '').trim().length >= 8 || x.digest);
  return { digests, media, byId, withText };
}

function buildItemContext(row, p, enrichIndex) {
  if (!enrichIndex) return {};
  const ctx = {};
  const text = clipClean(p.text, 1200);

  if (row.digest != null && enrichIndex.digests.has(Number(row.digest))) {
    const d = enrichIndex.digests.get(Number(row.digest));
    ctx.digest_id = Number(d.id);
    ctx.digest_title = clipClean(d.title, 160);
    ctx.digest_lesson = clipClean(d.lesson, 260);
    ctx.digest_evidence = extractEvidenceSection(d.markdown);
  }

  // 被回复/补充的原消息：短句与 video_followup 尤其依赖它判断意图
  const replyId = typeof p.reply === 'string' ? p.reply.trim() : '';
  if (replyId && enrichIndex.byId.has(replyId)) {
    const par = enrichIndex.byId.get(replyId);
    const parText = clipClean(par.payload.text, 240);
    const parTitle = par.digest && enrichIndex.digests.get(Number(par.digest))?.title || '';
    const hint = parText || (parTitle ? `所属讨论：${parTitle}` : '');
    if (hint) ctx.reply_text = hint;
  }

  // 极短感叹且无明确回复时，给紧邻上下文帮助模型消歧
  if (text.length > 0 && text.length < 30 && !ctx.reply_text && enrichIndex.withText.length) {
    const ms = Number(row.created) > 1e11 ? Number(row.created) : Number(row.created) * 1000;
    let best = null, bestDiff = 30 * 60 * 1000;
    for (const w of enrichIndex.withText) {
      if (w.id === String(row.id)) continue;
      const diff = Math.abs(w.created - ms);
      if (diff < bestDiff) { bestDiff = diff; best = w; }
    }
    if (best) {
      const bt = clipClean(best.payload.text, 120);
      const btTitle = best.digest && enrichIndex.digests.get(Number(best.digest))?.title || '';
      ctx.nearby_hint = clipClean(bt || (btTitle ? `主题：${btTitle}` : ''), 140);
    }
  }

  // 视频链接挂上已转写摘要（URL 精确匹配 media 表）
  if (Array.isArray(p.links) && p.links.length) {
    const vids = [];
    for (const u of p.links.slice(0, 20)) {
      const m = enrichIndex.media.get(u);
      if (m && (m.summary || m.text || m.title)) {
        // Capture observed upstream content receipts, not a title or URL.
        // Existing summary-only rows remain unverified until the original
        // transcript/body is actually available on a subsequent sync.
        const ready = require('./distill-ready');
        const sourceText=typeof m.text==='string'?m.text:'';
        const sourceSummary=typeof m.summary==='string'?m.summary:'';
        let readReceipt;
        if(m.method==='图文正文'&&ready.substantive(sourceText,16)&&ready.languageText(sourceText)!==ready.languageText(m.title)){
          readReceipt={kind:'source_body',sourceHash:ready.hash(sourceText),excerpt:clipClean(sourceText,1200)};
        }else if(m.method!=='未识别到语音'&&m.method!=='图文正文'&&ready.substantive(sourceText,16)&&ready.languageText(sourceText)!==ready.languageText(m.title)&&ready.substantive(sourceSummary,12)&&ready.languageText(sourceSummary)!==ready.languageText(m.title)&&ready.languageText(sourceText)!==ready.languageText(sourceSummary)){
          readReceipt={kind:'transcript_and_summary',sourceHash:ready.hash(sourceText),summaryHash:ready.hash(sourceSummary)};
        }
        vids.push({
          url: u,
          title: clipClean(m.title, 140),
          summary: clipClean(m.summary, 700),
          ...(!m.summary && m.text ? { transcript: clipClean(m.text, 700) } : {}),
          method: clipClean(m.method, 40),
          ...(readReceipt?{readReceipt}:{}),
        });
      }
    }
    if (vids.length) ctx.videos = vids;
  }

  return ctx;
}

function mapQueueRow(row, attIndex, inboxDir, enrichIndex = null) {
  let p = {};
  try { p = JSON.parse(row.payload || '{}'); } catch {}
  const text = typeof p.text === 'string' ? p.text.trim() : '';
  const links = Array.isArray(p.links) ? p.links.filter(u => typeof u === 'string' && u.startsWith('https://')).slice(0, 20) : [];
  const type = typeof p.type === 'string' && p.type ? p.type : 'text';
  const label = KIND_LABEL[type] || '文字';
  const resources = Array.isArray(p.resources) ? p.resources.filter(r => typeof r === 'string') : [];
  const attachments = [];
  for (const key of resources) {
    const prefix = crypto.createHash('sha256').update(key).digest('hex').slice(0, 24);
    if (attIndex.has(prefix)) attachments.push(attIndex.get(prefix));
  }
  const atMs = toMs(row.created);
  const context = buildItemContext(row, p, enrichIndex);
  const firstVid = Array.isArray(context.videos) ? context.videos[0] : null;
  const firstLine = text.split('\n').map(s => s.trim()).find(Boolean) || '';
  const fallbackTitle = firstVid?.title || (type === 'image' ? '[图片消息]' : type === 'file' ? '[文件消息]' : links[0] || `[${label}]`);
  const title = (firstLine || fallbackTitle).slice(0, 80);
  const vidSummary = firstVid ? `${firstVid.title || '视频'} · ${firstVid.summary || ''}` : '';
  const summary = (text || vidSummary || links.join(' ') || fallbackTitle).slice(0, 500);
  // Keep stored source text intact up to an explicit delivery cap. Never
  // mistake an older clipped row or an oversized source for complete text.
  const detail = text ? text.slice(0, 200000) : (vidSummary || links.join('\n')).slice(0, 30000);
  if(text.length>=30000)context.source_text={sha256:require('./distill-ready').hash(text),complete:text===detail};
  const tags = ['飞书收件', label];
  return {
    externalKey: String(row.id),
    title,
    summary,
    detail,
    urls: links,
    tags,
    kind: type,
    label,
    sourceCreatedMs: atMs,
    sourceCreatedAt: new Date(atMs).toISOString(),
    attachments: [...new Set(attachments)],
    context,
    stage: row.digest != null ? '已蒸馏' : '已记录',
    version: row.version || '',
    reply: typeof p.reply === 'string' ? p.reply : '',
    digestId: row.digest ?? null,
    inboxDir,
  };
}

function readRecentFromSqlite(inboxDb, limit = 60) {
  if (!fs.existsSync(inboxDb)) return null;
  const inboxDir = path.dirname(inboxDb);
  let db;
  try {
    db = openReadOnlySqlite(inboxDb);
    const rows = db.prepare('SELECT id, created, version, payload, digest FROM queue ORDER BY created DESC, id DESC LIMIT ?').all(Math.min(100, Math.max(1, limit)));
    const countRow = db.prepare('SELECT count(*) AS n, max(created) AS latest, sum(CASE WHEN digest IS NULL THEN 1 ELSE 0 END) AS pending FROM queue').get();
    const attIndex = listAttachmentIndex(inboxDir);
    const recent = rows.map(r => {
      const item = mapQueueRow(r, attIndex, inboxDir);
      return {
        id: item.externalKey,
        at: item.sourceCreatedMs,
        kind: item.label,
        stage: item.stage,
        active: false,
        text: item.detail.slice(0, 450),
        urls: item.urls,
        images: item.attachments.map(f => '/inbox-attachment/' + encodeURIComponent(f)),
        thumbs: [],
      };
    });
    return { recent, total: Number(countRow?.n || 0), pending: Number(countRow?.pending || 0), latestAt: countRow?.latest ? toMs(countRow.latest) : null };
  } finally {
    if (db) db.close();
  }
}

function mergeInboxStatus(baseStatus, inboxDb) {
  if (!inboxDb || !fs.existsSync(inboxDb)) return baseStatus;
  try {
    const snap = readRecentFromSqlite(inboxDb, 60);
    if (!snap) return baseStatus;
    const merged = new Map();
    // 先放 Mac 快照，再放云端原生条目：同一 created(ms) 视为同一来源消息，云端版本优先并带来图片代理链接
    for (const r of [...(Array.isArray(baseStatus.recent) ? baseStatus.recent : []), ...snap.recent]) {
      if (!r || !Number.isFinite(r.at)) continue;
      merged.set(String(r.at), r);
    }
    const recent = [...merged.values()].sort((a, b) => b.at - a.at).slice(0, 60);
    const pending = Number.isFinite(snap.pending) ? snap.pending : (baseStatus.pending || 0);
    return {
      ...baseStatus,
      recent,
      offline: false,
      peerOffline: !!baseStatus.offline,
      time: new Date().toISOString(),
      recorded: Math.max(Number(baseStatus.recorded || 0), snap.total),
      pending,
      cloudNative: { ok: true, total: snap.total, pending: snap.pending, latestAt: snap.latestAt, checkedAt: Date.now() },
    };
  } catch (e) {
    return { ...baseStatus, cloudNative: { ok: false, error: String(e.message || e).slice(0, 120) } };
  }
}

const canon = v => Array.isArray(v) ? '[' + v.map(canon).join(',') + ']'
  : v && typeof v === 'object' ? '{' + Object.keys(v).sort().map(k => JSON.stringify(k) + ':' + canon(v[k])).join(',') + '}'
  : JSON.stringify(v ?? null);
function unchanged(old, item, needsRetry) {
  if (!old) return false;
  const oldCtx = old.context && typeof old.context === 'object' ? old.context : {};
  // UPSERT 用 inspirations.context || EXCLUDED.context，结果就是 oldCtx 与 newCtx 的合并
  const mergedContext = { ...oldCtx, ...(item.context || {}) };
  return canon([old.title, old.summary, old.detail, old.urls, old.tags, old.kind, old.attachments, oldCtx, Boolean(old.needs_retry)])
    === canon([item.title, item.summary, item.detail, item.urls, item.tags, item.kind, item.attachments, mergedContext, needsRetry]);
}

function createInboxSync({ pool, inboxDbPath = process.env.GPM_INBOX_DB || DEFAULT_INBOX_DB }) {
  async function syncOnce({ limit = MAX_SYNC_ROWS } = {}) {
    // 下限 500：即使后台状态轮询只传 limit=60/200，也至少对账全量最近 500 条，防止老素材永远补不进来
    const batchLimit = Math.max(500, Math.min(MAX_SYNC_ROWS, Number(limit) || MAX_SYNC_ROWS));
    if (!fs.existsSync(inboxDbPath)) return { skipped: true, reason: 'inbox sqlite not found', synced: 0 };
    const cur = await pool.query(`SELECT last_created FROM inspiration_sync_state WHERE name='feishu_queue'`);
    const lastCreated = cur.rows[0] ? Number(cur.rows[0].last_created) : 0;
    const inboxDir = path.dirname(inboxDbPath);
    let rawRows, enrichIndex = null;
    const db = openReadOnlySqlite(inboxDbPath);
    try {
      // 全量对账最近 N 条并按 external_key 幂等 upsert：修掉旧游标只往后看导致历史/后处理行永久漏掉的问题
      rawRows = db.prepare('SELECT id, created, version, payload, digest, retry_at, attempts FROM queue ORDER BY created DESC, id DESC LIMIT ?').all(batchLimit).reverse();
      enrichIndex = buildEnrichIndex(db);
    } finally {
      db.close();
    }
    if (!rawRows.length) {
      let clustered = null;
      try { clustered = await cluster.persistIncremental(pool, { maxItems: 200 }); } catch (e) { clustered = { error: String(e.message || e).slice(0, 160) }; }
      return { synced: 0, totalRows: 0, clustered };
    }
    const attIndex = listAttachmentIndex(inboxDir);
    const items = rawRows.map(r => mapQueueRow(r, attIndex, inboxDir, enrichIndex));
    const client = await pool.connect();
    let maxCreated = lastCreated;
    let written = 0;
    try {
      await client.query('BEGIN');
      // 本机与云端都会对同一库做全量对账；事务级咨询锁让批量同步串行执行，避免锁堆积拖垮库与迁移
      await client.query("SELECT pg_advisory_xact_lock(hashtext('gpm_inbox_sync'))");
      // 先读现有指纹，只写真正变化的行：稳定状态下 0 次 UPSERT，事务毫秒级结束，不再阻塞页面查询
      const existingRes = await client.query(
        `SELECT external_key, title, summary, detail, urls, tags, kind, attachments, context, needs_retry FROM inspirations WHERE kind NOT IN ('radar','technology')`
      );
      const existing = new Map(existingRes.rows.map(r => [r.external_key, r]));
      for (let idx = 0; idx < items.length; idx++) {
        const item = items[idx];
        const raw = rawRows[idx] || {};
        maxCreated = Math.max(maxCreated, item.sourceCreatedMs);
        // 只有尚未成功蒸馏（digest 为空）的才算待重试，避免曾重试过但已成功入库的老消息永远挂着重试标
        const needsRetry = Boolean(raw.digest == null && (raw.retry_at > 0 || raw.attempts > 0));
        require('./video-feedback').retainVideos(item, existing.get(item.externalKey));
        if(existing.get(item.externalKey)?.context?.source_text&&!item.context.source_text)item.context.source_text=null;
        if (unchanged(existing.get(item.externalKey), item, needsRetry)) continue;
        await client.query(
          `INSERT INTO inspirations (id, external_key, title, summary, detail, urls, tags, kind, source_created_at, sync_created_at, triage_status, attachments, context, needs_retry)
           VALUES ($1,$2,$3,$4,$5,$6::jsonb,$7,$8,$9,now(),'unprocessed',$10::jsonb,$11::jsonb,$12)
           ON CONFLICT (external_key) DO UPDATE SET
             title=EXCLUDED.title, summary=EXCLUDED.summary, detail=EXCLUDED.detail, urls=EXCLUDED.urls,
             tags=EXCLUDED.tags, kind=EXCLUDED.kind, attachments=EXCLUDED.attachments,
             context=CASE WHEN inspirations.attachments IS DISTINCT FROM EXCLUDED.attachments AND inspirations.context ? 'image_ocr'
                     THEN (inspirations.context - 'image_ocr' - 'image_insight') || EXCLUDED.context
                     ELSE coalesce(inspirations.context,'{}'::jsonb) || EXCLUDED.context END,
             needs_retry=EXCLUDED.needs_retry,
             retry_source=CASE WHEN EXCLUDED.needs_retry THEN 'queue' ELSE '' END, updated_at=now()
             WHERE inspirations.kind NOT IN ('radar','technology')`,
          [randomUUID(), item.externalKey, item.title, item.summary, item.detail, JSON.stringify(item.urls),
           item.tags, item.kind, item.sourceCreatedAt, JSON.stringify(item.attachments), JSON.stringify(item.context || {}), needsRetry]
        );
        written++;
      }
      await client.query(
        `INSERT INTO inspiration_sync_state (name, last_created, last_external_key, updated_at)
         VALUES ('feishu_queue', $1, $2, now())
         ON CONFLICT (name) DO UPDATE SET last_created=GREATEST(inspiration_sync_state.last_created, EXCLUDED.last_created), last_external_key=EXCLUDED.last_external_key, updated_at=now()`,
        [maxCreated, items[items.length - 1].externalKey]
      );
      await client.query('COMMIT');
    } catch (e) {
      await client.query('ROLLBACK').catch(() => {});
      throw e;
    } finally {
      client.release();
    }
    let clustered = null;
    try { clustered = await cluster.persistIncremental(pool, { maxItems: 200 }); }
    catch (e) { console.warn('[inbox-sync] 增量聚类失败（不影响收件同步）:', e.message); clustered = { error: String(e.message || e).slice(0, 160) }; }
    let retrySynced = 0;
    try { retrySynced = await syncRetryFlags(pool); } catch (e) { console.warn('[inbox-sync] 重试标记同步失败:', e.message); }
    return { synced: items.length, written, maxCreated, clustered, retrySynced };
  }

  // 成功读完飞书分页才推进 source.cursor。页面刷新时间和入库时间都不能代替它。
  async function receipt(now = Date.now()) {
    if (!fs.existsSync(inboxDbPath)) return null;
    let db, checkedAt, ids;
    try {
      db = openReadOnlySqlite(inboxDbPath);
      db.exec('PRAGMA busy_timeout=100; BEGIN');
      const src = db.prepare('SELECT cursor FROM source WHERE id=1 AND cursor > start').get();
      checkedAt = Number(src?.cursor) * 1000;
      if (!Number.isSafeInteger(checkedAt) || checkedAt <= 0 || checkedAt > now + 60000) return null;
      ids = db.prepare("SELECT id FROM queue WHERE id GLOB 'om_*' AND created BETWEEN ? AND ?")
        .all(now - 86400000, now).map(r => r.id);
    } catch { return null; }
    finally { db?.close(); }

    const { rows: [row] } = await pool.query(`
      SELECT (SELECT count(*)::int FROM inspirations WHERE external_key=ANY($1::text[]) AND kind NOT IN ('radar','technology')) AS received,
        (SELECT id FROM inspirations WHERE left(external_key,3)='om_' AND kind NOT IN ('radar','technology')
         ORDER BY source_created_at DESC,id DESC LIMIT 1) AS latest`, [ids]);
    return {
      source: process.platform === 'darwin' ? 'mac' : 'cloud', checkedAt,
      delayed: now - checkedAt > 15 * 60000,
      captured: ids.length, received: row.received, latestId: row.latest,
    };
  }

  function resolveAttachment(fileName) {
    if (typeof fileName !== 'string' || !/^[a-f0-9]{24}\.(jpg|jpeg|png|webp)$/i.test(fileName)) return null;
    const inboxDir = path.dirname(inboxDbPath);
    try {
      const baseReal = fs.realpathSync(inboxDir);
      const fullReal = fs.realpathSync(path.join(baseReal, fileName));
      if (!fullReal.startsWith(baseReal + path.sep)) return null;
      if (!fs.statSync(fullReal).isFile()) return null;
      return { file: fullReal, mime: MIME[path.extname(fullReal).toLowerCase()] || 'application/octet-stream' };
    } catch {
      return null;
    }
  }

  return { syncOnce, syncRetryFlags, resolveAttachment, receipt, mergeInboxStatus: status => mergeInboxStatus(status, inboxDbPath), inboxDbPath };
}

/* 把 Mac 快照里的「待重试」消息同步到 inspirations.needs_retry，保证收件箱「待重试」与列表同源 */
async function syncRetryFlags(pool) {
  const blob = await pool.query(`SELECT content FROM blobs WHERE key='video-ledger-peer.json'`);
  if (!blob.rows[0]) return 0;
  let recent = [];
  try { recent = JSON.parse(Buffer.from(blob.rows[0].content, 'base64').toString('utf8'))?.inbox?.recent || []; } catch { return 0; }
  const retryTexts = recent.filter(r => r && r.stage === '待重试' && typeof r.text === 'string' && r.text.trim())
    .map(r => r.text.trim().slice(0, 40));
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query("SELECT pg_advisory_xact_lock(hashtext('gpm_inbox_sync'))");
    await client.query(`UPDATE inspirations SET needs_retry=false WHERE kind NOT IN ('radar','technology') AND needs_retry=true AND retry_source='peer'`);
    let n = 0;
    for (const prefix of retryTexts) {
      const r = await client.query(
        `UPDATE inspirations SET needs_retry=true, retry_source='peer', updated_at=now()
         WHERE kind NOT IN ('radar','technology') AND triage_status='unprocessed' AND summary LIKE $1 AND NOT needs_retry`,
        [prefix.replace(/[%_\\]/g, '\\$&') + '%']
      );
      n += r.rowCount;
    }
    await client.query('COMMIT');
    return n;
  } catch (e) {
    await client.query('ROLLBACK').catch(() => {});
    throw e;
  } finally { client.release(); }
}

module.exports = { DEFAULT_INBOX_DB, createInboxSync, mergeInboxStatus, mapQueueRow };
