import {useEffect,useRef,useState} from 'react';
import {exactPages,type ExactRow,type ExactSet} from './exact-feed.mjs';
import type {Candidate,Market} from './search-results.mjs';
import {itemWords,storeName,type Store} from './exact-checkout.ts';
import {routes,routeUrl} from './marketplaces.ts';

export const chinaTime=(ms:number)=>new Date(ms+8*3600000).toISOString().slice(5,16).replace('T',' ');
type SearchSet={web:{status:string};items:Candidate[];platforms:{id:Market;status:string}[];
  at:number;elapsedMs:number;cost:string[];cached:boolean;query:string;platform:string};
const tbUrl='https://pcdetail.taobao.com/Qmh4a3ZZdWI0a3hZTGxmTStjdHMvdz09.html';
const notes:Record<Store,string>={
  jd:'待核单件活动、收货地和优惠',tb:'选 NVMe 10Gbps 配 Type-C 线 10902，避开默认 90408',
  dy:'未核到同货号的直播商品',pdd:'未核到同款单买价，已排除混选页',ali:'需 10902 且一件起订',
  xy:'只收全新未拆、配件齐全的同款',zz:'只收全新同款，核对服务费',dw:'需核对货号、服务费和配送费',
  ehsy:'待核单件运费与企业购买条件',rsn:'需核对配线、库存和配送',sn:'需核对货号与接口参数',zb:'待核货号和单件配送成本'
};
const headers={'x-repo-board':'1'};
export function useSources(){
  const [batch,setBatch]=useState<ExactSet>(),[busy,wait]=useState(true),[round,next]=useState(0);
  const [result,show]=useState<SearchSet>(),[lookup,setLookup]=useState(''),[failed,fail]=useState(false);
  const searcher=useRef<AbortController|null>(null);
  useEffect(()=>{
    const cancel=new AbortController();
    let mounted=true;
    const timer=window.setTimeout(()=>cancel.abort(),10500);
    fetch('/api/shop/exact',{headers,signal:cancel.signal,cache:'no-store'}).then(async r=>{
      if(!r.ok)throw Error();
      const data:ExactSet=await r.json();
      if(!Array.isArray(data.rows)||!Array.isArray(data.missing))throw Error();
      if(mounted)setBatch(data);
    }).catch(()=>{if(mounted)setBatch(undefined)}).finally(()=>{clearTimeout(timer);if(mounted)wait(false)});
    return ()=>{mounted=false;clearTimeout(timer);cancel.abort()};
  },[round]);
  useEffect(()=>()=>searcher.current?.abort(),[]);
  async function search(id:Store|'all'){
    if(searcher.current)return;
    const controller=new AbortController();
    const timer=window.setTimeout(()=>controller.abort(),17500);
    searcher.current=controller;setLookup(id);show(undefined);fail(false);
    try{
      const r=await fetch('/api/shop/search',{method:'POST',headers:{...headers,'Content-Type':'application/json'},
        body:JSON.stringify({query:itemWords,platform:id}),signal:controller.signal,cache:'no-store'});
      if(!r.ok)throw Error();
      const data:SearchSet=await r.json();
      if(data.query!==itemWords||!Array.isArray(data.items)||!data.web||!Array.isArray(data.platforms))throw Error();
      show(data);
    }catch{fail(true)}
    finally{clearTimeout(timer);searcher.current=null;setLookup('')}
  }
  return {batch,busy,refresh:()=>{wait(true);next(n=>n+1)},result,lookup,failed,search};
}
export type Sources=ReturnType<typeof useSources>;
export const aliKeys=['model','brand','code'];
export function summarizeSource(id:Store,rows:ExactRow[]){
  const r=rows.find(v=>v.key===id);
  if(id==='ali'){
    const checked=rows.filter(x=>aliKeys.includes(x.key));
    const count=checked.reduce((n,x)=>n+(x.scanned||0),0);
    const hits=new Set(checked.flatMap(x=>x.ids||[])).size;
    if(count)return count+' 张商品卡，'+(hits?hits+' 条需核规格':'未确认同货号');
  }
  if(!r)return notes[id];
  if(id==='jd'){
    if(r.stock==='out')return '页面默认地区无货';
    if(r.stock==='preorder')return '页面显示预订，暂不比较';
    return r.baseShipping===0?'已核单线款，基础运费有门槛':r.amount?'已核单线款，运费待核':'已核单线款，未读到有效单价';
  }
  if(id==='sn'&&r.conflict)return '接口参数冲突，已排除网页报价';
  if(id==='ehsy')return '包装清单吻合，运费待核';
  if(id==='zb')return '配线吻合，货号和运费待核';
  return notes[id];
}
export function pageLink(id:Store){
  if(id==='jd'||id==='sn'||id==='ehsy'||id==='rsn'||id==='zb')return {href:exactPages[id],label:'看商品'};
  if(id==='tb')return {href:tbUrl,label:'选 10902'};
  const route=routes.find(v=>v.name===storeName(id))!;
  return {href:routeUrl(route,itemWords),label:route.build?'搜同款':'去官网'};
}
