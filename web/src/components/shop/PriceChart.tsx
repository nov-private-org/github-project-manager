import {useMemo,useState,useEffect} from 'react';
import {assess,changes,walkForward,lines,marketLine,origin,selectPoints,timeline,windowStart,type Line,type Point} from './evidence.ts';
import {fmt,partNames,pct} from './timing.ts';
import {today} from './compare.ts';
import type {Market} from './market-feed.mjs';

const palette={report:'#5c6a88',promo:'#00699d',reference:'#00699d',official:'#0369a1',shop:'#0369a1',wholesale:'#0369a1'};
const methods='https://www.itl.nist.gov/div898/handbook/eda/section3/eda35h.htm';
const archive='https://github.com/alston147258-byte/computer-price/blob/1ca2eec39aab4519a93cb0dcfb827829a14627eb/data/history.json';
const frocloud='https://github.com/royluobox/tubatools-pc-price-data/blob/13b536d77bd2da1e439abe9984fb0b9e66fb5fbb/site/data/frocloud-monthly.json';
const money=(n:number,line:Line)=>(line.unit==='美元'?'$':'¥')+fmt(n)+(line.unit==='元/GB'?'/GB':'');
const stamp=(p:Point)=>p.source==='reference'?p.date.slice(0,7):p.date;
function TimePlot({primary,peer,unit,from,to,target,limit,flagged}:{flagged:boolean;primary:Point[];peer:Point[];unit:string;from:string;to:string;target?:number;limit?:number}){
  const [wide,setWide]=useState(()=>matchMedia('(min-width: 960px)').matches);
  useEffect(()=>{
    const query=matchMedia('(min-width: 960px)');
    const update=()=>setWide(query.matches);
    query.addEventListener('change',update);
    return ()=>query.removeEventListener('change',update);
  },[]);
  const span=wide?455:283;
  const [index,select]=useState(-1);
  const active=index<0?primary.at(-1):primary[Math.min(primary.length-1,index)];
  const all=primary.concat(peer).map(v=>v.price);
  if(!all.length||!active)return <p className="buy-empty">这段时间没有同口径价格记录。可切换到更长的时间范围。</p>;
  const start=Date.parse(from),end=Date.parse(to);
  const matching=peer.find(p=>p.date===active.date&&p.source===active.source);
  function inspect(svg:SVGSVGElement,x:number,y:number) {
    const transform=svg.getScreenCTM();
    if(!transform)return;
    const pos=new DOMPoint(x,y).matrixTransform(transform.inverse());
    const requested=start+(end-start)*Math.min(1,Math.max(0,(pos.x-52)/span));
    const distance=(p:Point)=>Math.abs(Date.parse(p.date)-requested);
    select(primary.reduce((best,p,i)=>distance(p)<distance(primary[best])?i:best,0));
  }
  if(target!==undefined)all.push(target);
  if(limit!==undefined)all.push(limit);
  const max=Math.max(...all),min=Math.min(...all),diff=Math.max(max-min,max*.15,1);
  const low=Math.max(0,min-diff*.17),high=max+diff*.17;
  const x=(date:string)=>52+((Date.parse(date)-start)/(end-start))*span;
  const y=(price:number)=>155-(price-low)/(high-low)*139;
  function group(points:Point[],secondary=false){
    return points.map((v,i)=>{
      const prev=points[i-1];
      const gap=v.source==='promo'||v.source==='wholesale'?12:v.source==='shop'?1:40;
      const join=prev&&prev.source===v.source&&Date.parse(v.date)-Date.parse(prev.date)<=gap*864e5;
      const color=secondary?'#7c3eb0':palette[v.source];
      return <g key={v.date+v.source+i}>
        <title>{stamp(v)+' · '+fmt(v.price)+unit+' · '+origin[v.source]}</title>
        {join&&<line x1={x(prev.date)} x2={x(v.date)} y1={y(prev.price)} y2={y(v.price)} stroke={color} strokeWidth={secondary?1.5:2} strokeDasharray={secondary?'4 2':undefined}/>}
        <circle cx={x(v.date)} cy={y(v.price)} r={join?1.55:2.6} fill={color}/>
      </g>;
    });
  }
  const long=end-start>370*864e5;
  const ticks=long?[0,.2,.4,.6,.8,1]:[0,.25,.5,.75,1];
  return <>
    <svg className="buy-trend" role="img" viewBox={`0 0 ${span+67} 188`} onClick={e=>inspect(e.currentTarget,e.clientX,e.clientY)} aria-label={'价格走势，'+from+' 至 '+to+'，共 '+primary.length+' 个观察点。可用下方滑块查价。'}>
      {[0,1,2,3,4].map(i=>{
        const price=low+(high-low)*i/4;
        return <g key={i}><path d={'M52 '+y(price)+' H'+(span+52)} stroke="#dfe7f0" strokeDasharray="3 3"/>
          <text x={46} y={y(price)+4} textAnchor="end">{fmt(Number(price.toFixed(high<5?3:high<30?1:0)))}</text></g>;
      })}
      {ticks.map(t=>{
        const date=new Date(start+(end-start)*t).toISOString();
        return <text key={t} x={52+span*t} y={178} textAnchor={t===1?'end':t===0?'start':'middle'}>
          {long?String(Number(from.slice(0,4))+Math.round(t*5)):date.slice(5,10)}</text>;
      })}
      {target!==undefined&&<line x1="52" x2={span+52} y1={y(target)} y2={y(target)} stroke="#047857" strokeDasharray="5 4" strokeWidth="1.8"/>}
      {limit!==undefined&&<line x1="52" x2={span+52} y1={y(limit)} y2={y(limit)} stroke="#bf5700" strokeDasharray="2 3" strokeWidth="2"/>}
      {group(peer,true)}{group(primary)}
      {flagged&&primary.length>0&&<circle cx={x(primary.at(-1)!.date)} cy={y(primary.at(-1)!.price)} r="7" stroke="#b45309" strokeWidth="2" fill="none"><title>末次价格异常，先核实</title></circle>}
      <line x1={x(active.date)} x2={x(active.date)} y1="13" y2="156" stroke="#64748b" strokeDasharray="3 4"/>
      <circle r="4.4" fill={palette[active.source]} stroke="white" strokeWidth="1.5" cx={x(active.date)} cy={y(active.price)}/>
    </svg>
    <div className="buy-legend">{[...new Set(primary.map(a=>a.source))].map(src=><span key={src}><i style={{background:palette[src]}}/>{origin[src]}</span>)}
      {peer.length>0&&<span><i style={{background:'#7c3eb0'}}/>对比款</span>}
      {target!==undefined&&<span><i style={{background:'#047857'}}/>历史低位线</span>}
      {limit!==undefined&&<span><i style={{background:'#bf5700'}}/>我的理想价</span>}
    </div>
    <output className="buy-between buy-inspect"><span>{stamp(active)} · {origin[active.source]}{active.source==='promo'||active.source==='report'?'（'+active.n+' 天）':''}</span><b>{fmt(active.price)} {unit}</b></output>
    {peer.length>0&&<div className="buy-between buy-inspect buy-alt-read"><span>同日对比款</span><b>{matching?fmt(matching.price)+' '+unit:'无同日同来源记录'}</b></div>}
    {primary.length>1&&<input className="buy-slider" aria-label="拖动查看历史记录" type="range" min="0" max={primary.length-1} step="1"
      value={index<0?primary.length-1:Math.min(primary.length-1,index)} aria-valuetext={stamp(active)+'，'+fmt(active.price)+unit}
      onChange={e=>select(Number(e.target.value))}/>}
  </>;
}

