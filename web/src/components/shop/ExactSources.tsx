import {Button} from 'antd';
import {ExportOutlined,SearchOutlined} from '@ant-design/icons';
import type {ReactNode} from 'react';
import {exactPages,type ExactRow} from './exact-feed.mjs';
import type {Market} from './search-results.mjs';
import {currency,exactLinks,freshPublic,storeName,type Store} from './exact-checkout.ts';
import {routes} from './marketplaces.ts';
import {chinaTime,aliKeys,type Sources} from './exact-data.ts';

const tbDetail='https://www.taobao.com/list/item/dk4zYWNsaFdyZnAxVGdTQjRsRmpsQT09.htm';
const sample:Partial<Record<Store,string>>={
  jd:'12 月 29 日 18:23 在北京默认地区，单件活动价 ¥59.90，满 ¥59 免基础运费。未核账号、附加费及最终应付。',
  tb:'12 月 29 日 18:35 检索到「【NVMe协议】10Gbps-配Type-C线-10902」。默认选中的 90408 为双协议双线款，不能套用标价。',
  ehsy:'12 月 29 日 18:11 核对到 10902 和一根 Type-C 数据线，未核运费。',
  zb:'12 月 29 日 18:24 核对到 CM400、NVMe 10Gbps 与 USB-C 0.25 米配线，未见独立货号。',
  rsn:'12 月 29 日 18:13 核对到 10902 单协议，未写配线和运费。',
  sn:'12 月 29 日 18:14 标题为 10902，接口参数写 SATA/IDE，暂不采用。'
};
export function Ext({href,children}:{href:string;children:ReactNode}){
  return <a target="_blank" rel="noreferrer" href={href}>{children} <ExportOutlined aria-hidden="true"/></a>;
}

