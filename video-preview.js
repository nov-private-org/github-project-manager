// The browser never supplies a CDN URL. Keep signed URLs in memory only.
const {randomUUID}=require('node:crypto');
const {execFile}=require('node:child_process');
const {promisify}=require('node:util');
const https=require('node:https');
const {pipeline}=require('node:stream');
const {cleanUrl}=require('./video');
const tickets=new Map();
function allowed(url,bili){
  const u=new URL(url);
  const suffixes=bili?['bilivideo.com','bilivideo.cn']:['douyinvod.com','douyin.com','bytecdn.cn','douyinpic.com','byteimg.com'];
  return u.protocol==='https:'&&!u.username&&!u.password&&!u.port&&suffixes.some(h=>u.hostname.endsWith('.'+h));
}
let resolving=0;
async function issue(owner,input){
  const source=cleanUrl(input);
  if(!source||!/^https:\/\/(www\.bilibili\.com|b23\.tv|www\.douyin\.com|v\.douyin\.com)\//.test(source)||resolving>=3)throw Error();
  const bili=/bilibili\.com|b23\.tv/.test(new URL(source).hostname);
  for(const [id,t] of tickets){
    if(t.exp<Date.now())tickets.delete(id);
    else if(t.owner===owner&&t.source===source)return {id};
  }
  if(tickets.size>=128)throw Error();
  const dir=process.platform==='darwin'?__dirname+'/../video-transcriber/companion':require('node:os').homedir()+'/vt-cloud';
  resolving++;
  try{
    const {stdout}=await promisify(execFile)(dir+'/venv/bin/python',['-B',__dirname+'/scripts/video_source.py','preview',source],{timeout:40000,cwd:dir,maxBuffer:131072});
    const {url}=JSON.parse(stdout);
    if(!allowed(url,bili))throw Error();
    const id=randomUUID();
    tickets.set(id,{url,owner,source,bili,exp:Date.now()+30*60000});
    return {id};
  }finally{resolving--;}
}
function serve(owner,id,req,res){
  const t=tickets.get(id),range=req.headers.range;
  const fail=()=>{if(!res.headersSent)res.writeHead(502);res.end();};
  if(!t||t.owner!==owner||t.exp<Date.now()||!owner||req.headers['sec-fetch-site']==='cross-site'){
    res.writeHead(404);return res.end();
  }
  if(range&&!/^bytes=(?:\d{1,16}-\d{0,16}|-\d{1,16})$/.test(range)){res.writeHead(416);return res.end();}
  const upstream=https.get(t.url,{timeout:20000,headers:{Referer:t.bili?'https://www.bilibili.com/':'https://www.douyin.com/',
    'User-Agent':'Mozilla/5.0',...(range?{Range:range}:{})}},r=>{
    if(![200,206].includes(r.statusCode)||! /^(video\/mp4|application\/octet-stream)(;|$)/i.test(r.headers['content-type']||'')){
      r.destroy();tickets.delete(id);return fail();
    }
    const headers={'Content-Type':'video/mp4','Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff','Cross-Origin-Resource-Policy':'same-origin'};
    for(const k of ['content-length','content-range','accept-ranges'])if(r.headers[k])headers[k]=r.headers[k];
    res.writeHead(r.statusCode,headers);
    pipeline(r,res,()=>{});
  });
  upstream.on('timeout',()=>upstream.destroy(Error())).on('error',fail);
  res.once('close',()=>upstream.destroy());
}
module.exports={issue,serve,allowed};
