// Only the bound desktop can send jobs over the deployment SSH connection.
const {execFile}=require('node:child_process');
const fs=require('node:fs');
const {pipeline}=require('node:stream');
const host='ubuntu@110.42.226.78';
const ssh=['-o','BatchMode=yes','-o','StrictHostKeyChecking=yes','-o','ConnectTimeout=8',host];
const asr=['/usr/bin/curl','--noproxy','*','-fsS','--max-time','1200','-F','file=@-','http://127.0.0.1:8910/transcribe'];
function run(bin,args,input){
  return new Promise((resolve,reject)=>{
    const child=execFile(bin,args,{timeout:1350000,maxBuffer:16*1024*1024},(error,out)=>{
      if(error)return reject(Error('云端任务未确认'));
      try{resolve(JSON.parse(out));}catch{reject(Error('云端返回格式错误'));}
    });
    pipeline(input,child.stdin,err=>{if(err)reject(Error('云端传输中断'));});
  });
}
function transcribe(file){
  const stream=fs.createReadStream(file);
  return process.platform==='darwin'?run('ssh',[...ssh,asr.join(' ')],stream):run(asr[0],asr.slice(1),stream);
}
async function inboxImage(name){
  if(!/^[a-f0-9]{24}\.(?:jpg|jpeg|png|webp)$/i.test(name))throw Error('无效图片');
  const {stdout}=await require('node:util').promisify(execFile)('ssh',
    [...ssh,'curl --noproxy "*" --max-time 12 -fsS http://127.0.0.1:8935/inbox-attachment/'+name],
    {encoding:'buffer',timeout:22000,maxBuffer:12*1024*1024});
  return stdout;
}
function remote(body){
  return run('ssh',[...ssh,'cd repo-board && node video-cloud.js'],require('node:stream').Readable.from([JSON.stringify(body)]));
}
async function receive(){
  const body=JSON.parse(fs.readFileSync(0,'utf8'));
  const c=require('./video-ledger').settings();
  if(c.device!=='cloud'||body.tag!==c.tag)throw Error();
  if(body.action==='transcript'){
    const url=require('./video').cleanUrl(body.url);
    if(!url||require('./public-video').identify(url))throw Error();
    const {stdout}=await require('node:util').promisify(execFile)(require('node:os').homedir()+'/vt-cloud/venv/bin/python',
      ['-B',__dirname+'/scripts/video_source.py','text',url],{timeout:1300000,maxBuffer:16*1024*1024});
    const result=JSON.parse(stdout);
    if(result.kind!=='text'||!result.text?.trim())throw Error();
    return result;
  }
  if(!['inboxVideo','inboxProgress'].includes(body.action)||body.attachment)throw Error();
  const result=await fetch('http://127.0.0.1:8935/api/video',{method:'POST',
    headers:{'Content-Type':'application/json','x-repo-board':'1'},body:JSON.stringify(body)});
  if(!result.ok)throw Error();
  return result.json();
}
if(require.main===module)receive().then(r=>process.stdout.write(JSON.stringify(r))).catch(()=>{process.exitCode=1;});
module.exports={remote,transcribe,inboxImage};
