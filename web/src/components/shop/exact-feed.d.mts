export type ExactKey='jd'|'freight'|'ehsy'|'rsn'|'zb'|'sn'|'brand'|'model'|'code';
export type ExactRow={
  key:ExactKey;observed:number;amount:number|null;stock:'in'|'out'|'preorder'|'unknown';shipping:null;expires:number|null;
  region?:string;limit?:boolean;ordinaryFee?:number;threshold?:number|null;grams?:number|null;baseShipping?:0|null;
  promotion?:{original:number;discount:number;starts:number;expires:number}|null;
  days?:number|null;noReturn?:boolean;conflict?:boolean;scanned?:number;ids?:string[];
};
export type ExactSet={rows:ExactRow[];missing:ExactKey[];elapsedMs:number};
export const exactPages:Readonly<Record<ExactKey,string>>;
export function readExact(key:ExactKey,body:string,observed?:number):ExactRow;
export function fetchExact(fetcher?:typeof fetch,now?:number):Promise<ExactSet>;
