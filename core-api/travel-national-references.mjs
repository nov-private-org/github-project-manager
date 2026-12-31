import fs from 'node:fs';
import {createHash} from 'node:crypto';
import {REGIONS,projectTravelRegion} from './travel-regions.mjs';
import {PINNED_SOURCES,buildPinnedRows} from './travel-pinned-sources.mjs';

const national=JSON.parse(fs.readFileSync(new URL('./travel-national-references.json',import.meta.url),'utf8'));
const seasonal=JSON.parse(fs.readFileSync(new URL('./travel-season-evidence.json',import.meta.url),'utf8'));
const tree=new Map(REGIONS.nodes.map(n=>[n.code,n]));
const assert=(ok)=>{if(!ok)throw Error('历史参考事实、行政区或关联证据校验失败');};
const publicHttps=v=>{try{const u=new URL(v);return u.protocol==='https:'&&!u.username&&!u.password;}catch{return false;}};
const date=v=>v===null||v===undefined||(/^\d{4}-\d{2}-\d{2}$/.test(v)&&Number.isFinite(Date.parse(v))&&new Date(v).toISOString().slice(0,10)===v);
const text=(v,n=240)=>typeof v==='string'&&!!v.trim()&&v.length<=n&&!/[\u0000-\u001f\u007f]/.test(v);
const iso=v=>typeof v==='string'&&Number.isFinite(Date.parse(v));
const digest=v=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v);
function location(l){
 const p=tree.get(l.provinceCode),c=tree.get(l.cityCode),d=tree.get(l.districtCode);
 assert(p?.level==='province'&&p.name===l.province);
 assert(l.cityCode===null?l.city===null:c?.level==='city'&&c.name===l.city&&c.parentCode===p.code);
 assert(l.districtCode===null?l.district===null:d?.level==='district'&&d.name===l.district&&d.parentCode===(c?.code||p.code));
 return Object.freeze({province:p.name,city:c?.name||null,district:d?.name||null,provinceCode:p.code,cityCode:c?.code||null,districtCode:d?.code||null,...(text(l.regionRaw)?{regionRaw:l.regionRaw}:{})});
}
const sourceMap=new Map();
assert(national.version===1&&national.sources.length===10&&national.rows.length===61);
for(const s of national.sources){
 assert(text(s.id)&&publicHttps(s.url)&&digest(s.sha256)&&iso(s.observedAt)&&date(s.publishedAt)&&Number.isInteger(s.expectedBytes)&&s.expectedBytes>0&&s.expectedBytes<=1024*1024&&!sourceMap.has(s.id));
 sourceMap.set(s.id,Object.freeze(s));
}
const observed=Object.freeze(national.rows.map(r=>{
 const s=sourceMap.get(r.sourceId);
 assert(s&&text(r.id)&&text(r.name)&&Array.isArray(r.locations)&&r.locations.length>=1&&r.locations.length<=2&&r.status==='unknown'&&r.currentGradeVerified===false&&date(r.announcementDate)&&date(r.publishedAt)&&date(r.asOf)&&date(r.awardDate)&&(r.grade===null||/^[1-5]A$/.test(r.grade)));
 assert(r.assessmentYear==null||Number.isInteger(r.assessmentYear)&&r.assessmentYear>=1900&&r.assessmentYear<=2026);
 const locations=Object.freeze(r.locations.map(location));
 const primary=locations.length===1?locations[0]:{provinceCode:null,cityCode:null,districtCode:null};
 const support=(sid,i)=>{
   const v=sourceMap.get(sid);assert(v);
   const isPrimary=i===0;
   return Object.freeze({id:r.id+'-'+sid,sourceId:sid,sourceUrl:v.url,sourceLocator:isPrimary&&r.rowNumber?'公告序号 '+r.rowNumber:'原始官方资料',sourceDigest:v.sha256,provider:v.title||'官方公开旅游资料',kind:isPrimary?r.kind:'official-statistical-list',grade:r.grade,publishedDate:v.publishedAt??null,announcementDate:isPrimary?r.announcementDate??null:null,snapshotDate:isPrimary?r.asOf??null:(sid==='xz-stats-2025'?'2025-12-31':null),awardDate:isPrimary?r.awardDate??null:null,assessmentYear:isPrimary?r.assessmentYear??null:null,observedAt:v.observedAt,summary:v.evidenceNote||'历史认定公告事实；现时等级、开放与季节未知。',locations});
 };
 const supportingSources=Object.freeze([r.sourceId,...(r.alsoSourceIds||[])].map(support));
 const main=supportingSources[0];
 return Object.freeze({id:r.id,entityId:r.id,sourceId:'national-reference',place:r.name,region:locations.map(l=>[l.province,l.city,l.district,l.regionRaw].filter(Boolean).join('·')).join(' / '),country:'中国',...primary,locations,category:'attraction',seasons:[],months:[],seasonBasis:null,publishedDate:main.publishedDate,snapshotDate:main.snapshotDate,announcementDate:main.announcementDate,awardDate:main.awardDate,assessmentYear:main.assessmentYear,grade:r.grade,currentGradeVerified:false,eventDate:null,sourceUpdatedAt:null,provider:main.provider,sourceUrl:main.sourceUrl,sourceLocator:main.sourceLocator,observedAt:main.observedAt,summary:main.summary,evidence:'source-read',referenceMethod:'independent-source-review',supportingSources,license:'私人资料历史客观事实与原链接；未经授权不作商业转载',licenseUrl:null,event:'reference',currentStatus:'unknown',isLive:false,validUntil:null});
}));
assert(new Set(observed.map(r=>r.id)).size===61&&new Set(observed.flatMap(r=>r.locations.map(l=>l.provinceCode))).size===34&&observed.reduce((n,r)=>n+r.locations.length,0)===62);
export const NATIONAL_REFERENCE_SOURCE=Object.freeze({id:'national-reference',collectable:false,provider:'全国34省级历史官方参考（已核61项）',url:null,license:'私人最低必要客观事实及原链接；非全国完整名录',cadence:'独立原始来源人工核对，非在线采集、非实时',checkedAt:national.sources.map(s=>s.observedAt).sort().at(-1),count:61,referenceSourceCount:10});
const PIN_MAP=new Map(PINNED_SOURCES.map(s=>[s.id,s]));
const PIN_ROWS=new Map();
const pinnedRows=id=>{
 if(!PIN_ROWS.has(id))PIN_ROWS.set(id,buildPinnedRows(id,0).map(projectTravelRegion));
 return PIN_ROWS.get(id);
};
function verifiedTarget(sourceId,id){
 const s=PIN_MAP.get(sourceId),r=pinnedRows(sourceId).find(r=>r.id===id);
 assert(s&&r&&s.endpoint===r.sourceUrl);
 return {id:r.id,sourceId:r.sourceId,place:r.place,provinceCode:r.provinceCode,cityCode:r.cityCode,districtCode:r.districtCode,sourceUrl:r.sourceUrl,sourceLocator:r.sourceLocator};
}
function exactlyMatches(r,t){return r&&Object.entries(t).every(([k,v])=>r[k]===v);}
// Deliberately finite, reviewed alias list. No fuzzy or whole-name heuristic.
const mergeSpec=[
 ['mct-5a-2024-02-06-01','beijing-official','be-f78438f6cc50d210aff8a586'],
 ['mct-5a-2024-02-06-02','hebei-official','he-5ff4f65f15fa1fca49135a23'],
 ['mct-5a-2024-02-06-10','fujian-official','fu-43a1466f34338bf4ce48094f'],
 ['mct-5a-2024-12-26-11','guangdong-official','gu-a4f6f81330e5bc831dc31d70']
];
const merges=new Map(mergeSpec.map(([ref,sid,id])=>{
 const n=observed.find(r=>r.id===ref),target=verifiedTarget(sid,id),l=n.locations[0];assert(n.locations.length===1&&l.provinceCode===target.provinceCode&&l.cityCode===target.cityCode&&(l.districtCode===null||l.districtCode===target.districtCode));
 return [ref,target];
}));
const seasonMap=new Map(),seasonMonths={spring:[3,4,5],summer:[6,7,8],autumn:[9,10,11],winter:[12,1,2]};
assert(seasonal.count===10&&seasonal.rows.length===10);
for(const e of seasonal.rows){
 const src=PINNED_SOURCES.find(s=>s.endpoint===e.placeSourceURL&&s.sha256===e.placeSourceSHA);
 assert(src&&Number.isInteger(e.year)&&e.year>=2020&&e.year<=2026&&Object.hasOwn(seasonMonths,e.season)&&Array.isArray(e.months)&&e.months.every(m=>seasonMonths[e.season].includes(m))&&new Set(e.months).size===e.months.length&&date(e.eventStart)&&date(e.eventEndConfirmed)&&date(e.publishedAt)&&e.publishedAt?.startsWith(String(e.year))&&iso(e.observedAt)&&publicHttps(e.sourceUrl)&&e.currentOpen===null&&e.nextSeasonEventConfirmed===false&&(e.bodySHA===null||digest(e.bodySHA)));
 if(e.eventStart!==null)assert(e.eventStart.startsWith(String(e.year))&&e.months.includes(Number(e.eventStart.slice(5,7))));
 if(e.eventEndConfirmed!==null)assert(e.eventStart&&e.eventEndConfirmed>=e.eventStart);
 const known=pinnedRows(src.id).filter(r=>r.place===e.place.name&&r.sourceLocator.endsWith('第'+e.place.rowNumber+'行')&&r.region.includes(e.place.city)&&(e.place.district?r.region.includes(e.place.district):r.districtCode===null));
 assert(known.length===1);
 const target=verifiedTarget(src.id,known[0].id),scope=e.scope;
 assert(scope==='place'&&e.subPlace===null||scope==='sub-place'&&text(e.subPlace)&&publicHttps(e.associationSourceUrl));
 const eventKey=createHash('sha256').update([target.id,e.year,e.season,e.sourceUrl,e.eventStart||'',e.subPlace||''].join('|')).digest('hex').slice(0,24);
 const ev=Object.freeze({id:'season-'+eventKey,targetId:target.id,season:e.season,months:e.months,year:e.year,scope,placeName:e.place.name,subPlace:e.subPlace,eventStart:e.eventStart,eventEndConfirmed:e.eventEndConfirmed,publishedDate:e.publishedAt,observedAt:e.observedAt,sourceUrl:e.sourceUrl,sourceLocator:e.sourceLocator,associationSourceUrl:e.associationSourceUrl,summary:e.summary,periodNote:e.periodNote,evidenceType:e.evidenceType,currentOpen:null,nextSeasonEventConfirmed:false,bodySHA:e.bodySHA,associationNote:e.associationNote,placeSourceSHA:e.placeSourceSHA,publisher:e.publisher,responseBytes:e.responseBytes??null});
 assert(!seasonMap.has(ev.id));seasonMap.set(ev.id,{target,ev});
}
// Stored provider histories are untouched. This is a read projection of
// separately reviewed public historical references and explicit associations.
export function projectNationalReferences(baseRows){
 const rows=baseRows.map(r=>({...r})),byId=new Map(rows.map(r=>[r.id,r]));
 let nationalMergedCount=0,seasonEvidenceCount=0;
 for(const n of observed){
  const t=merges.get(n.id),r=t&&byId.get(t.id);
  if(t&&exactlyMatches(r,t)){r.supportingSources=[...(r.supportingSources||[]),...n.supportingSources];nationalMergedCount++;}
  else rows.push({...n});
 }
 const unlinkedSeasonEvidence=[];
 for(const {target,ev} of seasonMap.values()){
  const row=byId.get(target.id);
  if(exactlyMatches(row,target)){row.seasonEvidence=[...(row.seasonEvidence||[]),ev];seasonEvidenceCount++;}
  else unlinkedSeasonEvidence.push(ev);
 }
 const provinces=new Set(rows.flatMap(r=>r.locations?.length?r.locations.map(l=>l.provinceCode):[r.provinceCode]).filter(Boolean));
 return {rows,unlinkedSeasonEvidence,coverageStats:{coveredProvinceCount:provinces.size,nationalReferenceFacts:61,nationalMergedCount,nationalStandaloneCount:61-nationalMergedCount,seasonEvidenceCount,seasonFactsReviewed:seasonMap.size}};
}
