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
export function summary(data: {
  limit:number; used:number; privateStoreBlocked?:string|null;
  quota?:{synced:boolean;asOf:number;credits:{remaining:number;limit:number};
    models:Array<{model:string;hours:number;remaining:number|null;limit:number|null;missing:number;resetsAt?:string}>};
  trends?:{receipt?:{at:number;before:number;after:number;listed:number;free:boolean};sessions?:{latest:number;recent:number};synced:boolean;hy:Trend;native?:Trend;mira:Trend;cli:Trend};
}):QuotaItem[];
export function channelItems(data:Parameters<typeof summary>[0],group:NonNullable<QuotaItem['group']>):QuotaItem[];
