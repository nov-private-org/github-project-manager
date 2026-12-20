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

function forecast(records,limit){
  if(!Number.isFinite(limit))return;
  const samples=[...records.values()].filter(r=>r.completeUsage&&r.calls?.length&&r.calls.every(c=>
    c.model==='workbuddy-ai/deepseek-v4.1-flash'&&c.total>0&&c.ok!==false));
  if(!samples.length)return;
  const avg=samples.reduce((n,row)=>n+row.usage.total,0)/samples.length;
  return {samples:samples.length,average:Math.round(avg),videos:Math.floor(limit/avg)};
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
