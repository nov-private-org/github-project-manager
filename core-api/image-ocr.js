'use strict';
// Offline only. Attachment names are stable digests of Feishu resource keys.
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { execFile } = require('node:child_process');

function engine() {
  const root = path.join(os.homedir(), '.local/opt/gpm-ocr/usr');
  const local = path.join(root, 'bin/tesseract');
  const env = { PATH: process.env.PATH, OMP_THREAD_LIMIT: '1' };
  if (fs.existsSync(local)) {
    env.LD_LIBRARY_PATH = path.join(root, 'lib/x86_64-linux-gnu');
    env.TESSDATA_PREFIX = path.join(root, 'share/tesseract-ocr/4.00/tessdata');
    return { bin: local, env };
  }
  return { bin: 'tesseract', env };
}

function extract(tsv) {
  const lines = new Map();
  for (const row of tsv.split('\n')) {
    const cols = row.split('\t');
    if (cols[0] !== '5' || !cols[11]?.trim() || !(Number(cols[10]) >= 0)) continue;
    const key = cols.slice(1, 5).join('-');
    if (!lines.has(key)) lines.set(key, []);
    lines.get(key).push({ word: cols[11].trim(), score: Number(cols[10]) });
  }
  const kept = [];
  for (const words of lines.values()) {
    if (words.reduce((sum, w) => sum + w.score, 0) < 50 * words.length) continue;
    kept.push(words.map(w => w.word).join(' ').replace(/(\p{Script=Han}) +(?=\p{Script=Han})/gu, '$1'));
  }
  const text = kept.join('\n').replace(/[\u0000-\u0009\u000b-\u001f]/g, '').trim();
  return /[\p{L}\p{N}]/u.test(text) ? text.slice(0, 1800) : '';
}

async function recognize(dir, name) {
  if (typeof name !== 'string' || !/^[a-f0-9]{24}\.(jpe?g|png|webp)$/i.test(name)) throw Error('invalid attachment');
  const file = await fs.promises.open(path.join(dir, name), fs.constants.O_RDONLY | fs.constants.O_NOFOLLOW | fs.constants.O_NONBLOCK);
  let bytes;
  try {
    const st = await file.stat();
    if (!st.isFile() || !st.size || st.size > 12 * 1024 * 1024) throw Error('invalid size');
    bytes = await file.readFile();
  } finally { await file.close(); }
  // Do not let Tesseract treat arbitrary text as a list of local filenames.
  if (!/^(ffd8ff|89504e470d0a1a0a|52494646.{8}57454250)/.test(bytes.subarray(0,12).toString('hex'))) throw Error('invalid format');
  const { bin, env } = engine();
  const args = ['stdin','stdout','-l','chi_sim+eng','--psm','6','-c','tessedit_create_tsv=1'];
  if (process.platform === 'linux') args.unshift('--as=402653184','--',bin);
  return new Promise((resolve, reject) => {
    const child = execFile(process.platform === 'linux' ? '/usr/bin/prlimit' : bin, args,
      { timeout: 18000, killSignal: 'SIGKILL', maxBuffer: 1024 * 1024, env },
      (error, out) => error ? reject(Error('OCR unavailable')) : resolve(extract(out)));
    child.stdin?.on('error', () => {}).end(bytes);
  });
}

// One CPU worker per server. Don't hold a database connection during recognition.
let tail = Promise.resolve();
const pending = new Map();
const cooldown = new Map();
async function prepare(pool, rows, dir, read = recognize) {
  if (!fs.existsSync(dir)) return;
  for (const row of rows) {
    const files = row.attachments;
    if (['radar','technology'].includes(row.kind) || row.context?.image_insight || !Array.isArray(files) || !files.length) continue;
    const key = JSON.stringify([dir,row.id,files]);
    if (cooldown.get(key) > Date.now()) continue;
    if (!pending.has(key)) {
      const job = tail.then(async () => {
        if (files.length > 8) throw Error('too many images');
        const parts = [];
        for (const name of files) {
          const text = await read(dir, name);
          if (!text) throw Error('no reliable text');
          parts.push('图' + (parts.length + 1) + '：' + text);
        }
        const insight = '离线 OCR（文字可能有误）\n' + parts.join('\n');
        const r = await pool.query(
          `UPDATE inspirations SET context=coalesce(context,'{}'::jsonb) || jsonb_build_object(
             'image_insight',$2::text,'image_ocr','tesseract-v1'::text)
           WHERE id=$1 AND kind NOT IN ('radar','technology') AND attachments=$3::jsonb
             AND coalesce(context->>'image_insight','')='' RETURNING id`,
          [row.id, insight, JSON.stringify(files)]);
        if (r.rowCount) return insight;
      }).catch(() => {
        if (cooldown.size >= 1000) cooldown.delete(cooldown.keys().next().value);
        cooldown.set(key, Date.now() + 3600000);
        console.warn('[image-ocr] 图片未识别或未写入，稍后重试', row.id);
      }).finally(() => pending.delete(key));
      pending.set(key, job);
      tail = job;
    }
    const insight = await pending.get(key);
    if (insight) row.context = { ...row.context, image_insight: insight, image_ocr: 'tesseract-v1' };
  }
}

let busy = false;
async function refresh(pool, inboxDbPath) {
  if (busy || !fs.existsSync(inboxDbPath)) return;
  busy = true;
  try {
    const { rows } = await pool.query(
      `SELECT id, attachments FROM inspirations WHERE kind NOT IN ('radar','technology') AND left(external_key,3)='om_'
       AND jsonb_array_length(attachments)>0 AND coalesce(context->>'image_insight','')=''
       ORDER BY source_created_at DESC LIMIT 200`);
    await prepare(pool, rows, path.dirname(inboxDbPath));
  } finally { busy = false; }
}

module.exports = { prepare, refresh, recognize, extract };
