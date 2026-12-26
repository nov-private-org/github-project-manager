// Optional per-image route. Only the user-approved prompt is sent to the provider.
const {execFile}=require('node:child_process');
const {claim,finish}=require('./draft-review');
const model='cogview-3-flash';
function allowed(config,provider) {
  return config?.free===true && Array.isArray(config.freeModels) && config.freeModels.includes(model)
    && Number.isInteger(config.dailyLimit)&&config.dailyLimit>0&&provider?.enabled!==false&&!!provider?.apiKey;
}
async function generate(prompt,apiKey,send=fetch){
  const r=await send('https://open.bigmodel.cn/api/paas/v4/images/generations',{
    method:'POST',redirect:'error',signal:AbortSignal.timeout(100000),
    headers:{Authorization:'Bearer '+apiKey,'content-type':'application/json'},
    body:JSON.stringify({model,prompt,size:'1024x1024',n:1})});
  if(!r.ok) throw Error('生成失败');
  const url=new URL((await r.json()).data[0].url);
  if(url.protocol!=='https:'||url.port||url.username||url.password||
    !['aigc-files.bigmodel.cn','open.bigmodel.cn'].includes(url.hostname)) throw Error('图片来源不在允许范围');
  const response=await send(url,{redirect:'error',signal:AbortSignal.timeout(30000)});
  if(!response.ok) throw Error('下载失败');
  const chunks=[];
  let size=0;
  for await(const chunk of response.body){
    size+=chunk.length;
    if(size>6000000) throw Error('图片过大');
    chunks.push(chunk);
  }
  // The existing Tencent host provides Pillow. Decode only raster JPG/PNG, strip metadata.
  return new Promise((resolve,reject)=>{
    const code='import io,sys; from PIL import Image; im=Image.open(io.BytesIO(sys.stdin.buffer.read()), formats=("JPEG","PNG")); assert max(im.size)<=2048; im.convert("RGB").save(sys.stdout.buffer,"PNG")';
    const child=execFile('python3',['-I','-c',code],{timeout:15000,maxBuffer:5000000,encoding:'buffer'},(err,png)=>{
      if(err) return reject(Error('图像解码失败'));
      resolve(png.toString('base64'));
    });
    child.stdin.on('error',()=>{});
    child.stdin.end(Buffer.concat(chunks));
  });
}
function start(dir,settings,bump) {
  let busy=false;
  async function tick(){
    if(busy) return;
    busy=true;
    try{
      const {config,provider,used}=settings();
      if(!allowed(config,provider)) return;
      const job=claim(dir,'cloud');
      if(!job) return;
      if(used<config.dailyLimit&&await bump(config.dailyLimit)){
        try {job.data=await generate(job.prompt,provider.apiKey);}
        catch {console.warn('免费图生成失败，未切换其他服务');}
      }
      finish(dir,'cloud',job);
    } catch(e) {console.warn('配图队列',e.status||e.name);}
    finally {busy=false;}
  }
  setInterval(tick,15000).unref();
}
module.exports={start,allowed,generate};
