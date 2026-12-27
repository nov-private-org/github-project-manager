import {useEffect,useRef,useState} from 'react';
import {ArrowDown,ArrowUp,ArrowUpDown,ChevronLeft,ChevronRight,Search} from '../icons';
import {tools} from './catalog';
import {markets,proof,type Country} from './northAmerica';
import {countries,defaults,firstLabel,isCountry,money,number,priority,ranks,trafficFrom,type Region,type Traffic} from './inbound';
import MarketDetail from './MarketDetail';
import './northAmerica.css';

const tabs={compare:'三地对比',cn:markets.cn,us:markets.us,ca:markets.ca};
const countryHeaders=[
  ['name','产品与买家','产品'],['level','付款依据','证据'],['first','首单时间','首单'],
  ['cash','月成本','月成本'],['threshold','回本月访客','回本人数'],['income','月收入上限','月上限'],
] as const;
const comparison=[
  ['name','产品与买家','产品'],['cn','中国大陆','国内'],['us','美国','美国'],['ca','加拿大','加拿大'],
  ['threshold','回本月访客','回本人数'],['best','优先看','优先'],
] as const;
type SortKey='value'|(typeof countryHeaders|typeof comparison)[number][0];
const count=10;
type View={key:SortKey;dir:number;page:number;search:string};
const initial:View={key:'value',dir:-1,page:1,search:''};
let memory=initial;
const tableTools=(slug:string)=>tools.find(t=>t.slug===slug)!;
function navigate(market:Region,t:Traffic,item='',focus?:Country){
  const query=new URLSearchParams({market});
  for(const k of Object.keys(defaults) as (keyof Traffic)[])if(t[k]!==defaults[k])query.set(k,String(t[k]));
  if(item)query.set('item',item);
  if(item&&focus)query.set('focus',focus);
  location.hash='#/?'+query;
}

