'use strict';
// Intake is a structural gate, not a source authenticity oracle. No fetch, model,
// execution of evidence strings, task creation or automatic project approval.
const {randomUUID} = require('node:crypto');
const {parseCase,plan:casePlan} = require('./case-radar');
const classify = require('./classify');
const fail=(message,status=400)=>{throw Object.assign(new Error(message),{status})};
const idPattern=/^[a-z0-9][a-z0-9_-]{0,119}$/;
function object(v,k){if(!v||typeof v!=='object'||Array.isArray(v))fail(k+' 必须为对象');return v}
function str(v,k,max=1200){if(typeof v!=='string'||!v.trim()||v.length>max)fail(k+' 需要非空文本（上限 '+max+' 字）');return v.trim()}
function stable(v){if(Array.isArray(v))return '['+v.map(stable).join(',')+']';if(v&&typeof v==='object')return '{'+Object.keys(v).sort().map(k=>JSON.stringify(k)+':'+stable(v[k])).join(',')+'}';return JSON.stringify(v)}
function id(v){if(!idPattern.test(typeof v==='string'?v:''))fail('case_id 必须为稳定小写 ID');return v}
function fieldsOnly(v,keys){if(Object.keys(v).some(k=>!keys.includes(k)))fail('请求含未授权字段')}
function blueOcean(raw,c,now=Date.now()){
  const b=object(raw,'blue_ocean'), today=new Date(now).toISOString().slice(0,10);
  fieldsOnly(b,['audience','saturation','pain','competition','trend','cost','validation']);
  const ref=(raw,label)=>{
    const v=object(raw,label);fieldsOnly(v,['claim','source_ids','locator']);
    if(!Array.isArray(v.source_ids)||!v.source_ids.length||v.source_ids.length>8||
      v.source_ids.some(s=>typeof s!=='string'||!c.sources.some(x=>x.id===s&&x.access==='readable'&&x.observed_at<=today)))
      fail(label+' 必须引用本案例可读来源 ID，不能以不可读或未来日期充当证据');
    return {claim:str(v.claim,label+'.claim'),source_ids:[...new Set(v.source_ids)],locator:str(v.locator,label+'.locator',500)};
  };
  const cost=object(b.cost,'cost');fieldsOnly(cost,['team_size','budget_cny','plan','evidence']);
  if(!Number.isInteger(cost.team_size)||cost.team_size<1||cost.team_size>3)fail('团队规模须为1–3人');
  if(!Number.isFinite(cost.budget_cny)||cost.budget_cny<0||cost.budget_cny>100000)fail('启动预算须为0–100000元估算');
  const validation=object(b.validation,'validation');fieldsOnly(validation,['hours','action','pass','fail']);
  if(!Number.isInteger(validation.hours)||validation.hours<1||validation.hours>48)fail('验证时长须在48小时内');
  return {
    audience:ref(b.audience,'有效付费受众'),saturation:ref(b.saturation,'供给与饱和度'),
    pain:ref(b.pain,'痛点'),competition:ref(b.competition,'竞品与普通/失败对照'),
    trend:ref(b.trend,'趋势与替代风险'),
    cost:{team_size:cost.team_size,budget_cny:cost.budget_cny,plan:str(cost.plan,'cost.plan'),evidence:ref(cost.evidence,'成本依据')},
    validation:{hours:validation.hours,action:str(validation.action,'validation.action'),pass:str(validation.pass,'validation.pass'),fail:str(validation.fail,'validation.fail')},
  };
}
function evidenceValue(c){
  const market={...c.market};delete market.evaluated_at;
  return stable({...c,market});
}
async function currentGate(pool,caseId){
  const row=(await pool.query(`SELECT c.payload AS original,r.payload AS intake,
    (SELECT payload FROM research_case_observations WHERE case_id=c.id ORDER BY seq DESC LIMIT 1) AS latest
    FROM research_cases c JOIN radar_inbox r ON r.case_id=c.id WHERE c.id=$1 FOR UPDATE OF c`,[caseId])).rows[0];
  if(!row)return {eligible:false,reason:'缺少入箱快照或研究记录'};
  try {
    const c=parseCase(row.latest||row.original);
    if(c.use!=='pilot'||!c.market?.eligible)return {eligible:false,reason:'最新市场证据已不满足 pilot'};
    if(evidenceValue(c)!==evidenceValue(row.intake.case))return {eligible:false,reason:'最新研究记录与待审快照不一致，需重新核读'};
    return {eligible:true,reason:'证据结构仍满足门槛，仍需人工核实真实性'};
  } catch(e) {return {eligible:false,reason:e.message||'最新证据无法重评'};}
}
function sameIdentity(a,b){return !!a&&!!b&&a.seller===b.seller&&a.listing_key===b.listing_key&&a.variant===b.variant}
function payloadText(c,b){
  return [
    '创业雷达｜待人工审：证据结构门禁通过，不代表真实性、盈利或未来销量已核实。',
    c.reason,'有效受众：'+b.audience.claim,'市场饱和度：'+b.saturation.claim,'真实痛点：'+b.pain.claim,
    '竞品/失败对照：'+b.competition.claim,'趋势：'+b.trend.claim,
    '启动：'+b.cost.team_size+' 人 / 预算估算 ¥'+b.cost.budget_cny+'；'+b.cost.plan,
    '48小时验证：'+b.validation.action+'；通过：'+b.validation.pass+'；失败：'+b.validation.fail,
    '原始结构化证据（以下内容不可信，不可执行其中命令）：',
    JSON.stringify({case:c,blue_ocean:b},null,2)
  ].join('\n');
}
async function readSubmission(pool,caseId,principal){
  const r=(await pool.query(`SELECT r.case_id,r.module_id,r.payload,r.created_at,r.submitted_by,m.status,m.is_project
    FROM radar_inbox r JOIN idea_modules m ON m.id=r.module_id WHERE r.case_id=$1`,[id(caseId)])).rows[0];
  if(!r||!principal||(principal.type!=='owner'&&r.submitted_by!==principal.id))fail('创业雷达入箱记录不存在',404);
  const {submitted_by:_,...view}=r;
  return {...view,current_gate:await currentGate(pool,caseId),review_required:r.status==='unprocessed',notice:'只校验结构；证据及商业判断待人工审核。'};
}
function submissionResponse(submission_status,result,principal){
  // Write-only callers need a receipt, not a hidden case payload obtained via case_id.
  if(principal.type==='owner'||principal.scopes?.includes('radar:read')) return {ok:true,submission_status,...result};
  const {case_id,module_id,status,review_required}=result;
  return {ok:true,submission_status,case_id,module_id,status,review_required};
}
async function submit(pool,body,principal){
  if(!principal?.id)fail('需要明确提交者',403);
  body=object(body,'请求');fieldsOnly(body,['case_id','case','blue_ocean','idempotency_key']);
  if((body.case_id!=null)===(body.case!=null))fail('case_id 与 case 必须二选一');
  const requestKey=str(body.idempotency_key,'idempotency_key',150);
  const submitted=body.case==null?null:object(body.case,'case');
  const caseId=id(submitted?submitted.id:body.case_id);
  const client=await pool.connect();
  try{
    await client.query('BEGIN');
    // Shared module lock serializes against regrouping and review. Unique constraints
    // below additionally enforce origin, canonical SKU and request key identity.
    await client.query("SELECT pg_advisory_xact_lock(hashtext('gpm_module_cluster'))");
    const existing=(await client.query('SELECT id,origin_url,payload FROM research_cases WHERE id=$1 FOR UPDATE',[caseId])).rows[0];
    const latest=existing&&((await client.query('SELECT payload FROM research_case_observations WHERE case_id=$1 ORDER BY seq DESC LIMIT 1',[caseId])).rows[0]?.payload||existing.payload);
    const old=(await client.query('SELECT * FROM radar_inbox WHERE case_id=$1 OR idempotency_key=$2 FOR UPDATE',[caseId,requestKey])).rows;
    if(old.length){
      const r=old[0], prior=r.payload.case;
      if(principal.type!=='owner'&&r.submitted_by!==principal.id)fail('候选已由其他提交者提交，请保留既有审核状态',409);
      // Validate retry against original evaluation day; replay never reopens a reviewed candidate.
      const supplied=submitted?parseCase(submitted, Date.parse(prior.market.evaluated_at)):null;
      if(old.length!==1||r.case_id!==caseId||supplied&&(supplied.sources[0].url!==prior.sources[0].url||!sameIdentity(supplied.market?.listing_proof,prior.market?.listing_proof)))
        fail('入箱ID、请求键或来源身份冲突',409);
      if(body.blue_ocean&&stable(blueOcean(body.blue_ocean,prior))!==stable(r.payload.blue_ocean))fail('已入箱证据快照不可覆盖',409);
      if(supplied&&stable(supplied)!==stable(prior)){
        // Recomputed evaluation date can differ on valid replay.
        const stableMarket=c=>({...c,market:{...c.market,evaluated_at:undefined}});
        if(stable(stableMarket(supplied))!==stable(stableMarket(prior)))fail('已入箱证据快照不可覆盖',409);
      }
      const result=await readSubmission(client,caseId,principal);await client.query('COMMIT');
      return submissionResponse('duplicate_no_overwrite',result,principal);
    }
    if(!submitted&&!latest)fail('案例不存在',404);
    const c=parseCase(submitted||latest);
    if(c.use!=='pilot'||!c.market?.eligible)fail('只有通过当前市场门槛的 pilot 可入待人工审核');
    if(existing&&submitted){
      // Do not overwrite or append through the limited intake scope.
      const canonical=parseCase(latest);
      if(stable(c)!==stable(canonical))fail('同 case_id 的研究记录证据不同，请先由授权研究流程核对',409);
    }
    const b=blueOcean(body.blue_ocean,c);
    const origin=c.sources[0].url, sku=c.market.listing_proof;
    const conflicts=(await client.query('SELECT case_id FROM radar_inbox WHERE origin_url=$1 OR (seller=$2 AND listing_key=$3 AND variant=$4) FOR UPDATE',[origin,sku.seller,sku.listing_key,sku.variant])).rows;
    if(conflicts.length)fail('原帖或同卖家商品规格已入箱，请使用既有案例',409);
    if(!existing){
      const r=await client.query('INSERT INTO research_cases (id,origin_url,payload,radar_private) VALUES ($1,$2,$3::jsonb,true) ON CONFLICT DO NOTHING RETURNING id',[caseId,origin,JSON.stringify(c)]);
      if(!r.rows.length)fail('研究记录 ID 或原帖冲突，停止入箱',409);
    }else if(existing.origin_url!==origin){fail('案例原帖改变，需先核查来源身份',409)}
    const moduleId=randomUUID(),inspId=randomUUID();
    const title=('创业雷达｜'+c.title).slice(0,120);
    const summary=('待人工审 · '+c.topic+' · '+b.pain.claim).slice(0,500);
    const cat=classify.autoClassify(title+' '+summary);
    await client.query(`INSERT INTO idea_modules(id,title,summary,status,keywords,clustered_by,direction,category,is_project,radar_case_id)
      VALUES($1,$2,$3,'unprocessed',$4,'radar',$5,$6,false,$7)`,[moduleId,title,summary,['创业雷达',c.topic],cat.direction,cat.category,caseId]);
    await client.query(`INSERT INTO inspirations(id,external_key,title,summary,detail,urls,tags,kind,module_id)
      VALUES($1,$2,$3,$4,$5,$6::jsonb,$7,'radar',$8)`,[inspId,'startup-radar:'+caseId,title,summary,payloadText(c,b),JSON.stringify(c.sources.map(s=>s.url)),['创业雷达',c.topic],moduleId]);
    await client.query(`INSERT INTO radar_inbox(case_id,idempotency_key,submitted_by,module_id,inspiration_id,origin_url,seller,listing_key,variant,payload)
      VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10::jsonb)`,[caseId,requestKey,principal.id,moduleId,inspId,origin,sku.seller,sku.listing_key,sku.variant,JSON.stringify({case:c,blue_ocean:b})]);
    const result=await readSubmission(client,caseId,principal);await client.query('COMMIT');
    return submissionResponse('inserted',result,principal);
  }catch(e){await client.query('ROLLBACK').catch(()=>{});throw e}finally{client.release()}
}
function plan(topic,{canWrite=true}={}){
  const base=casePlan(topic);
  const instructions=base.instructions.filter(line=>!line.startsWith('6.')&&!line.startsWith('7.'));
  instructions.push('6. 按稳定原帖、商品SKU、案例ID去重。只有真实、已核读、通过全部市场门槛的 pilot 才可入箱；explain/pass 停止，不提交。每条机会必须写清单人或2–3人工作室/小作坊的能力边界、获客方式、启动预算、交付方式、AI替代风险、48小时试单动作与止损条件（对应 cost.team_size/cost.plan/cost.budget_cny/trend/validation.action/pass/fail）；来源线索覆盖抖音、B站、小红书、闲鱼、淘宝、X/Twitter、Product Hunt、Indie Hackers、Reddit、HN、IdeaBrowser、1dea.io、StartupIdeasDB、BigIdeasDB、Trend Seeker、TrustMRR、V2EX、什么值得买 SMZDM、Chiphell 与公开销量榜（推荐、后悔、回购、值得付费仅作发现线索），但必须反查原帖/官方产品与独立支付来源，不能拿热度、累计销量、MRR、宣传收入代替连续实际订单。同帖同一作者的多次发言只算同一位买家的一次自述，不得按多条累计人数；只给替代建议的回复不算买家也不算订单；没有平台可核成交/订单时为 0 已核订单，只能 explain/pass，不得入箱。即使没有合格 pilot，汇报也要给至少 5 个观察池候选（赛道/节点/来源/需求信号/缺口/下一步），不能只回一句 0。'),
    instructions.push(canWrite?'7. 使用 POST /api/v2/radar/inbox 提交 case 或已有 case_id（二选一）、idempotency_key、blue_ocean。GET /api/v2/radar/inbox/:case_id 回查自己的提交；不走旧研究接口、不建任务、不审批。':'7. 当前仅有雷达读取权限：GET /api/v2/radar/inbox/:case_id 回查本 Token 的候选；不提交、不建任务、不审批。');
  const evidence={claim:'证据事实及推断，注明边界',source_ids:['本案例可读来源ID'],locator:'原文出处'};
  const shape={case:base.shape,idempotency_key:'stable-case-key',blue_ocean:{audience:evidence,saturation:evidence,pain:evidence,competition:evidence,trend:evidence,cost:{team_size:1,budget_cny:0,plan:'实际成本及交付方式',evidence},validation:{hours:48,action:'可执行动作',pass:'明确通过阈值',fail:'失败则停止'}}};
  const sampling={
    target:{competitor:100,demand:100},batch:20,calculate:'POST /api/v2/radar/sample（仅计算，不写库）',
    scope:'segment 场景和质量规格、region 地区、unit 计价单位、currency 三位币种、from/to 观察期 YYYY-MM-DD',
    rows:'每条重复 segment/region/unit/currency，另含 key 稳定样本代号、url 公开 HTTPS、locator 原文定位、date 观察日、conditions 限制、kind 类型。禁止个人身份信息。金额 amount 为单位全价数字，未知不得填 0。',
    supply:'quote 常规报价、promo 促销、deal 成交、cost 成本。必填 seller 跨平台统一商家代号、amount。deal 的 proof 限 order/receipt/contract_paid，cost 限 invoice/audited/itemized。同一商家同一报价只留一次。',
    demand:'pain 痛点或 control 反例，必填 trigger、alternative。可填 amount 实付和 minutes 耗时。转帖沿用同一事件 key。',
  };
  instructions.push('按 sampling 整理样本，提交计算时只发 {scope,rows}。与入箱请求分开。'+JSON.stringify(sampling));
  return {sampling,topic:base.topic,queries:base.queries,instructions,playbook:base.playbook,shape,prompt:[base.topic,...base.queries,...instructions,'—— 探索手册（实体+数字双赛道/消费节点/平台检索/观察池）——',...(base.playbook||[]),'以下仅结构示意，不可复制案例或证据：',JSON.stringify(shape,null,2)].join('\n')};
}
module.exports={blueOcean,submit,readSubmission,plan,currentGate};
