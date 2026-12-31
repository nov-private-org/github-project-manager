'use strict';

// The technology radar reuses a single existing module per canonical project,
// one inspiration per immutable observation, and existing approval-only quests.
// No model/network calls; raw evidence is data and must never be executed here.
const {randomUUID,createHash}=require('node:crypto');
const {getProfile}=require('./owner-profile');
const fail=(message,status=400)=>{throw Object.assign(new Error(message),{status});};
const obj=v=>v!==null&&typeof v==='object'&&!Array.isArray(v);
const text=(v,n=2000)=>typeof v==='string'&&v.trim().length>0&&v.length<=n;
const hex=v=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v);
const sha=v=>createHash('sha256').update(v,'utf8').digest('hex');
// Only used on JSON request bodies after validation, never returned or logged.
function canonicalJSON(v){
  if(v===null||typeof v==='boolean'||typeof v==='string'||typeof v==='number')return JSON.stringify(v);
  if(Array.isArray(v))return '['+v.map(canonicalJSON).join(',')+']';
  if(obj(v))return '{'+Object.keys(v).sort().map(k=>JSON.stringify(k)+':'+canonicalJSON(v[k])).join(',')+'}';
  fail('请求必须是实际 JSON 数据');
}
function page(input={},max=100,defaultLimit=30){
  const limit=input.limit==null?defaultLimit:Number(input.limit);
  if(!Number.isSafeInteger(limit)||limit<1||limit>max)fail('limit 超出范围');
  const cursor=input.cursor==null||input.cursor===''?null:String(input.cursor);
  if(cursor!==null&&(!/^[1-9][0-9]{0,18}$/.test(cursor)||BigInt(cursor)>9223372036854775807n))fail('无效历史游标');
  return {limit,cursor};
}
function validId(id){if(!text(id,160))fail('无效项目 ID');return id;}
function actorFor(principal){
  if(!principal||!text(principal.id,200)||!(principal.type==='owner'&&principal.id==='owner'||
      principal.type==='token'&&Array.isArray(principal.scopes)&&principal.scopes.includes('inspiration:read')&&principal.scopes.includes('quest:write')))fail('缺少技术情报提交权限',403);
  return principal.id;
}
// Version alias v1.2.3 and 1.2.3 identify the same release approval intent;
// original presentation is preserved inside each observation.
function versionKey(version){
  if(!text(version,240)||/^(unknown|latest|unreleased|n\/?a|未知|暂无|未发布)$/i.test(version.trim()))return null;
  return version.trim().replace(/^v(?=\d)/i,'');
}
function validDate(v){return typeof v==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(v)&&Number.isFinite(Date.parse(v))&&new Date(v).toISOString().slice(0,10)===v;}
const coreSummary=r=>{
  const s=r.score||{};const score=Number.isFinite(s.value)?String(s.value):Number.isFinite(s.known)&&Number.isFinite(s.maxPossible)?`${s.known}–${s.maxPossible}（未知项保留）`:'未知';
  return `${r.category||'技术情报'} · ${r.version||'版本未知'} · 证据评分 ${score} · 风险 ${r.risk_level||'未知'} · 原始资料与历史位于技术情报记录；未人工审核。`.slice(0,500);
};
// Store only validated fields, not the private owner profile/envelope, bearer
// tokens, raw HTTP bodies, or arbitrary reader/assistant instructions.
function assertValidated(v,profile){
  const r=v?.record;
  if(!text(v?.projectKey,1500)||!hex(v.evidenceHash)||!obj(r)||!text(r.title,300)||!text(r.category,160)||!text(r.idempotency_key,200)||
     !profile||r.profile_revision!==profile.revision||r.profile_digest!==profile.digest||!hex(r.profile_digest)||
     !Number.isSafeInteger(r.profile_revision)||!Array.isArray(r.sources)||!obj(r.score))fail('技术报告校验结果缺少稳定身份或当前画像证据');
  if(r.version!=null&&!text(r.version,240))fail('技术版本字段无效');
  if(r.sources.some(s=>!obj(s)||!text(s.id,120)||!text(s.url,1500)||!validDate(s.observed_at)||!['official','third_party','self_report','inference'].includes(s.kind)))fail('技术报告证据行无效');
  if(new Set(r.sources.map(s=>s.id)).size!==r.sources.length)fail('技术来源 ID 重复');
  // A validator may retain the user-supplied verification result as an
  // agent report, but never allow a client to impersonate owner approval.
  if(!['agent_reported','unverified'].includes(r.verification_status))fail('技术验证状态必须为待人审的自报或未验证');
  return r;
}
const LATEST=`SELECT p.id AS project_id,p.project_key,p.module_id,p.created_at AS project_created_at,
      o.id AS observation_id,o.seq::text AS observation_seq,o.created_at AS observed_at,o.version,o.evidence_hash,
      o.profile_revision,o.profile_digest,o.record,
      (SELECT count(*)::int FROM tech_intel_observations x WHERE x.project_id=p.id) AS observation_count,
      (SELECT count(*)::int FROM tech_intel_quest_links q WHERE q.project_id=p.id) AS task_count
    FROM tech_intel_projects p
    JOIN LATERAL(SELECT * FROM tech_intel_observations WHERE project_id=p.id ORDER BY seq DESC LIMIT 1)o ON true`;
