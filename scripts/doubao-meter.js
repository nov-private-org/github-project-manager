#!/usr/bin/env node
// Pass through CLI output. Keep only task outcome and provider reset metadata.
const {spawn}=require('node:child_process');
const fs=require('node:fs');
const {randomUUID}=require('node:crypto');
const home=require('node:os').homedir();
const {limited,resetAt}=require('../usage-forecast');
const args=process.argv.slice(2);
const flash='person-deepseek-v4-1-flash-261017';
const index=args.indexOf('--model');
if(!args.includes('-p')||index<0||args[index+1]!==flash||args.lastIndexOf('--model')!==index){
  console.error('仅监测显式指定 --model '+flash+' 的 -p 任务');
  process.exit(2);
}
const child=spawn('doubao',args,{stdio:['inherit','pipe','pipe']});
let errors='',output='';
child.stdout.on('data',part=>{process.stdout.write(part);output=(output+part).slice(-65536);});
child.stderr.on('data',part=>{process.stderr.write(part);errors=(errors+part).slice(-8192);});
child.on('error',()=>{process.exitCode=1;});
child.on('close',code=>{
  process.exitCode=code??1;
  let failed=code!==0;
  try{failed||=JSON.parse(output).is_error===true;}catch{}
  const at=Date.now(),refused=failed&&limited(errors+' '+output);
  const row={id:randomUUID(),at,failed,limited:refused,reset:refused?resetAt(errors+' '+output,at):undefined};
  fs.appendFileSync(home+'/.repo-board/doubao-tasks.jsonl',JSON.stringify(row)+'\n',{mode:0o600});
});
