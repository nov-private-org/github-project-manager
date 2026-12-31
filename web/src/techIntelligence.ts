/** Presentation helpers: no inferred facts, synthetic records, or HTML execution. */
export type Obj = Record<string, unknown>;
export type TechRecord = Obj & { id?: string; title?: string; category?: string };
export const endpoint = '/api/v2/tech-intelligence';
export const PLATFORM_NAMES = ['Windows','macOS','Linux','iOS','Android','HarmonyOS NEXT','Web','微信小程序'] as const;

export const platformStatusLabels: Record<string,string> = {
  official:'官方支持', community:'社区支持', theoretical:'理论可适配', unsupported:'尚未支持',
  not_supported:'尚未支持', unknown:'未知', unverified:'待核实',
};
export const riskLabels: Record<string,string> = {low:'低风险',medium:'中风险',high:'高风险',unknown:'风险未知'};
export const categoryLabels: Record<string,string> = {
  ai_coding:'AI Coding / Agent', ai_agent:'AI Agent', automation:'自动化',
  rust_infra:'Rust / 基础设施', infrastructure:'基础设施 / 运行时', runtime:'运行时 / Rust',
  cross_platform:'跨平台 / 移动 / 桌面', fullstack:'全栈 / DevOps', devops:'全栈 / DevOps',
  database:'数据库 / 云', ai_application:'AI 应用架构', ai_architecture:'AI 应用架构', rag:'RAG / 模型 / 推理',
  independent:'独立开发 / 产品工程', product_engineering:'产品工程 / 商业化', commercialization:'产品商业化',
};
export const stateLabels: Record<string,string> = {
  pending_approval:'待主人审批', available:'待领取', claimed:'执行中', submitted:'待验收',
  completed:'已完成', rejected:'已驳回', cancelled:'已取消', paused:'已暂停',
  unverified:'未验证', agent_reported:'Agent 自述（未验收）', verified:'已核验',
  seed:'候选种子（非已验证）', blocked:'访问受限', readable:'原始来源可读',
  unknown:'未知', independent:'独立来源', official:'官方来源', third_party:'第三方来源',
};
export const keyLabels: Record<string,string> = {
 author:'作者 / 组织', organization:'组织', title:'标题', name:'名称', project:'项目', version:'版本',
 value:'事实值', text:'陈述', claim:'陈述', notes:'备注', note:'备注', reason:'原因', detail:'详情',
 description:'说明', summary:'摘要', status:'状态', kind:'类型', evidence_level:'证据层级',
 evidence:'证据', result:'实际结果', environment:'测试环境', device:'测试设备', conditions:'测试条件',
 metric:'指标', unit:'单位', measured:'实际测量', observed_result:'观察结果', artifact_sha256:'工件SHA256', command:'验证命令', source_id:'来源 ID', source_ids:'来源 ID',
 observed_at:'观察日期', published_at:'发布日期', last_checked_at:'核验日期', date:'日期',
 architecture:'架构', architecture_summary:'架构摘要', language:'语言', languages:'语言', runtime:'运行时',
 webview:'WebView', js_bridge:'JS Bridge', native_rendering:'原生渲染', plugins:'插件 / 扩展',
 performance:'性能', compatibility:'兼容性', ecosystem:'生态成熟度', maintainability:'维护成本',
 maintenance_cost:'维护成本', maintenance:'维护成本', strengths:'优势', weaknesses:'不足',
 stars:'Stars', forks:'Forks', contributors:'贡献者', commits_30d:'30 天提交', commits_90d:'90 天提交',
 adoption:'实际采用', license:'许可证', use_case:'应用场景', adoption_plan:'采用计划',
 task:'任务', instruction:'执行说明', acceptance:'验收标准', deliverable_type:'交付类型',
 deliverable_desc:'交付物', risk_level:'风险等级', impact:'影响', rationale:'依据',
 relation:'关系', source_url:'原始链接', locator:'出处位置', excerpt:'来源摘要', published:'发布日期',
 project_url:'项目网址', github_url:'GitHub', first_public_at:'首次公开时间',
 source_kind:'来源类别', access:'访问状态', checked_at:'核查日期', url:'链接',
 learning_cost:'学习成本', fit:'匹配依据', alternative:'替代方案', limitations:'限制',
 innovation:'技术创新', engineering_value:'工程价值', platform_compatibility:'平台兼容',
 ecosystem_maturity:'生态成熟度', long_term:'长期发展', owner_match:'主人路线匹配', potential:'长期潜力', relevance:'主人路线匹配',
};
export const obj = (x: unknown): Obj => x !== null && typeof x === 'object' && !Array.isArray(x) ? x as Obj : {};
export const rows = (x: unknown): unknown[] => Array.isArray(x) ? x : [];
export const stringOf = (x: unknown): string => typeof x === 'string' ? x.trim() : '';
export const labelOf = (x: unknown, labels: Record<string,string>): string => stringOf(x) ? (labels[stringOf(x)] || stringOf(x)) : '未知';

