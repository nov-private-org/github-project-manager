import { useEffect, useRef, useState } from 'react';
import { ArrowUpRight, ChevronLeft, ChevronRight, Download, ExternalLink, FilePlus2, MessageSquareText, Search, X } from '../icons';
import { tools } from './catalog';
import { sendTo } from './bridge';
import regions from './regions.json';
import './research.css';
import './markets.css';

type Market=typeof regions[number];
const sectors=['全部',...new Set(regions.map(r=>r.sector))];
const stages=[...new Set(regions.map(r=>r.strength))];
const stageNotes:Record<string,string>={
 CN:'含成交公告',US:'历史审批事项',UK:'曾公开征集投标',JP:'供应商披露',SG:'校方披露',NZ:'官方工作坊',IN:'校方活动',AU:'校方免费提供',KR:'公共免费服务'
};
const proof=regions.flatMap(r=>r.sources).length;
function brief(m:Market){
 return [m.country+' · '+m.title,'潜在买方　'+m.buyer,'事实　'+m.evidence,'边界　'+m.risk,'分工　'+m.resources,'开场　'+m.opening,
 '交付　'+m.result,'继续条件　'+m.pass,'暂停条件　'+m.stop,'演示工具',...m.slugs.map(s=>tools.find(t=>t.slug===s)!.name+'　'+location.origin+'/#/app/'+s),'公开来源 · 2026-12-27', ...m.sources.map(x=>x.label+'　'+x.url)].join('\n\n');
}
function download(m:Market){
 const url=URL.createObjectURL(new Blob([brief(m)],{type:'text/plain;charset=utf-8'}));
 const a=document.createElement('a');
 a.href=url;
 a.download=m.country+'-'+m.title+'.txt';
 a.click();
 setTimeout(()=>URL.revokeObjectURL(url),3000);
}

function MarketDetail({item:m,close}:{item:Market;close:()=>void}){
 const dialog=useRef<HTMLDialogElement>(null);
 useEffect(()=>{const d=dialog.current!;d.showModal();return()=>d.close()},[]);
 const pitch=m.country+' · '+m.title+'。请与'+m.buyer+'核对具体需求。'+m.resources+'交付一份试样，范围为'+m.result+'继续条件为'+m.pass+'暂停条件为'+m.stop;
 return <dialog ref={dialog} className="br-drawer bm-drawer" onCancel={event=>{event.preventDefault();close()}} aria-label={m.country+'生意机会'} onClick={e=>{if(e.target===dialog.current&&e.clientX<dialog.current.getBoundingClientRect().left)close()}}>
  <header><h2>{m.country} · {m.title}</h2><button onClick={close} aria-label="关闭"><X/></button></header>
  <article>
   <h3>先找谁</h3><b>{m.buyer}</b>
   <p>{m.resources}</p>
   <div className="br-note"><b><MessageSquareText size={16}/> 可以这样问</b><div>{m.opening}</div></div>
   <div className="br-buttons">
     {m.code==='CN'&&<a className="bm-start" href="#/practice">试一次双人复盘 <ArrowUpRight size={15}/></a>}
     <button onClick={()=>sendTo('inbox',m.country+'试单',pitch)}><FilePlus2 size={16}/>转为任务草稿</button>
     <button onClick={()=>download(m)}><Download size={16}/>下载提纲</button>
   </div>
   <h3>现场演示</h3>
   <div className="bm-tools">{m.slugs.map((s,i)=>{
    const t=tools.find(t=>t.slug===s)!;
    return <a href={'#/app/'+s} key={s}><span>{i+1}</span>{t.name}<ArrowUpRight size={13}/></a>
   })}</div>
   <p>{m.result}</p>
   <dl className="bm-rules"><dt>继续</dt><dd>{m.pass}</dd><dt>暂停</dt><dd>{m.stop}</dd></dl>
   <a className="bl-link" href={'#/trials?region='+m.code}>记录报价、回款和工时 <ChevronRight size={16}/></a>
   <hr/>
   <h3>{m.strength} {stageNotes[m.code]&&'· '+stageNotes[m.code]}</h3>
   <p>{m.evidence}</p><p><b>局限　</b>{m.risk}</p>
   <div className="br-sources">{m.sources.map(({url,label})=><a href={url} key={url} target="_blank" rel="noreferrer">{label} <ExternalLink size={12}/></a>)}</div>
   <small>公开材料核对至 2026-12-27。潜在买方、话术、分工和验收条件均为试做方案，尚未代表你联系任何人。</small>
  </article>
 </dialog>
}

