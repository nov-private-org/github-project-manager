export type SupplyRow={
  id:string;source:'ali'|'ehsy';kind:'from'|'display'|'unit';title:string;seller:string;
  amount:number|null;upper?:number;unit:string;observed:number;stock:'unknown';shipping:null;
  option?:'tp10'|'m6'|'jeyi';days?:number|null;noReturn?:boolean;
};
export type SupplyCounts={total:number;bulk:number;unknown:number;other:number;kept:number};
export type SupplySet={
  rows:SupplyRow[];counts:SupplyCounts|null;categoryAt:number|null;conflicts:string[];missing:string[];elapsedMs:number;
};
export function readCategory(body:string,now?:number):{counts:SupplyCounts;rows:SupplyRow[];observed:number;contested:string[]};
export function readOption(id:string,body:string,now?:number):SupplyRow;
export function readRetail(id:string,body:string,now?:number):SupplyRow;
export function fetchSupply(fetcher?:typeof fetch,now?:number):Promise<SupplySet>;
