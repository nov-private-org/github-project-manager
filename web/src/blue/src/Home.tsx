import { useState, useEffect, useRef, useMemo, lazy, Suspense } from 'react';
import { ChevronRight, ChevronLeft, ChevronDown, ArrowUpRight, ChartNoAxesColumn, LayoutGrid, List, ReceiptText, Menu, Search, Star, GanttChart, TrendingUp, X, ArrowDown, ArrowUp, ArrowUpDown } from '../icons';
import { tools, workflows, tabs } from './catalog';
import './home.css';
import wave from './wave.svg';

const Ranking=lazy(()=>import('./Ranking'));
const Markets=lazy(()=>import('./Markets'));
const Trials=lazy(()=>import('./Trials.tsx'));
const Practice=lazy(()=>import('./Practice'));
const Transfer=lazy(()=>import('./Transfer'));
const nav=[['','产品库',LayoutGrid],['markets','生意机会',TrendingUp],['ranking','成交排行',ChartNoAxesColumn],['trials','试单记录',ReceiptText],['stars','我的收藏',Star],['sessions','执行监控',GanttChart]] as const;
type Props={route:string;stars:string[];star:(s:string)=>void;available:string[]};
type Entry=typeof tools[number];
const perPage=10;
const views=new Map<boolean,{tab:string;page:number;grid:boolean;order:string;reverse:boolean;query:string}>();
const lastQuery=new Map<string,string>();

