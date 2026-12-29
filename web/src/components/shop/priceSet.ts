import type {Line,Point} from './evidence.ts';

// The last observation in a calendar week need not fall on the same day for every part.
function bucket(p:Point){
  if(p.source==='report'||p.source==='reference')return p.date.slice(0,7);
  if(p.source!=='promo'&&p.source!=='wholesale')return p.date;
  const date=new Date(p.date+'T00:00:00Z');
  date.setUTCDate(date.getUTCDate()-(date.getUTCDay()+6)%7);
  return date.toISOString().slice(0,10);
}

export function sumPrices(selection:Line[],from:string,to:string):{points:Point[];issue?:string}{
  const parts=[...new Map(selection.map(line=>[line.key,line])).values()];
  if(!parts.length)return {points:[],issue:'选择要计入总价的商品。'};
  const first=parts[0];
  if(parts.some(line=>line.unit!==first.unit)||first.unit==='元/GB'&&parts.length>1)
    return {points:[],issue:'请选择相同币种的整件价格。每 GB 单价不能直接与配件价格相加。'};
  const groups=new Map<string,Map<string,Point>>();
  for(const line of parts){
    for(const p of line.points){
      if(p.date<from||p.date>to||!Number.isFinite(p.price)||p.price<=0)continue;
      const k=p.source+':'+bucket(p);
      const row=groups.get(k)??new Map<string,Point>();
      const current=row.get(line.key);
      if(!current||current.date<p.date)row.set(line.key,p);
      groups.set(k,row);
    }
  }
  const points:Point[]=[];
  for(const group of groups.values()){
    if(group.size!==parts.length)continue;
    const row=Array.from(group.values());
    const price=row.reduce((n,p)=>n+Math.round(p.price*1000),0)/1000;
    const date=row.reduce((d,p)=>p.date>d?p.date:d,row[0].date);
    points.push({date,price,source:row[0].source,n:row.length});
  }
  points.sort((a,b)=>a.date.localeCompare(b.date));
  return points.length?{points}:{points,issue:'这段时间没有全部商品都报价的同来源记录。可减少勾选或扩大时间范围。'};
}
