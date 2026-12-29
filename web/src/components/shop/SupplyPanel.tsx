import {useEffect,useRef,useState} from 'react';
import {App,Button,Select} from 'antd';
import {CopyOutlined,ExportOutlined,ReloadOutlined} from '@ant-design/icons';
import {yuan} from './compare.ts';
import SupplyRanges from './SupplyRanges';
import type {SupplySet} from './public-supply.mjs';
import {findings,jeyi,leads,locations,m6,tp,optionText,orderReceipts,question,receipt,stamp,supplyUrl,type Lead,type Receipt} from './supply.ts';

function useSupply(){
  const [data,set]=useState<SupplySet>(),[busy,load]=useState(true),[n,retry]=useState(0);
  const [clock,tick]=useState(Date.now);
  useEffect(()=>{
    const ctl=new AbortController();
    let active=true;
    const out=window.setTimeout(()=>ctl.abort(),10500);
    async function read(){
      try{
        const res=await fetch('/api/shop/supply',{headers:{'x-repo-board':'1'},cache:'no-store',signal:ctl.signal});
        if(!res.ok)throw Error();
        const result:SupplySet=await res.json();
        if(!Array.isArray(result.rows)||!Array.isArray(result.missing)||!Array.isArray(result.conflicts))throw Error();
        if(active)set(result);
      }catch{if(active)set(undefined)}
      finally{window.clearTimeout(out);if(active){tick(Date.now());load(false)}}
    }
    void read();
    const interval=window.setInterval(()=>tick(Date.now()),30000);
    return ()=>{active=false;ctl.abort();window.clearTimeout(out);window.clearInterval(interval)};
  },[n]);
  return {data,clock,busy,refresh:()=>{load(true);retry(x=>x+1)}};
}
const platform=(row:Lead)=>row.source==='ali'?'1688':'西域';
function OfferLink({row,choose,budget}:{row:Lead;choose:(value:Lead)=>void;budget?:number}){
  const {message}=App.useApp();
  const [fallback,show]=useState(false);
  async function copy(){
    try{await navigator.clipboard.writeText(question(row));message.success('已复制，可在商品页发给商家')}
    catch{show(true)}
  }
  const mark=row.kind==='unit'?'含税':row.kind==='from'?'起价':'标价';
  const label=row.source==='ali'&&!row.optionAt?row.name:platform(row)+' · '+row.name;
  const pastOption=row.optionAt&&row.optionAt!==row.observed;
  return <article className="buy-channel-item buy-source-row">
    <div className="buy-between">
      <h3>{label}</h3>
      <span className="buy-source-price">{row.past?'历史':''}{row.amount&&!row.upper?mark+' ':''}<b>{row.amount?yuan(row.amount)+(row.upper?' – '+yuan(row.upper):''):'价格待核'}</b></span>
    </div>
    <p>{optionText(row)}</p>
    <p className="buy-small">{row.source==='ali'?(row.seller?row.seller+' · ':'')+'1'+(row.unit==='PCS'?'件':row.unit)+'起订':
      [row.days?row.days+' 个工作日出货':'出货时间待核',row.noReturn?'不支持 7 天无理由退货':'退货条件待核'].join(' · ')}
      {budget!==undefined&&row.amount&&row.amount>budget?' · 标价超预算':''}</p>
    <p className="buy-small">{stamp(row.observed)} {row.past?'查询记录':row.kind==='display'?'列表':'商品页'}
      {pastOption?' · 选项见 '+stamp(row.optionAt!)+' 记录':''}</p>
    <div className="buy-actions">
      <a href={supplyUrl(row)} target="_blank" rel="noreferrer" aria-label={'打开'+platform(row)+' '+row.name}>看商品 <ExportOutlined aria-hidden="true"/></a>
      <button type="button" className="buy-link" onClick={()=>void copy()}><CopyOutlined aria-hidden="true"/>复制询价</button>
      <button type="button" className="buy-link" onClick={()=>choose(row)}>记实付</button>
    </div>
    {fallback&&<textarea readOnly aria-label="询价文案" rows={4} value={question(row)} onFocus={e=>e.currentTarget.select()}/>}
  </article>;
}
type Draft={source:string;name:string;amount:string;checked:boolean;lead?:Lead};
function Checkout({close,save,lead,single}:{close:()=>void;save:(v:Receipt)=>void;lead?:Lead;single:boolean}){
  const [form,change]=useState<Draft>({source:lead?platform(lead):'淘宝',name:lead?lead.name.slice(0,64):'',amount:'',checked:false,lead});
  const [issue,warn]=useState('');
  const panel=useRef<HTMLFormElement>(null);
  useEffect(()=>{panel.current?.scrollIntoView({block:'nearest'})},[]);
  function patch(delta:Partial<Draft>){
    change({...form,checked:false,...delta});warn('');
  }
  function submit(){
    try{save(receipt(form.source,form.name,form.amount,form.checked,form.lead))}
    catch(e){warn((e as Error).message)}
  }
  return <form className="buy-checkout" ref={panel} onSubmit={e=>{e.preventDefault();submit()}}>
    {lead?<b>{form.source} · {lead.name}</b>:<>
      <label>平台<Select aria-label="实付平台" value={form.source} onChange={source=>patch({source})} virtual={false}
        options={locations.map(value=>({label:value,value}))}/></label>
      <label>卖家或套餐简称<input value={form.name} onChange={e=>patch({name:e.target.value})}
        placeholder="如 硕乐 TP06 黑色" autoComplete="off" maxLength={64}/></label>
    </>}
    <label>一件实付（元）<input value={form.amount} onChange={e=>patch({amount:e.target.value})}
      placeholder="填结算页最终金额" inputMode="decimal" maxLength={12} autoComplete="off"/></label>
    <label className="buy-check-agree"><input type="checkbox" checked={form.checked} onChange={e=>patch({checked:e.target.checked})}/>
      <span>我已确认全新 M.2 NVMe {single?'单协议 ':''}10Gbps 含 C 线，尺寸合适，同一地址一件有货，已含运费和可用优惠。</span></label>
    {issue&&<p role="alert" className="buy-caution">{issue}</p>}
    <div className="buy-actions"><Button htmlType="submit" type="primary">加入实付比较</Button>
      <Button type="text" onClick={close}>取消</Button></div>
  </form>;
}
function Board({rows,remove,budget}:{rows:Receipt[];remove:(key:string)=>void;budget?:number}){
  const {sorted,best,gap,sources}=orderReceipts(rows);
  return <div className="buy-board" aria-live="polite">
    {best?<><b>{sources} 个平台 · 已确认的 {sorted.length} 个套餐中最低 {yuan(best.cost)}</b>
      <p>{gap?best.source+' '+best.name+'，比次低省 '+yuan(gap):'有 '+sorted.filter(row=>row.cost===best.cost).length+' 个套餐并列。'}
        {budget!==undefined&&best.cost>budget?' 均超预算，建议先等一等。':''}</p></>:
      <b>{sorted.length?'已记 1 笔，再核一笔就能比较。':'没有已确认的实付价'}</b>}
    {sorted.map(v=><div className="buy-paid-row" key={v.key}>
      {v.link?<a href={v.link} target="_blank" rel="noreferrer">{v.source} · {v.name}</a>:<span>{v.source} · {v.name}</span>}
      <b>{yuan(v.cost)}</b>
      <button type="button" className="buy-link" aria-label={'移除'+v.name} onClick={()=>remove(v.key)}>移除</button>
    </div>)}
  </div>;
}
export default function SupplyPanel({scope,budget,single}:{scope:string;budget?:number;single:boolean}){
  const {data,busy,clock,refresh}=useSupply();
  const [rows,update]=useState<Receipt[]>([]);
  const [entry,begin]=useState<Lead|'new'>();
  const main=useRef<HTMLDivElement>(null);
  const all=leads(data,scope,single,clock);
  const priority=[jeyi,tp,m6];
  const primary=all.filter(r=>r.optionAt).sort((a,b)=>priority.indexOf(a.id)-priority.indexOf(b.id));
  const other=all.filter(r=>!r.optionAt&&r.source==='ali'&&r.id!=='673217925260');
  const checked=findings(single).filter(r=>!data?.conflicts.includes(r.id));
  const retail=all.filter(r=>r.source==='ehsy');
  const counts=data?.counts;
  const show=scope==='all'||scope==='ali';
  const current=all.filter(row=>!row.past);
  const render=(row:Lead)=><OfferLink key={row.id} row={row} choose={begin} budget={budget}/>;
  function save(v:Receipt){
    update(old=>[...old.filter(x=>x.key!==v.key&&x.date===v.date),v]);
    begin(undefined);main.current?.scrollIntoView({block:'start'});
  }
  return <section className="buy-channel-section buy-supply" aria-label="单件货源核价" hidden={!show}>
    <div className="buy-between">
      <h3>单件货源 · {scope==='ali'?'1688':'1688 / 西域'}</h3>
      <Button type="text" icon={<ReloadOutlined aria-hidden="true"/>} disabled={busy} onClick={refresh}>刷新货源</Button>
    </div>
    <p className="buy-small" role="status">{busy?'核对公开商品页中…':current.length?
      '1688 单件线索 '+current.filter(x=>x.source==='ali').length+' 条'+(scope==='all'?' · 西域单品 '+current.filter(x=>x.source==='ehsy').length+' 款':''):
      '本次未取得符合条件的新货源，仅保留历史线索。'}</p>
    <p className="buy-caution">起价可能对应 5G 款。所选套餐、库存和运费要到结算页确认，不能据此判断全网最低。</p>
    <details className="buy-source-checks">
      <summary>{counts?'1688 查了 '+counts.total+' 条，怎么筛的？':'查看来源与核价规则'}</summary>
      {counts&&data?.categoryAt?<p className="buy-small">{stamp(data.categoryAt)} 分类页。排除配件、规格不符或缺信息 {counts.other} 条，多件起订 {counts.bulk} 条，起订量不明 {counts.unknown} 条，保留 {counts.kept} 条。{single?'另按单协议筛选。':''}</p>:
        <p className="buy-small">本次未能核对 1688 分类页。没有用销量估算起订量。</p>}
      {data?.missing.length?<p className="buy-small">本次未核到 {data.missing.length} 个公开页面。历史选项按查询日期标注。</p>:null}
      {data?.conflicts.length?<p className="buy-small">{data.conflicts.length} 个商品信息有冲突，已隐藏。</p>:null}
      <p className="buy-small">北京时间，公开页面最多缓存 10 分钟。独立查询不调用付费搜索，不发送你的地址或搜索词。
        {data?'本次请求耗时 '+(data.elapsedMs/1000).toFixed(2)+' 秒。':''}退货包运费不代表下单免邮。</p>
    </details>
    <SupplyRanges rows={primary} budget={budget}/>
    <div className="buy-source-board" ref={main}>
      <Board rows={rows} budget={budget} remove={key=>update(old=>old.filter(v=>v.key!==key))}/>
      {entry?<Checkout lead={entry==='new'?undefined:entry} key={entry==='new'?'new':entry.id} save={save}
        close={()=>begin(undefined)} single={single}/>:<button className="buy-link" type="button" onClick={()=>begin('new')}>＋ 添加平台实付</button>}
      {(entry||rows.length>0)&&<p className="buy-small">只比较你确认的当天实付。同一款重填会更新。仅本页暂存，刷新或换需求会清空。</p>}
    </div>
    {!!primary.length&&<p className="buy-small buy-source-order">优先展示规格写得清楚的款式。起价未对应到单个选项。</p>}
    {primary.map(render)}
    {!!checked.length&&<details className="buy-evidence"><summary>另外核过的 {checked.length} 款 · 配线与速度</summary>
      <p className="buy-small">2026-12-29 16:36 至 16:37 的 1688 详情页记录。与分类结果可能重叠，未重复计数。</p>
      {checked.map(x=><div className="buy-review" key={x.id}>
        <p>{x.text}</p>
        <a href={x.url} target="_blank" rel="noreferrer">当时 {yuan(x.price)} 起 · 复核商品 <ExportOutlined aria-hidden="true"/></a>
      </div>)}</details>}
    {!!other.length&&<details><summary>更多 1688 单件线索 · {other.length} 条</summary>
      <p className="buy-small">按列表标价排列。尚未确定配线和具体选项，注意 2230 短盘专用款。</p>{other.map(render)}</details>}
    {!!retail.length&&<details><summary>西域商城 · {retail.length} 款含税标价</summary>
      <p className="buy-small">默认地区展示的预计出货时间，运费和实际库存需单独核对。</p>{retail.map(render)}</details>}
  </section>;
}
