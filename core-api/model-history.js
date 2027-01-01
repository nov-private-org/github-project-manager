'use strict';
const {device}=require('./inbox-processing');

function sanitize(state) {
  return ['gpm','vt'].flatMap(app=>(state[app]?.log||[]).slice(-300).map(r=>({
    app,device,at:r.at,model:r.model,kind:r.kind,status:r.status,
    input:r.input,output:r.output,total:r.total,credits:r.credits
  })));
}

async function publish(pool,read){
  if(!read)return;
  const rows=sanitize(await read());
  await pool.query(`INSERT INTO model_history_snapshots(device,records) VALUES($1,$2::jsonb)
    ON CONFLICT(device) DO UPDATE SET records=excluded.records,updated_at=now()`,[device,JSON.stringify(rows)]);
}

async function list(pool,read){
  const snapshots=await pool.query('SELECT device,records,updated_at FROM model_history_snapshots');
  const local=read?sanitize(await read()):null;
  const logs=snapshots.rows.filter(s=>!local||s.device!==device).flatMap(s=>s.records);
  if(local)logs.push(...local);
  const inbox=await pool.query(`SELECT c.request_id,c.stage,c.provider,c.model,c.channel,c.outcome,c.created_at,
    c.audit,c.inspiration_id,left(i.title,64) AS title
    FROM inbox_conversions c JOIN inspirations i ON i.id=c.inspiration_id ORDER BY c.created_at DESC LIMIT 500`);
  return {logs:logs.sort((a,b)=>b.at-a.at),inbox:inbox.rows,
    updated:Object.fromEntries(snapshots.rows.map(r=>[r.device,r.updated_at]))};
}
module.exports={publish,list,sanitize};
