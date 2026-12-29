export type Market={key:string;label:string;url:string;from:string;first:number;to:string;current:number;prior:number;priorDate:string;count:number;weekly:[string,number][];min:number;max:number;median:number};
export const series:Record<string,string>;
export function marketRead(key:string,body:string):Market;
export function marketUrl(key:string):string;
export function fetchMarket(key:string,fetcher?:typeof fetch):Promise<Market>;
