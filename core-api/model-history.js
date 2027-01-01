'use strict';


function sanitize(state) {
  return ['gpm','vt'].flatMap(app=>(state[app]?.log||[]).slice(-300).map(r=>({
    app,device:r.device,at:r.at,model:r.model,kind:r.kind,status:r.status,
    request:r.request,purpose:r.purpose,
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
    c.audit,c.inspiration_id,left(i.title,64) AS title,left(q.title,100) AS task_title,
    i.module_id,left(m.title,80) AS module_title,
    (SELECT jsonb_agg(jsonb_build_object('id',t.id,'title',left(t.title,100),'status',t.status) ORDER BY t.created_at DESC)
     FROM quest_inspirations qi JOIN quests t ON t.id=qi.quest_id
     WHERE qi.inspiration_id=i.id AND (q.id IS NULL OR t.id=q.id)) AS tasks
    FROM inbox_conversions c JOIN inspirations i ON i.id=c.inspiration_id
    LEFT JOIN idea_modules m ON m.id=i.module_id
    LEFT JOIN quests q ON q.id=(c.audit->>'taskId')
    ORDER BY c.created_at DESC,c.request_id,c.inspiration_id LIMIT 2000`);
  markLegacyCandidates(logs,inbox.rows);
  return {logs:logs.sort((a,b)=>b.at-a.at),inbox:inbox.rows,
    updated:{shared:new Date().toISOString()}};
}
// Pre-ID receipts are only hints, never a verified join or a new usage entry.
function markLegacyCandidates(logs,rows) {
  const old=logs.filter(r=>r.app==='gpm'&&!r.request&&!r.purpose&&r.status===200&&r.total>0);
  const receipts=rows.filter(c=>c.audit?.receiptHash&&c.stage==='脱敏试跑');
  const matches=(r,c)=>r.kind===c.provider&&r.device===c.audit.device&&r.model===c.model&&
    ['input','output','total','credits'].every(k=>r[k]!=null&&r[k]===c.audit.usage?.[k])&&
    Math.abs(Date.parse(c.created_at)-r.at)<60000;
  for(const r of old){
    const candidates=receipts.filter(c=>matches(r,c));
    if(candidates.length===1&&logs.filter(l=>l.app==='gpm'&&matches(l,candidates[0])).length===1)
      r.candidate=candidates[0].request_id;
  }
}
module.exports={list,sanitize,markLegacyCandidates};
