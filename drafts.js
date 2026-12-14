const fs = require('node:fs');
const path = require('node:path');
const {createHash} = require('node:crypto');

function validDay(s) {
  return typeof s==='string' && /^\d{4}-\d{2}-\d{2}$/.test(s) &&
    Number.isFinite(Date.parse(s)) && new Date(s).toISOString().slice(0,10)===s;
}
const today = () => new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Shanghai'}).format(new Date());
function validate(d) {
  const text=(s,n)=>typeof s==='string' && s.trim().length>0 && s.length<=n;
  if (!validDay(d?.date) || !text(d.topic,48) || !text(d.xueqiu,1800) ||
      !text(d.taoguba,1000) || d.xueqiu===d.taoguba) throw Error('日期、标题或双平台文稿不合要求');
  if (!Array.isArray(d.sources) || !d.sources.length || d.sources.length>8 ||
      !d.sources.every(s=>text(s.name,70) && validDay(s.date) && s.date<=d.date &&
        text(s.url,1024) && /^https:\/\//.test(s.url) && new URL(s.url).hostname))
    throw Error('需要注明 HTTPS 原文网址与发布日期');
  if (!Array.isArray(d.cards) || d.cards.length!==2 || !d.cards.every(c=>
    text(c.title,14) && text(c.unit,23) && text(c.note,22) && text(c.credit,28) &&
    Number.isInteger(c.source) && d.sources[c.source] && Array.isArray(c.rows) &&
    c.rows.length===3 && c.rows.every(r=>Array.isArray(r) && r.length===2 &&
      text(r[0],10) && text(r[1],9)))) throw Error('需要两张含三行数据和来源的配图');
}
const digest=buf=>createHash('sha256').update(buf).digest('hex');
function install(dir,d,blobs) {
  validate(d);
  if (blobs.length!==2 || blobs.some(b=>b.length>3000000 ||
      b.length<24 || b.subarray(0,8).toString('hex')!=='89504e470d0a1a0a' ||
      b.readUInt32BE(16)!==1080 || b.readUInt32BE(20)!==1350)) throw Error('配图尺寸或格式错误');
  fs.mkdirSync(dir,{recursive:true,mode:0o700});
  const images=blobs.map(b=>digest(b)+'.png');
  const doc=JSON.stringify({...d,images},null,2);
  const target=path.join(dir,d.date+'.json');
  if (fs.existsSync(target)) {
    if (fs.readFileSync(target,'utf8')===doc) return;
    throw Error('同日已有稿件，保留已有版本');
  }
  blobs.forEach((b,i)=>fs.writeFileSync(path.join(dir,images[i]),b,{mode:0o600}));
  const tmp=target+'.'+process.pid+'.tmp';
  fs.writeFileSync(tmp,doc,{mode:0o600});
  try {fs.linkSync(tmp,target)} finally {fs.unlinkSync(tmp)}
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
  const dates=(fs.existsSync(dir)?fs.readdirSync(dir):[]).filter(n=>n.endsWith('.json'))
    .map(n=>n.slice(0,-5)).filter(n=>validDay(n) && n<=day).sort().reverse();
  const selected=url.searchParams.get('date') ?? dates[0];
  if (!selected) return send(200,{today:day,dates,draft:null});
  if (!dates.includes(selected)) return send(404,{error:'当天暂无稿件'});
  const draft=JSON.parse(fs.readFileSync(path.join(dir,selected+'.json'),'utf8'));
  validate(draft);
  if (draft.date!==selected || draft.images?.length!==2 ||
      !draft.images.every(n=>/^[a-f0-9]{64}\.png$/.test(n))) throw Error('稿件不完整');
  return send(200,{today:day,dates,draft});
}
module.exports={validate,validDay,install,serve,today,digest};
