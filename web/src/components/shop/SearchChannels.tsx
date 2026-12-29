import {useEffect,useRef,useState,type ReactNode} from 'react';
import {App,Button,Input,type GetRef} from 'antd';
import OnlineSearch from './OnlineSearch';
import {relevant} from './supply.ts';
import {CopyOutlined,ExportOutlined,ReloadOutlined} from '@ant-design/icons';
import {MarketMark} from './ShopArt';
import type {RequestSpec} from './demand.ts';
import {bySKU,type Item} from './catalog.ts';
import {yuan} from './compare.ts';
import {packages,jdUrl,type Listings,type Listing} from './listing-feed.mjs';
import {wantsDesktop} from './desktop.ts';
import {currentListing,historical,inspectShare,observedAt,routeUrl,routes,shopKey,shorterKeyword} from './marketplaces.ts';

const when=(ms:number)=>new Date(ms+8*3600000).toISOString().slice(0,16).replace('T',' ');
const blank:Listings={rows:[],missing:[]};
const stock={in:'有货',out:'缺货',preorder:'预订',unknown:'库存待核实'};
const chipNames:Record<string,string>={cm400:'绿联 CM400 · 热卖款',d601:'绿联 D601 · 自带线', 'cm400-dual-cable':'绿联 CM400 · 双线款',cm578:'绿联 CM578 · 双协议'};

function useListings(enabled:boolean){
  const [batch,update]=useState<Listings>(blank),[busy,load]=useState(enabled),[n,retry]=useState(0);
  useEffect(()=>{
    if(!enabled)return;
    const controller=new AbortController();
    const out=window.setTimeout(()=>controller.abort(),12500);
    let mounted=true;
    async function read(){
      try{
        const response=await fetch('/api/shop/listings',{cache:'no-store',headers:{'x-repo-board':'1'},signal:controller.signal});
        if(!response.ok)throw Error();
        const result:Listings=await response.json();
        const rows=result.rows.filter(v=>v&&packages[v.id]?.sku===v.sku&&currentListing(v)&&jdUrl(v.id)===v.url);
        if(mounted)update({rows,missing:result.missing});
      }catch{if(mounted)update(blank)}
      finally{window.clearTimeout(out);if(mounted)load(false)}
    }
    void read();
    return ()=>{mounted=false;controller.abort();window.clearTimeout(out)};
  },[enabled,n]);
  return {batch,busy,refresh:()=>{load(true);retry(v=>v+1)}};
}

