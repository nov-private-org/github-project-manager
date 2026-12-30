import Tool from '../../fieldkit/Tool';
import {lazy,Suspense,useEffect,useState} from 'react';
import {App,Dropdown} from 'antd';
import {ChevronRight,ChevronLeft,ChevronDown,ArrowUpRight,Search,ArrowUp,ArrowDown,ArrowUpDown} from '../icons';
import {tools,workflows} from './catalog';
import OpportunityDetail from './OpportunityDetail';
import {accountKey,byEfficiency,metrics,readLedger,scenarios,yuan,type Ledger,type Actual} from './opportunity';
import './home.css';
import './opportunities.css';
import MarketRanking from './MarketRanking';

const Media21=lazy(()=>import('../apps/media21/App'));
const BlueRuns=lazy(()=>import('../../components/BlueRuns'));
const Ranking=lazy(()=>import('./Ranking'));
const Markets=lazy(()=>import('./Markets'));
const Trials=lazy(()=>import('./Trials.tsx'));
const Practice=lazy(()=>import('./Practice'));
const Transfer=lazy(()=>import('./Transfer'));
const extras=[['#/ledger','原人民币测算与记录'],['#/trials','试单记录'],['#/markets','海外市场资料'],['#/ranking','同类成交案例'],['#/practice','面试复盘'],['/drafts/tech','技术口播'],['#/transfer','数据迁移']];
type Entry=typeof tools[number];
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

const products=scenarios.map(p=>({...tools.find(t=>t.slug===p.slug)!,...p}));
const headers=[['name','产品'],['income','月收入上限'],['first','首单回款'],['cost','月现金成本'],['market','潜在市场']] as const;
type SortKey=typeof headers[number][0]|'efficiency';
const pageSize=10;
let view={key:'efficiency' as SortKey,dir:-1,page:1,query:''};
function read(){
  try{return readLedger(localStorage.getItem(accountKey))}catch{return {}}
}

function Products(){
  const {message}=App.useApp();
  const [accounts,replace]=useState<Ledger>(read);
  const [selected,select]=useState('');
  const [{key,dir,page,query},update]=useState(view);
  useEffect(()=>{view={key,dir,page,query}},[key,dir,page,query]);
  useEffect(()=>{
    const sync=(e:StorageEvent)=>{if(e.key===null||e.key===accountKey)replace(read())};
    window.addEventListener('storage',sync);
    return ()=>window.removeEventListener('storage',sync);
  },[]);
  function save(a:Actual){
    try{
      const next=readLedger(localStorage.getItem(accountKey));
      if(!a.paid&&!a.month)delete next[selected];
      else next[selected]=a;
      localStorage.setItem(accountKey,JSON.stringify(next));
      replace(next);message.success(next[selected]?'已保存到本机':'已恢复估算');
      return '';
    }catch{return '未保存，请检查浏览器存储权限和原有记录。'}
  }
  const rows=products.filter(r=>[r.name,r.market,r.strength,r.offer,r.description,r.scene,r.slug,r.original].join(' ').toLowerCase().includes(query.trim().toLowerCase()))
    .map(r=>({...r,...metrics(r,accounts[r.slug])})).sort((a,b)=>{
      if(key==='efficiency')return byEfficiency(a,b)||a.idx-b.idx;
      const x=a[key],y=b[key];
      return (typeof x==='number'&&typeof y==='number'?x-y:String(x).localeCompare(String(y),'zh-CN'))*dir||byEfficiency(a,b)||a.idx-b.idx;
    });
  const current=products.find(p=>p.slug===selected);
  const pages=Math.ceil(rows.length/pageSize);
  const start=(page-1)*pageSize;
  const go=(page:number)=>update({key,dir,page,query});
  return <main className="b20-body">
    <div className="b20-line">
      <p>
        <button type="button" className="b20-ratio" aria-pressed={key==='efficiency'}
          onClick={()=>update({key:'efficiency',dir:-1,page:1,query})}>性价比优先<ArrowDown size={14}/></button>
        <span>{key==='efficiency'?'（月收入上限 − 月现金成本）÷ 首单月数':'当前按'+headers.find(h=>h[0]===key)?.[1]+(dir===1?'升序':'降序')}</span>
        <button type="button" onClick={()=>select('resume')}>原简历服务假设<ChevronRight size={13}/></button>
      </p>
      <label className="b20-search"><Search size={16}/><input type="search" placeholder="搜产品或国家" aria-label="搜产品或国家"
        value={query} onChange={e=>update({key,dir,page:1,query:e.target.value})}/></label>
    </div>
    <div className="b20-scroll">
      <table aria-label="产品排行">
        <colgroup><col className="b20-rank"/><col/>{headers.slice(1).map(([k])=><col key={k} className={'b20-'+k}/>)}<col className="b20-try"/></colgroup>
        <thead><tr><th aria-sort={key==='efficiency'?'other':undefined} aria-label={key==='efficiency'?'综合性价比从高到低':'排名'}>排名</th>
        {headers.map(([k,label])=>{
          const Icon=key===k?dir===1?ArrowUp:ArrowDown:ArrowUpDown;
          return <th key={k} aria-sort={key!==k?undefined:dir===1?'ascending':'descending'}>
            <button type="button" onClick={()=>update({key:k,dir:key===k?-dir:k==='income'?-1:1,page:1,query})}>
              {label}<Icon size={13}/>
            </button></th>
        })}<th aria-label="试用"/></tr></thead>
        <tbody>{rows.slice(start,start+pageSize).map((r,i)=>{
          const Icon=r.icon,a=accounts[r.slug];
          return <tr key={r.slug} onClick={()=>select(r.slug)}>
            <td>{start+i+1}</td>
            <td><button type="button" className="b20-name" aria-label={r.name+'详情'}>
              <span style={{color:r.color,backgroundColor:r.color+'14'}}><Icon size={18} strokeWidth={2}/></span>
              <b>{r.name}<small>{r.market}</small></b><em>{r.offer}</em>
            </button></td>
            <td><strong>{yuan(r.income)}</strong></td>
            <td>{r.softwareDays===undefined?'第 '+r.model.first+' 个月':<>{r.softwareDays?r.softwareDays+' 天':'当天'}<small>软件实收</small></>}
              {a?.kind==='人工'&&r.days!==undefined&&<small>人工 {r.days} 天</small>}</td>
            <td>{yuan(r.comparable?r.cost:Math.round(r.cost))}{r.bill!==undefined&&<small>{r.comparable?a?.month+' 实付':'实付 '+yuan(r.bill)}</small>}</td>
            <td>{r.market}<em>{r.strength}</em></td>
            <td><a href={'#/app/'+r.slug} aria-label={'试用'+r.name} onClick={e=>e.stopPropagation()}>试用<ChevronRight size={14}/></a></td>
          </tr>
        })}</tbody>
      </table>
      {!rows.length&&<p role="status">没有匹配的产品或国家</p>}
    </div>
    <footer>
      <span>共 {rows.length} 款 <em>· 收入和成本按首年峰值月估算 · 首单从开工算到软件首次到账</em></span>
      {pages>1&&<nav aria-label="翻页">
        <button aria-label="上一页" disabled={page<=1} onClick={()=>go(page-1)}><ChevronLeft size={16}/></button>
        {Array.from({length:pages},(_,i)=><button key={i} aria-current={i+1===page?'page':undefined} onClick={()=>go(i+1)}>{i+1}</button>)}
        <button aria-label="下一页" disabled={page>=pages} onClick={()=>go(page+1)}><ChevronRight size={16}/></button>
      </nav>}
    </footer>
    {current&&<OpportunityDetail row={current} current={accounts[selected]} close={()=>select('')} save={save}/>}
  </main>
}

