const fs=require('node:fs');
const path=require('node:path');
const os=require('node:os');
const {execFile}=require('node:child_process');
const dir=path.join(os.homedir(),'.config','magpie');

const count=n=>Number.isFinite(n)&&n>=0;
function usageRows(){
  let fd;
  try{
    fd=fs.openSync(path.join(dir,'usage.jsonl'),'r');
    const size=fs.fstatSync(fd).size;
    const tail=Buffer.alloc(Math.min(size,128*1024));
    fs.readSync(fd,tail,0,tail.length,size-tail.length);
    return tail.toString().split('\n').flatMap(line=>{
      try{return [JSON.parse(line)];}catch{return [];}
    });
  }catch{return [];}
  finally{if(fd!==undefined)fs.closeSync(fd);}
}

// These are gateway measurements, not an invoice. Never attribute another caller's balance delta.
function meter(response,model,started,rows=usageRows(),end=Date.now()){
  const usage=response?.usage||{};
  const candidates=rows.filter(r=>r?.provider==='workbuddy-ai' && r.req===model &&
    Date.parse(r.t)>=started-2000 && Date.parse(r.t)<=end+1000);
  const matches=response?.id?candidates.filter(r=>r.response_id===response.id):[];
  const row=matches.length===1?matches[0]:null;
  const result={ms:end-started};
  if(row && count(row.in)&&count(row.out)){
    result.input=row.in+(row.cache_read||0);
    result.output=row.out;
    result.cached=row.cache_read||0;
    result.total=result.input+result.output;
    if(count(row.credits))result.credits=row.credits;
  }else if(count(usage.prompt_tokens)&&count(usage.completion_tokens)){
    result.input=usage.prompt_tokens;
    result.output=usage.completion_tokens;
    result.total=usage.total_tokens??(result.input+result.output);
    result.cached=usage.prompt_tokens_details?.cached_tokens;
  }
  return result;
}

function totals(calls){
  if(!calls?.length)return;
  const known=calls.filter(c=>count(c.total));
  const sum=(rows,key)=>rows.reduce((n,c)=>n+c[key],0);
  return {attempts:calls.length,measured:known.length,total:sum(known,'total'),
    credits:calls.every(c=>count(c.credits))?sum(calls,'credits'):null};
}
function rollup(records){
  const tracked=[...records.values()].map(r=>r.usage).filter(Boolean);
  return {videos:tracked.length,attempts:tracked.reduce((n,r)=>n+r.attempts,0),
    measured:tracked.reduce((n,r)=>n+r.measured,0),total:tracked.reduce((n,r)=>n+r.total,0)};
}

// Repeated runs cost tokens, but must not turn one video into many independent samples.
function forecast(calls,remaining){
  const runs=new Map(),groups=new Map();
  for(const c of calls){
    if(c.model!=='workbuddy-ai/deepseek-v4.1-flash')continue;
    if(!runs.has(c.run))runs.set(c.run,[]);
    runs.get(c.run).push(c);
  }
  for(const rows of runs.values()){
    const {item,chars,complete}=rows[0];
    const label=[item.duration>0?(item.duration<=600?'≤10 分钟':item.duration<=1800?'10–30 分钟':'>30 分钟'):'时长未知',
      chars>0?(chars<=3000?'≤3千字':chars<=10000?'3千–1万字':'>1万字'):'字数未知'].join(' · ');
    if(!groups.has(label))groups.set(label,{label,videos:new Map(),failed:0,missing:0,unfinished:0,extra:0});
    const g=groups.get(label);
    const cost=rows.reduce((n,c)=>n+(c.total||0),0);
    g.failed+=rows.filter(c=>c.ok===false).length;
    const missing=rows.filter(c=>!(c.total>0)).length;
    g.missing+=missing;
    if(!complete||missing||rows.some(c=>c.ok==null)||!rows.some(c=>c.ok)){
      g.unfinished++;
      g.extra+=cost;
      continue;
    }
    const v=g.videos.get(item.id)||[];
    v.push(cost);
    g.videos.set(item.id,v);
  }
  const minimum=5;
  const buckets=[...groups.values()].map(({label,videos,failed,missing,unfinished,extra})=>{
    const samples=videos.size;
    const result={label,samples,failed,missing,unfinished};
    if(samples<minimum||missing||label.includes('未知')||!count(remaining))return result;
    const costs=[...videos.values()].map(v=>v.reduce((n,c)=>n+c,0)/v.length+extra/samples).sort((a,b)=>a-b);
    result.low=Math.floor(remaining/costs.at(-1));
    result.high=Math.floor(remaining/costs[0]);
    return result;
  });
  return {minimum,buckets:buckets.sort((a,b)=>a.label.localeCompare(b.label,'zh-CN'))};
}

// Other providers also write quotas.json, so its mtime cannot establish WorkBuddy freshness.
async function currentQuota(read,force=false,refresh=refreshQuota){
  const cached=read();
  if(!force&&cached.asOf&&Date.now()-cached.asOf<300000)return cached;
  await refresh(force);
  return read();
}
let pending, last=0;
async function refreshQuota(force=false){
  const cli=process.platform==='darwin'?'/Applications/magpie.app/Contents/MacOS/magpie':path.join(os.homedir(),'.local','bin','magpie');
  if(!fs.existsSync(cli))return;
  if(pending)return pending;
  if(!force&&Date.now()-last<300000)return;
  last=Date.now();
  pending=new Promise(resolve=>{
    execFile(cli,['quota','workbuddy-ai','--json'],
      {timeout:10000,maxBuffer:256*1024},()=>resolve());
  });
  try{await pending;}finally{pending=null;}
}
module.exports={meter,totals,rollup,forecast,refreshQuota,currentQuota};