function AppIcon({entry}:{entry:Entry}){
 const Icon=entry.icon;
 return <span className="bl-icon" style={{backgroundColor:entry.color}}><Icon size="60%" strokeWidth={1.9}/></span>
}
function Path({id}:{id:string}){
 const w = workflows.find(t=>t.id===id)!;
 return <article className="bl-section">
 <h1>{w.offer}</h1>
 <p className="bl-lead">{w.buyer} · {w.lead}</p>
  {id==='jobs'&&<a className="bl-link" style={{marginBottom:16}} href="#/practice">请 HR 和工程师对照同一段回答 <ChevronRight size={16}/></a>}
 <ol className="bl-path">{w.steps.map(([s,ex],i)=>{
    const tool=tools.find(t=>t.slug===s)!;
    return <li key={s}><a href={'#/app/'+s}><span>0{i+1}</span><AppIcon entry={tool}/><b>{tool.name}</b><span>{ex}</span><ArrowUpRight size={18}/></a></li>
 })}</ol>
 <dl className="bl-detail"><dt>交付成果</dt><dd>{w.result}</dd><dt>暂停条件</dt><dd>{w.stop}</dd></dl>
 <a className="bl-link" href="#/markets">找适合的地区和买家 <ChevronRight size={16}/></a></article>
}
function Library({stars,star,available,fav,query}:{stars:string[];star:Props['star'];available:string[];fav:boolean;query:string}){
 const prev=views.get(fav);
 const [tab,setTab]=useState(prev?.tab??'全部');
 const [page,setPage]=useState(prev?.page??1);
 const [grid,setGrid]=useState(prev?.grid??false);
 const [order,setOrder]=useState(prev?.order??'idx');
 const [reverse,setReverse]=useState(prev?.reverse??false);
 const rows=useMemo(()=>tools.filter(t=>(!fav||stars.includes(t.slug))&&(tab==='全部'||tab===t.tab)&&[t.title,t.description,t.name,t.original,t.scene,t.brief,t.tab,t.slug].some(x=>x.toLowerCase().includes(query.trim().toLowerCase())))
 .sort((a,b)=>(reverse?-1:1)*(order==='idx'?a.idx-b.idx:order==='stars'?Number(stars.includes(b.slug))-Number(stars.includes(a.slug)):String(a[order as keyof Entry]).localeCompare(String(b[order as keyof Entry]),'zh-CN'))),
 [stars,fav,query,tab,order,reverse]);
 useEffect(()=>{
   if(prev && (query!==prev.query||tab!==prev.tab||order!==prev.order||reverse!==prev.reverse))setPage(1);
   views.set(fav,{query,tab,page,grid,order,reverse});
 },[query,tab,order,reverse,page,grid,fav]);
 const pages=Math.ceil(rows.length/perPage);
 const current=Math.max(1,Math.min(page,pages));
 function changeOrder(key:string){setReverse(order===key&&!reverse);setOrder(key)}
 const PageArrow=({n}:{n:number})=><button aria-label={n<0?'上一页':'下一页'} disabled={current+n<1||current+n>pages} onClick={()=>setPage(current+n)}>{n<0?<ChevronLeft/>:<ChevronRight/>}</button>;
 return <>
 <div className="bl-title">
 <h1>{fav?'我的收藏': '全部工具'} <span>{rows.length}</span></h1>
 <div className="bl-controls">
 <label className="bl-select"><select aria-label="排序方式" value={order} onChange={e=>{setOrder(e.target.value);setReverse(false)}}>
 <option value="idx">看板排名</option><option value="name">产品名称</option><option value="description">功能说明</option><option value="scene">使用场景</option><option value="stars">收藏优先</option>
 </select><ChevronDown size={18}/></label>
 <button aria-label="列表" aria-pressed={!grid} onClick={()=>setGrid(false)}><List/></button>
 <button aria-label="网格" aria-pressed={grid} onClick={()=>setGrid(true)}><LayoutGrid/></button>
 </div>
 </div>
 <div className="bl-tabs">{tabs.map(x=><button key={x} aria-pressed={x===tab} onClick={()=>setTab(x)}>{x}</button>)}</div>
 <div className={grid?'bl-grid':'bl-list'}>
 {!grid&&<div className="bl-columns bl-th">{[['idx','排名'],['name','产品'],['description','可以做什么'],['scene','场景']].map(([k,t])=>{
 const Icon=order===k?reverse?ArrowDown:ArrowUp:ArrowUpDown;
 return <button key={k} aria-label={t+'排序'} onClick={()=>changeOrder(k)}>{t}<Icon size={14} className={order===k?'bl-active':''}/></button>
 })}</div>}
 {rows.slice((current-1)*perPage,current*perPage).map(t=><div key={t.slug} className="bl-row">
 <a href={'#/app/'+t.slug} className="bl-columns" aria-label={'打开'+t.name}>
 <span className="bl-rank" title={'原看板第 '+t.rank+' 名'}>{t.idx}</span>
 <div className="bl-name"><AppIcon entry={t}/><b>{t.name}</b></div>
 <span className="bl-desc">{available.includes(t.slug)?t.description:'正在开发 · '+t.description}</span>
 <span className="bl-scene">{t.scene}</span>
 <ChevronRight className="bl-arrow" strokeWidth={1.6}/>
 </a>
 <button className="bl-star" aria-label={(stars.includes(t.slug)?'取消收藏':'收藏')+t.name} aria-pressed={stars.includes(t.slug)} onClick={()=>star(t.slug)}>
 <Star fill={stars.includes(t.slug)?'currentColor':'none'} strokeWidth={1.7}/></button>
 </div>)}
 </div>
 {!rows.length&&<p className="bl-blank">{fav&&!stars.length?'点击产品旁的星标，把常用工具放在这里。':'没有匹配的工具，请换个词或切换分类。'}</p>}
 <div className="bl-pages"><span>共 {rows.length} 个工具</span>{pages>1&&<>
 {current>1&&<PageArrow n={-1}/>}
 {Array.from({length:pages},(_,i)=><button key={i} aria-current={current===i+1?'page':undefined} onClick={()=>setPage(i+1)}>{i+1}</button>)}
 {current<pages&&<PageArrow n={1}/>}</>}</div>
 </>
}

