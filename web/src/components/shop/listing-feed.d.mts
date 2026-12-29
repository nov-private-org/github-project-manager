export type Listing={
  id:string;url:string;sku:string;model:string;option:string;seller:string;
  stock:'in'|'out'|'unknown'|'preorder';cable:boolean;region:string;
  unitPromo?:{original:number;discount:number;starts:number;expires:number}|null;weightGrams?:number|null;
  price:number|null;limited:boolean;expires:number|null;shippingThreshold:number|null;observed:number;
};
export type Listings={rows:Listing[];missing:string[]};
export const packages:Readonly<Record<string,Pick<Listing,'sku'|'model'|'option'>>>;
export function jdUrl(id:string):string;
export function jdListing(id:string,body:string,observed?:number):Listing;
export function fetchListings(fetcher?:typeof fetch,now?:number):Promise<Listings>;
