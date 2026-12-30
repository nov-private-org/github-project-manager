// Isolated network check, or a production round via the authenticated workspace route.
// No raw listings, query links, credentials or user data go to CI logs.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {setTimeout as wait} from 'node:timers/promises';
import {createRunner} from '../core-api/rental-runs.mjs';

const live=process.argv.includes('--production');
const dir=live ? null : fs.mkdtempSync(path.join(os.tmpdir(),'gpm-rent-'));
async function run(){
  let state;
  if(live){
    const cfg=JSON.parse(fs.readFileSync(path.join(os.homedir(),'.repo-board/settings.json'),'utf8'));
    if(!cfg.accessPass)throw Error('Production login unavailable');
    const auth=Buffer.from((cfg.gateUser||'board')+':'+cfg.accessPass).toString('base64');
    const api=async method=>{
      const r=await fetch('https://gpm.quads.ltd/api/rental/runs',{method,redirect:'error',
        signal:AbortSignal.timeout(15000),headers:{authorization:'Basic '+auth,'x-repo-board':'1'}});
      if(!r.ok)throw Error('Production HTTP '+r.status);
      return r.json();
    };
    const before=await api('GET');
    if(before.active)throw Error('Another round is active');
    await api('POST');
    state=async()=>{
      const data=await api('GET');
      if(!data.active && data.runs[0]?.started===before.runs[0]?.started)throw Error('No new report');
      return data;
    };
  }else{
    const runner=createRunner(dir);
    runner.start();
    state=()=>runner.state();
  }
  const end=Date.now()+20*60*1000;
  while(Date.now()<end){
    const data=await state();
    if(data.error)throw Error(data.error);
    if(data.active){await wait(5000);continue;}
    const report=data.runs[0];
    if(!report?.provider?.startsWith('公开直连')||report.platforms.length<15)throw Error('Incomplete report');
    for(const p of report.platforms){
      if(p.collected!==p.pending+p.rejected+p.duplicate)throw Error('Invalid counters');
      console.log(JSON.stringify({platform:p.name,calls:p.calls,collected:p.collected,rejected:p.rejected,
        pending:p.pending,duplicate:p.duplicate,tokens:p.modelTokens,results:p.queries.map(q=>
          [q.region,q.directError||'已提取',q.indexError||q.error||'',q.collected])}));
    }
    const count=report.platforms.filter(p=>p.collected).length;
    console.log('有详情的平台 '+count+' / '+report.platforms.length);
    if(count<15)process.exitCode=2;
    return;
  }
  throw Error('Rental round timed out');
}
try{await run();}finally{if(dir)fs.rmSync(dir,{recursive:true,force:true});}
