'use strict';

// Structural evidence validation, not network verification or task execution.
// Reports, locators, share drafts and reported commands are untrusted data.
const { createHash } = require('node:crypto');
const net = require('node:net');
const WEIGHTS = Object.freeze({innovation:15,engineering_value:20,performance:15,compatibility:15,ecosystem:15,potential:10,relevance:10});
const CATEGORIES = ['ai_coding','infrastructure','cross_platform','fullstack','ai_application','product_engineering'];
const PLATFORMS = ['windows','macos','linux','ios','android','harmonyos_next','web','wechat_mini_program'];
const PLATFORM_TERMS = {
  windows:/\bwindows\b|win32|윈도우/i, macos:/\bmacos\b|mac\s*os\s*x|darwin/i, linux:/\blinux\b/i,
  ios:/\bios\b|iphone|ipad/i, android:/\bandroid\b|安卓/i,
  harmonyos_next:/harmony\s*os\s*next|harmonyos\s*5(?:\.|\b)|鸿蒙\s*next|原生鸿蒙|鸿蒙原生/i,
  web:/\bweb\b|\bbrowser\b|浏览器/i, wechat_mini_program:/we\s*chat\s*mini\s*(?:program|app)|weixin\s*mini\s*(?:program|app)|微信小程序/i,
};
const PLATFORM_STATES = ['unknown','official','community','theoretical','unsupported'];
const KINDS = ['official','third_party','self_report','inference'];
const ACCESS = ['readable','indexed','blocked','unavailable'];
const BASIC_KEYS = ['author','published_at','first_public_at','version','license','technology_stack','project_url','github_url','use_cases'];
const SHARE_KEYS = ['title','why','problem','principle','comparison','team_value','use_cases','risks','owner_thoughts'];
const RAW_KEYS = ['title','category','source_url','author','published_at','first_public_at','project_url','github_url','version','license','technology_stack','use_cases','basic_evidence','architecture_summary','platform_support','benchmark_evidence','ecosystem_status','competitors','sources','source_edges','score_dimensions','risk_level','risk_reasons','risk_source_ids','owner_relevance','related_projects','share_draft','verification_task','verification_result','profile_revision','profile_digest','idempotency_key'];
const HEX = /^[a-f0-9]{64}$/;
const own = (obj,key) => Object.hasOwn(obj,key);
const plain = v => v!==null&&typeof v==='object'&&!Array.isArray(v)&&[Object.prototype,null].includes(Object.getPrototypeOf(v));
const fail = (message,status=400) => {throw Object.assign(new Error(message),{status});};
const nullable = x => x===null||x===undefined;
const crypt = value => createHash('sha256').update(value,'utf8').digest('hex');

