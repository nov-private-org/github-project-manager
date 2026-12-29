import {useMemo,useState} from 'react';
import {Select} from 'antd';
import {TimePlot} from './TimePlot';
import {ProductPicker} from './ProductPicker';
import {sumPrices} from './priceSet.ts';
import {assess,changes,walkForward,lines,marketLine,origin,productLabel,selectPoints,stamp,timeline,windowStart,type Line} from './evidence.ts';
import {fmt,pct} from './timing.ts';
import {today} from './compare.ts';
import type {Market} from './market-feed.mjs';

const methods='https://www.itl.nist.gov/div898/handbook/eda/section3/eda35h.htm';
const archive='https://github.com/alston147258-byte/computer-price/blob/1ca2eec39aab4519a93cb0dcfb827829a14627eb/data/history.json';
const frocloud='https://github.com/royluobox/tubatools-pc-price-data/blob/13b536d77bd2da1e439abe9984fb0b9e66fb5fbb/site/data/frocloud-monthly.json';
const money=(n:number,line:Line)=>(line.unit==='美元'?'$':'¥')+fmt(n)+(line.unit==='元/GB'?'/GB':'');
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
export default function PriceChart({initial,markets,choices,onLines,fullHistory}:{onLines?:(lines:Line[])=>void;fullHistory?:boolean;initial?:Line;markets?:Record<string,Market>;choices?:Line[]}){
  const [keys,pick]=useState(()=>initial?[initial.key]:[]);
  const [other,compareTo]=useState(''),[period,range]=useState(()=>!fullHistory&&initial&&selectPoints(initial.points,windowStart(today(),90),today()).length>2?90:5),[raw,change]=useState('');
  const local=choices||lines;
  const choicesByKey=choices?new Map(choices.map(x=>[x.key,x])):timeline;
  function resolve(k:string){
    if(markets&&k.startsWith('weekly-')&&markets[k.slice(7)])return marketLine(markets[k.slice(7)]);
    return choicesByKey.get(k);
  }
  const selected=keys.map(resolve).filter((line):line is Line=>!!line);
  function select(next:string[]){
    pick(next);onLines?.(next.map(resolve).filter((v):v is Line=>!!v));compareTo('');change('');
  }
  const line=selected.length===1?selected[0]:undefined;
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
  const periods=<div className="buy-period" role="group" aria-label="时间范围">
    {([5,1,90] as const).map((v,i)=><button key={v} type="button" aria-pressed={v===period} onClick={()=>range(v)}>{['近五年','近一年','近90天'][i]}</button>)}
  </div>;
  const picker=local.length>1&&<ProductPicker choices={local} selected={selected} onChange={select}/>;
  const goal=(unit:string)=><>
    <label className="buy-picker"><span>我的理想价</span><input inputMode="decimal" value={raw} maxLength={11} placeholder={'填入目标价（'+unit+'）'} onChange={e=>change(e.target.value.normalize('NFKC'))}/></label>
    {raw.trim()&&target===undefined&&<p role="alert">请输入大于 0 的价格。</p>}
  </>;
  if(selected.length>1){
    const sum=sumPrices(selected,from,end),last=sum.points.at(-1);
    const first=selected[0],latest=selected.at(-1)!;
    return <section className="buy-card buy-graph" aria-label="合计价格走势">
      <h2>合计价格走势</h2>
      {picker}
      {periods}
      {last?<><div className="buy-price-grid">
        <div><small>{stamp(last)} · {selected.length} 件合计</small><b>{money(last.price,first)}</b></div>
        <div><small>同来源最低合计</small><b>{money(Math.min(...sum.points.filter(p=>p.source===last.source).map(p=>p.price)),first)}</b></div>
      </div>
        <TimePlot key={keys.join(',')+period} primary={sum.points} caption={selected.length+' 件合计'} unit={first.unit} from={from} to={end} limit={target}/>
        {goal(first.unit)}
        {target!==undefined&&<p className="buy-calc">{last.price>target?'末次合计高于目标 '+money(last.price-target,first):'末次合计已达到目标价'}</p>}
      </>:<p className="buy-empty" role="status">{sum.issue}</p>}
      <button className="buy-link" type="button" onClick={()=>select([latest.key])}>只看 {latest.title}</button>
      <details><summary>已选商品与合计方式</summary>
        <p>同一来源、同一币种才相加。日价按同日，周价按周一至周日，月价按自然月。以每期最后一条记录为准，仅展示全部商品有价的时段。</p>
        {selected.map(v=><p key={v.key}>{productLabel(v)} · {v.unit}</p>)}
        {selected.filter((line,i,list)=>line.source||list.findIndex(l=>l.points[0]?.source===line.points[0]?.source)===i).map(v=><Sources key={v.key} line={v}/>)}
      </details>
    </section>;
  }
  return <section className="buy-card buy-graph" aria-label="价格走势与理想价">
    <div className="buy-between"><h2>价格走势与理想价</h2><span className="buy-small">{line?.unit||'元'}</span></div>
    {picker}
    {line&&a?<>
      <div className="buy-between"><strong>{local.length>1?origin[line.points.at(-1)?.source || 'reference']:line.title}</strong><span className="buy-tone">{a.grade}</span></div>
      {!a.last?<p className="buy-empty">未收录这款的可比价格。添加带日期、运费和库存的报价后，这里会自动绘图。</p>:<>
      {periods}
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
      {goal(line.unit)}
      {!a.currentFlag&&target!==undefined&&value!==undefined&&<p className="buy-calc">{value>target?'末次记录高于目标 '+money(value-target,line):'末次记录已达到你的目标价'}，下单前请核实当前报价。</p>}
      {a.flat&&<p className="buy-small">近 90 天的第 25 百分位与中位价相同，无法区分低位。近期持平也可能处于半年高位。</p>}
      {band!==undefined&&value!==undefined&&<p>{value===band?'末次记录与低位线相同':'末次记录比低位线'+(value>band?'高 '+pct(value/band-1).slice(1):'低 '+pct(1-value/band).slice(1))}。低位线用于比较近 90 天，无法预测后续降价。</p>}
      {peers.length>0&&<div className="buy-picker"><span>对比商品</span>
        <Select aria-label="对比商品" value={other} onChange={compareTo} virtual={false} showSearch={{optionFilterProp:'label'}}
          options={[{value:'',label:'不叠加其他商品'},...peers.map(v=>({value:v.key,label:productLabel(v)}))]}/>
      </div>}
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
    </>:<p>选择一款看历史价，或多选几款看同一时期的合计。</p>}
  </section>;
}