export default function MarketRanking({query}:{query:URLSearchParams}){
  const raw=query.get('market'),focus=query.get('focus');
  const market=isCountry(raw)?raw:'compare';
  const compare=market==='compare';
  const traffic=trafficFrom(query),panel=query.get('item')||'';
  const [view,update]=useState(memory);
  const {dir,page,search}=view;
  const headers=compare?comparison:countryHeaders;
  const key=headers.some(([k])=>k===view.key)?view.key:'value';
  const scroll=useRef<HTMLDivElement>(null);
  useEffect(()=>{scroll.current?.scrollTo(0,0)},[page,key,dir,market,search,traffic.visits,traffic.paid,traffic.trial]);
  useEffect(()=>{memory=view},[view]);
  const reset=(patch:Partial<View>)=>update({...view,page:1,...patch});
  const switchTo=(region:Region)=>{reset({key:'value',dir:-1});navigate(region,traffic)};
  const open=(item:string,country?:Country)=>navigate(market,traffic,item,country);
  const all=ranks(traffic).map(row=>{
    const {offer:r}=row;
    return {...row,tool:tableTools(r.slug),f:compare?row.best:row[market],
      headline:market==='cn'?r.domestic.headline:r.headline};
  });
  type Row=typeof all[number];
  const metric=(row:Row,k:Exclude<SortKey,'value'|'name'>)=>{
    if(k==='cn'||k==='us'||k==='ca')return row[k].rank;
    if(k==='best')return row.best.block?0:row.best.level;
    return row.f[k];
  };
  const rows=all.filter(({tool,offer:r})=>[tool.name,r.headline,r.slug,r.buyer,r.limit,r.usText,r.caText,
    r.domestic.buyer,r.domestic.headline,r.domestic.note,r.demo.hook]
    .join(' ').toLowerCase().includes(search.trim().toLowerCase())).sort((a,b)=>{
      const d=key==='value'?0:key==='name'?a.tool.name.localeCompare(b.tool.name,'zh-CN'):metric(a,key)-metric(b,key);
      return d*dir||priority(a.f,b.f);
    });
  const pages=Math.ceil(rows.length/count);
  const active=Math.min(page,pages||1);
  const start=(active-1)*count;
  const current=all.find(r=>r.offer.slug===(panel==='sample'?'resume':panel));
  const sort=(k:SortKey)=>reset({key:k,dir:key===k?-dir:['income','level','best'].includes(k)?-1:1});
  const rate=+(traffic.trial*traffic.paid/100).toFixed(6);
  const totals=compare?all.flatMap(row=>countries.map(c=>row[c])):all.map(row=>row.f);
  return <main className={'b20-body na-board'+(compare?' na-compare':'')}>
    <div className="na-heading">
      <div className="na-tabs" role="group" aria-label="目标市场">
        {(Object.keys(tabs) as Region[]).map(c=><button key={c} aria-pressed={market===c}
          onClick={()=>switchTo(c)}>{tabs[c]}</button>)}
      </div>
      <button className="na-primary" aria-pressed={key==='value'} onClick={()=>reset({key:'value',dir:-1})}>
        性价比<ArrowDown size={14}/>
      </button>
      <button className="na-help" onClick={()=>open('method')}>怎么算</button>
      <label className="b20-search"><Search size={15}/><input type="search" aria-label="搜产品或买家" value={search}
        placeholder="搜产品或买家" onChange={e=>reset({search:e.target.value})}/></label>
    </div>
    <div className="na-signal">
      <div>
        <button className="na-scenario" onClick={()=>open('assumptions')} aria-label="调整视频获客假设">
          <b>视频试算</b> 月访客 {number(traffic.visits)} · 付费 {rate}%<span>调整</span>
        </button>
        <span className="na-advice">{totals.filter(f=>f.passes).length} 组证实高增长 · {totals.filter(f=>f.result90>=0).length}/{totals.length} 组 90 天回本</span>
      </div>
      <button onClick={()=>open('sample')}>简历宣发样例<ChevronRight size={13}/></button>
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
          {headers.map(([k,label,compact])=>{
            const Icon=k===key?(dir===1?ArrowUp:ArrowDown):ArrowUpDown;
            return <th key={k} aria-sort={k!==key?undefined:dir===1?'ascending':'descending'}>
              <button onClick={()=>sort(k)} aria-label={label}><span className="na-wide">{label}</span><span className="na-narrow">{compact}</span><Icon size={13}/></button>
            </th>;
          })}
          <th aria-label="试用"/>
        </tr></thead>
        <tbody>{rows.slice(start,start+count).map((row,i)=>{
          const {offer:r,f,headline,tool:{icon:Icon,name,color}}=row;
          const threshold=Number.isFinite(f.threshold)?number(f.threshold):'无法回本';
          return <tr key={r.slug} onClick={()=>open(r.slug)}>
            <td>{start+i+1}</td>
            <td><button className="b20-name" aria-label={name+'详情'}>
              <span style={{color,backgroundColor:color+'14'}}><Icon size={18}/></span>
              <b>{name}<small>{headline}</small></b><em>{headline}</em>
            </button></td>
            {compare?<>
              {countries.map(c=><td key={c}>
                <button className="na-cell" aria-label={name+' · '+markets[c]} onClick={e=>{e.stopPropagation();open(r.slug,c)}}>
                  <span>#{row[c].rank}</span><strong>{money(row[c].hourly,2)}</strong>
                </button>
              </td>)}
              <td>{f.block||f.tier<2?'—':threshold}</td>
              <td><span className={'na-level l'+(f.block?0:f.tier)}>{f.block?'暂缓':f.tier>=2?markets[f.country]:'待证'}</span>
                <em>{f.block?'有门槛':f.tier>=2?proof[f.level]:'未实付'}</em></td>
            </>:<>
              <td><span className={'na-level l'+f.tier}>{proof[f.level]}</span>
                <em>{f.block?'有门槛':r.demo.mode==='direct'?'能自试':'需材料'}</em></td>
              <td>{firstLabel(f.first)}</td>
              <td>{money(f.cash,2)}</td>
              <td>{threshold}</td>
              <td><strong>{money(f.income)}</strong></td>
            </>}
            <td><a href={'#/app/'+r.slug} aria-label={'试用'+name} onClick={e=>e.stopPropagation()}>试用<ChevronRight size={13}/></a></td>
          </tr>
        })}</tbody>
      </table>
    </div>
    {!rows.length&&<p role="status">没有匹配的产品或买家</p>}
    <footer>
      <span>{rows.length} 款 · {compare?'当地排名 / 预计时薪 ¥':'人民币试算 · 按当前流量'}<em>{compare?' · 回本门槛按优先地区算':' · 月成本只计现金'} · 首单指自助实付 · 非实绩</em></span>
      {pages>1&&<nav aria-label="翻页">
        <button aria-label="上一页" disabled={active<=1} onClick={()=>reset({page:active-1})}><ChevronLeft size={16}/></button>
        {Array.from({length:pages},(_,i)=><button key={i+1} aria-current={active===i+1?'page':undefined} onClick={()=>reset({page:i+1})}>{i+1}</button>)}
        <button aria-label="下一页" disabled={active>=pages} onClick={()=>reset({page:active+1})}><ChevronRight size={16}/></button>
      </nav>}
    </footer>
    {(current||panel==='method'||panel==='assumptions')&&<MarketDetail key={panel+market+focus} type={panel}
      row={current} name={current?.tool.name} original={current?.tool.link} traffic={traffic}
      country={isCountry(focus)?focus:panel==='sample'&&compare?'us':current?.f.country||'us'} close={()=>open('')} sample={c=>open('sample',c)}
      apply={t=>{reset({key:'value',dir:-1});navigate(market,t)}}/>}
  </main>
}
