import {useEffect,useRef,useState} from 'react';
import {ArrowDown,ArrowUp,ArrowUpDown,ChevronLeft,ChevronRight,Search} from '../icons';
import {tools} from './catalog';
import {byValue,offers,markets,forecast,proof,type Market,type SortKey} from './northAmerica';
import MarketDetail,{dollar} from './MarketDetail';
import './northAmerica.css';

const entries=offers.map(r=>({...tools.find(t=>t.slug===r.slug)!,...r}));
const headers=[
  ['name','产品与买家'],['tier','付款依据'],['first','首单时间'],['cashTen','月成本','10 单'],
  ['acquire','获客','每单'],['income','月收入上限'],
] as const;
const labels=['未核实','单国有付费','相关付费','同用途','符合增长'];
const compact={name:'产品',tier:'付费',first:'首单',cashTen:'月成本',acquire:'获客',income:'月上限'};
const count=10;
type View={market:Market;stress:1|2;key:SortKey;dir:number;page:number;search:string};
let memory:View={market:'both',stress:1,key:'value',dir:-1,page:1,search:''};

export default function MarketRanking({initial}:{initial:string}){
  const [view,update]=useState(memory);
  const {market,stress,key,dir,page,search}=view;
  const [panel,open]=useState(initial);
  const scroll=useRef<HTMLDivElement>(null);
  useEffect(()=>{scroll.current?.scrollTo(0,0)},[page,key,dir,market,search,stress]);
  useEffect(()=>{memory=view},[view]);
  useEffect(()=>{open(initial)},[initial]);
  const reset=(patch:Partial<View>)=>update({...view,page:1,...patch});
  const all=entries.map(r=>({...r,...forecast(r,market,stress)}));
  const rows=all.filter(r=>[r.name,r.headline,r.slug,r.buyer,r.limit,r.trend,r.usText,r.caText]
    .join(' ').toLowerCase().includes(search.trim().toLowerCase())).sort((a,b)=>{
      if(key==='value')return byValue(a,b);
      const x=a[key],y=b[key];
      const diff=typeof x==='number'&&typeof y==='number'?x-y:String(x).localeCompare(String(y),'zh-CN');
      return diff*dir||byValue(a,b);
    });
  const pages=Math.ceil(rows.length/count);
  const start=(page-1)*count;
  const current=entries.find(r=>r.slug===(panel==='sample'?'resume':panel));
  const sort=(k:SortKey)=>reset({key:k,dir:key===k?-dir:k==='income'||k==='tier'?-1:1});
  const close=()=>{open('');if(initial)window.location.hash='#/'};
  const sample=()=>open('sample');
  return <main className="b20-body na-board">
    <div className="na-heading">
      <div className="na-tabs" role="group" aria-label="目标市场">
        {(Object.keys(markets) as Market[]).map(c=><button key={c} aria-pressed={market===c}
          onClick={()=>reset({market:c})}>{markets[c]}</button>)}
      </div>
      <button className="na-primary" aria-pressed={key==='value'} onClick={()=>reset({key:'value',dir:-1})}>
        性价比优先<ArrowDown size={14}/>
      </button>
      <button className="na-help" onClick={()=>open('method')}>怎么算</button>
      <label className="b20-search"><Search size={15}/><input type="search" aria-label="搜产品或买家" value={search}
        placeholder="搜产品或买家" onChange={e=>reset({search:e.target.value})}/></label>
    </div>
    <div className="na-signal">
      <div>
        <b>{all.filter(r=>r.tier>0).length} 款有付费线索</b> · {all.filter(r=>r.passes).length} 款证实持续高速增长
        <span className="na-advice">先试简历工坊</span>
        <button onClick={sample}>看试单样例<ChevronRight size={13}/></button>
      </div>
      <button aria-pressed={stress===2} onClick={()=>reset({stress:stress===2?1:2})}>
        {stress===2?'已按获客耗时 ×2':'试算获客耗时 ×2'}
      </button>
    </div>
    <div className="na-wrap b20-scroll" ref={scroll}>
      <table aria-label="产品排行">
        <colgroup>
          <col className="na-rank"/><col className="na-name"/><col className="na-proof"/>
          <col className="na-first"/><col className="na-money"/><col className="na-effort"/>
          <col className="na-top"/><col className="na-open"/>
        </colgroup>
        <thead><tr>
          <th aria-sort={key==='value'?'other':undefined}>排名</th>
          {headers.map(([k,label,hint])=>{
            const Icon=k===key?(dir===1?ArrowUp:ArrowDown):ArrowUpDown;
            return <th key={k} aria-sort={k!==key?undefined:dir===1?'ascending':'descending'}>
              <button onClick={()=>sort(k)} aria-label={label+(hint||'')}><span className="na-wide">{label}{hint&&<small> · {hint}</small>}</span><span className="na-narrow">{compact[k]}</span><Icon size={13}/></button>
            </th>;
          })}
          <th aria-label="试用"/>
        </tr></thead>
        <tbody>{rows.slice(start,start+count).map((r,i)=>{
          const Icon=r.icon;
          const label=market==='both'?labels[r.tier]:proof[r[market]];
          return <tr key={r.slug} onClick={()=>open(r.slug)}>
            <td>{start+i+1}</td>
            <td><button className="b20-name" aria-label={r.name+'详情'}>
              <span style={{color:r.color,backgroundColor:r.color+'14'}}><Icon size={18}/></span>
              <b>{r.name}<small>{r.headline}</small></b><em>{r.headline}</em>
            </button></td>
            <td><span className={'na-level l'+r.tier}>{label}</span><em>{r.trend}</em></td>
            <td>{r.first} 天</td>
            <td><span className="na-wide">{dollar(r.cashTen,2)}</span><span className="na-narrow">${r.cashTen.toFixed(2)}</span></td>
            <td>{r.acquire}<span className="na-wide"> 分钟</span><span className="na-narrow">分钟</span></td>
            <td><strong><span className="na-wide">{dollar(r.income)}</span><span className="na-narrow">${Math.round(r.income)}</span></strong></td>
            <td><a href={'#/app/'+r.slug} aria-label={'试用'+r.name} onClick={e=>e.stopPropagation()}>试用<ChevronRight size={13}/></a></td>
          </tr>
        })}</tbody>
      </table>
    </div>
    {!rows.length&&<p role="status">没有匹配的产品或买家</p>}
    <footer>
      <span>共 {rows.length} 款 · 美元估算 · 成本按 10 单<em> · 首单指买家实付 · 月收入按单人产能</em></span>
      {pages>1&&<nav aria-label="翻页">
        <button aria-label="上一页" disabled={page<=1} onClick={()=>reset({page:page-1})}><ChevronLeft size={16}/></button>
        {Array.from({length:pages},(_,i)=><button key={i+1} aria-current={page===i+1?'page':undefined} onClick={()=>reset({page:i+1})}>{i+1}</button>)}
        <button aria-label="下一页" disabled={page>=pages} onClick={()=>reset({page:page+1})}><ChevronRight size={16}/></button>
      </nav>}
    </footer>
    {(current||panel==='method')&&<MarketDetail key={panel} type={panel} r={current} name={current?.name} original={current?.link}
      market={market} stress={stress} close={close} sample={sample}/>}
  </main>
}
