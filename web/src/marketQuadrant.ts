import type { ModuleItem, Quest } from './v2';
export type Kind = 'module'|'quest';
export type Status = 'assessed'|'estimated'|'pending'|'not_applicable';
export type Confidence = 'low'|'medium'|'high';
export interface Thresholds { saturation:number; annual:number;revision?:number }
export interface Assessment {kind:Kind;id:string;status:Status;saturation:number|null;annual:number|null;currency:'CNY';period:'year';basis:string;sources:string[];confidence:Confidence;reviewed_at?:string;revision?:number}
export interface Estimate {kind:Kind;id:string;status:'estimated'|'not_applicable';saturation:number|null;saturation_low:number|null;saturation_high:number|null;annual:number|null;annual_low:number|null;annual_high:number|null;basis:string;sources:string[];confidence:'low'|'medium';formula:string;dimensions:Record<string,number>|null;missing_dimensions:string[];input_version:string;estimated_at?:string;revision:number}
export interface Corrections {thresholds:Thresholds;assessments:Assessment[];estimates?:Estimate[];estimation_summary?:{kind:Kind;total:number;reviewed:number;estimated:number;not_applicable:number;pending:number}[]}
export interface Axis {value:number;basis:string;source:string;urls:string[];confidence:Confidence;low?:number;high?:number}
export interface Opportunity {kind:Kind;id:string;title:string;type:string;status:Status;x?:Axis;y?:Axis;reason:string;competitionHint?:{label:string;basis:string;source:string;urls:string[]};reviewed?:boolean;estimate?:Estimate}
export const defaultThresholds:Thresholds={saturation:50,annual:600000};
export const key=(k:Kind,id:string)=>k+':'+id;
export const emptyCorrections:Corrections={thresholds:defaultThresholds,assessments:[]};
const finite=(x:unknown):x is number=>typeof x==='number'&&Number.isFinite(x);
export function urls(a:unknown):string[]{return Array.isArray(a)?[...new Set(a.filter((s):s is string=>typeof s==='string'&&/^https?:\/\//i.test(s)&&s.length<=2048).filter(s=>{try{const u=new URL(s);return !!u.hostname&&!u.username&&!u.password}catch{return false}}))].slice(0,8):[]}
export function quadrant(o:Opportunity,t:Thresholds=defaultThresholds){if(!['assessed','estimated'].includes(o.status)||!o.x||!o.y)return null;return o.x.value<t.saturation?(o.y.value>=t.annual?'II':'III'):(o.y.value>=t.annual?'I':'IV')}
export function bucket(o:Opportunity){return o.status==='not_applicable'?'不适用':o.status==='estimated'&&o.x&&o.y?'AI估算':o.status==='assessed'&&o.x&&o.y?'已定位':o.y?'缺饱和度':o.x?'缺年营收':'缺两轴'}
const calc=(s:unknown,n:number)=>{if(typeof s!=='string'||!/^\s*\d+(?:\.\d+)?(?:\s*[xX*×]\s*\d+(?:\.\d+)?){1,4}\s*$/.test(s))return false;const r=s.trim().split(/\s*[xX*×]\s*/).reduce((a,b)=>a*Number(b),1);return Math.abs(r-n)<Math.max(.01,n*1e-8)};
const normalized=(s:string)=>s.replace(/\s+/g,'').toLowerCase();
function baseQuest(q:Quest):Opportunity{
 const p=q.priority_eval, o:Opportunity={kind:'quest',id:q.id,title:q.title,type:q.quest_type==='main'?'主线':'支线',status:'pending',reason:'需要能说明供需密度和年营收假设的证据'};
 const sc=p?.scenario;
 if(q.project==='GPM 技术情报雷达'||(p?.competition==='内部价值'&&!sc&&!q.economics?.product)){return {...o,status:'not_applicable',reason:q.project==='GPM 技术情报雷达'?'技术情报，不是独立商业机会':'原评估明确为内部价值，没有独立营收对象'}}
 const ev=urls(p?.evidence),ref='任务 '+q.id+' · 原优先级评估'+(p?.evaluated_at?' · '+p.evaluated_at.slice(0,10):'');
 const y=sc?.annual_revenue;
 if(finite(y)&&y>0&&calc(sc?.formula,y)&&/(?:[\d万千百十亿]元|人民币)/.test(p?.rationale||'')&&!/美元|日元|港元|欧元/.test(p?.rationale||'')){
  o.y={value:y,basis:'原假设：'+sc!.formula+' = ¥'+y.toLocaleString('zh-CN')+' / 年（成熟年流水，不是利润、实绩或收入保证）',source:ref+' / scenario.annual_revenue',urls:ev,confidence:'low'};
 }else if(!sc&&finite(p?.ceiling_monthly)&&p!.ceiling_monthly!>0&&ev.length&&/营业额|营收|销售额|流水/.test(p?.rationale||'')&&!/净利|利润|个人收入|美元|日元|港元|欧元/.test(p?.rationale||'')){
  o.y={value:p.ceiling_monthly!*12,basis:'原月营收假设 ¥'+p.ceiling_monthly!.toLocaleString('zh-CN')+' × 12；未验证全年均可达到。',source:ref+' / ceiling_monthly（人民币）',urls:ev,confidence:'low'};
 }
 const band=p?.competition, suit=p?.suitability;
 if(band&&ev.length&&p?.rationale?.trim()&&finite(suit)&&suit>=1&&suit<=5&&(band==='蓝海'&&suit>=4||band==='中等'&&suit>=2&&suit<=4||band==='红海'&&suit<=2)){
  o.competitionHint={label:band,basis:p.rationale,source:ref+' / competition',urls:ev};
  o.reason='原调研提供竞争方向，但没有可核验的0–100数值与测算分母。';
 }
 if(o.x&&o.y)o.status='assessed';
 return o;
}
function corrected(base:Opportunity,c?:Assessment):Opportunity{
 if(!c)return base;
 if(c.status==='not_applicable')return {...base,estimate:undefined,status:'not_applicable',x:undefined,y:undefined,reason:c.basis,reviewed:true};
 const links=urls(c.sources);
 if(!c.basis?.trim()||(!links.length&&(c.status==='assessed'||c.saturation!=null||c.annual!=null))||c.currency!=='CNY'||c.period!=='year')return {...base,estimate:undefined,status:'pending',x:undefined,y:undefined,reason:c.basis||'人工修订缺来源或量纲',reviewed:true};
 const axis=(value:number):Axis=>({value,basis:c.basis,urls:links,source:'主人修订'+(c.reviewed_at?' · '+c.reviewed_at.slice(0,10):''),confidence:c.confidence});
 const x=finite(c.saturation)&&c.saturation>=0&&c.saturation<=100?axis(c.saturation):undefined;
 const y=finite(c.annual)&&c.annual>=0?axis(c.annual):undefined;
 // An explicitly pending correction must not leave a point on the chart, even if it has both coordinates.
 return {...base,estimate:undefined,x:c.status==='pending'&&x&&y?undefined:x,y:c.status==='pending'&&x&&y?undefined:y,status:c.status==='assessed'&&x&&y?'assessed':'pending',reason:c.basis,reviewed:true};
}
function fromEstimate(base:Opportunity,e?:Estimate):Opportunity{
 if(!e)return base;
 if(e.status==='not_applicable')return {...base,status:'not_applicable',x:undefined,y:undefined,reason:'AI判为不适用（待人工复核）：'+e.basis,estimate:e};
 if(![e.saturation,e.saturation_low,e.saturation_high,e.annual,e.annual_low,e.annual_high].every(finite))return base;
 const links=urls(e.sources),source='AI估算 · '+e.kind+':'+e.id+(e.estimated_at?' · '+e.estimated_at.slice(0,10):'');
 const x:Axis={value:e.saturation!,low:e.saturation_low!,high:e.saturation_high!,basis:e.basis,urls:links,source,confidence:e.confidence};
 const y:Axis={value:e.annual!,low:e.annual_low!,high:e.annual_high!,basis:e.formula,urls:links,source,confidence:e.confidence};
 return {...base,status:'estimated',x,y,reason:'AI条件估算，未人工审核；不是实际成交或市场占有率。',estimate:e};
}
export function buildOpportunities(mods:ModuleItem[],tasks:Quest[],edits:Assessment[]=[],estimates:Estimate[]=[]){
 const auto=new Map(estimates.map(c=>[key(c.kind,c.id),c])),manual=new Map(edits.map(c=>[key(c.kind,c.id),c])),M=new Map<string,Opportunity>(),Q=new Map<string,Opportunity>();
 const qs=new Map(tasks.map(q=>[q.id,q]));const byModule=new Map<string,Quest[]>();
 for(const q of tasks){Q.set(q.id,corrected(fromEstimate(baseQuest(q),auto.get(key('quest',q.id))),manual.get(key('quest',q.id))));if(q.module_id){const g=byModule.get(q.module_id)||[];g.push(q);byModule.set(q.module_id,g)}}
 const inherited=(dst:Opportunity,src:Opportunity,from:string):Opportunity=>{
   if(dst.reviewed||dst.estimate||dst.status==='not_applicable'||src.status==='not_applicable'||src.estimate)return dst;
   const wrap=(a:Axis|undefined)=>a?{...a,source:'继承：'+from+' · '+a.source}:undefined;
   const x=dst.x||wrap(src.x),y=dst.y||wrap(src.y);
   return {...dst,x,y,status:x&&y?'assessed':'pending'};
 };
 const same=(a:string,b:string)=>!!a&&!!b&&normalized(a)===normalized(b);
 for(const m of mods){
  let o:Opportunity={kind:'module',id:m.id,title:m.title,type:m.direction||'灵感模块',status:'pending',reason:'模块未包含可比的市场和营收数据'};
  if(m.clustered_by==='technology'||(m.direction==='了解世界'&&m.is_project!==true))o={...o,status:'not_applicable',reason:'知识、资讯或技术材料，没有独立的商业项目'};
  // A linked quest may be preparatory work or cover a different idea. Require exactly one matching business identity.
  const ds=(byModule.get(m.id)||[]).filter(q=>same(q.title,m.title)||same(q.economics?.product||'',m.title));
  if(ds.length===1&&m.is_project===true)o=inherited(o,Q.get(ds[0].id)!,'同名关联任务 '+ds[0].id);
  if(ds.length>1)o.reason='多个同名业务口径；需人工确认，未合并或取最大值';
  M.set(m.id,corrected(fromEstimate(o,auto.get(key('module',m.id))),manual.get(key('module',m.id))));
 }
 for(const q of tasks){
  let o=Q.get(q.id)!;const m=q.module_id?M.get(q.module_id):undefined,p=q.parent_quest_id?qs.get(q.parent_quest_id):undefined;
  if(m&&(same(q.title,m.title)||same(q.economics?.product||'',m.title)))o=inherited(o,m,'明确同名灵感 '+m.id);
  if(p&&p.id!==q.id&&p.project===q.project&&((same(q.economics?.product||'',p.economics?.product||''))||same(q.title,p.title)))o=inherited(o,Q.get(p.id)!,'同业务父任务 '+p.id);
  Q.set(q.id,o);
 }
 return {M,Q};
}
export async function allModules(read:(path:string)=>Promise<{items:ModuleItem[];next_cursor?:string|null}>,source='all'){
 const rows=new Map<string,ModuleItem>(),seen=new Set<string>();let cursor='';
 do{const p=await read('/api/v2/modules?limit=100&source='+encodeURIComponent(source)+(cursor?'&cursor='+encodeURIComponent(cursor):''));for(const m of p.items||[])rows.set(m.id,m);cursor=p.next_cursor||'';if(cursor&&seen.has(cursor))throw new Error('灵感分页重复，请刷新重试');if(cursor)seen.add(cursor)}while(cursor);return [...rows.values()];
}
