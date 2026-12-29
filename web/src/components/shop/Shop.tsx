import Tool from '../../fieldkit/Tool';
import {useEffect,useRef,useState} from 'react';
import {App,Button} from 'antd';
import {LineChartOutlined,ArrowRightOutlined,ShopOutlined,RightOutlined,HddOutlined,DesktopOutlined,ThunderboltOutlined} from '@ant-design/icons';
import {parseDemand,type Choice} from './demand.ts';
import {bySKU,type Item} from './catalog.ts';
import {today} from './compare.ts';
import {isPC} from './timing.ts';
import {ledgerApi} from './offerIO.ts';
import type {Change,Ledger,Offer} from './ledger.mjs';
import Results from './Results.tsx';
import ExactCompare from './ExactCompare.tsx';
import {exactRequest,exampleWords,exactWords} from './exact-checkout.ts';
import Timing from './Timing.tsx';
import Voice from './Voice.tsx';
import Quotes from './Quotes.tsx';
import './shop.css';
import './keycase.css';
import desk from './desk.webp';
import smallDesk from './desk-s.webp';

const prompts=[
  {icon:<DesktopOutlined aria-hidden="true"/>,name:'装一台台式机',detail:'哪些配件现在买贵了？',text:'我想装一台台式机，哪些配件现在买不划算？'},
  {icon:<HddOutlined aria-hidden="true"/>,name:'给固态配个盒子',detail:'单协议还是双协议？',text:'我想买一个硬盘盒，用来做日常备份，怎么选？'},
  {icon:<LineChartOutlined aria-hidden="true"/>,name:'看五年价格走势',detail:'RTX 3060 在什么价位值得买？',text:'想知道 RTX 3060 显卡近五年的价格走势，多少入手合适？'},
  {icon:<ThunderboltOutlined aria-hidden="true"/>,name:'挑一个充电器',detail:'预算 150 元，至少 65W',text:'预算150元，想买个至少65W的Type-C充电器'},
];
function demonstration():Offer[]{
  const row=(id:string,sku:string,seller:string,price:number,shipping:number,discount=0):Offer=>({
    id,sku,seller,name:bySKU.get(sku)!.name,category:'硬盘盒',price,shipping,discount,stock:'in',
    observed:today(),until:today(),condition:'',url:'',
  });
  return [row('a','d601','示例直播间',4390,0),row('b','d601','示例店乙',3990,600),row('c','ddm2-c3-g2','示例店丙',5200,0,400),row('d','cm578','示例店丁',6990,0)];
}
function Cover({desktop}:{desktop:boolean}){
  const photo=<figure><img src={desktop?desk:smallDesk} alt="木桌上的机械键盘" fetchPriority="high"/>
    <figcaption>Alexey Demidov 摄</figcaption></figure>;
  const title=<div className="kc-title"><small>万能购　/　数码选购</small>
    <h1>现在买，<br/><em>划算吗？</em></h1></div>;
  return desktop?<div className="kc-poster">{photo}<div aria-hidden="true"><i>⇧</i><i>↵</i><i>Space</i></div></div>
    :<div className="kc-mini">{title}{photo}</div>;
}
export default function Shop({desktop}:{desktop:boolean}){
  const {message}=App.useApp();
  useEffect(()=>{
    const previous=document.title;
    document.title='万能购 · GPM';
    return ()=>{document.title=previous;};
  },[]);
  const preset=new URLSearchParams(location.search).get('example');
  const initial=preset==='nvme'?exampleWords:preset==='cm400'?exactWords:preset==='history'?prompts[2].text:preset==='pc'?prompts[0].text:'';
  const [question,setQuestion]=useState(initial),[sent,setSent]=useState(initial),[mode,setMode]=useState<'shop'|'pc'>(isPC(initial)?'pc':'shop');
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
    edit(false);broaden(false);sample(example);setQuestion(text);setSent(text);setMode(!example&&isPC(text)?'pc':'shop');
    pick(undefined);again(false);area.current?.blur();window.scrollTo(0,0);
  }
  function clear(){
    broaden(false);setQuestion('');setSent('');sample(false);again(false);pick(undefined);area.current?.focus();
  }
  const offers=demo?demonstration():(issue?[]:ledger?.offers||[]);
  const request=parseDemand(sent,choice,offers);
  if(ask)request.uncertain='drive';
  if(!demo&&!browse&&mode==='shop'&&!library&&exactRequest(request))
    return <ExactCompare budget={request.price} back={clear} browse={()=>{broaden(true);setQuestion(exampleWords);setSent(exampleWords);window.scrollTo(0,0)}}/>;
  const personalMatch=!!sent&&!!request.category&&offers.some(o=>!o.sku&&request.category===o.category);
  return <div className={'buy buy-main '+(sent?'kc-answer':'kc-home')}>
    {sent&&!editing?<div className="kc-query">
      <button type="button" onClick={()=>{edit(true);requestAnimationFrame(()=>area.current?.focus())}}><b>修改需求</b><span>{sent}</span></button>
      <Button onClick={clear}>重新选购</Button>
    </div>:<div className="kc-cover">
    {!sent&&<Cover desktop={desktop}/>}
    <div className="kc-search">
    {!sent&&desktop&&<div className="kc-title"><small>万能购　/　数码选购</small><h1>现在买，<em>划算吗？</em></h1></div>}
    <section className={sent?"buy-card buy-intro has-answer":"buy-card buy-intro"} aria-label="描述购买需求">
      <div className="buy-between">
        <label htmlFor="buy-question">想买什么？</label>
        <Button type="text" icon={<ShopOutlined aria-hidden="true"/>} onClick={()=>open('list')}>报价库{ledger?.offers.length?' · '+ledger.offers.length:''}</Button>
        <Tool name="safety">交易自查</Tool>
      </div>
      <textarea ref={area} id="buy-question" maxLength={600} rows={sent?2:3} value={question}
        onChange={e=>{setQuestion(e.target.value);if(e.target.value!==sent)setSent('');}}
        onKeyDown={e=>{if((e.ctrlKey||e.metaKey)&&e.key==='Enter')submit(question);}}
        placeholder="比如，预算五十元，给 NVMe 固态配个硬盘盒。平时只用来备份。"/>
      <div className="buy-submit">
        <Voice partial={s=>{setQuestion(s);setSent('');}} submit={submit} focus={()=>area.current?.focus()}/>
        <Button type="primary" icon={<ArrowRightOutlined aria-hidden="true"/>} iconPlacement="end" onClick={()=>submit(question)} disabled={!question.trim()}>帮我选</Button>
      </div>
      <div className="buy-between buy-small"><span>浏览器听写可能使用云服务。GPM 不留录音。</span>
        {question&&<button className="buy-link" type="button" onClick={clear}>重写</button>}</div>
      {issue&&<p className="buy-caution" role="alert">私人报价暂不可用，仅显示公开资料。<Button type="link" onClick={reload}>刷新报价</Button></p>}
    </section>
    </div></div>}
    {sent?<div className="buy-result" aria-live="polite">
      {isPC(sent)&&<div className="buy-actions buy-modes">
        <Button aria-pressed={mode==='pc'} onClick={()=>setMode('pc')}>购买时机</Button>
        <Button aria-pressed={mode==='shop'} onClick={()=>setMode('shop')}>{personalMatch?'商家报价':'添加或查报价'}</Button>
      </div>}
      {mode==='pc'?<Timing key={sent} raw={sent} budget={request.price}/>:<Results request={request} demo={demo} offers={offers}
        choose={v=>{pick(v);again(false);}} add={(p,jdId)=>{listing(jdId);open(p)}} change={()=>again(true)}/>}
    </div>:<section className="buy-card buy-samples">
      <h2>快速查询</h2>
      {prompts.map(p=><button type="button" key={p.name} onClick={()=>submit(p.text)}>
        {p.icon}<span><b>{p.name}</b><small>{p.detail}</small></span><RightOutlined aria-hidden="true"/></button>)}
      <button type="button" onClick={()=>submit(exactWords)}>
        <ShopOutlined aria-hidden="true"/><span><b>同款到手价</b><small>绿联 10902 单线版，跨平台核对一件应付</small></span><RightOutlined aria-hidden="true"/></button>
      <button type="button" onClick={()=>{submit(exampleWords);broaden(true)}}>
        <ShopOutlined aria-hidden="true"/><span><b>跨平台找硬盘盒</b><small>联网找货，核对公开价格与配线</small></span><RightOutlined aria-hidden="true"/></button>
      <div className="buy-between buy-demo"><span>看多家商户如何算到手价</span>
        <button type="button" className="buy-link" onClick={()=>submit('预算 80 元，只用 NVMe 固态，想买个 10Gbps 硬盘盒',true)}>演示比价</button></div>
    </section>}
    <p className="buy-foot">可联网搜索商品。网页标价供核对，只有符合条件的完整报价参与到手价比较。不会代你下单。</p>
    {library&&<Quotes all={ledger?.offers||[]} start={library==='list'?undefined:library} jdId={shopListing} save={save} close={()=>{open(undefined);listing(undefined)}}
      reload={reload} search={submit}/>}
  </div>;
}
