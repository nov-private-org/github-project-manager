'use strict';
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const {createHash} = require('node:crypto');

const integer = v => Number.isSafeInteger(v) && v >= 0;
const name = value => String(value || '').replace(/^workbuddy-ai\//,'').replace(/-sg$/,'');
function match(response, model, rows, account) {
  const id = response?.id;
  if (!account || typeof id !== 'string' || !id.trim() || name(response.model) !== name(model)) return;
  const events = rows.filter(r => r.provider === 'workbuddy-ai' && r.providerAccount === account);
  if (events.length !== 1) return;
  const [r] = events;
  if (r.response_id !== id || r.status !== 200 || r.req !== model ||
      name(r.model) !== name(model) || name(r.served) !== name(model) || r.credits !== 0 || r.cache_write !== 0) return;
  const u = response.usage;
  if (![r.in,r.out,r.cache_read,u?.prompt_tokens,u?.completion_tokens,u?.total_tokens].every(integer)) return;
  if (u.prompt_tokens !== r.in + r.cache_read || u.completion_tokens !== r.out ||
      u.total_tokens !== u.prompt_tokens + u.completion_tokens || !u.total_tokens) return;
  const cached = u.prompt_tokens_details?.cached_tokens;
  if (cached !== undefined && cached !== r.cache_read) return;
  return {input:u.prompt_tokens,output:r.out,cached:r.cache_read,total:u.total_tokens,credits:0,
    receipt:createHash('sha256').update(id).digest('hex')};
}

// Only examine new gateway records. Rotation, incomplete writes or mixed calls
// cannot prove a debit. Never use the response alone as a substitute.
function checkpoint(account, file=path.join(os.homedir(),'.config/magpie/usage.jsonl'), {verifyReadable=false}={}) {
  if (!account) throw Error('缺少计量账号');
  let start;
  if(verifyReadable){
    // QA has no fallback and requires proof of a readable regular receipt
    // source before an upstream request. O_NONBLOCK rejects FIFO surprises.
    const fd=fs.openSync(file,fs.constants.O_RDONLY|fs.constants.O_NONBLOCK);
    try{
      start=fs.fstatSync(fd);
      if(!start.isFile())throw Error('用量回执不是普通文件');
    }finally{fs.closeSync(fd);}
  }else start=fs.statSync(file);
  return (response, model) => {
    const fd = fs.openSync(file,'r');
    try {
      const end = fs.fstatSync(fd);
      const bytes = end.size - start.size;
      if (start.ino !== end.ino || start.dev !== end.dev || bytes <= 0 || bytes > 1024*1024) return;
      const buf = Buffer.alloc(bytes);
      if (fs.readSync(fd,buf,0,bytes,start.size) !== bytes || buf.at(-1) !== 10) return;
      return match(response,model,buf.toString().trim().split('\n').map(s=>JSON.parse(s)),account);
    } finally { fs.closeSync(fd); }
  };
}
module.exports={match,checkpoint};

// The shared database cache may still be warming up after a crash. Keep a
// private local write-ahead marker until the verified usage has been flushed.
function journal(dir=path.join(os.homedir(),'.local/state/gpm-meter')) {
  const marker=path.join(dir,'inflight.json');
  const append=entry=>{
    fs.appendFileSync(path.join(dir,'usage.jsonl'),JSON.stringify(entry)+'\n',{mode:0o600,flush:true});
  };
  return {
    pending(){
      try { fs.statSync(marker);return true; }
      catch(e){if(e.code==='ENOENT')return false;throw e;}
    },
    begin(entry){
      fs.mkdirSync(dir,{recursive:true,mode:0o700});
      fs.writeFileSync(marker,JSON.stringify(entry),{mode:0o600,flag:'wx',flush:true});
    },
    finish(entry){
      append({...entry,state:'verified'});
      fs.unlinkSync(marker);
    },
    hold(entry){append({...entry,state:'unverified'});},
    clear(){
      if(!this.pending())return;
      fs.renameSync(marker,path.join(dir,'unresolved-'+require('node:crypto').randomUUID()+'.json'));
      append({state:'manually-enabled',at:Date.now()});
    }
  };
}
module.exports.journal=journal;
