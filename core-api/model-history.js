'use strict';


function sanitize(state) {
  return ['gpm','vt'].flatMap(app=>(state[app]?.log||[]).slice(-300).map(r=>({
    app,device:r.device,at:r.at,model:r.model,kind:r.kind,status:r.status,
    input:r.input,output:r.output,total:r.total,credits:r.credits
  })));
}

async function list(pool,read){
  // Both servers mount the same route journal. Read it once, without the host cache.
  const shared=await pool.query(`SELECT jsonb_build_object('gpm',jsonb_build_object('log',body#>'{gpm,log}'),
    'vt',jsonb_build_object('log',body#>'{vt,log}')) AS state FROM
    (SELECT convert_from(decode(content,'base64'),'UTF8')::jsonb AS body FROM blobs
     WHERE key='model-routes.private.json' AND encoding='base64') journal`);
  const logs=sanitize(shared.rows[0]?.state ?? (read?await read():{}));
  const inbox=await pool.query(`SELECT c.request_id,c.stage,c.provider,c.model,c.channel,c.outcome,c.created_at,
    c.audit,c.inspiration_id,left(i.title,64) AS title,left(q.title,100) AS task_title
    FROM inbox_conversions c JOIN inspirations i ON i.id=c.inspiration_id
    LEFT JOIN quests q ON q.id=(c.audit->>'taskId')
    ORDER BY c.created_at DESC,c.request_id,c.inspiration_id LIMIT 2000`);
  return {logs:logs.sort((a,b)=>b.at-a.at),inbox:inbox.rows,
    updated:{shared:new Date().toISOString()}};
}
module.exports={list,sanitize};