function Lookback({line,end}:{line:Line;end:string}){
  const rows=useMemo(()=>walkForward(line,end),[line,end]);
  const lows=rows.filter(x=>x.low),others=rows.filter(x=>!x.low);
  const detail=(group:typeof rows)=>group.length?group.length+' 次中有 '+group.filter(x=>x.cheaper).length+' 次后来更便宜':'没有可检验的样本';
  if(line.ended||line.key.startsWith('month-')||!line.points.length||line.points[0]?.source==='official')return null;
  return <details>
    <summary>过去到了低位，还会再降吗？</summary>
    <p>检验过去五年内的记录，观察随后 28 天内是否又便宜了至少 5%。以当时可见的历史价格第 25 百分位为界，含它与中位数相同的时段。</p>
    <p>达到低位线时，{detail(lows)}。高于低位线时，{detail(others)}。</p>
    <p>{Math.min(lows.length,others.length)<10?'可对比的次数太少，不能判断这条线能否帮你买得更低。':'结果仅描述过去，不保证未来。'}每次观察期互不重叠，后续需至少 3 条同口径记录且覆盖至第 4 周。缺货、券和运费变化都可能影响结果。</p>
    {!!rows.length&&<div className="buy-points">{rows.map(row=><span key={row.date}>{row.date} · {row.low?'在低位':'高于低位'}　{money(row.at,line)} → {money(row.later,line)}</span>)}</div>}
  </details>;
}
function Sources({line}:{line:Line}){
  if(line.key.startsWith('retail-'))return <p>按 <a href={archive} target="_blank" rel="noreferrer">装机行情公开记录</a> 汇总。灰线为 Wallace《显卡日报》京东自营记录的月中位，蓝线为「什么值得买」京东好价指数的周中位。该指数使用滚动样本，相邻记录可能重复包含同一报价。各期取最后观察日，单一来源不代表全网成交价。没有混入估算价格。</p>;
  if(line.key.startsWith('month-'))return <p><a href={frocloud} target="_blank" rel="noreferrer">x1shang / frocloud-DIYPCmarket，经图吧工具箱转换</a>，
    <a href="https://creativecommons.org/licenses/by/4.0/" target="_blank" rel="noreferrer">CC BY 4.0</a>。节选月价并按标注容量折算。仅有月份，按月初定位。</p>;
  if(line.key.startsWith('weekly-'))return <p><a href={line.source} target="_blank" rel="noreferrer">CFM 渠道周价原表</a>，美元计价。不可直接用作国内零售下单价。</p>;
  return <p>{line.points[0]?.source==='official'?'来自商城公开标价。':'来自个人报价库，按同一型号与规格取每天已知最低到手价。不含缺货、待满足条件或运费未知的报价。'}</p>;
}
export default function PriceChart({initial,markets,choices,onLine,fullHistory}:{onLine?:(line?:Line)=>void;fullHistory?:boolean;initial?:Line;markets?:Record<string,Market>;choices?:Line[]}){
  const [key,pick]=useState(''),[other,compareTo]=useState(''),[period,range]=useState(()=>!fullHistory&&initial&&selectPoints(initial.points,windowStart(today(),90),today()).length>2?90:5),[raw,change]=useState('');
  const local=choices||lines;
  const choicesByKey=choices?new Map(choices.map(x=>[x.key,x])):timeline;
  function resolve(k:string){
    if(markets&&k.startsWith('weekly-')&&markets[k.slice(7)])return marketLine(markets[k.slice(7)]);
    return choicesByKey.get(k);
  }
  const line=resolve(key)||initial&&resolve(initial.key)||initial;
  const peer=resolve(other);
  const end=today(),from=windowStart(end,period);
  const a=line?assess(line,end):null;
  const points=line?selectPoints(line.points,from,end):[];
  const peers=local.filter(v=>v.key!==line?.key&&v.group===line?.group&&v.unit===line?.unit&&
    (line.group==='offer'||v.key.split('-')[0]===line.key.split('-')[0]));
  const alt=peer&&peers.some(p=>p.key===peer.key)?selectPoints(peer.points,from,end):[];
  const target=raw.trim()&&/^\d{1,7}(\.\d{1,3})?$/.test(raw)&&Number(raw)>0?Number(raw):undefined;
  const value=a?.last?.price;
  const band=a?.flat?undefined:a?.target;
  const trend=changes(points);
  const monthCount=new Set(points.map(p=>p.date.slice(0,7))).size;
  return <section className="buy-card buy-graph" aria-label="价格走势与理想价">
    <div className="buy-between"><h2>价格走势与理想价</h2><span className="buy-small">{line?.unit||'元'}</span></div>
    {local.length>1&&<label className="buy-picker"><span>查看商品</span>
      <select value={line?.key||''} onChange={e=>{pick(e.target.value);onLine?.(resolve(e.target.value));compareTo('');change('');}}>
        {!line&&<option value="">选一个可以核实的型号</option>}
        {choices?choices.map(v=><option key={v.key} value={v.key}>{v.title}</option>):Object.entries(partNames).map(([g,title])=>
          <optgroup key={g} label={title}>{lines.filter(v=>v.group===g).map(v=><option key={v.key} value={v.key}>
            {v.title}{v.key.startsWith('month-')?' · 月报':''}</option>)}</optgroup>)}
      </select>
    </label>}
    {line&&a?<>
      <div className="buy-between"><strong>{local.length>1?origin[line.points.at(-1)?.source || 'reference']:line.title}</strong><span className="buy-tone">{a.grade}</span></div>
      {!a.last?<p className="buy-empty">未收录这款的可比价格。添加带日期、运费和库存的报价后，这里会自动绘图。</p>:<>
      <div className="buy-period" role="group" aria-label="时间范围">
        {([5,1,90] as const).map((v,i)=><button key={v} type="button" aria-pressed={v===period} onClick={()=>range(v)}>{['近五年','近一年','近90天'][i]}</button>)}
      </div>
      {a.last&&<div className="buy-price-grid">
        <div><small>{stamp(a.last)} 记录</small><b>{money(a.last.price,line)}</b></div>
        <div><small>近期低位参考</small><b>{a.flat?'未拉开差距':band===undefined?'暂不估算':money(band,line)}</b></div>
      </div>}
      {band!==undefined&&value!==undefined&&!a.currentFlag&&<p className="kc-diff">{value===band?'与近期低位持平':(value>band?'比近期低位贵 ':'低于近期低位 ')+money(Math.abs(value-band),line)} · 非实时报价</p>}
      <TimePlot key={line.key+period} primary={points} peer={alt} flagged={a.currentFlag&&points.length>0} unit={line.unit} from={from} to={end} target={band} limit={target}/>
      <details><summary>涨跌幅与记录覆盖</summary>
      {trend&&<div className="buy-movement">
        <span>{origin[trend.to.source]} · {stamp(trend.from)} 至 {stamp(trend.to)}</span>
        <p><b>{pct(trend.ratio-1)}</b>　最低 {money(trend.min.price,line)}　最高 {money(trend.max.price,line)}</p>
        {trend.ratio>=2&&<p className="buy-caution">末次记录是该段起点的 {trend.ratio.toFixed(2)} 倍。先看能否沿用旧件或换个规格。</p>}
      </div>}
      <p className="buy-small">{from} 至 {end} · {points.length} 个点，覆盖 {monthCount} 个月。{!points.length?'尚无价格历史。':'断档留空，跨来源不连线。'}</p>
      {points.length>0&&monthCount<=12&&period===5&&<p className="buy-small">记录从 {stamp(points[0])} 开始。切换到近一年或近 90 天可放大查看。</p>}
      </details>
      <label className="buy-picker"><span>我的理想价</span><input inputMode="decimal" value={raw} maxLength={11} placeholder={'填入目标价（'+line.unit+'）'} onChange={e=>change(e.target.value.normalize('NFKC'))}/></label>
      {raw.trim()&&target===undefined&&<p role="alert">请输入大于 0 的价格。</p>}
      {!a.currentFlag&&target!==undefined&&value!==undefined&&<p className="buy-calc">{value>target?'末次记录高于目标 '+money(value-target,line):'末次记录已达到你的目标价'}，下单前请核实当前报价。</p>}
      {a.flat&&<p className="buy-small">近 90 天的第 25 百分位与中位价相同，无法区分低位。近期持平也可能处于半年高位。</p>}
      {band!==undefined&&value!==undefined&&<p>{value===band?'末次记录与低位线相同':'末次记录比低位线'+(value>band?'高 '+pct(value/band-1).slice(1):'低 '+pct(1-value/band).slice(1))}。低位线用于比较近 90 天，无法预测后续降价。</p>}
      {peers.length>0&&<label className="buy-picker"><span>对比商品</span>
        <select value={other} onChange={e=>compareTo(e.target.value)}><option value="">不叠加其他商品</option>
          {peers.map(v=><option key={v.key} value={v.key}>{v.title}{v.key.startsWith('month-')?' · 月报':''}</option>)}</select>
      </label>}
      {peer&&<p className="buy-small">{peer.title} · {alt.length?'紫线仅作对照，规格和采样渠道可能不同。':'这个时间段没有可对照数据。'}</p>}
      </>}
      <p className={a.currentFlag?'buy-caution':'buy-small'}>{a.reason}</p>
      {a.last&&<Lookback line={line} end={end}/>}
      <details><summary>为什么这样判断？</summary>
        <p>近 90 天有 {a.usable} 期同来源历史，跨度 {a.span} 天。另有 {a.excluded} 期异常点仅作展示。{line.merchantCount!==undefined?'今日可比商家 '+line.merchantCount+' 家。':''}</p>
        <p>最近一条单独核对。此前至少 8 期、跨度至少 28 天，且记录在 14 天内更新，才用第 25 百分位画低位线。停产旧型号、单次标价、纯月报不推算。样本有相关性，不能把等级当作成功概率。</p>
        <p>参考 <a href={methods} target="_blank" rel="noreferrer">NIST 的异常值识别方法</a>。至少 8 期时，修正 Z 分数的绝对值超过 3.5 记为可疑。离差为零时参考四分位距，仍为零则标记偏离中位价超过 20% 的点。</p>
        <p>“同日多店吻合”还要求已识别型号、当天至少两家商户、最高价不超过最低价的 110%。这些门槛是本工具的筛选规则，不能验证商家身份或预言未来价格。</p>
        <Sources line={line}/>{peer&&<Sources line={peer}/>}
      </details>
    </>:<p>没有可靠的同规格历史。选定可核实的型号后再比较。</p>}
  </section>;
}
