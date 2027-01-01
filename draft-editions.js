const fs=require('node:fs');
const path=require('node:path');
const {validDay,digest}=require('./drafts');
const {sensitive}=require('./draft-feedback');
const formats={bili:'B站',wechat:'公众号',xhs:'小红书',toutiao:'今日头条',toutiaoVideo:'今日头条',baijia:'百家号',baijiaVideo:'百家号',douyin:'抖音',youtube:'YouTube',x:'X'};
const videos=new Set(['bili','toutiaoVideo','baijiaVideo','douyin','youtube']);
const fail=(message,status=400)=>{throw Object.assign(new Error(message),{status})};
function copy(title,body){
  if(typeof title!=='string'||!title.trim()||title.length>120||typeof body!=='string'||!body.trim()||body.length>20000||sensitive(title+'\n'+body))fail('检查标题、正文长度和敏感信息');
  return {title:title.trim(),body:body.trim()};
}
function post(id,title,body){
  const result=copy(title,body);
  if(id==='youtube'&&(result.title.length>100||Buffer.byteLength(result.body)>5000||/[<>]/.test(result.title+result.body)))fail('请检查 YouTube 标题和说明');
  if(id==='x'&&Array.from(result.body).reduce((n,c)=>n+(c.codePointAt(0)<=255?1:2),0)>280)fail('请缩短 X 正文至 280 个加权字符以内');
  return result;
}
function validate(data,original,read){
  const {date,source,hashes,items}=data;
  if(!validDay(date)||original?.index!==2||!original.verifiedAt||original.text!==source||
    !Array.isArray(hashes)||hashes.length!==3||JSON.stringify(hashes)!==JSON.stringify(original.slots.map(s=>s.image)))
    fail('请先核对当日小红书 C 稿和三张原图');
  if(!Array.isArray(items)||![8,10].includes(items.length)||new Set(items.map(x=>x.id)).size!==items.length||Object.keys(formats).slice(0,items.length).some(id=>!items.some(i=>i.id===id)))fail('请提供六平台八份或八平台十份成品');
  const files=new Map();
  function file(name,video=false){
    if(typeof name!=='string'||!(video?/^[a-z0-9_-]+\.mp4$/i:/^[a-z0-9_-]+\.png$/i).test(name))fail('文件名错误');
    if(!files.has(name)){
      const buf=read(name);
      if(buf.length>64*1024*1024||buf.length<32||(video?buf.toString('ascii',4,8)!=='ftyp':buf.subarray(0,8).toString('hex')!=='89504e470d0a1a0a'))fail('素材格式或大小不符');
      files.set(name,buf);
    }
    return name;
  }
  const entries=items.map(({id,platform,title,body,guide,cover,images,video,script})=>{
    if(!Object.hasOwn(formats,id)||platform!==formats[id]||typeof guide!=='string'||!guide.trim())fail('平台信息不完整');
    const item={id,platform,...post(id,title,body),guide,cover:file(cover),status:'待审核'};
    if(videos.has(id)){
      if(typeof script!=='string'||!script.trim())fail('缺少讲解稿');
      return {...item,video:file(video,true),script};
    }
    if(!Array.isArray(images)||images.length!==3)fail('图文稿请提供三张图片');
    item.images=images.map(n=>file(n));
    if(id==='xhs'&&(title+'\n\n'+body!==source||cover!==images[0]||images.some((n,i)=>digest(files.get(n))+'.png'!==hashes[i])))fail('原稿或图片发生变化');
    return item;
  });
  if(sensitive(JSON.stringify(entries)))fail('素材包含敏感信息');
  return {files,payload:{source,hashes,items:entries}};
}
async function install(pool,folder){
  const data=JSON.parse(fs.readFileSync(path.join(folder,'manifest.json'),'utf8'));
  const day=data.date;
  if(!validDay(day))fail('无效日期');
  const response=await fetch('http://127.0.0.1:8935/api/drafts?line=video-transcriber&date='+day,{headers:{'x-repo-board':'1'},redirect:'error'});
  if(!response.ok)fail('请检查本机备稿中心');
  const {draft}=await response.json();
  if(draft?.date!==day||draft.line!=='video-transcriber'||draft.edition!=='daily')fail('日稿不存在');
  const state=draft.reviews?.xiaohongshu;
  const latest=draft.history.find(e=>e.platform==='xiaohongshu'&&e.index===2&&['edit','apply','verified','approved'].includes(e.kind));
  if(latest&&latest.text!==data.source)fail('有更新的 C 稿，请先核对');
  const {files,payload}=validate(data,state,n=>fs.readFileSync(path.join(folder,n)));
  const client=await pool.connect();
  try{
    await client.query('BEGIN');
    const inserted=await client.query('INSERT INTO draft_editions(day,payload) VALUES($1,$2) ON CONFLICT DO NOTHING',[day,payload]);
    if(!inserted.rowCount){
      const {rows:[old]}=await client.query('SELECT payload FROM draft_editions WHERE day=$1 FOR UPDATE',[day]);
      const additions=payload.items.filter(i=>['x','youtube'].includes(i.id));
      if(old.payload.items.length!==8||additions.length!==2||old.payload.source!==payload.source||
         JSON.stringify(old.payload.hashes)!==JSON.stringify(payload.hashes))fail('已有成品或原稿已变化，未覆盖',409);
      const existing=await client.query('SELECT name,content FROM draft_edition_assets WHERE day=$1',[day]);
      for(const {name,content} of existing.rows){
        if(!files.get(name)?.equals(content))fail('已有素材变化，未覆盖',409);
        files.delete(name);
      }
      const extra=new Set(additions.flatMap(i=>[i.cover,...(i.images||[i.video])]));
      if([...files.keys()].some(name=>!extra.has(name)))fail('不能修改已有平台素材',409);
      old.payload.items.push(...additions);
      await client.query('UPDATE draft_editions SET payload=$1,revision=revision+1 WHERE day=$2',[old.payload,day]);
    }
    for(const [name,content] of files)await client.query('INSERT INTO draft_edition_assets(day,name,content) VALUES($1,$2,$3)',[day,name,content]);
    await client.query('COMMIT');
    return {day,items:payload.items.length,assets:files.size};
  }catch(err){await client.query('ROLLBACK');throw err}finally{client.release()}
}
async function desk(pool,day,change){
  if(!validDay(day))fail('无效日期');
  const {rows:[entry]}=await pool.query('SELECT payload,revision FROM draft_editions WHERE day=$1',[day]);
  if(!entry){if(change)fail('没有成品',404);return null}
  const {payload,revision}=entry;
  if(!change)return {...payload,revision};
  const item=payload.items.find(x=>x.id===change.id);
  if(!item||!['待审核','需修改','已审阅'].includes(change.status))fail('无效审阅操作');
  if(revision!==change.revision)fail('稿件已更新，请重新打开后核对',409);
  const next=post(item.id,change.title,change.body);
  const edited=next.title!==item.title||next.body!==item.body;
  if(typeof change.comment!=='string'||change.comment.length>800||sensitive(change.comment))fail('请检查意见内容');
  Object.assign(item,next,{comment:change.comment,status:edited?'待审核':change.status});
  const result=await pool.query('UPDATE draft_editions SET payload=$1, revision=revision+1 WHERE day=$2 AND revision=$3',[payload,day,revision]);
  if(!result.rowCount)fail('稿件已更新，请重新打开后核对',409);
  return {...payload,revision:revision+1};
}
function bytes(range,size){
  if(!range)return [0,size-1];
  const m=/^bytes=(\d*)-(\d*)$/.exec(range);
  if(!m||(!m[1]&&!m[2]))return null;
  const a=m[1]?Number(m[1]):Math.max(0,size-Number(m[2]));
  const b=m[1]&&m[2]?Math.min(size-1,Number(m[2])):size-1;
  return a<=b?[a,b]:null;
}
async function asset(pool,req,res,day,name){
  if(!validDay(day)||!name.match(/^[a-z0-9_-]+\.(mp4|png)$/i))fail('无效素材',404);
  const keys=[day,name];
  const {rows:[row]}=await pool.query('SELECT octet_length(content) AS size FROM draft_edition_assets WHERE day=$1 AND name=$2',keys);
  if(!row)fail('素材不存在',404);
  const range=req.headers.range,span=bytes(range,row.size);
  if(!span){res.writeHead(416,{'Content-Range':'bytes */'+row.size});return res.end()}
  const [a,b]=span;
  const headers={'Accept-Ranges':'bytes','Content-Type':name.endsWith('.mp4')?'video/mp4':'image/png','Content-Length':b-a+1,'Cache-Control':'private, max-age=3600','X-Content-Type-Options':'nosniff'};
  if(range)headers['Content-Range']='bytes '+a+'-'+b+'/'+row.size;
  const data=req.method==='HEAD'?null:(await pool.query('SELECT substring(content FROM $3::int FOR $4::int) AS data FROM draft_edition_assets WHERE day=$1 AND name=$2',[...keys,a+1,b-a+1])).rows[0].data;
  res.writeHead(range?206:200,headers);
  res.end(data);
}
module.exports={install,desk,asset,bytes,validate};
if(require.main===module){
  const pool=require('./core-api/db').createPool();
  install(pool,process.argv[2])
    .then(console.log).catch(e=>{console.error(e.status?e.message:'入库失败，请检查文件、数据库和迁移',e.code||'');process.exitCode=1}).finally(()=>pool.end());
}
