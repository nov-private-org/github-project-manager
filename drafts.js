const fs = require('node:fs');
const path = require('node:path');
const {createHash} = require('node:crypto');

function validDay(s) {
  return typeof s==='string' && /^\d{4}-\d{2}-\d{2}$/.test(s) &&
    Number.isFinite(Date.parse(s)) && new Date(s).toISOString().slice(0,10)===s;
}
const validLine = s => typeof s==='string' && /^[a-z0-9][a-z0-9-]{1,20}$/.test(s);
const today = () => new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Shanghai'}).format(new Date());

/* 兼容旧格式（xueqiu/taoguba 顶层字段、无 line）并归一为：
   {date,line,topic,platforms:{平台:文案},sources?,cards?,images?} */
function normalize(d) {
  if (!d || typeof d!=='object') throw Error('稿件不是对象');
  const out = {...d};
  if (!out.line) out.line = 'baxian';
  if (!out.platforms) {
    out.platforms = {};
    if (typeof d.xueqiu==='string') out.platforms.xueqiu = d.xueqiu;
    if (typeof d.taoguba==='string') out.platforms.taoguba = d.taoguba;
    delete out.xueqiu; delete out.taoguba;
  }
  return out;
}
function validate(raw) {
  const d = normalize(raw);
  const text=(s,n)=>typeof s==='string' && s.trim().length>0 && s.length<=n;
  if (!validDay(d?.date) || !validLine(d?.line) || !text(d.topic,48)) throw Error('日期、条线或标题不合要求');
  const plats = d.platforms;
  if (!plats || typeof plats!=='object') throw Error('缺少平台文案');
  const keys = Object.keys(plats);
  if (!keys.length || keys.length>8 || !keys.every(k=>/^[a-z]{2,12}$/.test(k) && text(plats[k],2000)))
    throw Error('平台文案需要 1-8 个、每篇 2000 字内');
  if (new Set(keys.map(k=>plats[k])).size < keys.length) throw Error('不同平台文案不能完全相同');
  if (d.sources!=null && (!Array.isArray(d.sources) || d.sources.length>8 ||
      !d.sources.every(s=>text(s.name,70) && validDay(s.date) && s.date<=d.date &&
        text(s.url,1024) && /^https:\/\//.test(s.url) && new URL(s.url).hostname)))
    throw Error('出处需要注明 HTTPS 原文网址与发布日期');
  if (d.cards!=null && (!Array.isArray(d.cards) || d.cards.length!==2 || !d.cards.every(c=>
    text(c.title,14) && text(c.unit,23) && text(c.note,22) && text(c.credit,28) &&
    Number.isInteger(c.source) && d.sources && d.sources[c.source] && Array.isArray(c.rows) &&
    c.rows.length===3 && c.rows.every(r=>Array.isArray(r) && r.length===2 &&
      text(r[0],10) && text(r[1],9))))) throw Error('配图卡需要两张含三行数据和来源');
  return d;
}
const digest=buf=>createHash('sha256').update(buf).digest('hex');
const fileOf=(line,date)=>line==='baxian'?date+'.json':line+'-'+date+'.json';
function install(dir,raw,blobs) {
  const d = validate(raw);
  const imgs = blobs||[];
  if (d.cards && imgs.length!==2) throw Error('数据卡稿件需要两张配图');
  if (imgs.some(b=>b.length>3000000 ||
      b.length<24 || b.subarray(0,8).toString('hex')!=='89504e470d0a1a0a')) throw Error('配图格式错误');
  if (d.cards && imgs.some(b=>b.readUInt32BE(16)!==1080 || b.readUInt32BE(20)!==1350)) throw Error('数据卡配图尺寸需 1080×1350');
  fs.mkdirSync(dir,{recursive:true,mode:0o700});
  const images=imgs.map(b=>digest(b)+'.png');
  const doc=JSON.stringify({...d,images},null,2);
  const target=path.join(dir,fileOf(d.line,d.date));
  if (fs.existsSync(target)) {
    if (fs.readFileSync(target,'utf8')===doc) return;
    throw Error('同日同线已有稿件，保留已有版本');
  }
  imgs.forEach((b,i)=>fs.writeFileSync(path.join(dir,images[i]),b,{mode:0o600}));
  const tmp=target+'.'+process.pid+'.tmp';
  fs.writeFileSync(tmp,doc,{mode:0o600});
  try {fs.linkSync(tmp,target)} finally {fs.unlinkSync(tmp)}
}
function parseName(n) {
  if (!n.endsWith('.json')) return null;
  const base = n.slice(0,-5);
  const m = base.match(/^([a-z0-9][a-z0-9-]{1,20})-(\d{4}-\d{2}-\d{2})$/);
  if (m) return {line:m[1], date:m[2]};
  if (validDay(base)) return {line:'baxian', date:base};
  return null;
}
function serve(req,res,url,dir) {
  const send=(code,obj)=>{
    res.writeHead(code,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store'});
    res.end(JSON.stringify(obj));
  };
  if (req.method!=='GET') return send(405,{error:'仅支持读取'});
  if (url.pathname.startsWith('/drafts/images/')) {
    const name=url.pathname.slice('/drafts/images/'.length);
    if (!/^[a-f0-9]{64}\.png$/.test(name) || !fs.existsSync(path.join(dir,name)))
      return send(404,{error:'未找到配图'});
    const file=fs.readFileSync(path.join(dir,name));
    res.writeHead(200,{'Content-Type':'image/png','Cache-Control':'private, max-age=86400',
      'X-Content-Type-Options':'nosniff'});
    return res.end(file);
  }
  if (req.headers['x-repo-board']!=='1') return send(403,{error:'请从工作台访问'});
  const day=today();
  const lines={};
  for (const n of (fs.existsSync(dir)?fs.readdirSync(dir):[])) {
    const meta=parseName(n);
    if (meta && meta.date<=day) (lines[meta.line]=lines[meta.line]||[]).push(meta.date);
  }
  for (const l of Object.keys(lines)) lines[l].sort().reverse();
  const line=url.searchParams.get('line') || (lines.baxian?'baxian':Object.keys(lines).sort()[0]) || 'baxian';
  const dates=lines[line]||[];
  const selected=url.searchParams.get('date') ?? dates[0];
  if (!selected) return send(200,{today:day,line,lines,dates,draft:null});
  if (!dates.includes(selected)) return send(404,{error:'当天暂无稿件'});
  const draft=validate(JSON.parse(fs.readFileSync(path.join(dir,fileOf(line,selected)),'utf8')));
  if (draft.date!==selected || (draft.images||[]).some(n=>!/^[a-f0-9]{64}\.png$/.test(n))) throw Error('稿件不完整');
  return send(200,{today:day,line,lines,dates,draft});
}
module.exports={validate,validLine,validDay,install,serve,today,digest,normalize,fileOf};
