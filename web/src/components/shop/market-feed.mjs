// Public, fixed hosts only. Never pass the request, store credentials or user queries upstream.
export const series={
  '100223':'DDR4 8GB 3200','100224':'DDR4 16GB 3200','100225':'DDR4 32GB 3200',
  '100268':'DDR5 16GB 5600','100269':'DDR5 16GB 6000','100270':'DDR5 32GB 5600','100271':'DDR5 32GB 6000',
  '100233':'PCIe 3.0 1TB','100243':'PCIe 4.0 512GB','100244':'PCIe 4.0 1TB','100245':'PCIe 4.0 2TB'
};
export function marketUrl(key){
  if(typeof key!=='string'||!Object.hasOwn(series,key))throw Object.assign(Error('没有这个行情分类'),{status:400});
  return 'https://www.chinaflashmarket.com/price/ews/'+key;
}
export function marketRead(key,body){
  const url=marketUrl(key);
  const text=body.replace(/<[^>]+>/g,' ').replace(/&nbsp;/gi,' ').replace(/\s+/g,' ');
  const label=series[key];
  const identity=label.startsWith('DDR')?label.replace(' ',' UDIMM '):'Channel SSD '+label.split(' ')[2]+' '+label.slice(0,8);
  if(!text.toLowerCase().includes(identity.toLowerCase())||!text.includes('本周价')||!text.includes('美元'))throw Error('来源格式有变');
  const points=[];
  for(const m of text.matchAll(/\b(20\d\d-\d\d-\d\d) (\d+\.\d+) (\d+\.\d+) (\d+\.\d+)(?= |$)/g)){
    const [,date,lo,hi,price]=m;
    if(!Number.isFinite(Date.parse(date))||new Date(date).toISOString().slice(0,10)!==date||+lo<=0||+lo>+price||+price>+hi||+hi>10000)continue;
    const prev=points.find(r=>r.date===date);
    if(prev&&prev.price!==+price)throw Error('同一天价格冲突');
    if(!prev)points.push({date,price:+price});
  }
  points.sort((a,b)=>a.date.localeCompare(b.date));
  if(points.length<12||points.length>35)throw Error('周价记录数量不足');
  const start=points[0],end=points.at(-1);
  if(points.some((p,i)=>i>0&&Date.parse(p.date)-Date.parse(points[i-1].date)<4*864e5))throw Error('数据并非周价');
  if(end.date>new Date(Date.now()+8*3600e3).toISOString().slice(0,10))throw Error('报价日期异常');
  const values=points.map(p=>p.price).sort((a,b)=>a-b);
  const fourth=[...points].reverse().find(x=>new Date(end.date)-new Date(x.date)>=28*86400000);
  if(!fourth)throw Error('报价时间范围过短');
  const mid=Math.floor(values.length/2);
  return {key,label,url,from:start.date,first:start.price,to:end.date,current:end.price,prior:fourth.price,
    priorDate:fourth.date,count:points.length,weekly:points.map(p=>[p.date,p.price]),min:values[0],max:values.at(-1),median:(values[mid]+values[values.length-mid-1])/2};
}
const marketCache=new Map();
export async function fetchMarket(key,fetcher=fetch) {
  const url=marketUrl(key);
  const cached=marketCache.get(key);
  if(cached&&Date.now()-cached.time<6*3600e3)return cached.data;
  const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),6500);
  try{
    const r=await fetcher(url,{redirect:'error',signal:controller.signal,headers:{Accept:'text/html'}});
    if(!r.ok||Number(r.headers.get('content-length'))>2_000_000)throw Error('行情源暂时不可用');
    const data=marketRead(key,await r.text());
    marketCache.set(key,{time:Date.now(),data});
    return data;
  }finally{clearTimeout(timer)}
}