function evidence(id:Store,r:ExactRow,fees?:ExactRow){
  const price=r.amount?currency(r.amount):'未取得';
  if(id==='jd')return <>
    <p>京东自营 · 100015801178 · 配送 C 口数据线</p>
    <p>{r.region} · {{in:'有货',out:'缺货',unknown:'库存待核',preorder:'预订'}[r.stock]}{r.grams?' · '+r.grams+' 克':''}</p>
    {r.amount&&<p>{r.promotion?'原价 '+currency(r.promotion.original)+' 减 '+currency(r.promotion.discount)+'，':''}
      {r.limit?'限购一件价':'单件价'} <b>{price}</b>{r.expires?'，活动至 '+chinaTime(r.expires):''}</p>}
    {r.threshold&&<p>商品页写明满 {currency(r.threshold)}、20 kg 内免基础运费。</p>}
    {fees?.threshold&&fees.threshold!==r.threshold&&<p>运费帮助页和商品页标准不一致，本次不推算运费。</p>}
    {fees?.ordinaryFee&&fees.threshold&&r.threshold===fees.threshold&&r.amount&&r.baseShipping===0&&
      <p>按默认地区，普通配送免基础运费。再优惠超过 {currency(r.amount-r.threshold)} 会低于免邮门槛，普通用户可能产生 {currency(fees.ordinaryFee)} 基础运费。需核对会员权益与其他费用。</p>}
    <Ext href={exactPages.freight}>京东自营运费标准</Ext>
  </>;
  if(id==='ehsy')return <p>GWA063 · 10902 硬盘盒一只和一根 Type-C 线。含税单价 {price}。
    {r.days?'预计 '+r.days+' 个工作日出货。':''}{r.noReturn?'不支持七天无理由退货。':''}未取得当前收货地址的运费。</p>;
  if(id==='zb')return <p>1279 · CM400，NVMe 10Gbps，USB-C 线 0.25 米。含税标价 {price}，未明确 10902 货号和运费。</p>;
  if(id==='rsn')return <p>97104 · 10902 单协议灰色，商品标价 {price}。未确认配线、库存和运费。</p>;
  if(id==='sn')return <p>苏宁自营 12280212750 · {r.conflict?'标题写 10902，内部接口却写 SATA/IDE，排除。':'未确认 NVMe 单线选项。'}</p>;
  return null;
}
function underReview(id:Store){
  if(id==='tb')return <>
    <Ext href={tbDetail}>另一家 CM400 商品页</Ext>
    <Ext href="https://pcdetail.taobao.com/elY4U1FoSC9JNnVEbTFhZExpQnB2Zz09.html">核对 PCIE 单线选项</Ext>
  </>;
  if(id==='rsn')return <Ext href="https://www.ruisinuo.com.cn/article/detail/25_1">商家免邮说明</Ext>;
  if(id==='zb')return <Ext href="https://www.bjzbkm.com/goods.php?id=1280">已排除的 SATA 5Gbps 款</Ext>;
  if(id==='pdd')return <p>12 月 29 日 18:23 的网页索引中，382018871208 混有 SATA/NGFF，381492949581 为双协议。两者都没有 10902 的单买应付金额。</p>;
  if(id==='dy')return <p>12 月 29 日 18:30 的定向检索返回 14 条视频、账号和规则等记录，没有 10902 商品结算页。</p>;
  if(id==='xy'||id==='zz'||id==='dw')return <p>12 月 29 日 18:30 合并检索闲鱼、转转、得物，14 条结果均未同时写明 10902 和标配。不能据此判断是否有货。</p>;
  if(id==='ali')return <p>2026 年 12 月 29 日 18:18 至 18:19 另核对了三个公开分类页的 180 张商品卡，标题未明确标注同款。没有使用起批价。</p>;
  return null;
}
export function Facts({id,sources,now}:{id:Store;sources:Sources;now:number}){
  const {batch,busy,search,result,lookup}=sources;
  const rows=batch?.rows.filter(r=>freshPublic(r,now))||[];
  const row=rows.find(r=>r.key===id);
  const cats=rows.filter(r=>aliKeys.includes(r.key));
  const stockIds=[...new Set(cats.flatMap(r=>r.ids||[]))].filter(x=>/^\d{8,16}$/.test(x));
  const external=routes.find(r=>r.name===storeName(id));
  const live=result&&now-result.at<300000&&now>=result.at-60000?result:undefined;
  const links=external&&live?exactLinks(live.items,id as Market):[];
  const channel=live?.platforms.find(c=>c.id===id);
  return <div className="exact-facts">
    {row&&<><small>公开商品页 · {chinaTime(row.observed)} 北京时间</small>{evidence(id,row,rows.find(r=>r.key==='freight'))}</>}
    {!row&&!busy&&Object.hasOwn(exactPages,id)&&<p>未取得有效的最新页面。</p>}
    {sample[id]&&(id!=='jd'||now<1798732799000)&&(!row||id==='jd'&&!row.amount&&row.stock==='in')&&<p>历史记录 · 2026 年 {sample[id]}</p>}
    {id==='ali'&&<>
      <p>已读取 {cats.length} 个分类页。各页商品卡可能重复，只有货号与所选规格均吻合的单件才可比较。</p>
      {stockIds.map(v=><Ext key={v} href={'https://m.1688.com/offer/'+v+'.html'}>查看候选 {v}</Ext>)}
    </>}
    {underReview(id)}
    {external&&<p>{external.note}。{external.used?'不采用二手价。':''}</p>}
    {external&&channel&&channel.status!=='skipped'&&<p>
      {channel.status==='ok'?'选品接口有响应。':['missing','partner','blocked'].includes(channel.status)?'选品接口未授权或未启用。':'选品接口未返回可用数据。'}
      {links.length?'以下是候选链接，未取得订单金额。':live?.web.status==='ok'?'未核到新的同款链接。':'网页搜索未返回有效结果。'}
    </p>}
    {links.map((url,i)=><Ext key={url} href={url}>同型号候选 {i+1}</Ext>)}
    {external&&<button className="buy-link" type="button" disabled={!!lookup} onClick={()=>void search(id)}>
      {lookup===id?'搜索中…':'只搜'+external.name+'货号'}</button>}
  </div>;
}
export function SearchStatus({sources,now}:{sources:Sources;now:number}){
  const {search,busy,failed,batch,lookup,result}=sources;
  const confirmed=batch?.rows.filter(r=>freshPublic(r,now)).length||0;
  const expired=result&&(now-result.at>=300000||result.at>now+60000);
  const found=result&&!expired?result.platforms.filter(p=>exactLinks(result.items,p.id).length).map(p=>storeName(p.id)):[];
  return <div className="exact-coverage">
    <p className="buy-small" role="status">{busy?'正在读取公开商品页…':batch?
      '有效公开页 '+confirmed+' / '+(batch.rows.length+batch.missing.length)+' · '+(batch.elapsedMs/1000).toFixed(1)+' 秒 · 5 分钟有效':
      '公开页更新失败，仍可打开平台核对。'}</p>
    <Button icon={<SearchOutlined aria-hidden="true"/>} disabled={!!lookup} loading={lookup==='all'} onClick={()=>void search('all')}>按货号联网找店铺</Button>
    <p className="buy-small">只搜索货号和规格，不读取订单。</p>
    {lookup&&<p role="status">正在搜索{lookup==='all'?'八个平台':storeName(lookup as Store)}的商品链接…</p>}
    {failed&&<p role="alert">搜索暂不可用，可通过各平台入口核对。</p>}
    {expired&&<p role="status">上次搜索已超过有效时间，可重新找货。</p>}
    {result&&!expired&&<p role="status">{chinaTime(result.at)} · {result.cached?'缓存结果':(result.elapsedMs/1000).toFixed(1)+' 秒'} · {result.cost.join('，')}。
      {result.web.status==='limited'?'网页搜索额度受限。':result.web.status==='ok'?'已检索网页索引。':'未取得网页结果。'}
      {result.platforms.filter(p=>p.status==='ok').length} 个选品接口响应。{found.length?'在'+found.join('、')+'的「依据」中查看候选。':'未核到新的同款链接。'}</p>}
  </div>;
}
