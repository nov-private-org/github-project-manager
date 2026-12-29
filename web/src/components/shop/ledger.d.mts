export type Offer={
  id:string;sku:string;category:string;name:string;seller:string;
  price:number;shipping:number|null;discount:number;stock:'in'|'out'|'unknown';
  observed:string;until:string;condition:string;url:string;
};
export type Ledger={version:number;offers:Offer[]};
export type Change={action:'save';items:Offer[]}|{action:'remove';id:string};
export function sourceUrl(text:string):string;
export function validateOffer(input:unknown):Offer;
export function applyChange(state:Ledger,input:Change&{version:number}):Ledger;
