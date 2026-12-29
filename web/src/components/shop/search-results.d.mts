export type Market='tb'|'jd'|'dy'|'pdd'|'ali'|'dw'|'xy'|'zz';
export const markets:Record<Market,{name:string;domains:string[]}>;
export function productLink(raw:string,expected?:Market):{id:Market;url:string}|undefined;
export type Candidate={id:Market;title:string;option:string;price:number|null;used:boolean;url:string;selectionHint?:'10902';
  checks:string[];matched:boolean;source:'api'|'web'};
export function candidates(query:string,source:Market|'web',rows:unknown[],scope:Market[]):Candidate[];
export function priceFen(value:unknown):number|null;