export function safeExternalUrl(x: unknown): string | null {
  if(typeof x !== 'string') return null;
  try {
    const u = new URL(x);
    if(!['https:','http:'].includes(u.protocol) || u.username || u.password) return null;
    const hostname=u.hostname.toLowerCase();
    // External source URLs only. Do not turn a claimed source into a private-network link.
    if(hostname==='localhost'||hostname.endsWith('.localhost')||hostname.endsWith('.local')||
      hostname.startsWith('[')||/^(?:\d+\.){3}\d+$/.test(hostname)||!hostname.includes('.')) return null;
    return u.href;
  } catch { return null; }
}
export function dateText(x: unknown): string {
  const s=stringOf(x);
  if(!s) return '时间未知';
  if(/^\d{4}-\d{2}-\d{2}$/.test(s) && Number.isFinite(Date.parse(s)) && new Date(s).toISOString().startsWith(s)) return s;
  const n=Date.parse(s); if(!Number.isFinite(n)) return '时间未知';
  return new Date(n).toLocaleString('zh-CN',{timeZone:'Asia/Shanghai',hour12:false,year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit'});
}
export function factText(value: unknown, depth=0): string {
  if(value===null||value===undefined||depth>5) return '';
  if(typeof value==='string') return value.trim();
  if(typeof value==='boolean') return value?'是':'否';
  if(typeof value==='number'&&Number.isFinite(value)) return String(value);
  if(Array.isArray(value)) return value.map(v=>factText(v,depth+1)).filter(Boolean).join('；');
  const f=obj(value);
  if(Object.hasOwn(f,'value')){
    const shown=factText(f.value,depth+1);
    const extras=Object.entries(f).filter(([k])=>!['value','source_ids','sources','source_id','evidence_ids'].includes(k)).map(([k,v])=>{const t=factText(v,depth+1);return t?((keyLabels[k]||k)+'：'+t):'';}).filter(Boolean);
    return [shown || (f.status==='unknown'||f.value==null?'未知':''),...extras].filter(Boolean).join('；');
  }
  return Object.entries(f).filter(([k])=>!['source_ids','sources','source_id','evidence_ids'].includes(k))
    .map(([k,v])=>{const t=factText(v,depth+1);return t?((keyLabels[k]||k)+'：'+t):'';}).filter(Boolean).join('；');
}
export function validScore(score: unknown): {known:number;maxPossible:number;value:number|null;band:string}|null {
  const s=obj(score);
  if(typeof s.known!=='number'||typeof s.maxPossible!=='number'||!Number.isFinite(s.known)||!Number.isFinite(s.maxPossible)||
      s.known<0||s.maxPossible>100||s.known>s.maxPossible)return null;
  const value=typeof s.value==='number'&&Number.isFinite(s.value)&&s.value===s.known&&s.known===s.maxPossible?s.value:null;
  return {known:s.known,maxPossible:s.maxPossible,value,band:stringOf(s.band)};
}
export function scoreText(score: unknown): string {
  const s=validScore(score);
  if(!s)return '评分未知';
  return s.value!==null? s.value+' / 100': s.known+'–'+s.maxPossible+' / 100';
}
export function scoreBandLabel(score: unknown): string {
  const s=validScore(score);
  if(!s)return '未评分';
  // Prefer API's authoritative band, and never infer final grade from an uncertainty range.
  if(s.value===null)return '证据不足 · 区间';
  const bandLabels:Record<string,string>={'85–100':'重点研究','70–84':'原型验证','50–69':'观察池','<50':'暂不投入','85-100':'重点研究','70-84':'原型验证','50-69':'观察池','0-49':'暂不投入',
    adopt:'重点研究',prototype:'原型验证',observe:'观察池',skip:'暂不投入',priority:'重点研究',track:'原型验证',watch:'观察池',defer:'暂不投入'};
  return s.band?bandLabels[s.band]||s.band:'未返回分档';
}
export function platformRows(value: unknown) {
  const arr=rows(value).map(obj);
  const byName=obj(value);
  const keys=['windows','macos','linux','ios','android','harmonyos_next','web','wechat_mini_program'];
  return PLATFORM_NAMES.map((label,i)=>{
    const direct=byName[keys[i]]??byName[label];
    const item=arr.find(x=>x.platform===label||x.name===label)||obj(direct);
    const status=stringOf(item.status)||stringOf(item.support)||stringOf(direct);
    const mapped=Object.hasOwn(platformStatusLabels,status)?status:'unknown';
    const ids=sourceIds(item);
    // A claimed supported/unsupported status with no cited source cannot become a verified display fact.
    const known=mapped!=='unknown'&&mapped!=='unverified'&&!ids.length?'unverified':mapped;
    return {platform:label,status:known,raw:item,notes:factText(item.notes||item.note||item.detail||item.value),ids};
  });
}
export function sourceIds(value: unknown, depth=0): string[] {
  if(depth>6||!value||typeof value!=='object')return [];
  if(Array.isArray(value))return [...new Set(value.flatMap(v=>sourceIds(v,depth+1)))];
  const f=obj(value), result=rows(f.source_ids).filter((x):x is string=>typeof x==='string');
  if(typeof f.source_id==='string')result.push(f.source_id);
  return [...new Set([...result,...Object.entries(f).filter(([k])=>!['source_ids','source_id'].includes(k)).flatMap(([,v])=>sourceIds(v,depth+1))])];
}
export function sourceRows(record: unknown): Obj[] {
  const r=obj(record);
  return rows(r.sources).map(obj).filter(s=>Object.keys(s).length>0);
}
export const SHARE_FIELDS:[string,string][]=[
  ['why','为什么值得关注'],['problem','它解决了什么问题'],['principle','技术原理'],
  ['comparison','与传统方案比较'],['team_value','对工程团队的价值'],['use_cases','实际使用场景'],
  ['risks','风险与不足'],['owner_thoughts','个人技术思考'],
];
export function shareText(record: unknown): string {
  const r=obj(record),draft=obj(r.share_draft);
  if(!Object.keys(draft).length)return '';
  const title=factText(draft.title)||stringOf(r.title);
  const fields=SHARE_FIELDS.map(([key,label])=>({label,text:factText(draft[key])})).filter(x=>x.text);
  if(!title||!fields.length)return '';
  const ids=sourceIds(draft), evidence=sourceRows(r).filter(s=>ids.includes(stringOf(s.id||s.source_id)));
  const original=evidence.map(s=>{
    const url=safeExternalUrl(s.url||s.source_url);
    if(!url)return null;
    const checked=stringOf(s.checked_at||s.last_checked_at||s.observed_at);
    return '- '+(factText(s.title||s.label)||url)+'：'+url+(checked?'（核验 '+dateText(checked)+'）':'')+(s.access&&s.access!=='readable'?' [未核验]':'');
  }).filter(Boolean);
  return '# '+title+'\n\n'+fields.map(x=>'## '+x.label+'\n'+x.text).join('\n\n')+
    '\n\n## 原始资料\n'+(original.length?original.join('\n'):'未返回可引用原始链接，请勿作为完整分享发布。')+
    (fields.length<SHARE_FIELDS.length?'\n\n（草稿部分章节尚未提供）':'');
}
export function techHref(id?: unknown): string {
  return '/radar'+(stringOf(id)?'?tech='+encodeURIComponent(stringOf(id)):'')+'#tech';
}
export function filterRecords(records: TechRecord[], q: string, category: string, band: string, risk: string) {
  const term=q.trim().toLowerCase();
  return records.filter(r=>{
    if(category&&stringOf(r.category)!==category)return false;
    if(band&&scoreBandLabel(r.score??r.technical_score)!==band)return false;
    if(risk&&(stringOf(r.risk_level)||'unknown')!==risk)return false;
    return !term||[r.title,r.category,r.author,r.technology_stack,r.architecture_summary].map(x=>factText(x)).join(' ').toLowerCase().includes(term);
  });
}
export function mergeRecords(old: TechRecord[], incoming: TechRecord[]): TechRecord[] {
  const result=new Map<string,TechRecord>();
  for(const r of [...old,...incoming])if(typeof r.id==='string'&&r.id.trim())result.set(r.id,r);
  return [...result.values()];
}
