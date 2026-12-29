import {useEffect,useState} from 'react';
import {App,Button,Checkbox,Input,Modal} from 'antd';
import {ArrowLeftOutlined,CopyOutlined,ReloadOutlined} from '@ant-design/icons';
import {areaLabel,checkPay,comparePay,currency,freshPublic,itemWords,storeName,stores,ttl,
  type PayRow,type Store} from './exact-checkout.ts';
import {Ext,Facts,SearchStatus} from './ExactSources.tsx';
import {MarketMark,Scene} from './ShopArt';
import {chinaTime,pageLink,summarizeSource,useSources} from './exact-data.ts';
import './exact.css';

function PayForm({store,area,save,close}:{store:Store;area:string;save:(row:Omit<PayRow,'observed'>)=>void;close:()=>void}){
  const [district,edit]=useState(area),[raw,setText]=useState(''),[checked,confirm]=useState(false);
  const dest=areaLabel(district),parsed=checkPay(raw,store);
  const canSave=!!dest&&!!parsed.total&&!parsed.issue&&checked;
  function handleSubmit(){
    if(canSave&&parsed.total&&parsed.shipping!==undefined)
      save({store,area:dest,total:parsed.total,shipping:parsed.shipping});
  }
  return <Modal title={storeName(store)+' · 核对订单应付'} open footer={null} onCancel={close} width={480} className="buy-modal">
    <div className="buy exact-form">
      <p>选好 <b>绿联 10902 单线版</b> 后，在确认订单页复制应付金额和运费。无需付款。</p>
      <label htmlFor="exact-district">收货城市和区县</label>
      <Input id="exact-district" value={district} readOnly={!!area} maxLength={18} placeholder="例如 北京市海淀区" autoComplete="off"
        onChange={e=>{edit(e.target.value);confirm(false)}}/>
      {!area&&district&&!dest&&<small>请填到区或县，不含街道、姓名和门牌号。</small>}
      {area&&<small>这一组使用同一地址。换地区请先清空本组。</small>}
      <label htmlFor="exact-paste">订单结算文字</label>
      <Input.TextArea id="exact-paste" rows={3} value={raw} maxLength={1600} autoComplete="off" spellCheck={false}
        onChange={e=>{setText(e.target.value);confirm(false)}}
        placeholder={'应付金额 ¥…\n运费 ¥… 或 包邮'}/>
      <small>可用手机的图片文字识别复制这两行。不要粘贴个人资料。文字只在本机解析，关闭后清除。</small>
      {raw&&<div role="status">{parsed.issue?<p className="buy-caution">{parsed.issue}</p>:
        <p className="exact-preview">应付 <strong>{currency(parsed.total!)}</strong> · 已含运费 {currency(parsed.shipping!)}</p>}</div>}
      <Checkbox checked={checked} disabled={!dest||!parsed.total} onChange={e=>confirm(e.target.checked)}>
        已核对货号 10902，原装一根 0.25 米 USB-C 线，空盒全新未拆，只买一只。同一地址有货可配送，优惠已生效，应付含全部费用。
      </Checkbox>
      <Button type="primary" block disabled={!canSave} onClick={handleSubmit}>加入本次比较</Button>
    </div>
  </Modal>;
}

