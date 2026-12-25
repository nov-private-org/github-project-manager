'use strict';
/* AI 灵感整理：把「未处理 + 自动聚类」的素材交给大模型做语义分组、命名、整合摘要与分类。
   关键词聚类（cluster.js）只作为模型不可用/漏返回时的兜底。
   安全边界：不动已处理/归档/不考虑/手动聚类/有关联任务的模块；不删除任何 inspirations 原始记录。 */

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const classify = require('./classify');
const cluster = require('./cluster');

const MAX_ITEMS = 400;            // 单次送模素材上限（当前量级 100+，足够；超出请分批）
const MAX_TEXT_LEN = 300;        // 单条素材截断
const MAX_GROUPS = 120;
const BACKUP_DIR = path.join(os.homedir(), '.repo-board');

const ELIGIBLE_MODULE_SQL = `
  SELECT m.id FROM idea_modules m
  WHERE m.status='unprocessed' AND m.clustered_by='auto'
    AND NOT EXISTS (SELECT 1 FROM quests q WHERE q.module_id=m.id)
    AND NOT EXISTS (SELECT 1 FROM quest_inspirations qi JOIN inspirations i ON i.id=qi.inspiration_id WHERE i.module_id=m.id)
    AND NOT EXISTS (SELECT 1 FROM inspirations i WHERE i.module_id=m.id AND i.triage_status <> 'unprocessed')`;

function clip(s, n = MAX_TEXT_LEN) {
  return String(s || '').replace(/\s+/g, ' ').trim().slice(0, n);
}

function rowText(r) {
  return clip(r.detail || r.summary || r.title || '');
}

function flags(r) {
  const f = [];
  let urls = r.urls;
  if (typeof urls === 'string') { try { urls = JSON.parse(urls); } catch { urls = []; } }
  if (Array.isArray(urls) && urls.length) f.push(`链接×${urls.length}`);
  let atts = r.attachments;
  if (typeof atts === 'string') { try { atts = JSON.parse(atts); } catch { atts = []; } }
  if (Array.isArray(atts) && atts.length) f.push(`图片/附件×${atts.length}`);
  if (r.kind && r.kind !== 'text') f.push(String(r.kind));
  return f.length ? `（${f.join('，')}）` : '';
}

