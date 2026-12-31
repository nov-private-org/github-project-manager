export type TravelSeason='spring'|'summer'|'autumn'|'winter';
export type SeasonEvidence={
 id:string;season:TravelSeason;months:number[];year:number;scope:'place'|'sub-place';
 placeName:string;subPlace:string|null;eventStart:string|null;eventEndConfirmed:string|null;
 publishedDate:string|null;observedAt:string;sourceUrl:string;sourceLocator:string;
 associationSourceUrl?:string|null;summary?:string|null;periodNote?:string|null;evidenceType?:string|null;
 currentOpen:null;nextSeasonEventConfirmed:false;bodySHA:string|null
};
type SeasonRow={seasons:TravelSeason[];months:number[];seasonEvidence?:SeasonEvidence[]};
const validSeasons=new Set<TravelSeason>(['spring','summer','autumn','winter']);
const validMonth=(month:unknown):month is number=>Number.isInteger(month)&&Number(month)>=1&&Number(month)<=12;
const publicHttps=(str:unknown)=>{if(typeof str!=='string')return false;try{const u=new URL(str);return u.protocol==='https:'&&!u.username&&!u.password;}catch{return false;}};
// An item without a season, year or source is
// not evidence for filtering. Empty months are valid season-only historical evidence; dates never supply inferred months/seasons.
export function historicalSeasons(row:SeasonRow):SeasonEvidence[]{
 return Array.isArray(row.seasonEvidence)?row.seasonEvidence.filter(e=>e&&typeof e.id==='string'&&validSeasons.has(e.season)&&Array.isArray(e.months)&&e.months.every(validMonth)&&Number.isInteger(e.year)&&publicHttps(e.sourceUrl)&&!!e.sourceLocator&&(e.scope==='place'||e.scope==='sub-place')):[];
}
export function hasSeasonClue(row:SeasonRow):boolean{return row.seasons.length>0||historicalSeasons(row).length>0;}
export function matchesSeasonMonth(row:SeasonRow,season:string,month:string):boolean{
 if(season==='all'&&month==='all')return true;
 const monthOk=(months:number[])=>month==='all'||months.includes(Number(month));
 const evidence=historicalSeasons(row);
 if(season==='unknown')return row.seasons.length===0&&evidence.length===0&&monthOk(row.months);
 const direct=(season==='all'||row.seasons.includes(season as TravelSeason))&&monthOk(row.months);
 // Each event must satisfy the whole conjunction. Do not use spring from
 // one document and October from a different document to fabricate a match.
 return direct||evidence.some(e=>(season==='all'||e.season===season)&&monthOk(e.months));
}