export default function ExactCompare({back,browse,budget}:{back:()=>void;browse:()=>void;budget?:number}){
  const {message}=App.useApp();
  const [now,tick]=useState(Date.now),[group,save]=useState<PayRow[]>([]),[edit,open]=useState<Store>();
  const [showWords,show]=useState(false);
  const sources=useSources();
  useEffect(()=>{
    const check=()=>{const t=Date.now();tick(t);save(prior=>prior.some(v=>t-v.observed>=ttl)?prior.filter(v=>t-v.observed<ttl):prior)};
    const timer=window.setInterval(check,10000);
    window.addEventListener('focus',check);
    document.addEventListener('visibilitychange',check);
    return ()=>{window.clearInterval(timer);window.removeEventListener('focus',check);document.removeEventListener('visibilitychange',check)};
  },[]);
  const area=group[0]?.area||'';
  const {active,lowest}=comparePay(group,area,now);
  const rows=sources.batch?.rows.filter(x=>freshPublic(x,now))||[];
  const order=[...active.map(row=>row.store),...stores.filter(id=>!active.some(row=>row.store===id))];
  const jd=rows.find(x=>x.key==='jd');
  async function copy(){
    try{await navigator.clipboard.writeText(itemWords);message.success('已复制货号与规格')}
    catch{show(true)}
  }
  function record(candidate:Omit<PayRow,'observed'>){
    const row={...candidate,observed:Date.now()};
    tick(row.observed);save(g=>[row,...g.filter(r=>r.store!==row.store&&r.area===row.area)]);open(undefined);
  }
  return <div className="buy buy-main exact-view">
    <div className="buy-between exact-nav">
      <button className="buy-link" type="button" onClick={back}><ArrowLeftOutlined aria-hidden="true"/> 换个商品</button>
      <button className="buy-link" type="button" onClick={copy}><CopyOutlined aria-hidden="true"/> 复制型号</button>
    </div>
    {showWords&&<Input aria-label="长按复制型号" readOnly value={itemWords} onFocus={e=>e.target.select()}/>}
    <section aria-label="同款到手价">
      <Scene art="prices" actions={
      <div className="exact-summary" aria-live="polite">
        <div>{area||'待核对收货地区'}{budget!==undefined?' · 预算 '+currency(budget):''}</div>
        {lowest.length?<><b>{currency(lowest[0].total)}</b>
          <p>{lowest.map(v=>storeName(v.store)).join('、')} · 本次{lowest.length>1?'并列':''}最低</p></>:
          active.length?<><b>{currency(active[0].total)}</b><p>{storeName(active[0].store)} · 只有一笔，暂不排名</p></>:
          <><strong>还没有核实的到手价</strong><p>平台未返回你的结算金额。点开商品后，可粘贴应付和运费核对。</p></>}
      </div>
      }>
        <div className="buy-eyebrow">同款到手价 · 货号 10902</div>
        <h1>绿联 CM400 单线版</h1>
        <p>M.2 NVMe 单协议 · 10Gbps<br/>灰色空盒，全新一只<br/>原装 USB-C 线 0.25 米</p>
      </Scene>
    </section>
    <section className="buy-card exact-table" aria-label="各平台实际应付">
      <div className="buy-between">
        <h2>已核实 {active.length} / {stores.length} 家</h2>
        <Button type="text" icon={<ReloadOutlined aria-hidden="true"/>} loading={sources.busy} onClick={sources.refresh}>刷新商品页</Button>
      </div>
      {active.length>0?<div className="buy-between exact-clear">
        <small>本人核对 · 保留 20 分钟，离开页面清除</small>
        <button type="button" className="buy-link" onClick={()=>save([])}>清空或换地区</button>
      </div>:<p className="buy-small">只比同一地址含运费和服务费的一件应付。</p>}
      {jd?.stock==='in'&&jd.amount&&!active.some(x=>x.store==='jd')&&
        <aside className="exact-reference">京东{jd.promotion||jd.limit?'单件活动价':'单件标价'} <b>{currency(jd.amount)}</b>，{jd.region}{jd.baseShipping===0?'达到免基础运费门槛':'运费待核'}。账号最终应付待核。</aside>}
      <SearchStatus sources={sources} now={now}/>
      <div className="exact-key"><span>平台 · 核价进度</span><span>实际应付</span></div>
      {order.map(id=>{
        const pay=active.find(v=>v.store===id),best=lowest.some(v=>v.store===id);
        const link=pageLink(id),name=storeName(id);
        return <article className="exact-entry" key={id} aria-label={name+'核价'}>
          <div className="buy-between">
            <h3><MarketMark name={name}/>{name}{best&&<span>{lowest.length>1?'并列最低':'本次最低'}</span>}</h3>
            {pay?<strong className="buy-price">{currency(pay.total)}</strong>:<span className="exact-pending">待核实</span>}
          </div>
          <div className="buy-small">{pay?'本人核对 · 已含运费 '+currency(pay.shipping!)+' · '+chinaTime(pay.observed):
            summarizeSource(id,rows)}</div>
          {pay&&active[0].total<pay.total&&<small>比本次最低多 {currency(pay.total-active[0].total)}</small>}
          <div className="exact-actions">
            <Ext href={link.href}>{link.label}</Ext>
            <button className="buy-link" type="button" aria-label={name+(pay?'更新应付':'粘贴结算')} onClick={()=>open(id)}>{pay?'更新应付':'粘贴结算'}</button>
            <details><summary aria-label={name+'核价依据'}>依据</summary>
              <Facts id={id} now={now} sources={sources}/>
              {pay&&<button type="button" className="buy-link" onClick={()=>save(g=>g.filter(v=>v.store!==id))}>移除这笔金额</button>}
            </details>
          </div>
        </article>;
      })}
    </section>
    <div className="buy-between exact-links">
      <Ext href="https://www.lulian.cn/product/999.html">绿联官方配置</Ext>
      <Ext href="https://www.lulian.cn/news/1390.html">核对 10902 货号</Ext>
      <button className="buy-link" type="button" onClick={browse}>看其他型号</button>
    </div>
    {edit&&<PayForm store={edit} area={area} save={record} close={()=>open(undefined)}/>}
  </div>;
}
