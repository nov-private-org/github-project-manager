import Tool from '../../fieldkit/Tool';
import {useEffect,useRef,useState} from 'react';
import {App,Button} from 'antd';
import {ArrowLeftOutlined,ArrowRightOutlined,EditOutlined,ShopOutlined} from '@ant-design/icons';
import {Photo,type Art} from './ShopArt';
import {parseDemand,type Choice} from './demand.ts';
import {bySKU,type Item} from './catalog.ts';
import {today} from './compare.ts';
import {isPC} from './timing.ts';
import {wantsDesktop} from './desktop.ts';
import DesktopQuote from './DesktopQuote';
import {ledgerApi} from './offerIO.ts';
import type {Change,Ledger,Offer} from './ledger.mjs';
import Results from './Results.tsx';
import ExactCompare from './ExactCompare.tsx';
import {exactRequest,exampleWords,exactWords} from './exact-checkout.ts';
import Timing from './Timing.tsx';
import Voice from './Voice.tsx';
import Quotes from './Quotes.tsx';
import './shop.css';
import './wire.css';
import phone from './hello-1250.webp';
import smallPhone from './hello-620.webp';

const prompts:{art:Art;name:string;detail:string;text:string}[]=[
  {art:'desktop',name:'装一台台式机',detail:'看整机价格走势',text:'我想装一台台式机，整套要多少钱？'},
  {art:'storage',name:'给固态配个盒子',detail:'选单协议或双协议',text:'我想买一个硬盘盒，用来做日常备份，怎么选？'},
  {art:'graphics',name:'看五年价格走势',detail:'RTX 3060 显卡',text:'想知道 RTX 3060 显卡近五年的价格走势，多少入手合适？'},
  {art:'charger',name:'挑一个充电器',detail:'65W，150 元内',text:'预算150元，想买个至少65W的Type-C充电器'},
  {art:'prices',name:'同款到手价',detail:'绿联 10902 单线版',text:exactWords},
  {art:'parcel',name:'跨平台找硬盘盒',detail:'比标价，核对配线',text:exampleWords},
];
function demonstration():Offer[]{
  const row=(id:string,sku:string,seller:string,price:number,shipping:number,discount=0):Offer=>({
    id,sku,seller,name:bySKU.get(sku)!.name,category:'硬盘盒',price,shipping,discount,stock:'in',
    observed:today(),until:today(),condition:'',url:'',
  });
  return [row('a','d601','示例直播间',4390,0),row('b','d601','示例店乙',3990,600),row('c','ddm2-c3-g2','示例店丙',5200,0,400),row('d','cm578','示例店丁',6990,0)];
}
function Cover({desktop}:{desktop:boolean}){
  // Vincent T321 · Andrey Matveev / Pexels 14434413
  return <figure className={desktop?'kc-poster':'kc-mini'}>
    <img src={desktop?phone:smallPhone} alt="黄色背景上手持一部显示 Hello 的手机" fetchPriority="high"/>
  </figure>;
}
export default function Shop({desktop}:{desktop:boolean}){
  const {message}=App.useApp();
  useEffect(()=>{
    const previous=document.title;
    document.title='万能购 · GPM';
    return ()=>{document.title=previous;};
  },[]);
  const preset=new URLSearchParams(location.search).get('example');
  const initial=preset==='nvme'?exampleWords:preset==='cm400'?exactWords:preset==='history'?prompts[2].text:
    preset==='pc'?prompts[0].text:preset==='studio'?'想配一台能本地生图、生成 3D 资产的台式机':'';
  const [question,setQuestion]=useState(initial),[sent,setSent]=useState(initial);
  const [mode,setMode]=useState<'shop'|'pc'|'build'>(()=>wantsDesktop(initial)?'build':isPC(initial)?'pc':'shop');
  const [choice,pick]=useState<Choice>(),[ask,again]=useState(false),[demo,sample]=useState(false);
  const [editing,edit]=useState(false);
  const [browse,broaden]=useState(false);
  const [library,open]=useState<Item|'new'|'list'>();
  const [shopListing,listing]=useState<string>();
  const [ledger,setLedger]=useState<Ledger>(),[issue,warn]=useState('');
  const area=useRef<HTMLTextAreaElement>(null),pending=useRef<AbortController|null>(null);
  async function reload(){
    pending.current?.abort();const ctl=new AbortController();pending.current=ctl;
    try{const data=await ledgerApi(undefined,ctl.signal);if(!ctl.signal.aborted){setLedger(data);warn('');}}
    catch(e){if(!ctl.signal.aborted)warn((e as Error).message);}
  }
  useEffect(()=>{
    const initial=window.setTimeout(()=>void reload(),0);
    const focus=()=>{if(!document.hidden&&!library)void reload()};
    window.addEventListener('focus',focus);
    return ()=>{window.clearTimeout(initial);pending.current?.abort();window.removeEventListener('focus',focus);};
  },[library]);
  async function save(change:Change){
    if(!ledger)throw Error('需要先刷新报价库。');
    pending.current?.abort();
    const result=await ledgerApi({...change,version:ledger.version});
    setLedger(result);warn('');if(change.action==='save')message.success('报价已保存');
  }
  function submit(raw:string,example=false){
    const text=raw.trim();if(!text){area.current?.focus();return;}
    edit(false);broaden(false);sample(example);setQuestion(text);setSent(text);
    setMode(example?'shop':wantsDesktop(text)?'build':isPC(text)?'pc':'shop');
    pick(undefined);again(false);area.current?.blur();window.scrollTo(0,0);
  }
  function clear(){
    edit(false);broaden(false);setQuestion('');setSent('');sample(false);again(false);pick(undefined);
    window.scrollTo(0,0);
  }
  function cancelEdit(){
    setQuestion(sent);edit(false);
    requestAnimationFrame(()=>document.getElementById('buy-edit')?.focus());
  }
  const offers=demo?demonstration():(issue?[]:ledger?.offers||[]);
  const request=parseDemand(sent,choice,offers);
  if(ask)request.uncertain='drive';
  if(!demo&&!browse&&mode==='shop'&&!library&&exactRequest(request))
    return <ExactCompare budget={request.price} back={clear} browse={()=>{broaden(true);setQuestion(exampleWords);setSent(exampleWords);window.scrollTo(0,0)}}/>;
  const personalMatch=!!sent&&!!request.category&&offers.some(o=>!o.sku&&request.category===o.category);
  return <div className={'buy buy-main '+(sent?'kc-answer':'kc-home')}>
    {sent&&!editing?<div className="kc-query">
      <button type="button" className="buy-link" onClick={clear}><ArrowLeftOutlined aria-hidden="true"/>重新选购</button>
      <button type="button" className="buy-link" id="buy-edit" onClick={()=>{edit(true);requestAnimationFrame(()=>area.current?.focus())}}>
        <span title={sent}>{sent.replace(/[\p{P}\s]/gu,'').length>1?sent:''}</span><EditOutlined aria-hidden="true"/>修改需求
      </button>
    </div>:<div className="kc-cover">
    {!sent&&<Cover desktop={desktop}/>}
    <div className="kc-search">
    {!sent&&<div className="kc-title"><small>万能购</small><h1>现在买，<br/>划算吗？</h1></div>}
    <section className={sent?"buy-card buy-intro has-answer":"buy-card buy-intro"} aria-label="描述购买需求">
      <div className="buy-between kc-tools">
        <Button type="text" icon={<ShopOutlined aria-hidden="true"/>} onClick={()=>open('list')}>报价库{ledger?.offers.length?' · '+ledger.offers.length:''}</Button>
        <Tool name="safety">交易自查</Tool>
      </div>
      <textarea ref={area} id="buy-question" aria-label="想买什么？" maxLength={600} rows={2} value={question}
        onChange={e=>setQuestion(e.target.value)}
        onKeyDown={e=>{
          if(e.nativeEvent.isComposing)return;
          if((e.ctrlKey||e.metaKey)&&e.key==='Enter')submit(question);
          if(editing&&e.key==='Escape')cancelEdit();
        }}
        placeholder="比如，预算 50 元，给 NVMe 固态配个硬盘盒"/>
      <div className="buy-submit">
        <Voice partial={setQuestion} submit={submit} focus={()=>area.current?.focus()}/>
        <Button type="primary" icon={<ArrowRightOutlined aria-hidden="true"/>} iconPlacement="end" onClick={()=>submit(question)} disabled={!question.trim()}>帮我选</Button>
      </div>
      <div className="buy-between buy-small"><span>听写可能使用云服务，GPM 不留录音。</span>
        {editing?<button className="buy-link" type="button" onClick={cancelEdit}>取消修改</button>:
          question&&<button className="buy-link" type="button" onClick={()=>{clear();area.current?.focus()}}>重写</button>}</div>
      {issue&&<p className="buy-caution" role="alert">私人报价暂不可用，仅显示公开资料。<Button type="link" onClick={reload}>刷新报价</Button></p>}
    </section>
    </div></div>}
    {sent?<div className="buy-result" hidden={editing}>
      {!demo&&issue&&<p className="buy-caution" role="alert">报价库暂时无法读取，已保留公开资料。<Button type="link" onClick={reload}>刷新报价</Button></p>}
      {isPC(sent)&&<div className="buy-actions buy-modes">
        <Button aria-pressed={mode==='build'} onClick={()=>setMode('build')}>整机方案</Button>
        <Button aria-pressed={mode==='pc'} onClick={()=>setMode('pc')}>单品行情</Button>
        <Button aria-pressed={mode==='shop'} onClick={()=>setMode('shop')}>{personalMatch?'商家报价':'添加或查报价'}</Button>
      </div>}
      {mode==='build'?<DesktopQuote key={sent} raw={sent} budget={request.price}/>:
        mode==='pc'?<Timing key={sent} raw={sent} budget={request.price}/>:<Results request={request} viewDesktop={submit} demo={demo} offers={offers}
        choose={v=>{pick(v);again(false);}} add={(p,jdId)=>{listing(jdId);open(p)}} change={()=>again(true)}/>}
    </div>:<section className="buy-card buy-samples">
      <div className="buy-between buy-demo"><h2>快速查询</h2>
        <button type="button" className="buy-link" onClick={()=>submit('预算 80 元，只用 NVMe 固态，想买个 10Gbps 硬盘盒',true)}>演示比价 <ArrowRightOutlined aria-hidden="true"/></button></div>
      {prompts.map(p=><button type="button" key={p.name} onClick={()=>{submit(p.text);broaden(p.text===exampleWords)}}>
        <Photo art={p.art}/><b>{p.name}</b><small>{p.detail}</small></button>)}
    </section>}
    {!editing&&mode==='shop'&&<p className="buy-foot">只比较已核实的到手价，不会代你下单。</p>}
    {library&&<Quotes all={ledger?.offers||[]} start={library==='list'?undefined:library} jdId={shopListing} save={save} close={()=>{open(undefined);listing(undefined)}}
      reload={reload} search={submit}/>}
  </div>;
}
