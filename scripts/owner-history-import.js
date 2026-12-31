'use strict';

// stdin only. Default --validate is offline and read-only. The production
// connection is never opened without an explicit operator flag, confirmation
// environment variable and explicitly supplied database URL. No migration or
// implicit default DB resolution is performed by this script.
const fs=require('node:fs');
const {validatedManifest,importIndex}=require('../core-api/owner-history-index');
const LIMIT=64*1024*1024;
function readManifestFromStdin(){
  const chunks=[];let bytes=0;
  const buf=Buffer.alloc(64*1024);
  while(true){
    const n=fs.readSync(0,buf,0,buf.length,null);
    if(!n)break;
    bytes+=n;if(bytes>LIMIT)throw Error('input exceeds 64 MiB');
    chunks.push(Buffer.from(buf.subarray(0,n)));
  }
  return validatedManifest(JSON.parse(Buffer.concat(chunks).toString('utf8')));
}
function summarize(m){
  const statusCounts={};for(const e of m.entries)statusCounts[e.status]=(statusCounts[e.status]||0)+1;
  return {batchId:m.batchId,entries:m.entries.length,coverage:m.coverage,statusCounts};
}
function checkComplete(m){
  const x=m.coverage;
  if(x.readErrors!==0||x.holdUnresolved!==0||
    !Number.isSafeInteger(x.historyRows)||x.historyRows<1||x.historyMatched!==x.historyRows||
    !Number.isSafeInteger(x.boardTasks)||x.boardTasks<1||
    !Number.isSafeInteger(x.boardModules)||x.boardModules<1||
    !Number.isSafeInteger(x.holdRows)||x.holdRows<1||
    !Number.isSafeInteger(x.archiveFiles)||x.archiveFiles<1)throw Error('index coverage is incomplete');
}
async function readback(executor,m){
  const b=await executor.query('SELECT batch_id FROM owner_history_index_batches WHERE batch_id=$1',[m.batchId]);
  if(b.rows[0]?.batch_id!==m.batchId)throw Error('import batch readback missing');
  let matched=0;
  for(let i=0;i<m.entries.length;i+=500){
    const expected=m.entries.slice(i,i+500),keys=expected.map(e=>e.entryKey);
    const r=await executor.query('SELECT entry_key,status,reason,aliases,terms FROM owner_history_index_entries WHERE entry_key=ANY($1::text[])',[keys]);
    const byKey=new Map(r.rows.map(e=>[e.entry_key,e]));
    for(const e of expected){
      const x=byKey.get(e.entryKey);
      if(!x||x.status!==e.status||x.reason!==e.reason||
        JSON.stringify([...x.aliases].sort())!==JSON.stringify([...e.aliases].sort())||
        JSON.stringify([...x.terms].sort())!==JSON.stringify([...e.terms].sort()))throw Error('entry readback mismatch');
      matched++;
    }
  }
  const total=await executor.query('SELECT count(*)::int AS count FROM owner_history_index_entries');
  return {matched,total:total.rows[0]?.count??null};
}
async function main(argv,env=process.env){
  const mode=argv[0]||'--validate';
  if(argv.length>1||!['--validate','--apply'].includes(mode))throw Error('usage: node scripts/owner-history-import.js [--validate|--apply] < PRIVATE_INDEX');
  const m=readManifestFromStdin();
  if(mode==='--validate'){console.log(JSON.stringify({mode:'validate',...summarize(m)}));return;}
  if(env.GPM_OWNER_HISTORY_APPLY!=='YES'||!env.GPM_PG_URL||typeof env.GPM_PG_URL!=='string')
    throw Error('apply requires explicit GPM_OWNER_HISTORY_APPLY=YES and GPM_PG_URL');
  checkComplete(m);
  const pool=require('../core-api/db').createPool(env.GPM_PG_URL);
  try{
    // Existing schema is a prerequisite; no call to migrate().
    await importIndex(pool,m,{isOwner:true});
    const verified=await readback(pool,m);
    console.log(JSON.stringify({mode:'apply',...summarize(m),readback:verified}));
  }finally{await pool.end();}
}
if(require.main===module)main(process.argv.slice(2)).catch(e=>{
  // JSON parse errors and SQL connection errors can include submitted data.
  // Never echo input, SQL arguments, source identifiers or credentials.
  console.error('History import/validation failed:',e.code?String(e.code).slice(0,40):
    ['index coverage is incomplete','apply requires explicit GPM_OWNER_HISTORY_APPLY=YES and GPM_PG_URL',
      'input exceeds 64 MiB','index digest mismatch or duplicate entry'].includes(e.message)?e.message:'invalid input or failed readback');
  process.exitCode=1;
});
module.exports={readback,checkComplete,summarize};
