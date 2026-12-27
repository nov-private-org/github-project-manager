'use strict';
// Only paired threads, public assistant messages and execution counters.
// Never relay prompts, reasoning, commands, results of tools or local file paths.
const fs=require('node:fs');
const fsp=require('node:fs/promises');
const path=require('node:path');
const os=require('node:os');
const {createInterface}=require('node:readline');
const {session}=require('./local-codex');
const home=path.join(os.homedir(),'.local/share/gpm-codex');
const registry=path.join(home,'runs.json');
const workspace=path.resolve(__dirname,'../../competitor-flow');
const uuid=/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/;
const clock=()=>Math.floor(Date.now()/1000);
function validate(rows) {
  if(!Array.isArray(rows)||!rows.length||rows.length>20)throw Error('配对数量错误');
  for(const field of ['slot','slug','title','questId','threadId']){
    if(new Set(rows.map(row=>row[field])).size!==rows.length)throw Error('发现重复配对');
  }
  return rows.map(({slot,slug,title,threadId,questId,brief,verificationTurn})=>{
    if(!Number.isInteger(slot)||slot<1||slot>20||!/^[a-z][a-z0-9-]{0,34}$/.test(slug)||
       typeof title!=='string'||!title.startsWith(String(slot).padStart(2,'0')+' ')||title.length>96||
       !uuid.test(threadId)||!uuid.test(questId)||typeof brief!=='string'||brief.length>200||
       /[\r\n\u0000]/.test(title+brief))throw Error('无效配对');
    return {slot,slug,title,threadId,questId,brief,...(uuid.test(verificationTurn)?{verificationTurn}:{})};
  });
}
function registration(){
  if(process.platform!=='darwin'||!fs.existsSync(registry))return [];
  const info=fs.lstatSync(registry);
  if(!info.isFile()||info.uid!==process.getuid()||(info.mode&0o077)||info.size>64000)throw Error('配对文件应为当前用户私有');
  return validate(JSON.parse(fs.readFileSync(registry,'utf8')));
}
function clean(value,max=240){
  return String(value||'')
    .replace(/[\u0000-\u0008\u000b-\u001f\u007f\u200b-\u200f\u202a-\u202e\u2066-\u2069]/g,'')
    .replace(/[\uE000-\uF8FF][^\n]*?[\uE000-\uF8FF]/g,'')
    .replace(/\x60{3}[\s\S]*?\x60{3}/g,'[代码略]')
    .replace(/!?\[([^\]\n]{1,160})\]\([^\n]*?\)/g,'$1')
    .replace(/(?:[a-z]+:\/{2}|\/(?:Users|home|private|var|tmp|Volumes)\/|~\/)[^\s，。；、）]+/gi,'[地址略]')
    .replace(/(?:bearer\s+|(?:sk-|gh[pousr]_|github_pat_|xox[baprs]-))[a-z0-9._-]+/ig,'[已隐藏]')
    .replace(/(?:密钥|口令|密码|password|secret|api[-_ ]?key|cookie|authorization|access[_-]?token)\s*[:=：]\s*[^\n，。]+/ig,'[已隐藏]')
    .replace(/[a-z0-9_/+=-]{35,}|[\w.+-]+@[\w.-]+\.[a-z]{2,}|\b1[3-9]\d{9}\b/ig,'[已隐藏]')
    .replace(/[*#\x60]/g,'').replace(/\n{3,}/g,'\n\n').trim().slice(0,max);
}
function quota(limits,at){
  if(!limits||(limits.limit_id||limits.limitId)!=='codex')return null;
  const periods=[limits.primary,limits.secondary].filter(Boolean).map(w=>({
    minutes:w.window_minutes??w.window_duration_mins??w.windowDurationMins,
    remaining:100-(w.used_percent??w.usedPercent),reset:w.resets_at??w.resetsAt,
  }));
  if(!periods.length||periods.some(w=>!Number.isFinite(w.remaining)||w.remaining<0||w.remaining>100||!Number.isFinite(w.minutes)))return null;
  return {at,periods};
}
const initial=()=>({turns:[],total:0,quota:null,tokens:null});
function project(state,entry){
  const p=entry.payload;
  if(!p||!['event_msg','response_item'].includes(entry.type))return;
  const at=Math.floor(Date.parse(entry.timestamp)/1000);
  if(!Number.isFinite(at))return;
  const event=entry.type==='event_msg';
  if(event&&p.type==='task_started'&&uuid.test(p.turn_id)){
    const previous=state.turns.at(-1);
    if(previous?.id===p.turn_id)return;
    if(previous?.status==='running')previous.status='unknown';
    state.turns.push({id:p.turn_id,startedAt:p.started_at||at,updatedAt:at,completedAt:null,status:'running',actions:0,steps:[],result:''});
    state.total++;
    if(state.turns.length>12)state.turns.shift();
    return;
  }
  const t=state.turns.at(-1);
  if(!t||(p.turn_id&&p.turn_id!==t.id))return;
  if(event&&p.type==='token_count'){
    const info=p.info?.total_token_usage;
    if(info&&[info.input_tokens,info.cached_input_tokens,info.output_tokens].every(n=>Number.isSafeInteger(n)&&n>=0)){
      state.tokens={input:info.input_tokens,cached:info.cached_input_tokens,output:info.output_tokens};
    }
    state.quota=quota(p.rate_limits,at)||state.quota;
    return;
  }
  if(t.status!=='running')return;
  // Only project the receipt ID. A user's message must never enter the monitoring snapshot.
  if(!event&&p.type==='message'&&p.role==='user'&&Array.isArray(p.content)){
    const marker=p.content.find(c=>c.type==='input_text')?.text?.match?.(/^【GPM 派单 ([0-9a-f-]{36})】\n/);
    if(marker&&uuid.test(marker[1]))t.deliveryId=marker[1];
    return;
  }
  if(event&&(p.type==='task_complete'||p.type==='turn_aborted')){
    t.status=p.type==='turn_aborted'?'interrupted':(p.error?'failed':'completed');
    t.completedAt=p.completed_at||at;
    t.updatedAt=t.completedAt;
    if(!t.result&&t.status==='completed')t.result=clean(p.last_agent_message,960);
  }else if(!event&&p.type==='message'&&p.role==='assistant'&&['commentary','final_answer'].includes(p.phase)){
    const message=clean(p.content?.filter?.(c=>c.type==='output_text').map(c=>c.text).join('\n'),p.phase==='final_answer'?960:260);
    if(!message||message.startsWith('::'))return;
    if(p.phase==='final_answer')t.result=message;
    else if(message!==t.steps.at(-1)?.message){
      t.steps.push({at,message});
      if(t.steps.length>16)t.steps.shift();
    }
    t.updatedAt=at;
  }else if(!event&&['function_call','custom_tool_call','web_search_call','local_shell_call'].includes(p.type)){
    t.actions++;t.updatedAt=at;
  }
}
async function resolveRecord(rpc,pair){
  const {thread}=await rpc.call('thread/read',{threadId:pair.threadId,includeTurns:false});
  if(thread.id!==pair.threadId||thread.name!==pair.title||path.resolve(thread.cwd)!==workspace)throw Error('会话身份已变化');
  const dir=await fsp.realpath(path.join(process.env.CODEX_HOME||path.join(os.homedir(),'.codex'),'sessions'));
  const file=await fsp.realpath(thread.path);
  if(!file.startsWith(dir+path.sep)||!path.basename(file).endsWith(pair.threadId+'.jsonl'))throw Error('会话位置不匹配');
  return file;
}
function reader(file){
  let offset=0,inode,modified,state=initial();
  return async ()=>{
    const fd=await fsp.open(file,fs.constants.O_RDONLY|fs.constants.O_NOFOLLOW);
    try{
      const stat=await fd.stat();
      if(!stat.isFile()||stat.uid!==process.getuid())throw Error('会话不可读');
      if(inode!==stat.ino||stat.size<offset||(stat.size===offset&&stat.mtimeMs!==modified)){
        offset=0;state=initial();inode=stat.ino;
      }
      modified=stat.mtimeMs;
      if(stat.size===offset)return state;
      // Wait for the newline in case the writer is halfway through a UTF-8 record.
      const last=Buffer.alloc(1);
      await fd.read(last,0,1,stat.size-1);
      if(last[0]!==10)return state;
      const stream=fd.createReadStream({start:offset,end:stat.size-1,autoClose:false});
      const next=structuredClone(state);
      for await(const line of createInterface({input:stream,crlfDelay:Infinity})){
        if(!line||line.length>1024*1024||!/"(?:event_msg|response_item)"/.test(line.slice(0,160)))continue;
        try{project(next,JSON.parse(line));}catch{ /* unfamiliar event */ }
      }
      offset=stat.size;state=next;
      return state;
    }finally{await fd.close();}
  };
}
async function openReaders(rows){
  const rpc=session(workspace);
  try{
    await rpc.init();
    const result=new Map();
    for(const pair of rows){
      try{result.set(pair.threadId,reader(await resolveRecord(rpc,pair)));}catch{ /* other paired jobs stay available */ }
    }
    return result;
  }finally{rpc.close();}
}
async function verifyTurn(pair,turnId){
  const rpc=session(workspace);
  try{
    await rpc.init();
    await resolveRecord(rpc,pair);
    const {data}=await rpc.call('thread/turns/list',{threadId:pair.threadId,sortDirection:'desc',limit:1,itemsView:'notLoaded'});
    // A second reader can report "interrupted" for an unloaded live turn.
    return data[0]?.id===turnId&&data[0].completedAt==null;
  }finally{rpc.close();}
}
module.exports={clock,home,registry,registration,validate,uuid,quota,clean,project,initial,reader,openReaders,verifyTurn,resolveRecord,workspace};
