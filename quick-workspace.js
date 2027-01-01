'use strict';

// This is the owner workspace, behind the existing board session. Publication is always
// an explicit journal entry. No action in this module submits a post or approves a task.
const fs = require('node:fs');
const path = require('node:path');
const {randomUUID} = require('node:crypto');
const {digest, today, validate} = require('./drafts');
const {ALLOWED, NAMES, compose, status, storyById} = require('./quick-drafts');
const {sensitive} = require('./draft-feedback');

const fail = (message, status = 400) => { throw Object.assign(new Error(message), {status}); };
function identifier(value) {
  if (typeof value !== 'string' || !/^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i.test(value)) fail('稿件编号无效');
  return value;
}
function field(value, max) {
  if (typeof value !== 'string' || value.length > max || value.includes('\0')) fail('请检查内容和长度');
  if (sensitive(value) || /gpm_live_[\w-]+/i.test(value)) fail('请移除密钥或密码');
  return value;
}
function checkedEdit(raw) {
  const edit = {title:field(raw?.title, 240), body:field(raw?.body, 12000)};
  if (raw.cover != null) {
    const {h,sub,tone} = raw.cover;
    if (![0,1,2].includes(tone)) fail('配色无效');
    edit.cover = {h:field(h,56), sub:field(sub,72), tone};
  }
  return edit;
}
function channel(value) {
  if (!ALLOWED.includes(value)) fail('请选择有效平台');
  return value;
}
function slot(input) {
  const p = channel(input.platform);
  if (![0,1,2,3].includes(input.version) || !Number.isSafeInteger(input.rev) ||
      input.rev < 0 || input.rev >= 2147483647) fail('版本号无效');
  return p + ':' + input.version;
}
const missing = () => fail('没有找到这份稿件，请刷新后重试',404);
const conflict = () => fail('另一端修改了这份稿件。本机改动仍保留，请核对两个版本。',409);

// Legacy files stay immutable. Only import an explicitly selected, finished snapshot,
// never an arbitrary path, a workflow state, an approval, or an upload from local storage.
function legacy(dir, key) {
  const rows = [];
  for (const folder of ['daily','quick-history']) {
    const root = path.join(dir,folder);
    if (!fs.existsSync(root)) continue;
    for (const name of fs.readdirSync(root)) {
      if (!(folder === 'daily' ? /^quick-\d{4}-\d{2}-\d{2}\.json$/ : /^\d{4}-\d{2}-\d{2}-[\da-f-]{36}\.json$/).test(name)) continue;
      try {
        const raw = validate(JSON.parse(fs.readFileSync(path.join(root,name),'utf8')));
        if (raw.line !== 'quick' || status(raw)) continue;
        const source = field(raw.sourceText || raw.topic, 6000);
        const token = digest(JSON.stringify([raw.date,source,raw.batch,raw.platforms]));
        if (!key) rows.push({token,day:raw.date,source});
        if (key === token) {
          const variants = {}, edits = {};
          for (const p of ALLOWED) {
            const v = raw.platforms[p];
            if (Array.isArray(v)) {
              variants[p] = {versions:v.map(x=>({style:field(x.style,24),text:field(x.text,2000)})),model:'历史稿'};
            } else if (typeof v==='string' && v!==source && v!==NAMES[p]+' · '+source) {
              edits[p+':0']={...checkedEdit({title:'',body:v}),rev:1};
            }
          }
          return {source,day:raw.date,variants,edits};
        }
      } catch { /* A malformed historical file must not hide the other drafts. */ }
    }
  }
  if (key) fail('这份历史稿已经变化，请重新选择',409);
  return rows.sort((a,b)=>b.day.localeCompare(a.day));
}

async function create(pool,input,dir) {
  let source, importKey=null, day=today(), variants={}, edits={}, moduleId=null;
  if (input.action==='restore') {
    if (typeof input.legacy!=='string' || !/^[a-f0-9]{64}$/.test(input.legacy)) fail('请选择一份旧稿');
    ({source,day,variants,edits} = legacy(dir,input.legacy));
    importKey = 'legacy:'+input.legacy;
  } else {
    source = field(input.source,6000).trim();
    if (!source) fail('请先写下一个想法');
    if (input.action==='import') {
      if (!input.rows || Object.keys(input.rows).length!==5) fail('请检查旧版五平台备份');
      for (const p of ALLOWED) edits[p+':0'] = {...checkedEdit(input.rows[p]), rev:1};
      importKey = 'pocket:'+digest(JSON.stringify([source,edits]));
    } else if (input.moduleId) {
      moduleId = field(input.moduleId,180);
      const found = await pool.query('SELECT 1 FROM idea_modules WHERE id=$1',[moduleId]);
      if (!found.rowCount) fail('来源点子已变化，请返回创业雷达核对',409);
    }
  }
  // A request id survives a lost response. Importing an old backup twice is also safe.
  const id = identifier(input.id);
  const result = await pool.query(
    'INSERT INTO gpm_quick_drafts(id,import_key,source,module_id,day,variants,edits) '+
    'VALUES ($1,$2,$3,$4,$5,$6,$7) ON CONFLICT DO NOTHING RETURNING id',
    [id,importKey,source,moduleId,day,variants,edits]);
  if (result.rowCount) return {id,created:true};
  const existing = await pool.query(
    'SELECT id FROM gpm_quick_drafts WHERE (import_key=$1 OR (id=$2 AND import_key IS NOT DISTINCT FROM $1)) '+
    'AND source=$3 AND module_id IS NOT DISTINCT FROM $4',[importKey,id,source,moduleId]);
  if (!existing.rowCount) conflict();
  return {id:existing.rows[0].id,created:false};
}

