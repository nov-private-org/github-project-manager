import {useState} from 'react';
import {ExportOutlined} from '@ant-design/icons';
import {priceBands,priceRoom,referencePrice,stamp,type Lead} from './supply.ts';
import {yuan} from './compare.ts';

// Each horizontal bar is a product's range across variants, not a historical
// price trend. A single shared scale is always anchored at zero.
export default function SupplyRanges({rows,budget}:{rows:Lead[];budget?:number}){
  const [value,change]=useState(budget?String(budget/100):'');
  const bands=priceBands(rows);
  if(!bands.length)return null;
  const target=referencePrice(value),max=Math.max(...bands.map(x=>x.high));
  const scale=Math.ceil(Math.max(max,target&&target<max*1.5?target:0)/500)*500;
  const at=(v:number)=>(100*v/scale).toFixed(3)+'%';
  const past=bands.filter(b=>b.past).length;
  return <section className="buy-bands" aria-label="单件标价区间">
    <div className="buy-between"><b>单件标价区间</b>
      <span className="buy-small">{past===bands.length?'均为历史记录':past?'含 '+past+' 条历史记录':'未计运费'}</span></div>
    <p className="buy-small">每条横线覆盖同一链接的不同套餐。点名称去选款。</p>
    {bands.map(b=><div className="buy-band" key={b.id}>
      <div className="buy-between">
        <a href={b.url} target="_blank" rel="noreferrer">{b.name} <ExportOutlined aria-hidden="true"/></a>
        <span>{b.past?'历史 ':''}{yuan(b.low)} – {yuan(b.high)}</span>
      </div>
      <div className="buy-band-track" aria-hidden="true">
        <i style={{left:at(b.low),width:at(b.high-b.low)}}/>
        {target&&target<=scale?<em style={{left:at(target)}}/>:null}
      </div>
      {target&&<p className="buy-small">{priceRoom(b,target)}</p>}
    </div>)}
    <div className="buy-between buy-band-axis" aria-hidden="true"><small>¥0</small><small>{yuan(scale)}</small></div>
    <label>参考到手价（元）<input inputMode="decimal" autoComplete="off" maxLength={12}
      placeholder="如 43.90" value={value} onChange={e=>change(e.target.value)}/></label>
    {value.trim()&&!target&&<p className="buy-caution" role="alert">填 0.01 到 99999.99 之间的金额，最多两位小数。</p>}
    {target&&<p className="buy-small" role="status">参考 {yuan(target)}{target>scale?'，超出图中范围':'，竖线标出参考价'}。按未额外用券估算，暂不计入实付。</p>}
    <details><summary>这些区间可靠吗？</summary>
      <p className="buy-small">同一商品页的摘要、单件报价区间与原价区间一致才画线。它们出自同一商家，无法确认具体选项、运费、优惠和库存。未核对到区间的商品不画线。</p>
      {bands.map(b=><p className="buy-small" key={b.id}>{b.name} · {stamp(b.at)} {b.past?'历史记录':'查询'}</p>)}
    </details>
  </section>;
}
