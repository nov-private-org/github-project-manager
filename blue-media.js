'use strict';
// Loopback only. Binary inputs bypass the JSON store and are never sent to a provider.
const fs=require('node:fs');
const fsp=require('node:fs/promises');
const os=require('node:os');
const path=require('node:path');
const {spawn}=require('node:child_process');
const {localBypass}=require('./site-gate');
const engine=path.resolve(__dirname,'../video-transcriber/companion');
const python=path.join(engine,'venv/bin/python');
const mib=1024*1024;
const routes={
  '/api/blue/local/read-pdf':{mime:'application/pdf',limit:16*mib,mode:'pdf',timeout:40000},
  '/api/blue/local/transcribe':{mime:'application/octet-stream',limit:150*mib,mode:'audio',timeout:600000},
};
const inUse=new Set();
function invalid(status,message){return Object.assign(new Error(message),{status});}
function allowed(req){
  const h=req.headers;
  return localBypass(req)&&/^(127\.0\.0\.1|localhost)(:\d+)?$/.test(h.host)&&
    h.origin==='http://'+h.host&&h['x-lab-local']==='1'&&
    (!h['sec-fetch-site']||h['sec-fetch-site']==='same-origin');
}
function validate(req,url){
  if(!Object.hasOwn(routes,url)||!allowed(req))throw invalid(403,'文件仅限在本机 GPM 处理');
  if(req.method!=='POST')throw invalid(405,'仅支持 POST');
  const spec=routes[url];
  const length=Number(req.headers['content-length']);
  if(req.headers['content-type']!==spec.mime)throw invalid(415,'文件类型不匹配');
  if(!Number.isSafeInteger(length)||length<1||length>spec.limit)throw invalid(413,'文件为空或超过本机处理上限');
  return {...spec,length};
}
async function receive(req,file,expected){
  const out=await fsp.open(file,'wx',0o600);
  let bytes=0;
  try{
    for await(const block of req){
      bytes+=block.length;
      if(bytes>expected)throw invalid(413,'文件太大');
      await out.writeFile(block);
    }
  }finally{await out.close();}
  if(bytes!==expected)throw invalid(400,'文件传输未完成');
}
async function run(spec,source,output,res){
  const pdf=spec.mode==='pdf';
  if(pdf&&process.platform!=='darwin')throw invalid(503,'PDF 解析需要 Mac 本机组件');
  const binary=pdf?'/usr/bin/swift':python;
  if(!fs.existsSync(binary))throw invalid(503,'缺少本机处理环境，请直接粘贴文字或导入字幕');
  const args=pdf?[path.join(__dirname,'scripts/blue-pdf.swift')]:
    ['-B',path.join(__dirname,'scripts/blue-transcribe.py'),source,output,'--models',path.join(engine,'model'),'--max-seconds','1800'];
  const input=pdf?await fsp.open(source,'r'):null;
  try{
    if(res.destroyed)throw invalid(499,'已取消');
    return await new Promise((resolve,reject)=>{
      const proc=spawn(binary,args,{
        detached:true,stdio:[input?.fd??'ignore','pipe','ignore'],
        env:{PATH:process.env.PATH,HOME:os.homedir(),TMPDIR:os.tmpdir(),LANG:'en_US.UTF-8',PYTHONNOUSERSITE:'1'},
      });
      let bytes=0,issue;
      const chunks=[];
      function stop(error){
        if(issue)return;
        issue=error;
        if(proc.pid&&proc.exitCode===null){
          try{process.kill(-proc.pid,'SIGKILL');}catch{proc.kill('SIGKILL');}
        }
      }
      function cancel(){stop(invalid(499,'已取消'));}
      const timer=setTimeout(()=>stop(invalid(408,'处理超时，请拆成更小的文件')),spec.timeout);
      res.once('close',cancel);
      proc.stdout.on('data',buf=>{
        bytes+=buf.length;
        if(bytes>4*mib)stop(invalid(413,'输出太长，请拆分文件'));
        else chunks.push(buf);
      });
      proc.once('error',()=>{issue=invalid(503,'本机处理组件不可用');});
      proc.once('close',code=>{
        clearTimeout(timer);
        res.off('close',cancel);
        if(issue)return reject(issue);
        if(code!==0)return reject(invalid(422,pdf?'本机无法解析这个 PDF':'转写失败，请检查音轨、时长和本机模型'));
        resolve(Buffer.concat(chunks));
      });
    });
  }finally{if(input)await input.close();}
}
async function serve(req,res,url,json){
  let dir,held;
  try{
    const spec=validate(req,url);
    if(inUse.has(spec.mode))throw invalid(429,'本机正在处理另一个文件，请稍后再试');
    inUse.add(spec.mode);held=spec.mode;
    dir=await fsp.mkdtemp(path.join(os.tmpdir(),'gpm-blue-'));
    const source=path.join(dir,'input'),out=path.join(dir,'captions.srt');
    await receive(req,source,spec.length);
    const result=await run(spec,source,out,res);
    const data=spec.mode==='pdf'?JSON.parse(result.toString('utf8')):{srt:await fsp.readFile(out,'utf8')};
    if(!res.destroyed)json(res,data,data.error?422:200);
  }catch(e){
    if(!res.destroyed&&!res.writableEnded)json(res,{error:e.status?e.message:'本机文件处理未成功'},e.status||500);
  }finally{
    if(held)inUse.delete(held);
    if(dir)await fsp.rm(dir,{recursive:true,force:true}).catch(()=>{});
  }
}
module.exports={serve,validate,allowed};