async function detail(pool,id) {
  const row = (await pool.query(
    'SELECT d.id,d.source,d.day::text,d.module_id AS "moduleId",m.title AS "moduleTitle",'+
    'd.variants,d.edits,d.last_slot AS "lastSlot",d.updated_at AS "updatedAt",coalesce(d.import_key LIKE \'legacy:%\',false) AS legacy '+
    'FROM gpm_quick_drafts d LEFT JOIN idea_modules m ON m.id=d.module_id WHERE d.id=$1',[identifier(id)])).rows[0];
  if (!row) missing();
  const [assets,posts] = await Promise.all([
    pool.query('SELECT a.id,a.name,a.mime,octet_length(a.data) AS size FROM gpm_quick_assets a JOIN gpm_quick_files f ON f.asset_id=a.id WHERE f.draft_id=$1 ORDER BY f.added_at,a.id',[id]),
    pool.query('SELECT id,platform,version,snapshot,url,recorded_at AS at FROM gpm_quick_posts WHERE draft_id=$1 ORDER BY recorded_at DESC LIMIT 100',[id]),
  ]);
  for (const item of Object.values(row.variants)) {
    if (item.run && Date.now() > item.until) {
      delete item.run;
      item.error = '生成中断，请重试';
    }
  }
  return {...row,assets:assets.rows,posts:posts.rows};
}

async function exportDrafts(pool,id) {
  // Row order belongs to the mobile backup format, not the generation queue.
  const channels=['xiaohongshu','bilibili','xianyu','douyin','twitter'];
  const {rows}=await pool.query(
    "SELECT source,edits FROM gpm_quick_drafts WHERE ($1::uuid IS NULL OR id=$1) ORDER BY updated_at DESC,id LIMIT 501",
    [id===null?null:identifier(id)]);
  if (!rows.length) missing();
  if (rows.length>500) fail('稿件过多，请分篇导出',413);
  const items=rows.map(({source,edits})=>{
    const copies=channels.map(p=>edits[p+':0']||{title:'',body:source});
    return {name:source,rows:copies.map(e=>[e.title,e.body]),covers:copies.map(e=>e.cover||null)};
  });
  if (Buffer.byteLength(JSON.stringify(items))>8_000_000) fail('备份超过 8 MB，请分篇导出',413);
  return {items};
}

async function read(pool,url,dir,remaining) {
  const q=url.searchParams;
  if (q.has('export')) return exportDrafts(pool,q.get('id'));
  if (q.has('legacy')) return {items:legacy(dir)};
  if (q.has('library')) return require('./quick-assets').list(pool,dir);
  const items = (await pool.query(
    'SELECT d.id,left(d.source,56) AS label,d.day::text,d.updated_at AS "updatedAt",'+
    '(SELECT count(DISTINCT platform)::int FROM gpm_quick_posts WHERE draft_id=d.id) AS posted '+
    'FROM gpm_quick_drafts d ORDER BY d.updated_at DESC,d.id')).rows;
  const id = q.get('id') || items[0]?.id;
  return {items,draft:id?await detail(pool,id):null,remaining:remaining()};
}

async function edit(pool,input) {
  const key = slot(input);
  const value = {...checkedEdit(input),rev:input.rev+1};
  // Compare-and-swap exactly one variant. A phone edit and a browser edit of different
  // platforms must not race with each other or with the model finishing on the server.
  const changed=await pool.query(
    "UPDATE gpm_quick_drafts SET edits=jsonb_set(edits,ARRAY[$2::text],$3::jsonb),last_slot=$2,updated_at=now() "+
    "WHERE id=$1 AND coalesce((edits->$2::text->>'rev')::int,0)=$4 "+
    "AND ($5::int=0 OR jsonb_array_length(variants->$6::text->'versions') >= $5) RETURNING id",
    [identifier(input.id),key,value,input.rev,input.version,input.platform]);
  if (!changed.rowCount) {
    const saved = (await detail(pool,input.id)).edits[key];
    // A retried save with the same content can safely acknowledge the previous write.
    if (!saved || saved.rev!==value.rev || !sameEdit(saved,value)) conflict();
  }
  return {edit:value};
}
function sameEdit(a,b) {
  return a.body===b.body && a.title===b.title && a.cover?.h===b.cover?.h &&
    a.cover?.sub===b.cover?.sub && a.cover?.tone===b.cover?.tone;
}

