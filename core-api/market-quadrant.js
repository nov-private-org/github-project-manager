'use strict';
// Owner-reviewed estimates only. No external models; no automatic claims of revenue or market share.
const DEFAULT_THRESHOLDS = Object.freeze({saturation:50,annual:600000,revision:0});
const fail=(message,status=400)=>{const error=new Error(message);error.status=status;throw error;};
const object=(v)=>v && typeof v==='object' && !Array.isArray(v);
const bounded=(v,min,max)=>typeof v==='number' && Number.isFinite(v) && v>=min && v<=max;
const exact=(v,keys)=>object(v)&&Object.keys(v).every(k=>keys.includes(k));
const revision=v=>Number.isSafeInteger(v)&&v>=0;
const optionalNumber=(v,min,max)=>v===null || bounded(v,min,max);
function validateSources(v) {
  if(!Array.isArray(v)||v.length>10||new Set(v).size!==v.length)return false;
  return v.every(s=>{
    if(typeof s!=='string'||s.length>2048||s!==s.trim())return false;
    try{const u=new URL(s); return u.protocol==='https:'&&!u.username&&!u.password;}catch{return false;}
  });
}
function assessmentInput(a){
  if(!exact(a,['kind','id','status','saturation','annual','basis','sources','confidence','expectedRevision'])||
    !['module','quest'].includes(a.kind)||typeof a.id!=='string'||!a.id.trim()||a.id.length>200||
    !['assessed','pending','not_applicable'].includes(a.status)||
    !optionalNumber(a.saturation,0,100)||!optionalNumber(a.annual,0,1000000000000)||
    typeof a.basis!=='string'||!a.basis.trim()||a.basis.length>1200||!validateSources(a.sources)||
    !['low','medium','high'].includes(a.confidence)||!revision(a.expectedRevision))fail('评估字段有误；金额单位为人民币元/年，饱和度为0–100，未知请填 null');
  if(a.status==='assessed'&&(a.saturation===null||a.annual===null||a.sources.length===0))fail('已评估必须填写双轴与证据来源；缺证请留待评估');
  if(a.status==='pending'&&a.saturation!==null&&a.annual!==null)fail('待评估不得同时填满两轴；证据补齐后再评估');
  if(a.status==='not_applicable'&&(a.saturation!==null||a.annual!==null))fail('不适用项不得设置坐标');
  return {...a,basis:a.basis.trim()};
}
function thresholdInput(t){
  if(!exact(t,['saturation','annual','expectedRevision'])||!bounded(t.saturation,1,99)||!bounded(t.annual,1,1000000000000)||!revision(t.expectedRevision))fail('阈值有误；饱和度为1–99，年营收门槛必须大于0');
  return t;
}
async function list(pool) {
  const [thresholds,assessments,estimates,summary]=await Promise.all([
    pool.query('SELECT saturation,annual,revision FROM market_quadrant_thresholds WHERE name=\'default\''),
    pool.query('SELECT kind,id,status,saturation,annual,basis,sources,confidence,revision,reviewed_at FROM market_quadrant_assessments ORDER BY kind,id'),
    require('./market-quadrant-ai').listCurrent(pool),
    require('./market-quadrant-ai').summary(pool)
  ]);
  const q=thresholds.rows[0];
  return {estimates,estimation_summary:summary,thresholds:q?{saturation:Number(q.saturation),annual:Number(q.annual),revision:Number(q.revision)}:{...DEFAULT_THRESHOLDS},
    assessments:assessments.rows.map(r=>({...r,saturation:r.saturation===null?null:Number(r.saturation),annual:r.annual===null?null:Number(r.annual),revision:Number(r.revision),currency:'CNY',period:'year'}))};
}
async function save(pool,body,{actor='owner'}={}){
  if(!object(body)||Object.keys(body).length!==1)fail('仅接收一项 assessment 或 thresholds');
  if(Object.hasOwn(body,'assessment')){
    const a=assessmentInput(body.assessment);
    const table=a.kind==='module'?'idea_modules':'quests';
    const exists=await pool.query('SELECT id FROM '+table+' WHERE id=$1',[a.id]);
    if(!exists.rows.length)fail('找不到该灵感或任务',404);
    const p=[a.kind,a.id,a.kind==='module'?a.id:null,a.kind==='quest'?a.id:null,a.status,a.saturation,a.annual,a.basis,JSON.stringify(a.sources),a.confidence,actor.slice(0,200)];
    const base=a.expectedRevision===0
      ? await pool.query(`INSERT INTO market_quadrant_assessments(kind,id,module_id,quest_id,status,saturation,annual,basis,sources,confidence,actor)
          VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) ON CONFLICT(kind,id) DO NOTHING RETURNING revision`,p)
      : await pool.query(`UPDATE market_quadrant_assessments SET status=$5,saturation=$6,annual=$7,basis=$8,sources=$9,confidence=$10,actor=$11,
          revision=revision+1,reviewed_at=now() WHERE kind=$1 AND id=$2 AND module_id IS NOT DISTINCT FROM $3 AND quest_id IS NOT DISTINCT FROM $4 AND revision=$12 RETURNING revision`,[...p,a.expectedRevision]);
    if(!base.rows.length)fail('评估已被其他页面修改，请刷新后重试',409);
  }else if(Object.hasOwn(body,'thresholds')){
    const t=thresholdInput(body.thresholds);
    const r=t.expectedRevision===0
      ? await pool.query(`INSERT INTO market_quadrant_thresholds(name,saturation,annual,actor) VALUES('default',$1,$2,$3)
          ON CONFLICT(name) DO NOTHING RETURNING revision`,[t.saturation,t.annual,actor.slice(0,200)])
      : await pool.query(`UPDATE market_quadrant_thresholds SET saturation=$1,annual=$2,actor=$3,revision=revision+1,updated_at=now()
          WHERE name='default' AND revision=$4 RETURNING revision`,[t.saturation,t.annual,actor.slice(0,200),t.expectedRevision]);
    if(!r.rows.length)fail('阈值已被其他页面修改，请刷新后重试',409);
  }else fail('未知评估请求');
  return list(pool);
}
module.exports={DEFAULT_THRESHOLDS,assessmentInput,thresholdInput,validateSources,list,save};