function object(raw,keys,field){
  if(!plain(raw)||Object.keys(raw).some(k=>!keys.includes(k)))fail(`${field} 字段无效`);
  return raw;
}
function string(raw,field,max=2000,{optional=false}={}){
  if(nullable(raw)&&optional)return null;
  if(typeof raw!=='string'||!raw.trim()||raw.length>max||/[\u0000\u0001-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(raw))fail(`${field} 必须是有界非空字符串`);
  return raw.trim();
}
function arr(raw,field,max=100){
  if(nullable(raw))return [];
  if(!Array.isArray(raw)||raw.length>max)fail(`${field} 数组超限或类型无效`);
  return raw;
}
function stringList(raw,field,max=50,maxLength=500){return [...new Set(arr(raw,field,max).map(x=>string(x,field,maxLength)))];}
function choice(raw,allowed,field,otherwise=null){if(nullable(raw))return otherwise;if(!allowed.includes(raw))fail(`${field} 枚举无效`);return raw;}
function date(raw,field,today,optional=true){
  if(nullable(raw)&&optional)return null;
  if(typeof raw!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(raw)||!Number.isFinite(Date.parse(raw))||new Date(raw).toISOString().slice(0,10)!==raw||raw>today)fail(`${field} 日期无效或未来`);
  return raw;
}
function timestamp(raw,field,now){
  if(typeof raw!=='string'||!/^\d{4}-\d{2}-\d{2}(?:T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?(?:Z|[+-]\d{2}:\d{2}))?$/.test(raw)||!Number.isFinite(Date.parse(raw))||Date.parse(raw)>now)fail(`${field} 时间无效或未来`);
  const d=raw.slice(0,10);if(!Number.isFinite(Date.parse(d))||new Date(d).toISOString().slice(0,10)!==d)fail(`${field} 日期无效`);
  return raw;
}
function stable(value){if(Array.isArray(value))return '['+value.map(stable).join(',')+']';if(plain(value))return '{'+Object.keys(value).sort().map(k=>JSON.stringify(k)+':'+stable(value[k])).join(',')+'}';return JSON.stringify(value);}

// Public URLs only. Never resolve DNS or fetch a report's URL. IP literals,
// credentials, nondefault ports and private-style suffixes are excluded.
function publicURL(raw,field,{optional=false}={}){
  if(nullable(raw)&&optional)return null;
  const value=string(raw,field,1800);
  let url;try{url=new URL(value);}catch{fail(`${field} URL 无效`);}
  const host=url.hostname.toLowerCase().replace(/\.$/,'');
  if(url.protocol!=='https:'||url.username||url.password||url.port||!host.includes('.')||net.isIP(host.replace(/^\[|\]$/g,''))||/(?:^|\.)(?:localhost|local|internal|lan|invalid|test|onion|home|corp|intranet)$/.test(host)||/(?:^|\.)(?:nip\.io|sslip\.io|xip\.io|localtest\.me|lvh\.me|localhost\.direct)$/.test(host))fail(`${field} 只允许无凭据公网 HTTPS URL`);
  if(host.includes('%')||/[\u0000-\u0020]/.test(value))fail(`${field} URL 含无效字符`);
  for(const key of [...url.searchParams.keys()]){
    if(/(?:token|secret|password|passwd|signature|credential|api[_-]?key|access[_-]?key|auth|session|^sig$|^key$)/i.test(key))fail(`${field} URL 不得包含凭据参数`);
    if(/^utm_|^(?:fbclid|gclid|ref_src)$/i.test(key))url.searchParams.delete(key);
  }
  url.hostname=host;url.hash='';url.searchParams.sort();
  if(url.pathname.length>1)url.pathname=url.pathname.replace(/\/+$/,'');
  return url.toString();
}
function githubRepo(raw,field='github_url'){
  if(nullable(raw))return null;
  const url=new URL(publicURL(raw,field));
  if(url.hostname!=='github.com'&&url.hostname!=='www.github.com')fail(`${field} 必须是 GitHub 仓库网址`);
  const p=url.pathname.split('/').filter(Boolean);
  if(p.length<2||!/^[A-Za-z0-9-]{1,100}$/.test(p[0])||!/^[A-Za-z0-9_.-]{1,120}$/.test(p[1])||/^(?:topics|search|marketplace|orgs|users|login|settings|explore|trending|sponsors|collections)$/i.test(p[0]))fail(`${field} 缺 owner/repo`);
  const repo=p[1].replace(/\.git$/i,'');
  if(!repo||repo==='.'||repo==='..')fail(`${field} 仓库无效`);
  return `https://github.com/${p[0].toLowerCase()}/${repo.toLowerCase()}`;
}
function projectIdentity(projectUrl,githubUrl){
  const gh=githubRepo(githubUrl);
  const project=publicURL(projectUrl,'project_url',{optional:true});
  let embedded=null;
  if(project&&['github.com','www.github.com'].includes(new URL(project).hostname))embedded=githubRepo(project,'project_url');
  if(gh&&embedded&&gh!==embedded)fail('项目 URL 与 GitHub 仓库冲突');
  if(gh||embedded)return {projectKey:'github:'+(gh||embedded).slice('https://github.com/'.length),projectUrl:project??gh,githubUrl:gh||embedded};
  if(!project)fail('项目至少需要官方 URL 或 GitHub 仓库');
  const key=new URL(project);key.hostname=key.hostname.replace(/^www\./,'');key.search='';
  return {projectKey:'url:'+key.toString(),projectUrl:project,githubUrl:null};
}

// Reject obvious credentials/internal URLs and exotic nested objects at the
// trust boundary; do not echo rejected input in errors. No command is run.
const SECRET = /-----BEGIN [A-Z ]*PRIVATE KEY-----|\bBearer\s+(?!<|\[)[A-Za-z0-9._~+\/-]{16,}|\bgpm_live_[A-Za-z0-9_-]{12,}|\b(?:gh[pousr]_|github_pat_|sk-(?:proj-)?)[A-Za-z0-9_-]{16,}|\bAKIA[A-Z0-9]{16}\b|\b[A-Za-z0-9_-]{12,}\.[A-Za-z0-9_-]{12,}\.[A-Za-z0-9_-]{16,}\b|(?:api[_-]?key|client[_-]?secret|access[_-]?token|password)\s*[:=]\s*["']?[A-Za-z0-9_\-./+]{16,}/i;
function inspect(raw,depth=0,budget={nodes:0,bytes:0}){
  if(depth>8||++budget.nodes>15000)fail('报告结构超限',413);
  if(typeof raw==='string'){
    budget.bytes+=Buffer.byteLength(raw,'utf8');if(raw.length>8000||budget.bytes>256*1024)fail('报告内容超限',413);
    if(SECRET.test(raw))fail('报告不得包含凭据');
    for(const match of raw.matchAll(/https?:\/\/[^\s<>"'`，。；）)\]]+/gi))publicURL(match[0],'报告中的链接');
    return;
  }
  if(raw===null||typeof raw==='boolean'||(typeof raw==='number'&&Number.isFinite(raw)))return;
  if(Array.isArray(raw)){if(raw.length>200)fail('报告数组超限',413);for(const x of raw)inspect(x,depth+1,budget);return;}
  if(!plain(raw)||Object.keys(raw).length>80)fail('报告含非法对象');
  for(const key of Object.keys(raw)){
    if(['__proto__','constructor','prototype'].includes(key)||key.length>100||/^(?:token|secret|password|credential|api_key|authorization)$/i.test(key))fail('报告含非法字段');
    inspect(raw[key],depth+1,budget);
  }
}

function normalizeSources(raw,today){
  const list=[],map=new Map(),duplicates=new Set();
  for(const s of arr(raw,'sources',80)){
    object(s,['id','url','kind','access','observed_at','locator','label','excerpt'],'source');
    const id=string(s.id,'source.id',80);
    if(!/^[A-Za-z0-9][A-Za-z0-9_-]*$/.test(id)||map.has(id))fail('source.id 重复或无效');
    const url=publicURL(s.url,'source.url'),kind=choice(s.kind,KINDS,'source.kind'),access=choice(s.access,ACCESS,'source.access');
    if(!kind||!access)fail('source.kind/access 必填');
    const observed_at=date(s.observed_at,'source.observed_at',today,false);
    const locator=string(s.locator,'source.locator',500,{optional:true}), label=string(s.label,'source.label',200,{optional:true});
    const excerpt=string(s.excerpt,'source.excerpt',1000,{optional:true});
    if(access==='readable'&&(!locator||!label))fail('已读来源必须有原文位置与标题');
    // A blocked/indexed source cannot provide a claimed verbatim excerpt.
    if(access!=='readable'&&excerpt!==null)fail('未读来源不得填写原文摘录');
    const key=url+'\n'+(locator||'');if(duplicates.has(key))fail('重复来源/定位');duplicates.add(key);
    const row={id,url,kind,access,observed_at,locator,label,excerpt};map.set(id,row);list.push(row);
  }
  const refs=(value,field)=>{
    const ids=arr(value,field,30).map(id=>string(id,field,80));
    if(new Set(ids).size!==ids.length||ids.some(id=>!map.has(id)))fail(`${field} 引用不存在或重复`);
    return ids.sort();
  };
  const evidence=(ids,allowed=['official','third_party'])=>ids.length>0&&ids.every(id=>map.get(id)?.access==='readable')&&ids.some(id=>allowed.includes(map.get(id)?.kind));
  return {list:list.sort((a,b)=>a.id.localeCompare(b.id)),map,refs,evidence};
}
function sourceText(s){return [s?.label,s?.locator,s?.excerpt].filter(Boolean).join(' ');}
function factText(raw,field,ctx){
  if(nullable(raw))return {text:null,source_ids:[]};
  object(raw,['text','source_ids'],field);
  const text=string(raw.text,field+'.text',4000,{optional:true}), ids=ctx.refs(raw.source_ids,field+'.source_ids');
  // Observations with no readable primary/third-party source are not facts.
  return {text:text&&ctx.evidence(ids)?text:null,source_ids:ids};
}
function normalizeBasic(raw,ctx,identity,today,sourceUrl){
  const supplied=nullable(raw.basic_evidence)?{}:object(raw.basic_evidence,BASIC_KEYS,'basic_evidence');
  const refs={};
  for(const k of BASIC_KEYS)refs[k]=ctx.refs(supplied[k],`basic_evidence.${k}`);
  const originIds=ctx.list.filter(s=>s.url===sourceUrl&&s.access==='readable'&&['official','third_party'].includes(s.kind)).map(s=>s.id);
  // The named origin is an implicit source only for identity; concrete facts
  // require their own citations rather than treating an entire page as proof.
  const known=(k,value)=>ctx.evidence(refs[k])?value:null;
  const author=known('author',string(raw.author,'author',300,{optional:true}));
  const published_at=known('published_at',date(raw.published_at,'published_at',today));
  const first_public_at=known('first_public_at',date(raw.first_public_at,'first_public_at',today));
  const version=known('version',string(raw.version,'version',120,{optional:true}));
  const license=known('license',string(raw.license,'license',160,{optional:true}));
  const stack=stringList(raw.technology_stack,'technology_stack',30,120);
  const cases=stringList(raw.use_cases,'use_cases',30,500);
  return {author,published_at,first_public_at,version,license,technology_stack:ctx.evidence(refs.technology_stack)?stack:[],use_cases:ctx.evidence(refs.use_cases)?cases:[],basic_evidence:refs,identity_supported:originIds.length>0&&Boolean(identity.projectUrl)};
}
function platformSupport(raw,ctx){
  const input=nullable(raw)?{}:object(raw,PLATFORMS,'platform_support');
  const output={};
  for(const key of PLATFORMS){
    const row=input[key]??{};object(row,['status','source_ids','note'],`platform_support.${key}`);
    let status=choice(row.status,PLATFORM_STATES,`platform_support.${key}.status`,'unknown');
    const source_ids=ctx.refs(row.source_ids,`platform_support.${key}.source_ids`);
    const note=string(row.note,`platform_support.${key}.note`,1200,{optional:true});
    const match=source_ids.map(id=>ctx.map.get(id)).filter(s=>s.access==='readable'&&PLATFORM_TERMS[key].test(sourceText(s)));
    if(status==='official'&&!match.some(s=>s.kind==='official'))status='unknown';
    if(status==='community'&&!match.some(s=>s.kind==='third_party'))status='unknown';
    if(status==='theoretical'&&(!note||!match.length))status='unknown';
    if(status==='unsupported'&&!match.some(s=>['official','third_party'].includes(s.kind)&&/not\s+(?:currently\s+)?(?:supported|available)|unsupported|no\s+(?:official\s+)?support|not\s+yet|不支持|尚未支持|暂不支持|未提供/i.test(sourceText(s))))status='unknown';
    output[key]={status,source_ids,note:status==='unknown'?null:note};
  }
  return output;
}
function metricValue(raw,field){
  if(nullable(raw))return null;
  if(typeof raw==='number'&&Number.isFinite(raw)&&raw>=0)return raw;
  if(typeof raw==='string'){
    const value=string(raw,field,240);
    if(/^(?:unknown|n\/?a|not\s+(?:available|tested|measured|verified)|none|暂无|未知|未测(?:试|量)?|未验证|不详)$/i.test(value))return null;
    return value;
  }
  fail(`${field} 必须是非负有限数值、字符串或 null`);
}
function benchmarks(raw,ctx){
  return arr(raw,'benchmark_evidence',40).map(row=>{
    object(row,['metric','value','unit','device','conditions','source_ids','kind'],'benchmark');
    const metric=string(row.metric,'benchmark.metric',160),kind=choice(row.kind,KINDS,'benchmark.kind');
    if(!kind)fail('benchmark.kind 必填');
    const unit=string(row.unit,'benchmark.unit',80,{optional:true}),device=string(row.device,'benchmark.device',300,{optional:true}),conditions=string(row.conditions,'benchmark.conditions',1500,{optional:true});
    const source_ids=ctx.refs(row.source_ids,'benchmark.source_ids');
    let value=metricValue(row.value,'benchmark.value');
    if(!unit||!device||!conditions||!['official','third_party'].includes(kind)||!ctx.evidence(source_ids,[kind])||typeof value==='string'&&!/\d/.test(value))value=null;
    return {metric,value,unit,device,conditions,source_ids,kind};
  });
}
function ecosystem(raw,ctx,today){
  const row=raw??{};object(row,['text','source_ids','metrics'],'ecosystem_status');
  const text=string(row.text,'ecosystem_status.text',3000,{optional:true});
  const source_ids=ctx.refs(row.source_ids,'ecosystem_status.source_ids');
  const metrics=arr(row.metrics,'ecosystem_status.metrics',40).map(x=>{
    object(x,['name','value','observed_at','source_ids'],'ecosystem.metric');
    const name=string(x.name,'ecosystem.metric.name',160), observed_at=date(x.observed_at,'ecosystem.metric.observed_at',today), ids=ctx.refs(x.source_ids,'ecosystem.metric.source_ids');
    let value=metricValue(x.value,'ecosystem.metric.value');
    if(!observed_at||!ctx.evidence(ids)||ids.some(id=>ctx.map.get(id).observed_at<observed_at))value=null;
    return {name,value,observed_at,source_ids:ids};
  });
  return {text:text&&ctx.evidence(source_ids)?text:null,source_ids,metrics};
}
function competitors(raw,ctx,title){
  const seen=new Set([title.toLowerCase()]);
  return arr(raw,'competitors',12).map(x=>{
    object(x,['name','comparison','source_ids'],'competitor');
    const name=string(x.name,'competitor.name',120),key=name.toLowerCase();if(seen.has(key))fail('竞品重复或等于本项目');seen.add(key);
    const comparison=string(x.comparison,'competitor.comparison',2400,{optional:true}),source_ids=ctx.refs(x.source_ids,'competitor.source_ids');
    return {name,comparison:comparison&&ctx.evidence(source_ids)?comparison:null,source_ids};
  });
}
function edges(raw,ctx){
  const seen=new Set();
  const output=[];
  for(const x of arr(raw,'source_edges',80)){
    object(x,['from','to','relation','source_ids'],'source_edge');
    const from=string(x.from,'source_edge.from',300),to=string(x.to,'source_edge.to',300),relation=choice(x.relation,['following','recommendation','author','project'],'source_edge.relation');
    if(!relation||from===to)fail('关系边无效');
    const source_ids=ctx.refs(x.source_ids,'source_edge.source_ids');
    const key=[from,to,relation].join('\n');if(seen.has(key))fail('重复来源关系');seen.add(key);
    if(!ctx.evidence(source_ids))continue;
    // Do not equate a feed suggestion with an actual Following relation.
    const content=source_ids.map(id=>sourceText(ctx.map.get(id))).join(' ');
    if(relation==='following'&&!/\bfollowing\s+(?:list|entries|accounts|page)\b|\bfollowed\s+accounts\b|\bactually\s+follows\b|关注列表|实际关注/i.test(content))continue;
    output.push({from,to,relation,source_ids});
  }
  return output;
}
const UNSAFE = /\b(?:sudo|doas|eval|exec|ssh|scp|rsync|kubectl|terraform\s+apply|docker\s+push|git\s+push|rm\s+-[a-z]*r[a-z]*f|rm\s+-[a-z]*f[a-z]*r)\b|(?:curl|wget)\b[^\n|]*\|\s*(?:bash|sh|zsh)|(?:deploy|deployment)\s+(?:to\s+)?production|生产部署|线上部署|自动执行|真实支付|导出密钥|绕过(?:验证码|登录|权限)/i;
function unsafeTask(text){
  // Explicit negative safety instructions do not themselves request an action.
  // Remove only bounded, recognised negations, not arbitrary text/comments.
  const safe=String(text).replace(/(?:禁止|不得|不要|不)(?:进行)?(?:生产部署|线上部署|自动执行|真实支付|导出密钥|绕过验证码|绕过登录|绕过权限)/g,'').replace(/\b(?:do not|never|no)\s+(?:deploy(?:ment)?\s+(?:to\s+)?production|git\s+push|ssh|sudo)\b/gi,'');
  return UNSAFE.test(safe);
}
const LOCAL = /\b(?:local|isolated|sandbox|offline|fixture|synthetic)\b|本地|隔离|沙箱|离线|合成|样例/i;
function projectName(value){return /^[A-Za-z0-9\u3400-\u9fff][A-Za-z0-9\u3400-\u9fff ._+/-]{0,119}$/.test(value)&&!value.split('/').some(p=>!p||p==='.'||p==='..');}
function sharing(raw,ctx){
  if(nullable(raw))return null;
  object(raw,[...SHARE_KEYS,'source_ids'],'share_draft');
  const result={};for(const key of SHARE_KEYS)result[key]=string(raw[key],`share_draft.${key}`,5000,{optional:true});
  result.source_ids=ctx.refs(raw.source_ids,'share_draft.source_ids');
  return result;
}
function task(raw,ctx,projects){
  if(nullable(raw))return null;
  object(raw,['project','instruction','deliverable_type','deliverable_desc','acceptance','source_ids'],'verification_task');
  const project=string(raw.project,'verification_task.project',120,{optional:true}), instruction=string(raw.instruction,'verification_task.instruction',4000,{optional:true});
  const deliverable_type=choice(raw.deliverable_type,['report','doc','script','pr','prototype'],'verification_task.deliverable_type');
  const deliverable_desc=string(raw.deliverable_desc,'verification_task.deliverable_desc',2400,{optional:true}),acceptance=string(raw.acceptance,'verification_task.acceptance',2400,{optional:true});
  const source_ids=ctx.refs(raw.source_ids,'verification_task.source_ids');
  const combined=[instruction,deliverable_desc,acceptance].filter(Boolean).join(' ');
  if(unsafeTask(combined))fail('验证任务含不允许的自动执行、外联或生产动作');
  if(project&&!projectName(project))fail('verification_task.project 不是合法项目名');
  if(!project||!projects.some(p=>p.toLowerCase()===project.toLowerCase())||!instruction||!LOCAL.test(instruction)||!deliverable_type||!deliverable_desc||!acceptance||!ctx.evidence(source_ids))return null;
  return {project,instruction,deliverable_type,deliverable_desc,acceptance,source_ids};
}
function receipt(raw,ctx,now,verificationTask){
  if(nullable(raw))return null;
  object(raw,['command','environment','observed_result','artifact_sha256','source_ids','checked_at'],'verification_result');
  const command=string(raw.command,'verification_result.command',1200,{optional:true}),environment=string(raw.environment,'verification_result.environment',1000,{optional:true});
  const observed_result=string(raw.observed_result,'verification_result.observed_result',3000,{optional:true});
  const artifact_sha256=string(raw.artifact_sha256,'verification_result.artifact_sha256',64,{optional:true});
  const source_ids=ctx.refs(raw.source_ids,'verification_result.source_ids');
  const checked_at=nullable(raw.checked_at)?null:timestamp(raw.checked_at,'verification_result.checked_at',now);
  if(UNSAFE.test(command||''))fail('运行回执含不允许的命令');
  if(!verificationTask||!command||!environment||!LOCAL.test(environment)||!observed_result||!artifact_sha256||!HEX.test(artifact_sha256)||!checked_at||!source_ids.length||!source_ids.every(id=>ctx.map.get(id).access==='readable'))return null;
  return {command,environment,observed_result,artifact_sha256,source_ids,checked_at};
}
function band(n){return n>=85?'85–100':n>=70?'70–84':n>=50?'50–69':'<50';}
function score(raw,gates,ctx){
  const x=raw??{};object(x,Object.keys(WEIGHTS),'score_dimensions');
  const dimensions={};let known=0,maxPossible=0,complete=true;
  for(const [key,weight] of Object.entries(WEIGHTS)){
    const row=x[key]??{};object(row,['value','reason','source_ids'],`score_dimensions.${key}`);
    const requested=row.value??null;
    if(requested!==null&&(typeof requested!=='number'||!Number.isFinite(requested)||requested<0||requested>weight))fail(`score_dimensions.${key}.value 超出权重`);
    const reason=string(row.reason,`score_dimensions.${key}.reason`,1800,{optional:true}),source_ids=ctx.refs(row.source_ids,`score_dimensions.${key}.source_ids`);
    const value=requested!==null&&reason&&ctx.evidence(source_ids)&&gates[key]?requested:null;
    dimensions[key]={value,reason:value===null?null:reason,source_ids};
    if(value===null){complete=false;maxPossible+=weight;}else{known+=value;maxPossible+=value;}
  }
  // Fixed decimal arithmetic prevents float boundary errors around bands.
  known=Math.round(known*1000)/1000;maxPossible=Math.round(maxPossible*1000)/1000;
  const value=complete?known:null;
  return {score_dimensions:dimensions,score:{known,maxPossible,value,band:value!==null?band(value):'unknown'}};
}

function validateReport(raw,{profile,now=Date.now()}={}){
  inspect(raw);object(raw,RAW_KEYS,'报告');
  const at=now instanceof Date?now.getTime():typeof now==='number'?now:Date.parse(now);if(!Number.isFinite(at))fail('验证时间无效');
  const today=new Date(at).toISOString().slice(0,10);
  if(!profile||!Number.isSafeInteger(profile.revision)||profile.revision<1||!HEX.test(profile.digest||'')||!plain(profile.profile))fail('当前主人画像不可用',409);
  if(raw.profile_revision!==profile.revision||raw.profile_digest!==profile.digest)fail('STALE_OWNER_PROFILE',409);
  const title=string(raw.title,'title',200),category=choice(raw.category,CATEGORIES,'category');if(!category)fail('category 必填');
  const idempotency_key=string(raw.idempotency_key,'idempotency_key',160);if(!/^[A-Za-z0-9][A-Za-z0-9_.:-]*$/.test(idempotency_key))fail('idempotency_key 无效');
  const source_url=publicURL(raw.source_url,'source_url'),identity=projectIdentity(raw.project_url,raw.github_url);
  const ctx=normalizeSources(raw.sources,today);
  if(!ctx.list.some(s=>s.url===source_url))fail('source_url 必须列入 sources');
  const basic=normalizeBasic(raw,ctx,identity,today,source_url);
  const architecture_summary=factText(raw.architecture_summary,'architecture_summary',ctx);
  const platform_support=platformSupport(raw.platform_support,ctx),benchmark_evidence=benchmarks(raw.benchmark_evidence,ctx),ecosystem_status=ecosystem(raw.ecosystem_status,ctx,today);
  const compared=competitors(raw.competitors,ctx,title),source_edges=edges(raw.source_edges,ctx);
  const risk_level=choice(raw.risk_level,['low','medium','high','unknown'],'risk_level','unknown');
  const risk_reasons=stringList(raw.risk_reasons,'risk_reasons',20,1200),risk_source_ids=ctx.refs(raw.risk_source_ids,'risk_source_ids');
  // A report may flag potential high risk without independent proof, but never
  // get low/medium clearance by assertion alone.
  const risk=risk_level==='high'?'high':risk_reasons.length&&ctx.evidence(risk_source_ids)?risk_level:'unknown';
  const owner_relevance=factText(raw.owner_relevance,'owner_relevance',ctx);
  const related_projects=stringList(raw.related_projects,'related_projects',20,120);
  if(related_projects.some(p=>!projectName(p)))fail('related_projects 含不合法项目名');
  const share_draft=sharing(raw.share_draft,ctx),verification_task=task(raw.verification_task,ctx,related_projects);
  const verification_result=receipt(raw.verification_result,ctx,at,verification_task);
  const comparedCount=compared.filter(c=>c.comparison!==null).length;
  const mature=ecosystem_status.metrics.some(m=>m.value!==null&&/contribut|commit|release|issue|merge|pull request|plugin|extension|production|adoption|compatib|活跃|提交|贡献|版本|插件|生产|处理|合并/i.test(m.name)&&!/^\s*(?:github\s*)?(?:stars?|forks?|星标|关注数|分叉)\s*$/i.test(m.name));
  const platformKnown=PLATFORMS.every(k=>platform_support[k].status!=='unknown'&&platform_support[k].status!=='theoretical');
  const actualBenchmark=benchmark_evidence.some(b=>b.value!==null);
  const gates={innovation:Boolean(architecture_summary.text)&&comparedCount>=2,engineering_value:Boolean(architecture_summary.text)&&Boolean(owner_relevance.text)&&related_projects.length>0,
    performance:actualBenchmark,compatibility:platformKnown,ecosystem:Boolean(ecosystem_status.text)&&mature,
    potential:Boolean(basic.version)&&mature,relevance:Boolean(owner_relevance.text)&&related_projects.length>0};
  const calculated=score(raw.score_dimensions,gates,ctx);
  const shareComplete=Boolean(share_draft&&SHARE_KEYS.every(k=>share_draft[k])&&ctx.evidence(share_draft.source_ids));
  const baseDraft=Boolean(['low','medium'].includes(risk)&&basic.identity_supported&&basic.version&&basic.license&&basic.author&&basic.technology_stack.length&&comparedCount>=2&&verification_task&&ctx.list.some(s=>s.kind==='official'&&s.access==='readable'));
  const completeDraft=Boolean(baseDraft&&calculated.score.value!==null&&calculated.score.value>=70&&shareComplete);
  const gapTerms={innovation:/architecture|架构|创新|竞品/i,engineering_value:/效率|工程|交付|integration|workload/i,performance:/性能|基准|benchmark|cpu|内存|启动|延迟|吞吐|memory|latency|throughput/i,
    compatibility:/平台|兼容|windows|macos|linux|ios|android|harmony|wechat|小程序|web/i,ecosystem:/生态|插件|贡献|版本|维护|release|plugin|commit/i,potential:/潜力|维护|版本|更新|roadmap/i,relevance:/适配|项目|技能|owner|integration/i};
  const taskText=verification_task&&verification_task.instruction+' '+verification_task.acceptance;
  const specificUnknown=Boolean(taskText&&Object.keys(WEIGHTS).some(k=>calculated.score_dimensions[k].value===null&&gapTerms[k].test(taskText)));
  const gapDraft=Boolean(baseDraft&&calculated.score.value===null&&calculated.score.known>=40&&calculated.score.maxPossible>=70&&
    calculated.score_dimensions.engineering_value.value!==null&&calculated.score_dimensions.relevance.value!==null&&specificUnknown);
  const caveats=shareComplete?(share_draft.risks+' '+share_draft.owner_thoughts):'';
  const gapShare=Boolean(gapDraft&&shareComplete&&
    /\bunknown\b|unverified|not\s+(?:yet\s+)?(?:measured|tested|validated)|缺口|未知|未(?:验证|测试|实测|核实)|待(?:验证|测试|核实|测)|尚不明确|证据不足/i.test(caveats)&&
    /not\s+(?:proof|evidence|a\s+claim|ready|validated|verified|recommended)\b[^.!?。；]{0,100}\bproduction\b|no\s+production\s+(?:claim|conclusion|approval)|do\s+not\s+(?:infer|claim|recommend)[^.!?。；]{0,100}\bproduction\b|(?:不(?:代表|等于|建议|证明|能|作|做)|不能|尚未)[^。；]{0,35}(?:生产|上线|商用)|(?:生产|上线|商用)[^。；]{0,35}(?:未验证|待验证|不能确认|不建议|无结论|尚不确定)/i.test(caveats));
  const draft_intents=completeDraft||gapShare?['share','verify']:gapDraft?['verify']:[];
  const draft_eligible=draft_intents.length>0;
  const draft_reason=completeDraft?'完整有证评分达到70且分享、验证材料齐备，仅待主人审核':gapShare?'已有明确证据与待测缺口，分享稿明示未知、不作生产结论；仅生成待审分享及验证，不作完整排名或已验证声明':gapDraft?'已知下界与上界达到验证门槛，仍有明确未知；仅生成待审缺口验证，不作完整排名或已验证声明':'观察：风险、版本、评分证据、竞品或可执行验证材料不足';
  const {identity_supported,...facts}=basic;
  const record={title,category,source_url,...facts,project_url:identity.projectUrl,github_url:identity.githubUrl,architecture_summary,platform_support,benchmark_evidence,ecosystem_status,competitors:compared,sources:ctx.list,source_edges,
    ...calculated,risk_level:risk,risk_reasons,risk_source_ids,owner_relevance,related_projects,share_draft,verification_task,verification_result,verification_status:verification_result?'agent_reported':'unverified',
    profile_revision:profile.revision,profile_digest:profile.digest,idempotency_key,task_eligible:draft_eligible,draft_eligible,draft_reason,draft_intents};
  // Keys/order of the JSON object do not affect evidence identity. Request IDs
  // are idempotency controls, not facts; current profile revision is included
  // because a reevaluation under revised constraints is a distinct snapshot.
  const {idempotency_key:_,...content}=record;
  const evidenceHash=crypt(stable(content));
  return {projectKey:identity.projectKey,evidenceHash,record};
}

module.exports={validateReport,WEIGHTS,CATEGORIES,PLATFORMS,publicURL};
