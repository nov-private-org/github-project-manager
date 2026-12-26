// The only remote command is a one-shot request to start the already installed LaunchAgent.
const fs=require('node:fs');
const path=require('node:path');
const os=require('node:os');
const {randomUUID}=require('node:crypto');
const {execFileSync}=require('node:child_process');
const folder=path.join(os.homedir(),'.local/share/competitor-flow/inbox');
const requestFile=path.join(os.homedir(),'.repo-board/inbox-request.json');
const read=file=>{try{return JSON.parse(fs.readFileSync(file,'utf8'));}catch{return {};}};
function write(file,value){
  const tmp=file+'.'+randomUUID();
  fs.writeFileSync(tmp,JSON.stringify(value),{flag:'wx',mode:0o600});
  fs.renameSync(tmp,file);
}
function retryInfo(url,index){
  const id=url?.match(/^https:\/\/www\.bilibili\.com\/video\/(BV\w{10})(?:\?p=(\d+))?$/);
  const key=id?id[1]+(id[2]?'-p'+id[2]:''):url?.match(/^https:\/\/www\.douyin\.com\/video\/(\d+)$/)?.[1];
  const record=index?.get(key);
  if(record?.hasSummary&&record?.hasText)return record.saved?'已有总结，等待收件箱同步':'已总结，等待私仓归档';
  if(record?.hasSummary)return '已有笔记，原文未确认，等待重新读取';
  if(record?.hasText){
    const reason=record.calls?.at(-1)?.reason;
    const detail=['请求超时','格式未通过复查'].includes(reason)?' · '+reason:'';
    return '已转写，等待续做总结'+detail;
  }
  if(url?.startsWith('https://v.douyin.com/'))return '抖音短链尚未匹配到转写，等待重新读取';
  return '尚未确认转写结果，等待重新读取';
}
function status(index){
  const data=read(path.join(folder,'status.json'));
  let running=false;
  if(data.running&&Number.isInteger(data.pid)&&data.pid>0){
    try{process.kill(data.pid,0);running=true;}catch{}
  }
  const result={running,failed:!!data.error||!!data.running&&!running,time:data.time};
  if(typeof data.error_detail==='string'&&data.error_detail)result.errorDetail=data.error_detail.slice(0,200);
  for(const key of ['added','recorded','distilled','pending','synced','retry','model_calls']){
    if(Number.isSafeInteger(data[key]))result[key]=data[key];
  }
  result.recent=(data.recent||[]).slice(0,40).filter(r=>Number.isSafeInteger(r.at)&&
    ['视频链接','视频补证','链接','图片','视频','音频','富文本','文字'].includes(r.kind)&&
    ['已记录','待重试','已蒸馏','已同步','视频已归档','视频未读取','未取得作品'].includes(r.stage)).map(({at,kind,stage,text,urls,thumbs,version,retryAt})=>({
      at,kind,stage,retryAt:Number.isSafeInteger(retryAt)?retryAt:0,
      text:stage==='待重试'&&kind==='视频补证'?retryInfo(urls?.[0],index):typeof text==='string'?text.slice(0,450):'',
      active:running&&!!version&&version===data.active,
      urls:(urls||[]).filter(u=>typeof u==='string'&&/^https:\/\//.test(u)).slice(0,20),
      thumbs:(thumbs||[]).filter(t=>typeof t==='string'&&t.length<=200000&&t.startsWith('/9j/')&&/^[a-zA-Z0-9+/=]+$/.test(t)).slice(0,24)
    }));
  if(running&&typeof data.step==='string')result.step=data.step.slice(0,60);
  return result;
}
function start(){
  if(process.platform!=='darwin')throw Error('请在 Mac 启动收件箱');
  if(!status().running)execFileSync('/bin/launchctl',['kickstart','gui/'+process.getuid()+'/local.competitor-flow.feishu-inbox'],{stdio:'ignore',timeout:4000});
}
function unfinished(){
  try{return require('./idea-library').unfinished(folder);}catch{return [];}
}
function ideas(){
  try{return require('./idea-library').library(folder);}catch{return null;}
}
function snapshot(c,index){
  const r=read(requestFile);
  if(c.device==='desktop')return {...status(index),ideas:ideas(),unfinished:unfinished(),ack:r.ack};
  return r.tag===c.tag?{request:r.request,at:r.at}:{};
}
let lastAutoKick=0,lastManualKick=0;
function handle(c,peer,check,index){
  if(c.device==='desktop'){
    if(check){
      if(Date.now()-lastManualKick>4000){
        lastManualKick=Date.now();
        try{start();}catch{}
      }
      return {...status(index),ideas:ideas(),local:true,starting:true};
    }
    const st=status(index);
    // 队列有未处理的新素材或上次中断时，后台空闲即自动拉起（90 秒冷却防重复），不再把错误留给用户点按钮
    const hasDueNew=(st.pending||0)-(st.retry||0)>0;
    if(!st.running&&(hasDueNew||st.failed)&&Date.now()-lastAutoKick>90000){
      lastAutoKick=Date.now();
      try{start();st.starting=true;}catch{st.starting=false;}
    }
    return {...st,ideas:ideas(),local:true,starting:!!st.starting};
  }
  const offline=!peer?.at||Date.now()-peer.at>300000;
  const remote={...peer?.inbox};
  if(offline){
    remote.running=false;
    remote.recent=remote.recent?.map(row=>({...row,active:false}));
  }
  const r=snapshot(c);
  const queued=r.request&&r.request!==remote.ack&&Date.now()-r.at<3600000;
  if(check&&!queued&&!remote.running)write(requestFile,{tag:c.tag,request:randomUUID(),at:Date.now()});
  return {...remote,local:false,queued:!!(queued||check&&!remote.running),offline};
}
function receive(c,peer){
  const {request,at}=peer.inbox||{};
  if(c.device!=='desktop'||!/^[-a-f0-9]{36}$/.test(request)||!(Math.abs(Date.now()-at)<3600000)||read(requestFile).ack===request)return;
  start();
  write(requestFile,{ack:request});
  return true;
}
module.exports={retryInfo,snapshot,handle,receive,folder};