let last={sector:'全部',query:'',stage:'',page:0};
export default function Markets({route}:{route:string}){
 const [view,change]=useState(last);
 const {sector,query,stage,page}=view;
 function patch(values:Partial<typeof view>){last={...view,page:0,...values};change(last)}
 const code=new URLSearchParams(route.split('?')[1]).get('region');
 const detail=regions.find(r=>r.code===code);
 const filtered=regions.filter(r=>(sector==='全部'||r.sector===sector)&&(!stage||r.strength===stage)&&
 [r.code,r.country,r.title,r.buyer,r.evidence,r.resources,...r.slugs.map(s=>tools.find(t=>t.slug===s)!.name)].some(t=>t.toLowerCase().includes(query.trim().toLowerCase())));
 const pages=Math.ceil(filtered.length/10);
 const current=Math.min(page,Math.max(0,pages-1));
 const rows=filtered.slice(current*10,current*10+10);
 const close=()=>location.replace('#/markets');
 return <section className="br-page bm-page">
  <div className="bl-title"><h1>生意机会 <span>{regions.length} 国</span></h1>
   <a className="bl-link" href="#/trials">试单记录 <ChevronRight size={16}/></a></div>
  <p className="br-intro">先约一位招聘朋友核对虚构案例，再向有预算的负责人演示。<a className="br-accent" href="#/practice">打开面试复盘样例 →</a></p>
  <div className="bm-filter">
   <div className="br-options">{sectors.map(q=><button key={q} aria-pressed={sector===q} onClick={()=>patch({sector:q})}>{q}</button>)}</div>
   <label><Search size={15}/><input placeholder="国家、买方或工具" type="search" aria-label="搜索生意机会" value={query} onChange={e=>patch({query:e.target.value})}/></label>
   <select aria-label="按证据筛选" value={stage} onChange={e=>patch({stage:e.target.value})}><option value="">全部证据</option>
    {stages.map(s=><option key={s}>{s}</option>)}</select>
  </div>
  <div className="bm-list"><div className="bm-row bm-heading"><span>国家</span><span>试做方向</span><span>潜在买方</span><span>公开证据</span></div>
  {rows.map(m=><a key={m.code} className="bm-row" href={'#/markets?region='+m.code}>
    <span className="bm-country"><b>{m.code}</b>{m.country}</span>
    <strong>{m.title}</strong><span className="bm-buyer">{m.buyer}</span>
    <span className={'bm-stage bm-s'+stages.indexOf(m.strength)}>{stageNotes[m.code]||m.strength}</span><ChevronRight size={17}/>
   </a>)}</div>
  {!rows.length&&<p className="bl-blank">没有匹配结果。<button className="br-accent" onClick={()=>patch({query:'',sector:'全部',stage:''})}>清除筛选</button></p>}
  <div className="bl-pages"><span>共 {filtered.length} 条 · 点击查看演示和试单条件</span>
   {pages>1&&<><button aria-label="上一页" disabled={!current} onClick={()=>patch({page:current-1})}><ChevronLeft size={18}/></button>
   {current+1} / {pages}<button aria-label="下一页" disabled={current===pages-1} onClick={()=>patch({page:current+1})}><ChevronRight size={18}/></button></>}
  </div>
  <p className="bm-foot">2026-12-27 · {proof} 条公开来源。采购含招标与审批，只有明确的成交公告可确认成交。机构使用和行业增长还需单独验证付费。</p>
  {detail&&<MarketDetail item={detail} close={close}/>}
 </section>
}
