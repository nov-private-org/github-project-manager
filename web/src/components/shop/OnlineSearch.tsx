import {useEffect,useRef,useState} from 'react';
import {Button} from 'antd';
import {ExportOutlined,SearchOutlined} from '@ant-design/icons';
import {markets,productLink,type Candidate,type Market} from './search-results.mjs';
import {yuan} from './compare.ts';
import SupplyPanel from './SupplyPanel';

type Source={id:string;name:string;status:string;anonymous?:boolean;called?:boolean;terms?:string[];received?:number};
type Channel=Source&{id:Market;kind:'direct'|'partner';label:string;count?:number;webCount?:number};
type Config={web:Source;model:Source;platforms:Channel[]};
type ListingSet=Config&{at:number;elapsedMs:number;cost:string[];cached:boolean;keywords:string;query:string;platform:string;items:Candidate[]};
const label:Record<string,string>={
  ready:'已配置，待实测',ok:'已响应',off:'未开启',limited:'额度受限',blocked:'未启用',missing:'待授权',
  invalid:'配置有误',partner:'需合作方接口',skipped:'本次未查',rejected:'服务拒绝',article:'需要商品货号',
  timeout:'响应超时',unavailable:'暂时不可用',format:'数据未能核实'
};
const status=(s:string)=>label[s]||'状态待核';
const api='/api/shop/search';
const headers={'x-repo-board':'1'};
const date=(at:number)=>new Date(at+8*3600000).toISOString().slice(0,16).replace('T',' ');
function Card({row}:{row:Candidate}){
  const link=productLink(row.url,row.id);
  const type=row.source==='api'?'接口':'网页';
  return <article className="buy-find">
    <div className="buy-between">
      <b>{markets[row.id].name} · {row.used?'二手':row.id==='ali'?'批发':type}</b>
      <span>{row.price===null?'价格待核':<>{type}标价 <strong>{yuan(row.price)}</strong></>}</span>
    </div>
    <h3>{row.title}</h3>
    {row.option&&<p>所列选项 · {row.option}</p>}
    {!!row.checks.length&&<p className="buy-small">{row.checks.join(' · ')}</p>}
    {link&&<a href={link.url} target="_blank" rel="noreferrer">去{markets[row.id].name}核对套餐 <ExportOutlined aria-hidden="true"/></a>}
  </article>;
}
function Feedback({data}:{data:ListingSet}){
  const {web,items,cost,at,elapsedMs,cached,model,platforms}=data;
  const matched=platforms.filter(p=>items.some(item=>item.id===p.id)).map(p=>p.name);
  return <div className="buy-find-feedback">
    <div role="status">
      <p><b>{items.length?items.length+' 条候选 · '+matched.join('、'):'本次联网搜索没有新候选'}</b></p>
      <p className="buy-small">{cached?'缓存 · ':''}{date(at)} 北京时间 · 本次 {(elapsedMs/1000).toFixed(2)} 秒</p>
      <p className="buy-small">{cost.join(' · ')}</p>
      {web.status!=='ok'&&<p className="buy-caution">{web.name}{status(web.status)}。{web.status==='limited'?'请稍后再试，不自动切换到收费搜索。':'可以用下方入口直接查。'}</p>}
      {model.called&&model.status!=='ok'&&<p className="buy-small">扩词{status(model.status)}，已保留原规格。</p>}
      {model.terms?.length?<p className="buy-small">检索词 · {data.keywords}</p>:null}
      <p className="buy-small">{items.length?'优先展示写明规格的选项。标价可能属于其他套餐，未核库存、运费和实付，不计入最低价。':'无结果不代表无货。'}</p>
    </div>
    {items.slice(0,2).map((row,i)=><Card row={row} key={row.url||i}/>)}
    {items.length>2&&<details><summary>其余 {items.length-2} 条候选</summary>
      {items.slice(2).map((row,i)=><Card row={row} key={row.url||i}/>)}</details>}
  </div>;
}
function CostPreview(){
  const [times,setTimes]=useState('100');
  const n=Number(times)*30;
  const money=(v:number)=>v.toFixed(2);
  return <details className="buy-estimate">
    <summary>估算每月搜索费</summary>
    <label>每天查几次<input type="number" inputMode="numeric" min={0} max={10000} step={1} value={times}
      onChange={e=>{const t=e.target.value.replace(/\D/g,'');setTimes(+t>10000?'10000':t)}}/></label>
    <p className="buy-small">按 30 天、每次合搜 1 次，约 {n.toLocaleString('zh-CN')} 次。分 8 个平台各查一次，按 8 次计。</p>
    <div className="buy-find-source"><span>Exa 免密额度内</span><b>¥0，限流暂停</b></div>
    <div className="buy-find-source"><span>DeepSeek 搜索</span><b>¥{money(n*.005)}</b></div>
    <div className="buy-find-source"><span>另加 DeepSeek Flash 扩词</span><b>¥{money(n*.0009)}～{money(n*.0018)}</b></div>
    <div className="buy-find-source"><span>博查网页搜索</span><b>¥{money(n*.036)}</b></div>
    <div className="buy-find-source"><span>Tavily Basic</span><b>US${money(Math.max(0,n-1000)*.008)}</b></div>
    <p className="buy-small">仅作比较，不会更改服务。按 2026-12-29 公开单价估算。每次成功返回非空，未命中缓存。DeepSeek Flash 按输入 500、输出 100 tokens，区分闲时和高峰。Tavily 按每月前 1,000 积分免费、超出按量付费。</p>
  </details>;
}
function Coverage({cfg,result}:{cfg:Config;result?:ListingSet}){
  const ready=cfg.platforms.filter(x=>x.status==='ready').length;
  const answered=result?.platforms.filter(x=>x.status==='ok').length;
  return <details className="buy-find-coverage">
    <summary>查了哪些来源？ · 商品接口{result?'响应 '+answered:'配置 '+ready}/8</summary>
    <p className="buy-small">联网检索用 {cfg.web.name}，{cfg.model.status==='ready'?'扩词用 '+cfg.model.name:'关键词由本地提取'}。合并查询只搜一次，可能只返回部分平台。可切换到单个平台再查。</p>
    {cfg.platforms.map(p=>{
      const fresh=result?.platforms.find(x=>x.id===p.id);
      const state=fresh?.status==='skipped'?p:fresh||p;
      return <div className="buy-find-source" key={p.id}>
        <div><b>{p.name}</b> <small>{p.label}</small></div>
        <small>{fresh&&fresh.status!=='skipped'&&result?.web.status==='ok'?'网页 '+(fresh.webCount||0)+' · ':''}
          {state.status==='ok'?'接口 '+(state.count||0):status(state.status)}</small>
      </div>;
    })}
    <p className="buy-small">单次耗时为服务器查询时间。仅估算新增搜索和模型调用成本，接口合同、服务器、网络另计。免费服务有额度限制。</p>
    <CostPreview/>
  </details>;
}
// Dated observation kept separate from the live feed. Never push it into the user's quote ledger.
function EarlierOption(){
  return <div className="buy-find-history">
    <b>此前查到 · 硕乐 TP06</b>
    <p>黑色 NVMe 10Gbps，配 Type-C 线。淘宝网页当时标价 <b>¥44.44</b>。</p>
    <p className="buy-small">Exa 检索于 2026-12-29 15:51。所选档位、运费和现价需在淘宝确认。</p>
    <a href="https://pcdetail.taobao.com/MDdFTnYzMDZvVUZBM01aNU1HQk00QT09.html" target="_blank" rel="noreferrer">核对淘宝选项 <ExportOutlined aria-hidden="true"/></a>
    <a className="buy-tp-fallback" href={'https://s.taobao.com/search?q='+encodeURIComponent('硕乐 TP06 NVMe 10Gbps 硬盘盒 Type-C线')} target="_blank" rel="noreferrer">搜 TP06 同款 <SearchOutlined aria-hidden="true"/></a>
  </div>;
}
export default function OnlineSearch({query,showSupply,budget,single}:{query:string;showSupply:boolean;budget?:number;single:boolean}){
  const showExample=showSupply&&(budget===undefined||budget>=4444);
  const [platform,choose]=useState('all'),[cfg,configure]=useState<Config>();
  const [batch,setBatch]=useState<ListingSet>(),[busy,wait]=useState(false);
  const [error,setError]=useState({query:'',text:''});
  const issue=error.query===query?error.text:'';
  function warn(text:string){setError({query,text})}
  const job=useRef<AbortController|null>(null);
  const result=batch?.query===query&&batch.platform===platform?batch:undefined;
  useEffect(()=>{
    const ctl=new AbortController();
    fetch(api,{headers,signal:ctl.signal,cache:'no-store'}).then(async r=>{
      if(r.ok){
        const next:Config=await r.json();
        if(!ctl.signal.aborted&&next?.web&&next.model&&Array.isArray(next.platforms))configure(next);
      }
    }).catch(()=>{});
    return ()=>ctl.abort();
  },[]);
  useEffect(()=>{
    return ()=>{job.current?.abort()};
  },[query,platform]);
  async function run(){
    if(!query||job.current)return;
    const ctl=new AbortController();
    job.current=ctl;wait(true);warn('');setBatch(undefined);
    let expired=false;
    const timer=window.setTimeout(()=>{expired=true;ctl.abort()},16500);
    try{
      const response=await fetch(api,{method:'POST',headers:{...headers,'Content-Type':'application/json'},
        cache:'no-store',signal:ctl.signal,body:JSON.stringify({query,platform})});
      const data=await response.json();
      if(job.current!==ctl||ctl.signal.aborted)return;
      if(!response.ok||!Array.isArray(data?.items)||data.query!==query.normalize('NFKC').replace(/ +/g,' ').trim()||data.platform!==platform){
        warn(response.status===403||response.status===401?'请重新登录工作台。':data?.error||'搜索服务暂时不可用。');
        return;
      }
      setBatch({...data,query});
    }catch{
      if(job.current===ctl&&(!ctl.signal.aborted||expired))warn('联网请求未完成，请稍后再试。仍可直接打开下方平台。');
    }finally{
      window.clearTimeout(timer);
      if(job.current===ctl){job.current=null;wait(false)}
    }
  }
  const offline=!!issue||result&&result.items.length===0;
  return <div className="buy-online" aria-label="联网检索" role="group">
    <div className="buy-find-controls">
      <select aria-label="选择联网搜索范围" value={platform} onChange={e=>{choose(e.target.value);warn('');setBatch(undefined)}} disabled={busy}>
        <option value="all">八平台合搜</option>
        {Object.entries(markets).map(([id,p])=><option key={id} value={id}>{p.name}</option>)}
      </select>
      <Button type="primary" icon={<SearchOutlined aria-hidden="true"/>} loading={busy} disabled={!query||busy} onClick={()=>void run()}>
        {busy?'联网查询中':'AI 联网找货'}
      </Button>
    </div>
    <p className="buy-small">{cfg?.web.anonymous?'Exa 免密限额 · ':''}点按才发送搜索词，请勿填个人信息。</p>
    {issue&&<p role="alert" className="buy-caution">{issue}</p>}
    {result&&<Feedback data={result}/>}
    {showSupply&&<SupplyPanel scope={platform} budget={budget} single={single}/>}
    {showExample&&(platform==='all'||platform==='tb')&&(!result||offline)&&<EarlierOption/>}
    {cfg&&<Coverage cfg={cfg} result={result}/>}
  </div>;
}
