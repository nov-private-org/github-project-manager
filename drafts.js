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
   {date,line,topic,platforms:{平台:文案或三份{style,text}},sources?,cards?,images?} */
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
  if (!keys.length || keys.length>8 || !keys.every(k=>/^[a-z]{2,12}$/.test(k))) throw Error('平台文案需要 1-8 个平台');
  const seen=new Set();
  for (const k of keys) {
    const value=plats[k];
    const variants=typeof value==='string'?[{style:'原稿',text:value}]:value;
    if (!Array.isArray(variants) || (typeof value!=='string' && variants.length!==3) ||
        !variants.every(v=>text(v?.style,24) && text(v.text,2000)) ||
        new Set(variants.map(v=>v.style.trim())).size!==variants.length)
      throw Error('平台「'+k+'」需要单篇旧稿或三种不同风格的文案');
    for (const v of variants) {
      const key=v.text.replace(/\s/g,'');
      if (seen.has(key)) throw Error('平台「'+k+'」文案重复');
      seen.add(key);
    }
  }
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
  fs.writeFileSync(target, doc, { mode: 0o600 });
}
function parseName(n) {
  if (!n.endsWith('.json')) return null;
  const base = n.slice(0,-5);
  const m = base.match(/^([a-z0-9][a-z0-9-]{1,20})-(\d{4}-\d{2}-\d{2})$/);
  if (m) return {line:m[1], date:m[2]};
  if (validDay(base)) return {line:'baxian', date:base};
  return null;
}
function withPolish(dir,base) {
  const issue={...base,platforms:{...base.platforms},methods:{...base.methods},
    sources:[...(base.sources||[])],facts:{},materials:{},models:{}};
  for (const [platform,versions] of Object.entries(base.platforms)) {
    if (base.methods?.[platform]!=='模板') continue;
    const file=path.join(dir,platform,fileOf(base.line,base.date));
    if (!fs.existsSync(file)) continue;
    const part=validate(JSON.parse(fs.readFileSync(file,'utf8')));
    if (part.date!==base.date || part.line!==base.line || part.topic!==base.topic ||
        !Array.isArray(part.platforms[platform]) || !part.model) throw Error('润色稿与素材不一致');
    issue.materials[platform]=versions;
    issue.platforms[platform]=part.platforms[platform];
    issue.methods[platform]='AI';
    issue.models[platform]=part.model;
    issue.facts[platform]=part.facts;
    for (const source of part.sources||[]) {
      if (!issue.sources.some(s=>s.url===source.url)) issue.sources.push(source);
    }
  }
  return validate(issue);
}

function serve(req,res,url,dir,sync,remaining) {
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
  const lines=Object.create(null);
  const daily=path.join(dir,'daily');
  const files=folder=>fs.existsSync(folder)?fs.readdirSync(folder):[];
  for (const n of new Set([...files(dir),...files(daily)])) {
    const meta=parseName(n);
    if (meta && validDay(meta.date) && meta.date<=day) (lines[meta.line]=lines[meta.line]||[]).push(meta.date);
  }
  for (const l of Object.keys(lines)) lines[l].sort().reverse();
  const line=url.searchParams.get('line') || (lines.baxian?'baxian':Object.keys(lines).sort()[0]) || 'baxian';
  const dates=lines[line]||[];
  const selected=url.searchParams.get('date') ?? dates[0];
  if (!selected) return send(200,{today:day,line,lines,dates,sync,remaining,draft:null});
  if (!dates.includes(selected)) return send(404,{error:'当天暂无稿件'});
  const name=fileOf(line,selected);
  const events=require('./draft-feedback').history(dir,selected).filter(e=>e.line===line);
  function load(folder) {
    const file=path.join(folder,name);
    if (!fs.existsSync(file)) return null;
    const raw=validate(JSON.parse(fs.readFileSync(file,'utf8')));
    const d=line==='quick'?{...raw,progress:require('./quick-drafts').status(raw)}:folder===daily?withPolish(folder,raw):raw;
    if (d.line!==line || d.date!==selected || (d.images||[]).some(n=>!/^[a-f0-9]{64}\.png$/.test(n))) throw Error('稿件不完整');
    // 老页面仍可将 platforms 当作字符串表读取。
    const versions={}, platforms={};
    for (const [k,v] of Object.entries(d.platforms)) {
      versions[k]=typeof v==='string'?[{style:'原稿',text:v}]:v;
      platforms[k]=versions[k][0].text;
    }
    const edition=folder===daily?'daily':'original';
    const history=events.filter(e=>e.edition===edition);
    return {...d,versions,platforms,edition,history,images:(d.images||[]).filter(n=>fs.existsSync(path.join(dir,n)))};
  }
  const edition=load(daily), original=load(dir);
  if(line==='video-transcriber'&&edition?.models) edition.reviews=require('./draft-review').summary(dir,{...edition,platforms:edition.versions});
  return send(200,{today:day,line,lines,dates,sync,remaining,draft:edition||original,previous:edition&&original});

}
module.exports={validate,withPolish,validLine,validDay,install,serve,today,digest,normalize,fileOf};
