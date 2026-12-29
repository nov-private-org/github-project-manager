import {useState} from 'react';
import {Select} from 'antd';
import {ExportOutlined,UndoOutlined} from '@ant-design/icons';
import {buildPrice,desktopFor,desktops,type Desktop} from './desktop.ts';
import {quoteDays} from './pc-data.ts';
import {sumPrices} from './priceSet.ts';
import {fmt} from './timing.ts';
import {Photo} from './ShopArt';
import {ProductPicker} from './ProductPicker';
import {TimePlot} from './TimePlot';
import './desktop.css';

const money=(price:number|undefined)=>price===undefined?'暂无价':'¥'+fmt(price);
const end=quoteDays.at(-1)!;
const dateBefore=(n:number)=>new Date(Date.parse(end)-(n-1)*864e5).toISOString().slice(0,10);

function Quote({pc,budget,choose}:{pc:Desktop;budget?:number;choose:(pc:Desktop)=>void}){
  const keys=pc.parts.map(p=>p.key);
  const [included,include]=useState(keys);
  const [period,range]=useState(0);
  const [inspected,inspect]=useState('');
  const full=included.length===keys.length;
  const [raw,setGoal]=useState(budget!==undefined?String(budget/100):'');
  const target=full&&/^\d{1,7}(\.\d{1,2})?$/.test(raw.trim())&&Number(raw)>0?Number(raw):undefined;
  const selected=pc.parts.filter(p=>included.includes(p.key));
  const {points,issue}=sumPrices(selected,period?dateBefore(period):quoteDays[0],end);
  const last=points.at(-1);
  const current=points.find(p=>p.date===inspected)||last;
  const from=period?dateBefore(period):points[0]?.date||end;
  const low=Math.min(...points.map(p=>p.price));
  const title=full?'整机参考总价':selected.length+' 件合计';
  function update(next:string[]){
    include(next);inspect('');
  }
  return <div className="kc-build">
    <section aria-label="台式机方案" className="kc-machine">
      <Photo art="desktop"/>
      <div>
        <small>主机示例 · 可切换方案</small>
        <Select aria-label="切换整机方案" variant="borderless" virtual={false} value={pc.id} popupMatchSelectWidth={false}
          onChange={id=>choose(desktops.find(d=>d.id===id)!)} classNames={{popup:{root:'kc-systems'}}}
          options={desktops.map(d=>({value:d.id,label:d.title,price:money(buildPrice(d))}))}
          optionRender={({data})=><div className="buy-between"><span>{data.label}</span><b>{data.price}</b></div>}/>
        <p>{pc.gpu}<br/>{pc.specs}</p>
      </div>
    </section>
    <section className="buy-graph kc-cost" aria-label="整机价格走势">
      <div className="buy-between kc-cost-top">
        <div className="kc-chart-title">
          <h2>{full?'整机价格走势':'所选配件走势'}</h2>
          {!full&&<button type="button" className="buy-link" onClick={()=>update(keys)}><UndoOutlined/>恢复整套</button>}
        </div>
        <div role="group" className="kc-period" aria-label="时间范围">
          {[0,14,7].map(days=><button type="button" key={days} aria-pressed={period===days}
            onClick={()=>{range(days);inspect('')}}>{days?'近'+days+'天':'全部'}</button>)}
        </div>
      </div>
      <div className="kc-choose">
        <ProductPicker build choices={pc.parts} selected={selected} onChange={update} total={last&&money(last.price)}/>
      </div>
      {last&&current?<>
        <div className="kc-amount" aria-live="polite">
          <div><span>{title}</span><strong>{money(last.price)}</strong></div>
          <div><span>区间最低</span><b>{money(low)}</b></div>
          <div><span>比最低价</span><b>{low===last.price?'持平':'多 '+money(last.price-low)}</b></div>
        </div>
        <p className="kc-tax">{last.date} 未税渠道参考价。{full?'不含显示器、装机费和运费。':'仅计所选配件。'}</p>
        <TimePlot key={included.join(',')+period} primary={points} from={from} to={end} unit="元" limit={target}
          caption={title} inspectDate={inspect}/>
        <p className="buy-small kc-period-detail">{points.length===1?'这段时间只有 1 天报价齐全，切换到「全部」看更多日期。':
          points.length+' 天有完整报价，缺价处断开。点折线或拖动滑块看当天明细。'}</p>
        {full&&<div className="kc-goal">
          <label className="buy-picker"><span>我的理想价</span><input inputMode="decimal" value={raw} maxLength={10}
            placeholder="填入目标价（元）" onChange={e=>setGoal(e.target.value.normalize('NFKC'))}/></label>
          {raw.trim()&&target===undefined&&<p role="alert">请输入大于 0 的金额，最多两位小数。</p>}
          {target!==undefined&&<p className="buy-calc">{last.price===target?'与目标价持平':
            (last.price>target?'比目标价高 ':'比目标价低 ')+money(Math.abs(last.price-target))}。实际到手价还要核对税费和商家报价。</p>}
        </div>}
      </>:<p role="status" className="buy-empty">{issue}</p>}
    </section>
    <section className="kc-parts" aria-label="配置清单">
      <p className="kc-purpose">{pc.use}</p>
      <div className="buy-between"><h2>配置清单</h2><small>{current?.date}</small></div>
      <ul>{pc.parts.map(p=>{
        const value=p.points.find(q=>q.date===current?.date)?.price;
        const checked=included.includes(p.key);
        return <li key={p.key} className={checked?'':'kc-omitted'}>
          <span>{p.name}</span><span>{p.title}</span><b>{!checked?'未计入':value===undefined?'暂无价':money(value)}</b>
        </li>;
      })}</ul>
      {current&&<div className="buy-between kc-parts-total"><strong>{title}</strong><b>{money(current.price)}</b></div>}
      {pc.adjustment&&<p className="buy-small">{pc.adjustment}</p>}
      <details>
        <summary>配置来源与价格明细</summary>
        <p>按<a href={'https://diannaobaojia.com/peizhi/'+pc.id+'.html'} target="_blank" rel="noreferrer">电脑报价网配置单 <ExportOutlined/></a>
          整理。每件取同日渠道报价，各一件。只有全部选中项都有价格才相加。报价不代表库存或最终售价。</p>
        <p>样例仅供估价，下单前请商家核对主板固件、内存支持、显卡尺寸和电源接口。</p>
        {pc.parts.map(p=><a className="kc-part-source" key={p.key} href={p.source} target="_blank" rel="noreferrer">{p.title} <ExportOutlined/></a>)}
      </details>
    </section>
  </div>;
}
export default function DesktopQuote({raw,budget}:{raw:string;budget?:number}){
  const [pc,choose]=useState(()=>desktopFor(raw,budget));
  return <Quote key={pc.id} pc={pc} budget={budget} choose={choose}/>;
}
