'use strict';
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { randomUUID } = require('node:crypto');
const cluster = require('./cluster');

const DEFAULT_INBOX_DB = '/home/ubuntu/.local/share/competitor-flow/inbox/inbox.sqlite3';
const KIND_LABEL = { text: '文字', image: '图片', post: '富文本', file: '文件', video: '视频' };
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

function mapQueueRow(row, attIndex, inboxDir) {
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
  const firstLine = text.split('\n').map(s => s.trim()).find(Boolean) || '';
  const fallbackTitle = type === 'image' ? '[图片消息]' : type === 'file' ? '[文件消息]' : links[0] || `[${label}]`;
  const title = (firstLine || fallbackTitle).slice(0, 80);
  const summary = (text || links.join(' ') || fallbackTitle).slice(0, 500);
  const detail = (text || links.join('\n')).slice(0, 30000);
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

function createInboxSync({ pool, inboxDbPath = process.env.GPM_INBOX_DB || DEFAULT_INBOX_DB }) {
  async function syncOnce({ limit = 200 } = {}) {
    const batchLimit = Math.max(1, Math.min(200, Number(limit) || 200));
    if (!fs.existsSync(inboxDbPath)) return { skipped: true, reason: 'inbox sqlite not found', synced: 0 };
    const cur = await pool.query(`SELECT last_created FROM inspiration_sync_state WHERE name='feishu_queue'`);
    const lastCreated = cur.rows[0] ? Number(cur.rows[0].last_created) : 0;
    const since = Math.max(0, lastCreated - 300000);
    const inboxDir = path.dirname(inboxDbPath);
    let rawRows;
    const db = openReadOnlySqlite(inboxDbPath);
    try {
      rawRows = db.prepare('SELECT id, created, version, payload, digest, retry_at, attempts FROM queue WHERE created >= ? ORDER BY created ASC, id ASC LIMIT ?').all(since, batchLimit);
    } finally {
      db.close();
    }
    if (!rawRows.length) {
      let clustered = null;
      try { clustered = await cluster.persistIncremental(pool, { maxItems: 200 }); } catch (e) { clustered = { error: String(e.message || e).slice(0, 160) }; }
      return { synced: 0, totalRows: 0, clustered };
    }
    const attIndex = listAttachmentIndex(inboxDir);
    const items = rawRows.map(r => mapQueueRow(r, attIndex, inboxDir));
    const client = await pool.connect();
    let maxCreated = lastCreated;
    try {
      await client.query('BEGIN');
      for (let idx = 0; idx < items.length; idx++) {
        const item = items[idx];
        const raw = rawRows[idx] || {};
        maxCreated = Math.max(maxCreated, item.sourceCreatedMs);
        await client.query(
          `INSERT INTO inspirations (id, external_key, title, summary, detail, urls, tags, kind, source_created_at, sync_created_at, triage_status, attachments, needs_retry)
           VALUES ($1,$2,$3,$4,$5,$6::jsonb,$7,$8,$9,now(),'unprocessed',$10::jsonb,$11)
           ON CONFLICT (external_key) DO UPDATE SET
             title=EXCLUDED.title, summary=EXCLUDED.summary, detail=EXCLUDED.detail, urls=EXCLUDED.urls,
             tags=EXCLUDED.tags, kind=EXCLUDED.kind, attachments=EXCLUDED.attachments, needs_retry=EXCLUDED.needs_retry,
             retry_source=CASE WHEN EXCLUDED.needs_retry THEN 'queue' ELSE '' END, updated_at=now()`,
          [randomUUID(), item.externalKey, item.title, item.summary, item.detail, JSON.stringify(item.urls),
           item.tags, item.kind, item.sourceCreatedAt, JSON.stringify(item.attachments), Boolean(raw.retry_at > 0 || raw.attempts > 0)]
        );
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
    return { synced: items.length, maxCreated, clustered, retrySynced };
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

  return { syncOnce, syncRetryFlags, resolveAttachment, mergeInboxStatus: status => mergeInboxStatus(status, inboxDbPath), inboxDbPath };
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
    await client.query(`UPDATE inspirations SET needs_retry=false WHERE needs_retry=true AND retry_source='peer'`);
    let n = 0;
    for (const prefix of retryTexts) {
      const r = await client.query(
        `UPDATE inspirations SET needs_retry=true, retry_source='peer', updated_at=now()
         WHERE triage_status='unprocessed' AND summary LIKE $1 AND NOT needs_retry`,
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
