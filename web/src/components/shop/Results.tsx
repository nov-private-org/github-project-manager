import {Button} from 'antd';
import {PlusOutlined,ExportOutlined,ArrowRightOutlined} from '@ant-design/icons';
import {Scene,Photo} from './ShopArt';
import {guidance,reviewed,skuLabel,type Item} from './catalog.ts';
import {compare,total,yuan,type Row} from './compare.ts';
import type {RequestSpec,Choice} from './demand.ts';
import type {Offer} from './ledger.mjs';
import SearchChannels from './SearchChannels';
import PriceChart from './PriceChart';
import {personalLine} from './evidence.ts';
import {today} from './compare.ts';
import {pct} from './timing.ts';

function Ask({ask,pick}:{ask:RequestSpec['uncertain'];pick:(k:Choice)=>void}){
  const options:[Choice,string][]=[['nvme','M.2 NVMe'],['sata','M.2 SATA'],['both','两种 M.2 都要装'],['sata25','2.5 英寸 SATA'],['unsure','不清楚，怎么看？']];
  return <section className="kc-ask">
    <Scene art="storage">
    <div className="buy-eyebrow">硬盘盒选型</div>
    <h1>{ask==='other'?'先核对硬盘外形':ask==='conflict'?'这些规格不能直接混用':ask==='sata'?'是细长的 M.2，还是 2.5 英寸？':'你的硬盘是哪种？'}</h1>
    <p>{ask==='other'?'目前没有能确认兼容这种规格的盒子，请勿按 M.2 套餐下单。':'品牌和容量无法确定协议。选错了，即使插得进也可能读不出。'}</p>
    </Scene>
    {ask==='help'&&<div className="buy-caution">
      <p>看盘身标签或订单详情。细长条写着 NVMe 或 PCIe，选 M.2 NVMe。写着 M.2 SATA，选 M.2 SATA。长方形写着 2.5 英寸 SATA，选对应尺寸。</p>
      <p>只写 M.2、NGFF 或品牌时，先查完整型号。不能仅凭缺口或外形判断协议。</p>
      <a href={guidance} target="_blank" rel="noreferrer">查看金士顿规格说明 ↗</a>
    </div>}
    {ask!=='other'&&<div className="kc-options">{options.filter(([k])=>ask!=='sata'||k==='sata'||k==='sata25'||k==='unsure').map(([k,label])=>
      <button type="button" key={k} onClick={()=>pick(k)}>{label}<ArrowRightOutlined aria-hidden="true"/></button>)}</div>}
  </section>;
}
function Product({row,add,demo}:{row:Row;add:(p:Item)=>void;demo:boolean}){
  const {item:p,offer:o,checks}=row;
  const evidence=o?.url?o.url:p.source;
  return <article className="buy-product">
    <div className="buy-between"><h3>{p.name}</h3><strong className={!o&&!p.reference?'buy-small':'buy-price'}>{row.cost!==undefined?yuan(row.cost):o?yuan(total(o))+(o.shipping===null?' + 运费':''):p.reference?yuan(p.reference):'待询价'}</strong></div>
    <strong className="buy-spec">{skuLabel(p)}</strong>
    <p>{p.detail}{p.maxTB?' · 最大 '+p.maxTB+'TB':''}</p>
    {checks.length>0&&<p className="buy-caution">下单前请确认{checks.join('、')}</p>}
    {o?<><p className="buy-calc">{o.seller} · {yuan(o.price)} {o.discount?'- '+yuan(o.discount)+' 优惠 ':''}+ {o.shipping===null?'运费待定':yuan(o.shipping)+' 运费'}</p>
      <p className="buy-small">{o.observed} 报价 · {row.hold?row.hold:'有货 · 有效至 '+(o.until||o.observed)}{o.condition?' · '+o.condition:''}</p></>:
      <p className="buy-small">{p.merchant||'厂商资料'} · {reviewed} · {row.hold}</p>}
    {!demo&&<div className="buy-actions">
      {evidence&&<a href={evidence} rel="noopener noreferrer" target="_blank">{o?.url?'查看报价页':p.merchant?'标价来源':'厂家规格'} <ExportOutlined aria-hidden="true"/></a>}
      {!o&&p.channels?.map(([name,url])=><a key={url} href={url} target="_blank" rel="noopener noreferrer">{name} <ExportOutlined aria-hidden="true"/></a>)}
      {!o&&<Button type="text" onClick={()=>add(p)} icon={<PlusOutlined aria-hidden="true"/>}>记报价</Button>}
    </div>}
  </article>;
}
export default function Results({request:r,offers,choose,add,demo,change,viewDesktop}:{request:RequestSpec;offers:Offer[];choose:(k:Choice)=>void;add:(p:Item|'new',jdId?:string)=>void;demo:boolean;change:()=>void;viewDesktop:(q:string)=>void}){
  if(r.uncertain)return <Ask ask={r.uncertain} pick={choose}/>;
  const {rows,ready,best,summary,rejected,prior,alt,hold,varied,priced,old}=compare(r,offers);
  const diff=alt&&best&&alt.cost!==undefined&&best.cost!==undefined?alt.cost-best.cost:0;
  const disk=r.category==='硬盘盒',power=r.category==='充电器';
  const chartItems=[...new Map(rows.map(x=>[x.item.sku.startsWith('custom-')?x.item.name:x.item.sku,x.item])).values()];
  const lines=chartItems.map(p=>personalLine(p,offers,today())).filter(line=>line.points.length);
  const lead=rows.slice(0,3),others=rows.slice(3);
  const tags=[r.brand,r.price!==undefined?'预算 '+yuan(r.price):'',r.drive&&({nvme:'M.2 NVMe',both:'M.2 双协议',sata:'M.2 SATA',sata25:'2.5 英寸 SATA'})[r.drive],
    r.speed?(r.exactSpeed?'':'≥ ')+r.speed+'Gbps':'',r.length?String(r.length):'',r.size?r.size+'TB':'',r.watts?r.watts+'W 起':'',r.ports?r.ports+' 口':'',...r.traits].filter(Boolean);
  const render=(row:Row)=><Product key={row.offer?.id||row.item.sku} row={row} demo={demo} add={add}/>;
  const winner=best?.offer&&best.cost!==undefined&&!hold&&!varied&&!r.unmatched.length?best:undefined;
  const reference=!best&&priced?.indicative!==undefined&&!old&&!r.unmatched.length?priced:undefined;
  const highlight=winner||reference;
  const amount=winner?.cost??reference?.indicative;
  const [headline,...explanation]=summary.split('。').filter(Boolean);
  const intro=r.category?<div className="buy-verdict">
      <div className="buy-eyebrow">{demo?'模拟比价 · ':''}{hold?'先别买':winner?ready.length===1?'仅一条到手价':'当前最低到手价':reference?'商城标价，未含运费':disk?'硬盘盒选型':power?'充电器选型':'选购建议'}</div>
      {highlight&&amount!==undefined?<h1><strong>{yuan(amount)}</strong> {highlight.item.name}</h1>:<h1>{headline}</h1>}
      {winner?<p>{winner.offer?.seller} · 已含运费及确认的优惠</p>:
        reference?<p>{reference.item.merchant} · {reviewed} 记录，库存和运费待核实。</p>:
        !!explanation.length&&<p>{explanation.join('。')}。</p>}
      {winner&&diff>0&&<p>与{alt?.offer?.seller}的{alt?.item.name}相比，省 {yuan(diff)}。</p>}
      {prior&&<p>近 90 天，同店同款从 {prior.from} 起有 {prior.count} 天旧报价，中位价 {yuan(prior.median)}，当前相差 {pct(prior.ratio-1)}。{prior.count<3?'记录太少，暂不判断涨跌趋势。':''}</p>}
      {best&&!prior&&!demo&&<p>缺少同店同款历史，无法判断它是不是近期低价。</p>}
      {!best&&disk&&!r.unmatched.length&&<p>还没有含运费的完整报价。先核对套餐、配线和收货地。</p>}
      {!!tags.length&&<p className="buy-tags">{tags.join(' · ')}</p>}
      {disk&&<button type="button" className="buy-link" onClick={change}>重新选硬盘规格</button>}
    </div>:null;
  const local=<>
    {rows.length>0&&<section className="buy-card kc-models">
      <h2>{best?'商家与商品':'可对照的型号'}</h2>
      <p className="buy-small">{ready.length?'按已知到手价排序，含运费并减去已确认的优惠。':'按规格或公开标价排列，未核实的价格不参与到手价排名。'}</p>
      {lead.map(render)}
      {others.length>0&&<details><summary>其他候选与待核实报价 · {others.length}</summary>{others.map(render)}</details>}
      {!!rejected.size&&<details><summary>查看排除原因</summary>{Array.from(rejected).map(([why,names])=><p key={why}><b>{why}</b>　{names.join('、')}</p>)}</details>}
    </section>}
    {!rows.length&&!!rejected.size&&<section className="buy-card"><h2>为什么没选中</h2>{Array.from(rejected).map(([why,names])=><p key={why}>{why}　{names.length} 项</p>)}</section>}
    {!demo&&!!lines.length&&<PriceChart key={r.raw+String(r.drive)} initial={lines[0]} choices={lines}/>}
    {disk&&<section className="buy-tips">
      <h2>这笔钱可以省吗？</h2>
      {r.drive==='nvme'&&<p>只用 NVMe 时不用为 SATA 支持加钱。若双协议款反而更便宜且其他条件相同，也可以选它。</p>}
      {r.drive==='both'&&<p>双协议描述的是两种 M.2 接口，不能代替双盘位或 2.5 英寸硬盘盒。</p>}
      {r.drive==='sata'&&<p>只接 M.2 SATA 时，优先核对协议。5Gbps 的 SATA 盒也可以考虑，没必要只追接口数字。</p>}
      {r.drive==='sata25'&&<p>只比较 2.5 英寸 SATA 规格。若是机械盘或加厚盘，请另核对厚度和供电。</p>}
      {r.drive!=='sata25'&&<p>{r.hostSpeed?'主机端标注 '+r.hostSpeed+'Gbps。':''}Type-C 只说明接口形状，速度取决于电脑、数据线和硬盘盒的共同上限。普通备份无需盲目上 USB4。</p>}
      {r.drive!=='sata25'&&!r.length&&<p>还需对照硬盘长度，如 2230 或 2280。标称带宽不等于实际文件复制速度。</p>}
    </section>}
    {power&&<div className="buy-tips"><h2>先核对什么？</h2><p>检查设备的充电协议、单口功率和线材。多口同时充电会分流，标称总功率不保证各口都能跑满。比对时还要确认是否另买线。</p></div>}
  </>;
  if(demo)return <div className="buy-stack">
    <p role="status" className="buy-caution">模拟比价 · 以下商家和价格仅用于演示，不代表真实在售商品。不会写入报价库。</p>
    <Scene art="prices">{intro}</Scene>{local}
  </div>;
  return <SearchChannels key={'channels:'+r.raw+String(r.drive)} r={r} skus={rows.map(x=>x.item.sku)} add={add} intro={intro} viewDesktop={viewDesktop}>
    {r.category&&<div className="kc-local">{local}</div>}
    <section className="kc-add">
      <Photo art="prices"/>
      <div><h2>手上有商家报价？</h2><p>算上优惠和运费，再比到手价。</p></div>
      <button type="button" className="buy-link" onClick={()=>add('new')}>添加商家报价 <ArrowRightOutlined aria-hidden="true"/></button>
    </section>
  </SearchChannels>;
}