async function record(pool,input) {
  const key=slot(input);
  if (input.confirmed!==true) fail('请确认已在平台发出');
  const url=field(input.url||'',1024).trim();
  if (url && !/^https:\/\/[^\s/]+(?:\/[^\s]*)?$/i.test(url)) fail('请输入有效的 HTTPS 作品链接');
  if (url) {
    let parsed;
    try { parsed=new URL(url); } catch { fail('链接无效'); }
    if (parsed.username || parsed.password || parsed.protocol!=='https:') fail('请勿填写带身份信息的链接');
  }
  const row=await pool.query(
    "INSERT INTO gpm_quick_posts(id,draft_id,platform,version,snapshot,url) "+
    "SELECT $1,id,$3,$4,edits->$5::text,$6 FROM gpm_quick_drafts WHERE id=$2 "+
    "AND (edits->$5::text->>'rev')::int=$7 AND length(trim(edits->$5::text->>'body'))>0 "+
    "ON CONFLICT(id) DO NOTHING RETURNING id",
    [identifier(input.postId),identifier(input.id),input.platform,input.version,key,url,input.rev]);
  if (!row.rowCount) {
    // A lost response can be retried without logging the same publication twice.
    const prior=await pool.query(
      "SELECT 1 FROM gpm_quick_posts WHERE id=$1 AND draft_id=$2 AND platform=$3 AND version=$4 "+
      "AND url=$5 AND (snapshot->>'rev')::int=$6",
      [input.postId,input.id,input.platform,input.version,url,input.rev]);
    if (!prior.rowCount) conflict();
  }
  return {ok:true};
}

// A single queue per server matches the existing quick-draft quota model. DB leases
// also prevent a second GPM process claiming the same platform during a run.
let running = false;
async function generate(pool,input,{write,remaining}) {
  const id=identifier(input.id);
  if (!Array.isArray(input.platforms) || !input.platforms.length || input.platforms.length>5) fail('请选择要生成的平台');
  const story=storyById(input.story);
  const platforms=[...new Set(input.platforms.map(channel))];
  if (running) fail('正在生成其他稿件，请稍后再试',409);
  const available=remaining();
  if (available!==null && available<platforms.length) fail('免费备稿不可用，可继续编辑手稿',409);
  running=true;
  let launched=false;
  try {
    const draft = await detail(pool,id);
    if (draft.source.length<4 || draft.source.length>120) fail('AI 备稿需要 4 到 120 字，原话已保存');
    if (platforms.some(p=>draft.variants[p]?.versions)) fail('已有三稿，请直接切换版本',409);
    const run=randomUUID(), waiting={};
    platforms.forEach((p,i)=>{waiting[p]={run,until:Date.now()+(i+1)*100000,state:'排队中'};});
    const locked=await pool.query(
      "UPDATE gpm_quick_drafts SET variants=variants||$2::jsonb WHERE id=$1 "+
      "AND NOT EXISTS (SELECT 1 FROM jsonb_each(variants) AS t WHERE t.key=ANY($3::text[]) "+
      "AND (t.value ? 'versions' OR (t.value->>'until')::bigint>$4)) RETURNING id",
      [id,waiting,platforms,Date.now()]);
    if (!locked.rowCount) fail('已有生成任务，请刷新后再试',409);
    const save = (p,state)=>pool.query(
      "UPDATE gpm_quick_drafts SET variants=jsonb_set(variants,ARRAY[$2::text],$3::jsonb),updated_at=now() "+
      "WHERE id=$1 AND variants->$2::text->>'run'=$4 RETURNING id",[id,p,state,run]);
    const done = (async()=>{
      for (const p of platforms) {
        if (!(await save(p,{run,until:Date.now()+100000,state:'生成中'})).rowCount) continue;
        const result=await compose(p,draft.source,write,story?.id);
        await save(p,result);
      }
    })().finally(()=>{running=false;});
    done.catch(()=>console.warn('随手备稿写入中断，已保留原文和人工修改'));
    launched=true;
    return {id,done};
  } finally { if (!launched) running=false; }
}

async function change(pool,input,options) {
  switch (input?.action) {
    case 'create': case 'restore': case 'import': return create(pool,input,options.dir);
    case 'edit': return edit(pool,input);
    case 'generate': {
      const {id}=await generate(pool,input,options);
      return {id,started:true};
    }
    case 'record': return record(pool,input);
    case 'undo': {
      const r=await pool.query('DELETE FROM gpm_quick_posts WHERE id=$1 AND draft_id=$2',
        [identifier(input.postId),identifier(input.id)]);
      if (!r.rowCount) fail('记录已变化，请刷新',409);
      return {ok:true};
    }
    case 'attach': case 'detach': return require('./quick-assets').link(pool,input,options.dir);
    default: fail('不支持的随手稿操作');
  }
}
module.exports={read,change,generate,detail,identifier};