function fmtTime(t) {
  const d = new Date(t);
  if (Number.isNaN(d.getTime())) return '';
  const p = n => String(n).padStart(2, '0');
  return `${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
}

function buildTranscript(rows) {
  return rows.map((r, i) => {
    const text = rowText(r) || '（无文字，仅图片/链接/附件）';
    return `[${i}] ${fmtTime(r.source_created_at)}${flags(r)} ${text}`;
  }).join('\n');
}

function buildPrompt(transcript) {
  const taxonomy = classify.DIRECTIONS
    .map(d => `- ${d}：${classify.CATEGORIES[d].join('、')}`).join('\n');
  return [
    '你是个人灵感收件箱的整理编辑。下面是用户从飞书/小红书等渠道收集的原始消息，每条以 [编号] 开头。',
    '请按「真实意图与话题」把同一主题、同一需求、同一项目、同一事件或同一段连续讨论的消息归为一组；',
    '不要只按字面关键词分组（例如都提到“赚钱”但其实是不同事情，不能合并）；也不要把语义连贯的短讨论拆成碎片。',
    '拿不准的纯情绪/闲聊短句，可合并为一个“情绪与碎念”组；明显是同一话题的图片、链接要和相邻文字同组。',
    '每组 2-8 条为宜，信息很少时允许单条成组；避免大量单条碎片，也避免一个超大杂烩组。',
    '',
    '分类体系（direction/category 必须从里面选）：',
    taxonomy,
    '',
    '每组输出：',
    '- title：具体的中文主题名，10-22 字，能看出这组在讲什么；不要直接截断某条原文，不要书名号。',
    '- summary：1-3 句整合摘要，说明这组的核心内容、观点、需求或可能的产品方向；不要逐条复述。',
    '- direction/category：按上面分类体系选择；纯情绪碎念用「待定 / 情绪与噪音」。',
    '- keywords：3-8 个中文关键词。',
    '- indexes：该组包含的消息编号数组。',
    '',
    `必须让 0-${'N-1'} 的每个编号恰好出现一次（每组 indexes 不重复、不遗漏）。最多 ${MAX_GROUPS} 组。`,
    '只输出 JSON，不要 Markdown 代码块或解释，格式：',
    '{"groups":[{"title":"","summary":"","direction":"","category":"","keywords":[],"indexes":[0]}]}',
    '',
    '消息列表：',
    transcript,
  ].join('\n');
}

/* 校验模型分组；重复编号以第一次出现为准，遗漏编号退化为单条兜底组。
   返回 { groups: [{title,summary,direction,category,keywords,items:[row]}], repaired } */
function planGroups(aiJson, rows) {
  const n = rows.length;
  const rawGroups = aiJson && Array.isArray(aiJson.groups) ? aiJson.groups : null;
  if (!rawGroups || !rawGroups.length) throw new Error('模型未返回有效分组');

  const assigned = new Array(n).fill(-1);
  const groups = [];
  let repaired = 0;

  for (const g of rawGroups.slice(0, MAX_GROUPS)) {
    if (!g || !Array.isArray(g.indexes)) continue;
    const idxs = [];
    for (const v of g.indexes) {
      const i = Number(v);
      if (!Number.isInteger(i) || i < 0 || i >= n) continue;
      if (assigned[i] !== -1) { repaired++; continue; }
      assigned[i] = groups.length;
      idxs.push(i);
    }
    if (!idxs.length) continue;

    let direction = classify.DIRECTIONS.includes(g.direction) ? g.direction : null;
    let category = direction && classify.CATEGORIES[direction].includes(g.category) ? g.category : null;
    const title = clip(g.title, 60);
    const summary = clip(g.summary, 600);
    const keywords = [...new Set((Array.isArray(g.keywords) ? g.keywords : [])
      .map(k => clip(k, 20)).filter(Boolean))].slice(0, 8);

    // 模型分类缺失/非法时用关键词规则兜底，保证非空
    if (!direction || !category) {
      const text = `${title} ${summary} ${keywords.join(' ')} ${idxs.map(i => rowText(rows[i])).join(' ')}`;
      const c = classify.autoClassify(text);
      direction = direction || c.direction;
      category = category || c.category;
    }
    groups.push({
      title: title || '未命名灵感',
      summary: summary || '',
      direction, category, keywords,
      items: idxs.map(i => rows[i]),
    });
  }

  // 遗漏/非法编号：走词面 meta 单条成组，保证原始素材不丢
  for (let i = 0; i < n; i++) {
    if (assigned[i] !== -1) continue;
    repaired++;
    const item = rows[i];
    const meta = cluster.makeModuleMeta([item]);
    const c = classify.autoClassify(`${meta.title} ${meta.summary}`);
    groups.push({
      title: meta.title, summary: meta.summary,
      direction: c.direction, category: c.category,
      keywords: meta.keywords || [], items: [item],
    });
  }

  if (!groups.length) throw new Error('模型分组校验后为空');
  return { groups, repaired };
}

function backupPath() {
  const d = new Date();
  const p = x => String(x).padStart(2, '0');
  const stamp = `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`;
  return path.join(BACKUP_DIR, `ai-organize-backup-${stamp}.json`);
}

async function collectCandidates(pool) {
  const eligible = (await pool.query(ELIGIBLE_MODULE_SQL)).rows.map(r => r.id);
  const rows = (await pool.query(
    `SELECT id, title, summary, detail, urls, kind, attachments, source_created_at, module_id
     FROM inspirations
     WHERE triage_status='unprocessed'
       AND (module_id IS NULL OR module_id = ANY($1::text[]))
     ORDER BY source_created_at ASC, id ASC
     LIMIT $2`,
    [eligible.length ? eligible : ['__none__'], MAX_ITEMS + 1]
  )).rows;
  if (rows.length > MAX_ITEMS) {
    const e = new Error(`待整理素材超过 ${MAX_ITEMS} 条（当前 ${rows.length - 1}+），请先处理一部分或分批整理`);
    e.status = 400;
    throw e;
  }
  return { eligible, rows };
}

async function applyGroups(pool, { candidateIds, eligible, groups }) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query(`SELECT pg_advisory_xact_lock(hashtext('gpm_module_cluster'))`);

    // 应用前重新确认资格：整理期间若模块被处理/关联任务，则保留不动
    const stillEligible = (await client.query(ELIGIBLE_MODULE_SQL)).rows.map(r => r.id);
    const eligibleSet = new Set(eligible.filter(id => stillEligible.includes(id)));

    // 只处理仍为未处理、且（游离或属于可重建模块）的素材
    const locked = (await client.query(
      `SELECT id, module_id, triage_status FROM inspirations
       WHERE id = ANY($1::text[]) FOR UPDATE`,
      [candidateIds]
    )).rows;
    const usable = new Set();
    const skipped = [];
    for (const r of locked) {
      const ok = r.triage_status === 'unprocessed' && (r.module_id == null || eligibleSet.has(r.module_id));
      if (ok) usable.add(r.id); else skipped.push(r.id);
    }

    // 解散「全部成员都在本次处理集合内」的旧模块，避免删到一半
    const dissolve = [];
    for (const mid of eligibleSet) {
      const members = (await client.query(
        `SELECT id FROM inspirations WHERE module_id=$1`, [mid]
      )).rows;
      if (members.length && members.every(m => usable.has(m.id))) dissolve.push(mid);
    }
    if (dissolve.length) {
      await client.query(`UPDATE inspirations SET module_id=NULL, updated_at=now() WHERE module_id = ANY($1)`, [dissolve]);
      await client.query(`DELETE FROM idea_modules WHERE id = ANY($1)`, [dissolve]);
    }

    let created = 0, assigned = 0;
    for (const g of groups) {
      const ids = g.items.map(i => i.id).filter(id => usable.has(id));
      if (!ids.length) continue;
      const id = randomUUID();
      await client.query(
        `INSERT INTO idea_modules (id, title, summary, status, keywords, clustered_by, direction, category, created_at, updated_at)
         VALUES ($1,$2,$3,'unprocessed',$4,'ai',$5,$6,now(),now())`,
        [id, g.title, g.summary, g.keywords, g.direction, g.category]
      );
      await client.query(
        `UPDATE inspirations SET module_id=$2, updated_at=now() WHERE id = ANY($1)`,
        [ids, id]
      );
      created++; assigned += ids.length;
    }

    await client.query('COMMIT');
    return { created, assigned, dissolved: dissolve.length, skipped: skipped.length };
  } catch (e) {
    await client.query('ROLLBACK').catch(() => {});
    throw e;
  } finally {
    client.release();
  }
}

async function organize({ pool, chatWithFallback, parseJsonLoose, body = {}, logger = console }) {
  if (typeof chatWithFallback !== 'function') {
    const e = new Error('模型网关不可用：请先在服务端配置免费模型');
    e.status = 503;
    throw e;
  }
  const { eligible, rows } = await collectCandidates(pool);
  if (!rows.length) {
    return { ok: true, items: 0, modules_created: 0, dissolved_modules: 0, message: '没有需要整理的未处理素材' };
  }

  // 备份旧归属（best-effort）
  let backup = '';
  try {
    fs.mkdirSync(BACKUP_DIR, { recursive: true });
    const modRows = eligible.length
      ? (await pool.query(`SELECT * FROM idea_modules WHERE id = ANY($1)`, [eligible])).rows
      : [];
    backup = backupPath();
    fs.writeFileSync(backup, JSON.stringify({
      at: new Date().toISOString(),
      note: 'AI 整理前的模块与素材归属；assignments.old_module_id 可用于手工回滚。',
      modules: modRows,
      assignments: rows.map(r => ({ inspiration_id: r.id, old_module_id: r.module_id })),
    }, null, 2), { mode: 0o600 });
  } catch (e) {
    logger.warn?.('[ai-organize] 备份失败:', e.message);
  }

  const transcript = buildTranscript(rows);
  const prompt = buildPrompt(transcript);
  const out = await chatWithFallback(
    [{ role: 'user', content: prompt }],
    { maxTokens: 8000, temperature: 0.2, timeout: 240000 }
  );
  const aiJson = parseJsonLoose ? parseJsonLoose(out.text) : JSON.parse(out.text);
  const { groups, repaired } = planGroups(aiJson, rows);

  const result = await applyGroups(pool, {
    candidateIds: rows.map(r => r.id), eligible, groups,
  });

  return {
    ok: true,
    items: rows.length,
    modules_created: result.created,
    items_assigned: result.assigned,
    dissolved_modules: result.dissolved,
    skipped_locked: result.skipped,
    repaired,
    provider: out.provider,
    model: out.model,
    backup: backup || null,
  };
}

module.exports = { organize, planGroups, buildTranscript, buildPrompt, MAX_ITEMS };
