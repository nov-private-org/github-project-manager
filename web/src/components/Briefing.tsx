import { useEffect, useState } from 'react';
import { Button, Input, Progress, Segmented, Select, Tag } from 'antd';
import { ArrowRightOutlined, ReloadOutlined } from '@ant-design/icons';
import GlobalHeader from './GlobalHeader';
import '../../../quota-kit/widget.js';
import { remaining, resetConfidence } from './resetConfidence';
import './briefing.css';

type Post = { title:string; zh?:string; experiment?:string; growth?:number; url:string; at:number; topics:string[] };
type Source = { name:string; origin:string; checked:number; kind:string; rows:Post[] };
type Feed = { at:number; xAt?:number; hot?:string[]; sources:Source[]; signal:null|{at:number;url:string;checked?:number};
  quota:null|{plan?:string;used:number;reset:number;at:number} };
const external = {target:'_blank',rel:'noreferrer'};
const clock = new Intl.DateTimeFormat('zh-CN',{timeZone:'Asia/Shanghai',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'});
const date = (t:number)=>clock.format(t*1000);
function useFeed(refreshKey=0, interval=300000){
  const [data,setData]=useState<Feed>();
  const [error,setError]=useState(false);
  const [busy,setBusy]=useState(false);
  const [revision,refresh]=useState(0);
  const [now,tick]=useState(()=>Date.now()/1000);
  useEffect(()=>{
    const abort=new AbortController();
    async function read(){
      setBusy(true);
      try{
        const res=await fetch('/api/briefing',{headers:{'x-repo-board':'1'},signal:abort.signal});
        if(!res.ok) throw Error();
        setData(await res.json());
        setError(false);
      }catch{if(!abort.signal.aborted)setError(true);}
      finally{if(!abort.signal.aborted)setBusy(false);}
    }
    tick(Date.now()/1000);
    void read();
    const timer=setInterval(()=>tick(Date.now()/1000),60000);
    const check=()=>{if(!document.hidden){tick(Date.now()/1000);void read();}};
    const poll=setInterval(check,interval);
    document.addEventListener('visibilitychange',check);
    return ()=>{clearInterval(timer);clearInterval(poll);document.removeEventListener('visibilitychange',check);abort.abort();};
  },[revision,refreshKey,interval]);
  return {data,now,busy,error,refresh:()=>refresh(v=>v+1)};
}

export function SubscriptionQuota({refreshKey}:{refreshKey:number}){
  const feed=useFeed(refreshKey);
  return <div className="bf-box bf-subscription"><Summary feed={feed}/></div>;
}

function Summary({feed}:{feed:ReturnType<typeof useFeed>}){
  const {data,now,error}=feed;
  const q=data?.quota, s=data?.signal;
  const valid=q && q.reset>now;
  const confidence=error?'待复核':resetConfidence(s??null,data?.sources.find(a=>a.name==='Tibo'),now);
  return <>
    {error && <p role="alert">额度同步失败，请检查登录状态。</p>}
    {data && now-data.at>1800 && <Tag color="orange">同步延迟 · 上次采集 {date(data.at)}</Tag>}
    <section className="bf-summary" aria-label="Codex 额度与重置">
      <div>
        <div className="bf-line"><strong>{q?.plan?'ChatGPT '+q.plan:'GPT 订阅'} · Codex 周额度</strong><a {...external} href="https://chatgpt.com/codex/settings/usage">核对用量 ↗</a></div>
        <h2>{valid?'剩余 '+Number((100-q.used).toFixed(1))+'%':data?'等待用量更新':error?'暂不可用':'读取中…'}</h2>
        {valid && <Progress percent={100-q.used} showInfo={false} size="small" strokeColor={window.QuotaKit.batteryColor((100-q.used)/100)}/>}
        <small>{q?'Mac 记录于 '+date(q.at)+(now-q.at>1800?' · 可能已变化':''):'暂无本机记录'}</small>
      </div>
      <div><strong>常规重置 · 北京时间</strong><h2>{valid?date(q.reset):'待更新'}</h2>
        <small>{valid?'还剩 '+remaining(q.reset,now):'以账号用量页为准'}</small></div>
      <div><div className="bf-line"><strong>Tibo 额外重置 · 北京时间</strong><a {...external} href="https://codex-reset.com.cn/">重置日历 ↗</a></div>
        <h2>{s?(s.at>now?'预计 '+date(s.at)+' 前':date(s.at)+' 已过'):'暂无可核实预告'}</h2>
        {s && <small><a {...external} href={s.url}>Tibo 原帖 ↗</a>{s.at>now?' · 距预计时限 '+remaining(s.at,now):' · 北京时间'}</small>}
      </div>
      <div><strong>预告置信度</strong>
        <h2>{confidence}</h2>
        <small>{!s?'暂无可评估的时间':s.at<=now?'请核对账号是否到账':
          confidence==='高'?'原帖明确给出时限，个人覆盖待确认':'缺少近期核验，暂不判断到账时间'}</small>
      </div>
    </section>
  </>;
}

function posts(data?:Feed){
  return (data?.sources||[]).flatMap(source=>source.rows.map(row=>({...row,source}))).sort((a,b)=>b.at-a.at);
}
type Item = ReturnType<typeof posts>[number];
function Rows({rows,original=false,hot=false,discover=false}:{rows:Item[];discover?:boolean;original?:boolean;hot?:boolean}){
  return <div>{rows.map(r=><a key={r.url} className="bf-post" href={r.url} {...external}>
    <span>{r.source.name}{hot && !!r.growth && <small style={{display:'block'}}>+{r.growth} 分/时</small>}</span><b>{original ? r.title : r.zh || r.title}{discover && r.experiment && <small className="bf-try">可以试试 · {r.experiment}</small>}</b><time>{date(r.at)} ↗</time>
  </a>)}</div>;
}

export function BriefingPreview(){
  const feed=useFeed();
  const latest=posts(feed.data).filter(r=>r.source.kind==='X' && r.topics.length && r.url!==feed.data?.signal?.url);
  return <div className="bf-box">
    <div className="bf-line"><strong>AI 快讯</strong><a href="/briefing">查看全部 <ArrowRightOutlined/></a></div>
    <Summary feed={feed}/>
    <Rows rows={latest.slice(0,2)}/>
  </div>;
}

export default function Briefing(){
  const feed=useFeed(0,60000);
  const {data,now}=feed;
  const [language,setLanguage]=useState('中文优先');
  const [tab,setTab]=useState('热门');
  const [source,setSource]=useState('');
  const [query,setQuery]=useState('');
  const [limit,setLimit]=useState(25);
  useEffect(()=>{document.title='AI 快讯 · GPM';},[]);
  const order=new Map(data?.hot?.map((url,i)=>[url,i]));
  const matching=posts(data).filter(r=>{
    if(source && r.source.name!==source)return false;
    const text=[r.title,r.zh,r.source.name,r.source.origin,...r.topics].join(' ').toLowerCase();
    if(!query.trim().toLowerCase().split(/\s+/).every(term=>text.includes(term)))return false;
    if(tab==='热门')return order.size?order.has(r.url):r.topics.length>0;
    if(tab==='全部搜索')return true;
    if(tab==='前后端')return r.topics.some(t=>t==='前端'||t==='后端');
    if(tab==='发现')return r.source.kind==='发现';
    if(tab==='X 原帖')return r.source.kind==='X';
    if(tab==='额度')return /重置|额度|reset|rate limit|quota/i.test(r.title);
    return r.topics.includes(tab);
  });
  const rows=Array.from(new Map(matching.map(item=>[item.url,item])).values());
  if(tab==='热门'&&order.size)rows.sort((a,b)=>order.get(a.url)!-order.get(b.url)!);
  function select(name:string){setSource(name);setTab('全部搜索');setLimit(25);}
  return <><GlobalHeader current="briefing"/>
    <main className="bf-page">
      <header className="bf-line"><h1>AI 快讯</h1><div className="bf-tools">
        <small>{data && (data.xAt?'X 每分钟检查 · '+date(data.xAt)+' 北京时间':'X 上次同步 '+date(data.at))+' · 社区每 10 分钟同步'}</small>
        <Button icon={<ReloadOutlined/>} loading={feed.busy} onClick={feed.refresh}>刷新</Button></div></header>
      <div className="bf-box"><Summary feed={feed}/></div>
      <div className="bf-layout">
        <section className="bf-box">
          <div className="bf-tools">{['热门','X 原帖','发现','AI','前后端','额度','全部搜索'].map(t=>
            <Button key={t} type={tab===t?'primary':'text'} aria-pressed={tab===t} onClick={()=>{setTab(t);setSource('');setLimit(25);}}>{t}</Button>)}</div>
          <div className="bf-tools bf-filter">
            <Select aria-label="来源" value={source} style={{width:155}} onChange={select}
              options={[{label:'全部来源',value:''},...(data?.sources||[]).map(s=>({label:s.name,value:s.name}))]}/>
            <Input allowClear placeholder={tab==='全部搜索'?'搜索全部快讯、作者或关键词':'搜索快讯'} aria-label="搜索快讯" style={{flex:1,minWidth:130}} value={query} onChange={e=>{setQuery(e.target.value);setLimit(25);}}/>
            <Segmented aria-label="X 帖子语言" options={['中文优先','原文']} value={language} onChange={setLanguage}/>
            <small>{rows.length} 条</small>
          </div>
          {tab==='发现' && <p className="bf-hint">技术作者的公开实践，每小时更新。下方实验建议由 GPM 提供，点击查看作者原帖。这里的动态不发飞书。</p>}
          {tab==='热门' && <p className="bf-hint">{order.size?'近 72 小时 · 综合技术相关性、互动量、近期增速和时效，分散同一来源。仅限已订阅内容。':'暂无热度数据，按发布时间展示技术快讯。'}</p>}
          {!rows.length && <p>{feed.busy?'读取中…':'没有匹配的快讯，可切换来源或查看原站。'}</p>}
          <Rows rows={rows.slice(0,limit)} discover={tab==='发现'} hot={tab==='热门'} original={language==='原文'}/>
          {rows.length>limit && <Button block onClick={()=>setLimit(limit+25)}>显示更多</Button>}
        </section>
        <aside className="bf-box"><strong>订阅来源</strong>
          <p>增速按近期加权互动折算，每小时计分。全部搜索覆盖已收录快讯。X 英文帖优先显示机器译文，可切换原文。点击快讯查看原帖。</p>
          {data?.sources.map(s=><div className="bf-source" key={s.name}>
            <button type="button" onClick={()=>{select(s.name);setQuery('');window.scrollTo(0,0);}}>{s.kind==='发现'?'发现 · ':s.kind==='X'?'𝕏 · ':''}{s.name}</button>
            <small>{!s.checked?'未取到':(s.kind==='发现'?now-s.checked>3900:s.checked<(s.kind==='X'?(data.xAt||data.at):data.at)||now-s.checked>1800)?'缓存':s.rows.length+' 条'}</small>
            <a {...external} aria-label={s.name+' 原站'} href={s.origin}>↗</a></div>)}
          <p><a {...external} href="https://x.com/search?q=Aaron%20AI&f=user">Aaron · 待确认账号 ↗</a></p>
          <small>FxTwitter 和 RSSHub 定期检查公开原帖，可能遗漏部分动态。保留近 30 天每源最多 30 条。云端检查 X，Mac 离线时社区沿用缓存。</small>
        </aside>
      </div>
    </main></>;
}
