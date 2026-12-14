// Only the Linux worker opens SSH. No cloud credentials or inbound GPU ports.
const {execFile}=require('node:child_process');
const path=require('node:path');
const fs=require('node:fs');
const home=process.env.REPO_BOARD_HOME||path.join(require('node:os').homedir(),'.repo-board');
const studio='http://127.0.0.1:8899';
const sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms));

async function relay(input) {
  const token=fs.readFileSync(path.join(home,'draft-worker.key'),'utf8').trim();
  const r=await fetch('http://127.0.0.1:8935/api/drafts/worker',{method:'POST',signal:AbortSignal.timeout(20000),
    headers:{'content-type':'application/json','x-repo-board':'1','x-worker':token},body:JSON.stringify(input)});
  if(!r.ok) throw Error('任务失效或被拒绝 '+r.status);
  return r.json();
}
function remote(input) {
  return new Promise((resolve,reject)=>{
    const child=execFile('ssh',['-o','BatchMode=yes','-o','ConnectTimeout=10','ubuntu@110.42.226.78',
      'cd repo-board && node scripts/draft-render.js --relay'],{timeout:60000},(err,out)=>{
      if(err) return reject(Error('同步任务失败'));
      try {resolve(JSON.parse(out));} catch {reject(Error('任务响应异常'))}
    });
    child.stdin.on('error',()=>{});
    child.stdin.end(JSON.stringify(input));
  });
}
async function request(route,body) {
  const r=await fetch(studio+route,{method:body?'POST':'GET',redirect:'error',signal:AbortSignal.timeout(20000),
    headers:{'content-type':'application/json'},body:body?JSON.stringify(body):undefined});
  if(!r.ok) throw Error('本机生图台请求失败');
  return route.endsWith('.png')?Buffer.from(await r.arrayBuffer()):r.json();
}
async function render(job,call=request,wait=sleep) {
  const {prompt,width,height,direction='custom'}=job;
  if(typeof direction!=='string'||!/^[a-z0-9][a-z0-9_-]{0,47}$/.test(direction))throw Error('无效风格');
  const {job:local}=await call('/api/imagegen/gen',{direction,album:'GPM 备稿 '+job.date,
    prompts:[prompt],count:1,width,height});
  const base=local?.items?.[0]?.base;
  if(local?.dir!==direction||typeof base!=='string'||!base||/[\\/]/.test(base)) throw Error('无效生图任务');
  for(let i=0;i<240;i++){
    await wait(5000);
    const item=(await call('/api/imagegen/jobs')).jobs.find(j=>j.id===local.id&&j.key===local.key)?.items?.[0];
    if(!item||item.base!==base||['failed','cancelled'].includes(item.status)) throw Error('生图失败或服务已重启');
    if(item.status==='done'){
      const image=await call('/imagegen/out/'+direction+'/'+encodeURIComponent(base)+'.png');
      if(image.length>5000000) throw Error('生成图片过大');
      return image.toString('base64');
    }
  }
  throw Error('生图超时');
}
async function run(){
  if(process.argv[2]==='--relay'){
    const input=JSON.parse(fs.readFileSync(0,'utf8'));
    console.log(JSON.stringify(await relay(input)));
    return;
  }
  const status=await request('/api/imagegen/directions');
  if(!status.comfy) throw Error('本机 ComfyUI 离线');
  const directions=status.directions.map(({id,name})=>({id,name}));
  if(process.argv[2]==='--check'){
    const {ok}=await remote({action:'ping',directions});
    console.log('self-media-plan',directions.length,'个模板，ComfyUI 在线，SSH 回传通道',ok?'正常':'异常');
    return;
  }
  const spool=path.join(home,'draft-render-result.json');
  if(!fs.existsSync(spool)){
    const {job}=await remote({action:'claim',directions});
    if(!job) return;
    const result={action:'finish',date:job.date,platform:job.platform,id:job.id};
    try {
      if(job.direction&&job.direction!=='custom'&&!directions.some(d=>d.id===job.direction))throw Error('本机缺少该风格');
      result.data=await render(job);
    }
    catch (e){console.error(e.message);}
    fs.mkdirSync(home,{recursive:true,mode:0o700});
    fs.writeFileSync(spool+'.tmp',JSON.stringify(result),{mode:0o600});
    fs.renameSync(spool+'.tmp',spool);
  }
  const reply=await remote(JSON.parse(fs.readFileSync(spool,'utf8')));
  if(reply.ok||reply.expired) fs.unlinkSync(spool);
}
if(require.main===module) run().catch(e=>{console.error(e.message);process.exitCode=1;});
module.exports={render};
