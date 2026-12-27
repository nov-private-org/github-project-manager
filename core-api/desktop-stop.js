'use strict';
const {spawn}=require('node:child_process');
const {createInterface}=require('node:readline');
const path=require('node:path');
const {verifyTurn}=require('./blue-history');

const script=path.join(__dirname,'../scripts/codex-stop.swift');
const known=new Set(['permission','offline','available','working','hidden','idle','focus','control','changed','requested','invalid']);
function desktop(action,pair,check=async()=>false){
  if(process.platform!=='darwin')return Promise.resolve('offline');
  return new Promise(resolve=>{
    const args=[script,action];
    if(pair)args.push(pair.title);
    const proc=spawn('/usr/bin/swift',args,{stdio:['pipe','pipe','ignore'],
      env:{HOME:process.env.HOME,PATH:'/usr/bin:/bin',TMPDIR:process.env.TMPDIR,LANG:'en_US.UTF-8'}});
    let completed=false,checking=false;
    const timer=setTimeout(()=>finish('timeout'),14000);
    function finish(state){
      if(completed)return;
      completed=true;
      clearTimeout(timer);
      proc.stdin.end();
      if(state==='timeout')proc.kill();
      resolve(state);
    }
    proc.once('error',()=>finish('offline'));
    proc.stdin.on('error',()=>{});
    const lines=createInterface({input:proc.stdout});
    lines.on('line',async line=>{
      if(line==='ready' && action==='stop' && !checking){
        checking=true;
        const valid=await check().catch(()=>false);
        if(!completed)proc.stdin.end(valid?'confirm\n':'abort\n');
      }else if(known.has(line))finish(line);
    });
    lines.on('close',()=>finish('unavailable'));
  });
}
async function interrupt(pair,turnId,live,bridge=desktop,verify=verifyTurn){
  // A button press is a request only. Final status must come from the journal.
  const current=async()=>await live()&&await verify(pair,turnId)&&await live();
  if(!await current())return 'changed';
  return bridge('stop',pair,current);
}
module.exports={desktop,interrupt};
