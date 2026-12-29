'use strict';

const {randomUUID} = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const {digest} = require('./drafts');
const {identifier} = require('./quick-workspace');
const {sensitive} = require('./draft-feedback');
const png = /^[a-f0-9]{64}\.png$/;
const limit = 32 * 1024 * 1024;
const fail = (message,status=400)=>{throw Object.assign(Error(message),{status})};

function detect(bytes) {
  const header = bytes.subarray(0,16).toString('hex');
  if (bytes.length<24) return null;
  if (header.startsWith('89504e470d0a1a0a0000000d49484452')) return 'image/png';
  if (header.startsWith('ffd8ff')) return 'image/jpeg';
  if (/^GIF8[79]a/.test(bytes.toString('ascii',0,6))) return 'image/gif';
  if (/^RIFF....WEBP/s.test(bytes.toString('latin1',0,12))) return 'image/webp';
  if (bytes.toString('ascii',4,8)==='ftyp') {
    const brand=bytes.toString('ascii',8,12);
    if (/^(isom|iso[2-9]|mp4[12]|avc1|M4V |MSNV)$/.test(brand)) return 'video/mp4';
    if (brand==='qt  ') return 'video/quicktime';
    if (/^(heic|heix|mif1)$/.test(brand)) return 'image/heic';
    if (brand==='avif') return 'image/avif';
  }
  return null;
}

async function list(pool,dir) {
  // The original review library already uses content-addressed PNGs. No worker files,
  // unpublished jobs, server paths, or binary data are included in this response.
  const files=fs.existsSync(dir)?fs.readdirSync(dir).filter(n=>png.test(n)):[];
  const current=await pool.query(
    'SELECT id,name,mime,octet_length(data) AS size FROM gpm_quick_assets ORDER BY created_at DESC,id');
  return {items:[...current.rows,...files.map(id=>({id,name:'备稿配图 · '+id.slice(0,8),mime:'image/png'}))]};
}

async function load(pool,id,dir) {
  if (png.test(id)) {
    const file=path.join(dir,id);
    if (fs.existsSync(file)) {
      const data=fs.readFileSync(file);
      if (data.length<=limit && detect(data)==='image/png' && digest(data)+'.png'===id)
        return {data,mime:'image/png',name:'GPM-'+id.slice(0,8)+'.png'};
    }
  } else {
    const {rows}=await pool.query('SELECT data,mime,name FROM gpm_quick_assets WHERE id=$1',[identifier(id)]);
    if (rows[0]) return rows[0];
  }
  fail('素材找不到了，请刷新素材库',404);
}

async function store(pool,id,name,data) {
  const mime=detect(data);
  if (!mime) fail('请使用 PNG、JPEG、WebP、GIF、HEIC、AVIF 图片或 MP4、MOV 视频');
  if (!name || name.length>180 || /[\\/\x00-\x1f]/.test(name) || sensitive(name)) fail('请修改文件名');
  // Save the media and its attachment together. Identical files share one blob.
  const result=await pool.query(
    'WITH upload AS (INSERT INTO gpm_quick_assets (id,digest,name,mime,data) '+
    'VALUES ($1,$2,$3,$4,$5) ON CONFLICT(digest) DO UPDATE SET digest=excluded.digest RETURNING id), '+
    'attached AS (INSERT INTO gpm_quick_files(draft_id,asset_id) SELECT $6,id FROM upload ON CONFLICT DO NOTHING) '+
    'SELECT id FROM upload',[randomUUID(),digest(data),name,mime,data,identifier(id)]);
  return {id:result.rows[0].id};
}

async function link(pool,input,dir) {
  const id=identifier(input.id), asset=input.assetId;
  if (input.action==='detach') {
    await pool.query('DELETE FROM gpm_quick_files WHERE draft_id=$1 AND asset_id=$2',[id,identifier(asset)]);
    return {ok:true}; // This only removes the reference from this topic.
  }
  if (typeof asset==='string' && png.test(asset)) {
    const original=await load(pool,asset,dir);
    return store(pool,id,original.name,original.data);
  }
  await pool.query('INSERT INTO gpm_quick_files(draft_id,asset_id) VALUES ($1,$2) ON CONFLICT DO NOTHING',[id,identifier(asset)]);
  return {id:asset};
}

// Keep uploads below reverse-proxy body limits. At most two 32 MiB files are staged,
// in memory only, and an incomplete upload never appears in the library.
const uploads=new Map();
function discard(token) {
  clearTimeout(uploads.get(token)?.timer);
  uploads.delete(token);
}
async function upload(pool,req,url) {
  const q=url.searchParams,id=identifier(q.get('id')),token=identifier(q.get('token'));
  const offset=Number(q.get('offset')),size=Number(q.get('size'));
  if (!Number.isInteger(size)||size<24||size>limit) fail('单个素材限 32 MB，较大的文件仍可直接在手机上分享',413);
  if (!Number.isInteger(offset)||offset<0||offset>=size) fail('上传进度无效');
  const chunks=[];
  let n=0;
  for await (const chunk of req) {
    n+=chunk.length;
    if (n>768*1024||offset+n>size) fail('请重新选择文件再上传',413);
    chunks.push(chunk);
  }
  if (!n) fail('不能上传空文件');
  if (!offset) {
    if (uploads.has(token)) discard(token);
    if (uploads.size>=2) fail('还有文件正在上传，请稍后重试',409);
    let name;
    try { name=decodeURIComponent(req.headers['x-quick-name']||''); } catch { fail('素材名称无效'); }
    uploads.set(token,{id,size,name,chunks:[],offset:0});
  }
  const job=uploads.get(token);
  if (!job || job.id!==id || job.size!==size || job.offset!==offset) fail('上传中断，请重新上传',409);
  job.chunks.push(...chunks);
  job.offset+=n;
  clearTimeout(job.timer);
  if (job.offset!==size) {
    job.timer=setTimeout(()=>discard(token),120000);
    job.timer.unref();
    return {offset:job.offset};
  }
  discard(token);
  if (!(await pool.query('SELECT 1 FROM gpm_quick_drafts WHERE id=$1',[id])).rowCount) fail('稿件不存在',404);
  return store(pool,id,job.name,Buffer.concat(job.chunks));
}

async function download(pool,id,dir,res) {
  const {data,mime}=await load(pool,id,dir);
  res.writeHead(200,{'Content-Type':mime,'Content-Length':data.length,'Cache-Control':'private, no-store',
    'X-Content-Type-Options':'nosniff','Content-Disposition':'attachment','Content-Security-Policy':"default-src 'none'; sandbox"});
  res.end(data);
}
module.exports={list,link,upload,download,detect};