function JDRow({id,row,add,budget}:{id:string;row?:Listing;add:(p:Item,jdId?:string)=>void;budget?:number}){
  const info=packages[id],p=bySKU.get(info.sku)!;
  const amount=row?.price;
  return <article className="buy-channel-item">
    <div className="buy-between"><h3>{chipNames[p.sku]}</h3>
      <strong className="buy-price">{amount?yuan(amount):'待核价'}</strong></div>
    <p>{info.option.replace(/【.*?】/,' · ')} · {row?.cable?'含 C 口线':p.sku==='cm578'?'需核对配线':p.detail}</p>
    {row?<p className="buy-small">{row.region} · {stock[row.stock]} · {when(row.observed)} 核对
      {row.limited?' · 限购 1 件价':''}{row.expires?' · 活动至 '+when(row.expires):''}
      {row.shippingThreshold?' · 20kg 内满 '+yuan(row.shippingThreshold)+' 免基础运费':' · 运费待核'}
      {amount&&budget!==undefined&&amount>budget?' · 高于预算':''}</p>:<p className="buy-small">本次未能核实价格和库存，保留商品直达。</p>}
    <div className="buy-actions">
      <a href={jdUrl(id)} target="_blank" rel="noreferrer">京东看套餐 <ExportOutlined aria-hidden="true"/></a>
      {p.sku==='d601'&&<a href={p.channels![0][1]} target="_blank" rel="noreferrer">天猫同款 <ExportOutlined aria-hidden="true"/></a>}
      <button className="buy-link" type="button" onClick={()=>add(p,id)}>记京东报价</button>
    </div>
  </article>;
}
function ShareCheck(){
  const [text,change]=useState('');
  const checked=text.split(/\n\s*\n/).filter(v=>v.trim()).map(inspectShare).slice(0,8);
  return <details className="buy-channel-section">
    <summary>核对平台分享文案</summary>
    <p className="buy-small">每条商品之间空一行，最多核对 8 条。只在本页解析，不访问链接，不保存文案。请勿粘贴订单号、地址或登录信息。</p>
    <textarea rows={3} maxLength={5000} value={text} placeholder="粘贴商品分享文案和链接" aria-label="商品分享文案" onChange={e=>change(e.target.value)}/>
    {checked.map((v,i)=><div key={i} className="buy-channel-item">
      <div className="buy-between"><b>{i+1} · {v.name||'来源待核实'}{v.used?' · 闲置':''}</b>
        <strong>{v.amount?'文案金额 '+yuan(v.amount):'金额待核对'}</strong></div>
      <p className="buy-small">{[...v.issues,'需确认套餐与实付'].join(' · ')}</p></div>)}
    {text&&<button type="button" className="buy-link" onClick={()=>change('')}>清除文案</button>}
  </details>;
}
export default function SearchChannels({r,skus,add,intro,children,viewDesktop}:{
  r:RequestSpec;skus:string[];add:(p:Item,jdId?:string)=>void;intro:ReactNode;children:ReactNode;viewDesktop:(q:string)=>void;
}){
  const {message}=App.useApp();
  const standard=shopKey(r);
  const [word,edit]=useState(standard);
  const [original,remember]=useState('');
  const input=useRef<GetRef<typeof Input.TextArea>>(null);
  const q=word.trim(),same=q===standard;
  const short=shorterKeyword(q);
  const shortcuts=[['同规格',standard],...(skus.includes('cm400')?[['CM400','绿联 CM400 10902 硬盘盒']]:[]),
    ...(skus.includes('d601')?[['D601','绿联 D601 95846 硬盘盒']]:[])];
  const selected=shortcuts.slice(1).find(([,value])=>value===q)?.[0].toLowerCase();
  const matches=Object.keys(packages).filter(id=>skus.includes(packages[id].sku));
  const ids=matches.filter(id=>same||selected===packages[id].sku);
  const {batch,busy,refresh}=useListings(!!ids.length);
  const [now,tick]=useState(()=>Date.now());
  useEffect(()=>{
    if(!batch.rows.length)return;
    const timer=setInterval(()=>tick(Date.now()),30000);
    return ()=>clearInterval(timer);
  },[batch]);
  const visible=batch.rows.filter(item=>ids.includes(item.id)&&currentListing(item,now));
  const prior=same?historical(r):[];
  const primary=ids.find(id=>visible.some(row=>row.id===id&&row.stock==='in'&&row.cable))||ids[0];
  const tmall=ids.some(id=>packages[id].sku==='d601');
  async function copy(){
    try{await navigator.clipboard.writeText(q);message.success('已复制搜索词')}
    catch{input.current?.focus({cursor:'all'});message.info('已选中搜索词，可长按复制')}
  }
  const keyword=<Input.TextArea ref={input} value={word} maxLength={72} aria-label="跨平台搜索词"
    variant="borderless" autoSize={{minRows:1,maxRows:5}} rows={1}
    onChange={e=>{edit(e.target.value.replace(/[\r\n]+/g,' '));remember('')}} placeholder="输入商品名或型号"/>;
  const tools=<div className="buy-keywords">
    {wantsDesktop(q)&&<button type="button" className="buy-link" onClick={()=>viewDesktop(q)}>看整机配置和总价 →</button>}
    {matches.length>1&&shortcuts.length>1&&
      shortcuts.map(([label,value])=>
          <button type="button" className="buy-link" key={label} aria-pressed={q===value} onClick={()=>{edit(value);remember('')}}>{label}</button>)}
    {short?<button className="buy-link" type="button" onClick={()=>{remember(word);edit(short)}}>只填「{short}」</button>:
      original?<button className="buy-link" type="button" onClick={()=>{edit(original);remember('')}}>恢复长句</button>:
      !same&&!r.category&&!selected&&shortcuts.length===1&&standard.length>=2&&<button className="buy-link" type="button" onClick={()=>edit(standard)}>恢复原搜索词</button>}
  </div>;
  return <section className="buy-channels" aria-label="跨平台找商品">
    <OnlineSearch query={q} showSupply={same&&relevant(r)} budget={r.price} single={r.single}
      intro={same?intro:null} keyword={keyword} tools={tools}>
    <nav className="kc-platforms" aria-label="平台直达">
    <div className="buy-between"><h2>去平台查价</h2>
      <button type="button" className="buy-link" onClick={()=>void copy()} disabled={!q}><CopyOutlined aria-hidden="true"/>复制搜索词</button></div>
    <div className="buy-channel-grid">
      {routes.map(route=>{
        const jd=route.name==='京东'&&ids.length>0,tb=route.name==='淘宝';
        const hint=jd?busy?'正在核对':visible.length?visible.length+' 款已查':'商品直达':
          tb&&prior.length?'导购记录':tb&&tmall?'搜同款':route.used?route.build?'二手':'二手 App':route.home?'用 App 查':route.name==='1688'?'查起订量':'';
        return <a key={route.name} href={q?routeUrl(route,q):undefined} target="_blank" rel="noreferrer"
          aria-disabled={!q} title={route.note} aria-label={route.name+(route.build?'搜索':'官网')+'，'+route.note}>
          <MarketMark name={route.name}/>
          <span>{route.name}{hint&&<small>{hint}</small>}</span></a>
      })}
    </div>
    </nav>
    {!same&&r.category&&<div className="buy-between kc-original"><h2>原需求 · {r.category}</h2>
      <button type="button" className="buy-link" onClick={()=>{edit(standard);remember('')}}>恢复原搜索词</button></div>}
    {children}
    </OnlineSearch>
    <ShareCheck/>
    <details className="buy-channel-coverage"><summary>各平台能查到什么？</summary>
      <p className="buy-small">转转、得物需复制搜索词到 App。{ids.length?'下方京东自营套餐由公开页单独核对。':'网页索引不能确认结算价。'}{prior.length?'淘宝导购为此前查询的记录。':''}未读到报价不代表缺货。</p>
      {routes.map(route=><p className="buy-small" key={route.name}><b>{route.name}</b>　{route.note}</p>)}
    </details>
    {ids.length>0&&<div className="buy-channel-section">
      <div className="buy-between"><h3>京东自营 · {busy?'正在核对':visible.length+' / '+ids.length+' 款已核对'}</h3>
        <Button type="text" disabled={busy} onClick={refresh} icon={<ReloadOutlined aria-hidden="true"/>}>重新核对</Button></div>
      {busy?<p role="status">正在核对商品编号与套餐…</p>:<>
        <p className="buy-small">{visible.length?'北京时区 · 公开页最多缓存 10 分钟。收货地、优惠和运费以结算为准。':'公开页暂不可用，未获得最新库存或单价。'}</p>
        <JDRow id={primary} row={visible.find(v=>v.id===primary)} add={add} budget={r.price}/>
        {ids.length>1&&<details><summary>查看其他套餐 · {ids.length-1} 款</summary>
          {ids.filter(id=>id!==primary).map(id=><JDRow key={id} id={id} row={visible.find(v=>v.id===id)} add={add} budget={r.price}/>)}</details>}
      </>}
    </div>}
    {!!prior.length&&<details className="buy-channel-section">
      <summary>淘宝导购记录 · {prior.length} 条待核价</summary>
      <p className="buy-small">淘粉吧 · 北京时间 {when(Date.parse(observedAt))} 查询。仅为当时的列表价，可能含券或返利。未确认对应套餐、运费和库存，不计入到手价。</p>
      {prior.map(lead=><div className="buy-channel-item" key={lead.seller}>
        <div className="buy-between"><h3>{lead.title}</h3><b>{yuan(lead.price)}</b></div>
        <p className="buy-small">{lead.seller} · {lead.note}</p>
        <div className="buy-actions">
          <a href={lead.source} target="_blank" rel="noreferrer">查导购页 ↗</a>
          {lead.image&&<a href={lead.image} target="_blank" rel="noreferrer">查看主图 ↗</a>}
          {lead.target&&<a href={lead.target} target="_blank" rel="noreferrer">淘宝核价 ↗</a>}
        </div></div>)}
    </details>}
  </section>
}