export default function Home({route,stars,star,available}:Props){
 const page=route.replace(/^#\/?/,'').split('?')[0];
 const path=workflows.find(t=>page==='path/'+t.id);
 const queryKey=page==='stars'?'stars':'all';
 const [searches,setSearches]=useState(()=>new Map(lastQuery));
 const query=searches.get(queryKey)||'';
 function setQuery(value:string){lastQuery.set(queryKey,value);setSearches(new Map(lastQuery))}
 const [mobile,setMobile]=useState(false);
 const input=useRef<HTMLInputElement>(null);
 const library=!path&&!['ranking','markets','trials','sessions','practice','transfer'].includes(page);
 const label=page==='transfer'?'迁移本机数据':page==="practice"?"双人面试复盘":path?.label || nav.find(t=>t[0]===page&&page)?.[1] || '全部工具';
 useEffect(()=>{setMobile(false)},[page]);
 useEffect(()=>{function shortcuts(e:KeyboardEvent){
   if(e.key==='Escape'){setMobile(false);if(document.activeElement===input.current){setQuery('');input.current?.blur()}}
   if(e.key==='/'&&input.current&&!e.ctrlKey&&!e.metaKey&&!['INPUT','TEXTAREA','SELECT'].includes((e.target as HTMLElement).tagName)){e.preventDefault();input.current.focus()}
 } window.addEventListener('keydown',shortcuts);return ()=>window.removeEventListener('keydown',shortcuts)},[page]);
 return <div className="bl-shell">
 {mobile&&<button aria-label="关闭菜单" className="bl-overlay" onClick={()=>setMobile(false)}/>}
 <aside className={'bl-aside'+(mobile?' bl-shown':'')}>
 <a className="bl-logo" href="#/" onClick={()=>setMobile(false)}><img src={wave} width={36} height={36} alt=""/>蓝海工作台</a>
 <nav aria-label="工作台">{nav.map(([k,t,Icon])=><a key={k} href={k==='sessions'?'/radar#runs':'#/'+k} aria-current={page===k?'page':undefined} onClick={()=>setMobile(false)}><Icon/>{t}</a>)}</nav>
 <h2>工作流程</h2>
 <nav aria-label="工作流程">{workflows.map(({id,label,icon:Icon})=><a key={id} href={'#/path/'+id} aria-current={path?.id===id||page==='practice'&&id==='jobs'?'page':undefined} onClick={()=>setMobile(false)}><Icon/>{label}</a>)}</nav>
 <nav aria-label="关联功能"><a href="/drafts/tech"><ReceiptText/>技术口播</a>
 <a href="#/transfer" aria-current={page==='transfer'?'page':undefined}><ArrowUpDown/>数据迁移</a></nav>
 <div className="bl-status"><i/>草稿按需保存在本机</div>
 </aside>
 <main className="bl-main">
 <header className="bl-bar"><button aria-label="菜单" className="bl-menu" onClick={()=>setMobile(true)}><Menu/></button>
 <div className="bl-crumb"><a href="#/">产品库</a><span>/</span>{label}</div>
 {library&&<label className="bl-search"><Search size={20}/><input type="search" aria-label="搜索工具" ref={input} placeholder="搜索工具、能力或场景" value={query} onChange={e=>setQuery(e.target.value)}/>{query?<button aria-label="清空搜索" onClick={()=>setQuery('')}><X size={16}/></button>:<kbd>/</kbd>}</label>}
 </header>
 <section className="bl-body">
 <Suspense fallback={<p>加载中…</p>}>
 {path?<Path id={path.id}/>:page==='practice'?<Practice/>:page==='transfer'?<Transfer/>:page==='trials'?<Trials route={route}/>:page==='markets'?<Markets route={route}/>:page==='ranking'?<Ranking/>:
 <Library key={page} fav={page==='stars'} query={query} stars={stars} star={star} available={available}/>}
 </Suspense></section>
 </main></div>
}