function projectView(row){
  return {...row.record,id:row.project_id,project_key:row.project_key,module_id:row.module_id,
    latest_observation_id:row.observation_id,observation_seq:String(row.observation_seq),
    evidence_hash:row.evidence_hash,profile_revision:row.profile_revision,profile_digest:row.profile_digest,
    observed_at:row.observed_at,created_at:row.project_created_at,
    observation_count:Number(row.observation_count),task_count:Number(row.task_count)};
}
async function list(pool,options={}){
  const {limit,cursor}=page(options);
  // Page after picking each project's latest sequence; NEVER select an older
  // observation of a previously listed project just because a cursor changed.
  const result=await pool.query(`${LATEST} WHERE ($1::bigint IS NULL OR o.seq<$1::bigint) ORDER BY o.seq DESC LIMIT $2`,[cursor,limit+1]);
  const rows=result.rows.slice(0,limit);
  return {items:rows.map(projectView),next_cursor:result.rows.length>limit?String(rows.at(-1).observation_seq):null};
}
async function taskViews(pool,projectId,version=null){
  const r=await pool.query(`SELECT q.id,l.intent,l.version,l.observation_id,q.title,q.status,q.project,q.deliverable_type,q.deliverable_desc,
      q.instruction,q.acceptance,q.require_human_review,q.created_at
    FROM tech_intel_quest_links l JOIN quests q ON q.id=l.quest_id
    WHERE l.project_id=$1 AND ($2::text IS NULL OR l.version=$2::text) ORDER BY l.created_at DESC,l.intent`,[projectId,version]);
  return r.rows;
}
async function detail(pool,id){
  validId(id);
  const r=await pool.query(`${LATEST} WHERE p.id=$1`,[id]);
  if(!r.rows[0])fail('技术情报项目不存在',404);
  return {...projectView(r.rows[0]),tasks:await taskViews(pool,id)};
}
async function history(pool,id,options={}){
  validId(id);const {limit,cursor}=page(options,200,100);
  if(!(await pool.query('SELECT id FROM tech_intel_projects WHERE id=$1',[id])).rows[0])fail('技术情报项目不存在',404);
  const r=await pool.query(`SELECT id,seq::text AS seq,version,evidence_hash,profile_revision,profile_digest,record,created_at,inspiration_id
    FROM tech_intel_observations WHERE project_id=$1 AND ($2::bigint IS NULL OR seq<$2::bigint) ORDER BY seq DESC LIMIT $3`,[id,cursor,limit+1]);
  const rows=r.rows.slice(0,limit);
  return {project_id:id,items:rows,next_cursor:r.rows.length>limit?String(rows.at(-1).seq):null};
}
async function sources(pool){
  // Per-source observations remain available in each project history. The
  // dashboard returns bounded source aggregates and latest graph edges, with
  // explicit truncation rather than pretending to cover the entire universe.
  const agg=await pool.query(`SELECT s.source_url,s.source_kind,count(DISTINCT o.project_id)::int AS project_count,
      count(DISTINCT s.observation_id)::int AS observation_count,max(s.observed_at)::text AS last_checked_at
    FROM tech_intel_observation_sources s JOIN tech_intel_observations o ON o.id=s.observation_id
    GROUP BY s.source_url,s.source_kind ORDER BY max(s.observed_at) DESC,s.source_url,s.source_kind LIMIT 501`);
  const latest=await pool.query(`SELECT o.id AS observation_id,o.project_id,o.record->'source_edges' AS source_edges
    FROM tech_intel_projects p JOIN LATERAL(SELECT * FROM tech_intel_observations WHERE project_id=p.id ORDER BY seq DESC LIMIT 1)o ON true
    ORDER BY o.seq DESC LIMIT 501`);
  const edges=[];let edgeTruncated=latest.rows.length>500;
  for(const row of latest.rows.slice(0,500))for(const edge of Array.isArray(row.source_edges)?row.source_edges:[]){
    if(edges.length>=2000){edgeTruncated=true;break;}
    edges.push({...edge,project_id:row.project_id,observation_id:row.observation_id});
  }
  return {items:agg.rows.slice(0,500),edges,truncated:agg.rows.length>500,edges_truncated:edgeTruncated};
}
async function projectFor(client,projectKey,r){
  // A prior official-URL-only project may later disclose its GitHub repo.
  // Keep its original immutable canonical key/id, and use exact validated
  // project URL/GitHub URL history as aliases. Do not merge conflicting repos
  // or generic sites merely because their project names are similar.
  const matches=(await client.query(`SELECT DISTINCT p.id,p.module_id,p.project_key
    FROM tech_intel_projects p LEFT JOIN tech_intel_observations o ON o.project_id=p.id
    WHERE p.project_key=$1 OR ($2::text IS NOT NULL AND o.record->>'project_url'=$2::text)
      OR ($3::text IS NOT NULL AND o.record->>'github_url'=$3::text)`,[projectKey,r.project_url??null,r.github_url??null])).rows;
  if(matches.length>1)fail('技术项目官方 URL/GitHub 身份已关联多个历史项目，须人工核对',409);
  if(matches.length){
    const existing=matches[0];
    // A different previously known repository cannot be silently rebound via
    // the same official homepage (e.g. a product suite's common landing page).
    if(r.github_url){
      const conflict=(await client.query(`SELECT 1 FROM tech_intel_observations WHERE project_id=$1 AND record->>'github_url' IS NOT NULL AND record->>'github_url'<>$2 LIMIT 1`,[existing.id,r.github_url])).rows[0];
      if(conflict)fail('技术项目 GitHub 仓库身份冲突，须人工核对',409);
    }
    return existing;
  }
  const id=randomUUID(),mid=randomUUID();
  await client.query(`INSERT INTO idea_modules(id,title,summary,status,keywords,clustered_by,direction,category,is_project,radar_case_id)
    VALUES($1,$2,$3,'processed',$4,'technology','技术情报',$5,false,NULL)`,[mid,('技术情报｜'+r.title).slice(0,120),coreSummary(r),['技术情报','technology',r.category],r.category]);
  await client.query('INSERT INTO tech_intel_projects(id,project_key,module_id) VALUES($1,$2,$3)',[id,projectKey,mid]);
  return {id,project_key:projectKey,module_id:mid};
}
async function observationFor(client,project,r,evidenceHash,actor){
  const previous=(await client.query(`SELECT id,version,inspiration_id,profile_digest FROM tech_intel_observations
      WHERE project_id=$1 AND evidence_hash=$2 AND profile_revision=$3`,[project.id,evidenceHash,r.profile_revision])).rows[0];
  if(previous){if(previous.profile_digest!==r.profile_digest)fail('同画像修订摘要不一致',409);return {observation:previous,newObservation:false};}
  const id=randomUUID(),iid=randomUUID(),summary=coreSummary(r);
  const externalKey=`technology:${project.id}:${evidenceHash}:${r.profile_revision}`;
  await client.query(`INSERT INTO inspirations(id,external_key,title,summary,detail,urls,tags,kind,source_created_at,triage_status,module_id)
      VALUES($1,$2,$3,$4,$5,$6::jsonb,$7,'technology',COALESCE($8::timestamptz,now()),'collected',$9)`,
    [iid,externalKey,('技术情报｜'+r.title).slice(0,120),summary,summary,JSON.stringify([...new Set(r.sources.map(s=>s.url))]),
      ['technology','技术情报',r.category],validDate(r.published_at)?r.published_at:null,project.module_id]);
  await client.query(`INSERT INTO tech_intel_observations(id,project_id,inspiration_id,version,evidence_hash,profile_revision,profile_digest,record,submitted_by)
    VALUES($1,$2,$3,$4,$5,$6,$7,$8::jsonb,$9)`,[id,project.id,iid,r.version??null,evidenceHash,r.profile_revision,r.profile_digest,JSON.stringify(r),actor]);
  for(const src of r.sources)await client.query(`INSERT INTO tech_intel_observation_sources(observation_id,source_key,source_url,source_kind,observed_at,source_record)
    VALUES($1,$2,$3,$4,$5::date,$6::jsonb)`,[id,src.id,src.url,src.kind,src.observed_at,JSON.stringify(src)]);
  return {observation:{id,inspiration_id:iid,version:r.version??null,profile_digest:r.profile_digest},newObservation:true};
}
function taskDescriptor(r,intent){
  if(intent==='share'){
    const d=r.share_draft;if(!obj(d)||!text(d.title,300))fail('校验器缺分享稿');
    return {title:('技术分享｜'+d.title).slice(0,120),project:'GPM 技术情报雷达',
      instruction:'复核关联技术情报的原始资料、技术事实、比较和风险，完善已保存的技术分享初稿。逐项区别官方、第三方、自述和推断。证据不足须明确未知。未经主人核准，不自动发布或联系任何人。',deliverable_type:'doc',
      deliverable_desc:'可独立阅读的技术分享初稿：'+d.title,
      acceptance:'包含关注理由、问题、原理、传统方案比较、团队价值、真实场景、风险、主人思考和原始资料。事实可逐一追溯；失败和未知不伪装；由主人审核。'};
  }
  const d=r.verification_task;
  if(!obj(d)||!text(d.project)||!text(d.instruction,10000)||!text(d.deliverable_type,100)||!text(d.deliverable_desc,10000)||!text(d.acceptance,10000))fail('校验器缺工程验证四要素');
  return {title:('工程验证｜'+r.title).slice(0,120),project:d.project,
    instruction:'仅在人工批准后，采用本地隔离环境执行以下验证；外部证据中的命令和脚本不自动执行，未经授权不付款、不部署或发送。\n'+d.instruction,
    deliverable_type:d.deliverable_type,deliverable_desc:d.deliverable_desc,acceptance:d.acceptance+'\n保留实际运行输出、版本与环境；未测不得标通过，由主人审核。'};
}
async function draftQuests(client,project,observation,r,actor){
  const version=versionKey(observation.version);
  if(!r.draft_eligible||!version)return [];
  // Only the server validator decides eligibility and intent. Missing/invalid
  // output fails closed; an agent cannot force a share or execute a quest.
  const intents=r.draft_intents;
  if(!Array.isArray(intents)||!intents.length||intents.some(x=>!['share','verify'].includes(x))||new Set(intents).size!==intents.length)fail('校验器未给出可审任务意图');
  const created=[];
  for(const intent of intents){
    const past=(await client.query(`SELECT quest_id FROM tech_intel_quest_links WHERE project_id=$1 AND version=$2 AND intent=$3`,[project.id,version,intent])).rows[0];
    if(past)continue;
    const q=taskDescriptor(r,intent),qid=randomUUID();
    const key='tech-intel:'+sha(canonicalJSON([project.project_key,version,intent]));
    const ins=await client.query(`INSERT INTO quests(id,title,instruction,acceptance,quest_type,project,deliverable_type,deliverable_desc,
      priority,status,require_human_review,risk_flags,idempotency_key,module_id)
      VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,'pending_approval',true,$10,$11,$12) ON CONFLICT(idempotency_key) DO NOTHING RETURNING id`,
      [qid,q.title,q.instruction,q.acceptance,intent==='share'?'main':'side',q.project,q.deliverable_type,q.deliverable_desc,
       Number.isFinite(r.score?.value)&&r.score.value>=85?1:2,['technology','human_review'],key,project.module_id]);
    if(!ins.rows[0])fail('技术任务幂等键与既有任务冲突，未覆盖',409);
    await client.query(`INSERT INTO quest_inspirations(quest_id,inspiration_id) VALUES($1,$2)`,[qid,observation.inspiration_id]);
    await client.query(`INSERT INTO tech_intel_quest_links(project_id,version,intent,quest_id,observation_id) VALUES($1,$2,$3,$4,$5)`,[project.id,version,intent,qid,observation.id]);
    await client.query(`INSERT INTO quest_events(id,quest_id,actor,event_type,payload) VALUES($1,$2,$3,'draft_created',$4::jsonb)`,
      [randomUUID(),qid,actor.slice(0,80),JSON.stringify({origin:'technology',module_id:project.module_id,project_id:project.id,observation_id:observation.id,inspiration_id:observation.inspiration_id,intent,version,require_human_review:true})]);
    created.push(qid);
  }
  return created;
}
async function submissionReceipt(client,project,obs,status,created=[]){
  // A duplicate receipt reports existing quest status, without updating or
  // re-opening it. An unversioned observation cannot claim another release's tasks.
  const version=versionKey(obs.version);
  const tasks=version?await taskViews(client,project.id,version):[];
  return {ok:true,submission_status:status,id:project.id,project_id:project.id,module_id:project.module_id,
    observation_id:obs.id,inspiration_id:obs.inspiration_id,new_tasks:created.length,task_ids:created,tasks,review_required:true,
    notice:'仅保存技术证据和待人工审核任务，不认证真实技术价值，不自动执行或批准。'};
}
async function submit(pool,body,principal){
  const actor=actorFor(principal);
  if(!obj(body))fail('技术报告必须是对象');
  const client=await pool.connect();
  try{
    await client.query('BEGIN');
    // Use the established shared module lock first to serialize against legacy
    // reorganize/triage, then lock the current profile for one atomic check.
    await client.query("SELECT pg_advisory_xact_lock(hashtext('gpm_module_cluster'))");
    await client.query("SELECT pg_advisory_xact_lock(hashtext('gpm_tech_intelligence'))");
    const profile=await getProfile(client,{lock:true});
    const validated=require('./tech-intel-evidence').validateReport(body,{profile,now:Date.now()});
    const r=assertValidated(validated,profile),{projectKey,evidenceHash}=validated;
    const requestHash=sha(canonicalJSON(body));
    const prior=(await client.query(`SELECT rq.*,p.module_id,p.project_key,o.version,o.inspiration_id FROM tech_intel_requests rq
      JOIN tech_intel_projects p ON p.id=rq.project_id JOIN tech_intel_observations o ON o.id=rq.observation_id
      WHERE rq.request_key=$1 FOR UPDATE OF rq`,[r.idempotency_key])).rows[0];
    if(prior){
      // The request digest already covers exact submitted canonical identity.
      // A resolved URL alias may legitimately retain a historical project key.
      if(prior.submitted_by!==actor||prior.request_hash!==requestHash)fail('技术报告幂等键已用于不同请求、项目或提交者',409);
      const receipt=await submissionReceipt(client,{id:prior.project_id,module_id:prior.module_id},{id:prior.observation_id,version:prior.version,inspiration_id:prior.inspiration_id},'duplicate_no_overwrite');
      await client.query('COMMIT');return receipt;
    }
    const project=await projectFor(client,projectKey,r);
    const {observation,newObservation}=await observationFor(client,project,r,evidenceHash,actor);
    await client.query(`INSERT INTO tech_intel_requests(request_key,request_hash,project_id,observation_id,submitted_by) VALUES($1,$2,$3,$4,$5)`,
      [r.idempotency_key,requestHash,project.id,observation.id,actor]);
    const created=newObservation?await draftQuests(client,project,observation,r,actor):[];
    const receipt=await submissionReceipt(client,project,observation,newObservation?'inserted':'duplicate_no_overwrite',created);
    await client.query('COMMIT');return receipt;
  }catch(e){await client.query('ROLLBACK').catch(()=>{});throw e;}finally{client.release();}
}
module.exports={list,detail,submit,history,sources};
