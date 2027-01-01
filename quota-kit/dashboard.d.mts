export type QuotaItem = {
  group?: 'workbuddy' | 'doubao' | 'gpm';
  title?: string;
  metric?: string;
  name: string;
  detail: string;
  remaining: number | null;
  limit: number | null;
  estimate?: boolean;
};
type Trend = {
  hours: number; samples: number; used: number; peak?: number; reference: number | null;
  remaining: number | null; safe: number | null; attempts: number; missing: boolean;
  partial?: boolean; unconfirmed: boolean; last429?: number; reset?: number;
  recovered?: number; expected?: number; explicit: boolean; heavyMinutes?: number;
};
export type ModelReceipt={at:number;kind:string;model:string;status:number;input?:number;output?:number;total?:number;credits?:number};
export type ModelContext={
  catalog?:{id:string;free:boolean}[];
  routeKnown?:boolean;
  policy?:{id?:string;members?:string[];paused?:boolean;free?:boolean}|null;
  log?:ModelReceipt[];
  installed?:boolean;
  doubao?:boolean;
  cool?:Record<string,number>;
};
export type ModelStatus={
  eligibility:'free'|'not-free'|'unknown'; binding:'bound'|'paused'|'unbound'|'unknown';
  qualification:string;bound:string;observation:string;prior:string;coolUntil?:number;
};
type Meter={model:string;hours?:number;remaining?:number|null;limit?:number|null;missing?:number;resetsAt?:string;used?:number;calls?:number;ok?:number;headroom?:number|null;availableCalls?:number|null;last429?:number;until?:number};
type Quota={synced:boolean;asOf:number;credits:{remaining:number;limit:number};models:Meter[]};
export function creditGuard(q?:Quota,stale?:boolean,now?:number):{state:'unknown'|'blocked'|'open';label:string;reserve?:number};
export function verifiedSuccess(r?:ModelReceipt):boolean;
export function receiptLabel(r?:ModelReceipt):string;
export function modelStatus(context:ModelContext|undefined,model:string):ModelStatus;
export function modelRows<T extends Meter>(q:{models:T[]}|undefined,context:ModelContext|undefined):Array<Partial<T>&{model:string}>;
export function modelProbeGuard(m?:Meter):{state:'blocked'|'open'|'not-limited'|'unknown';label:string;headroom?:number;need?:number};
export function quotaDisplayBlocked(status:ModelStatus,guard:ReturnType<typeof creditGuard>,meter?:Meter,now?:number):string|null;
export function summary(data: {
  limit:number|null; used:number;
  quota?:Quota; modelContext?:ModelContext; stale?:boolean;now?:number;
  trends?:{receipt?:{at:number;before:number;after:number;listed:number;free:boolean};sessions?:{latest:number;recent:number};synced:boolean;hy:Trend;native?:Trend;mira:Trend;cli:Trend};
}):QuotaItem[];
export function channelItems(data:Parameters<typeof summary>[0],group:NonNullable<QuotaItem['group']>):QuotaItem[];