export default function Home({route}:{route:string}){
  const [page,params]=route.replace(/^#\/?/,'').split('?');
  const path=workflows.find(t=>page==='path/'+t.id);
  const media=page==='app/media21';
  const runs=page==='runs'||page==='sessions';
  const extra=path||extras.some(([href])=>href==='#/'+page);
  const query=new URLSearchParams(params);
  return <div className="b20">
    <div className="b20-top">
      <nav aria-label="蓝海工作台">
        <a href="#/" aria-current={!media&&!runs&&!extra?'page':undefined}>产品排行 <small>{products.length}</small></a>
        <a href="#/app/media21" aria-current={media?'page':undefined}>21 自媒体孵化</a>
        <a href="#/runs" aria-current={runs?'page':undefined}>执行监控</a>
        <Dropdown trigger={['click']} menu={{items:extras.map(([href,label])=>({key:href,label:<a href={href}>{label}</a>}))}}>
          <button type="button">更多 <ChevronDown size={14}/></button>
        </Dropdown>
      </nav>
      {!media&&<div style={{display:"flex",gap:20,paddingInline:"var(--gutter)",paddingBottom:8}}><Tool name="curricula">课程对比</Tool><Tool name="noise">噪声日记</Tool></div>}
    </div>
    <Suspense fallback={<p className="bol-fallback" role="status">加载中…</p>}>
      {media?<Media21/>:runs?<div className="b20-monitor"><BlueRuns embedded initial={query.get('target')||undefined} run={query.get('run')||undefined}/></div>:
        page==='ledger'?<Products/>:extra?<div className="bl-shell"><section className="bl-body">
          {path?<Path id={path.id}/>:page==='practice'?<Practice/>:page==='transfer'?<Transfer/>:page==='trials'?<Trials route={route}/>:page==='markets'?<Markets route={route}/>:<Ranking/>}
        </section></div>:<MarketRanking query={query}/>}
    </Suspense>
  </div>
}
