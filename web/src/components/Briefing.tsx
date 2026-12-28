import { useEffect, useState } from 'react';
import { Button, Input, Progress, Segmented, Select, Tag } from 'antd';
import { ArrowRightOutlined, ReloadOutlined } from '@ant-design/icons';
import GlobalHeader from './GlobalHeader';
import '../../../quota-kit/widget.js';
import { remaining, resetConfidence } from './resetConfidence';
import './briefing.css';

type Post = { focus?:string; tags?:string[]; benefit?:string; chips?:string[]; deadline?:number; intent?:string; summary?:string; title:string; zh?:string; experiment?:string; growth?:number; url:string; at:number; topics:string[] };
type Source = { name:string; origin:string; checked:number; kind:string; rows:Post[] };
type Feed = { shared?:{topic:string;count:number}[]; at:number; xAt?:number; hot?:string[]; sources:Source[]; signal:null|{at:number;url:string;checked?:number};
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
function Rows({rows,original=false,full=false,hot=false,discover=false}:{rows:Item[];discover?:boolean;original?:boolean;full?:boolean;hot?:boolean}){
  return <div>{rows.map(r=><a key={r.url} className="bf-post" href={r.url} {...external}>
    <span>{r.source.name}{hot && !!r.growth && <small style={{display:'block'}}>+{r.growth} 分/时</small>}</span><b>{!original && r.intent && <Tag>{r.intent}</Tag>}{original ? r.title : (!full && r.summary) || r.zh || r.title}{discover && r.experiment && <small className="bf-try">可以试试 · {r.experiment}</small>}</b><time>{date(r.at)} ↗</time>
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

type Match = Partial<Post> & {author:string;reason:string;note?:string;url:string;at:number};
function AskPosts({shared}:{shared:Feed['shared']}){
  const [question,edit]=useState('');
  const [submitted,submit]=useState('');
  const [results,show]=useState<Match[]>();
  const [failed,fail]=useState(false);
  useEffect(()=>{
    if(!submitted)return;
    const controller=new AbortController();
    fetch('/api/briefing/search',{method:'POST',signal:controller.signal,
      headers:{'x-repo-board':'1','Content-Type':'application/json'},body:JSON.stringify({q:submitted})})
      .then(res=>{if(!res.ok)throw Error();return res.json();})
      .then(data=>{if(!controller.signal.aborted)show(data.rows);})
      .catch(()=>{if(!controller.signal.aborted)fail(true);});
    return ()=>controller.abort();
  },[submitted]);
  function change(value:string){edit(value);submit('');show(undefined);fail(false);}
  function ask(value:string){if(value.trim()!==submitted){change(value);submit(value.trim());}}
  return <>
    <div className="bf-tools bf-filter">
      <Input.Search enterButton="找原帖" allowClear maxLength={240} placeholder="例如，React 页面滚动很卡，怎么查？"
        value={question} onChange={e=>change(e.target.value)} onSearch={ask}/>
    </div>
    <p className="bf-hint">搜索已收录的 X 动态和精选旧帖。按关键词和技术主题匹配，标签和摘句由本地规则生成，参考说明由 GPM 整理。</p>
    {!!shared?.length && <div className="bf-tools"><small>多位作者提到</small>{shared.map(t=>
      <Button size="small" key={t.topic} onClick={()=>ask(t.topic)}>{t.topic} · {t.count} 人</Button>)}</div>}
    {failed ? <p role="alert">查询失败，请刷新重试。</p> : submitted && !results ? <p>正在查找…</p> :
      results?.length===0 && <p>收录范围内没有匹配的原帖。可以补充工具名或换一个具体症状。</p>}
    {results?.map(r=><a key={r.url} className="bf-post" href={r.url} {...external}>
      <span>{r.author}</span><b><Tag>{r.intent}</Tag>{r.note||r.summary}
        <small className="bf-try">{r.note?'GPM 参考说明':'原帖摘句'} · 匹配 {r.reason}</small></b>
      <time>{new Date((r.at+28800)*1000).getUTCFullYear()}/{date(r.at)} ↗</time>
    </a>)}
  </>;
}

const specials=['薅羊毛','额度重置','算力芯片','提示词','性能实测','前端','后端','AI 应用'];
function timing(r:Item,now:number){
  if(!r.deadline)return r.tags?.includes('薅羊毛')?'时限待核实':r.tags?.includes('额度重置')?'到账待核实':'';
  if(r.deadline<=now)return '原帖时限已过';
  return '按原帖估算还剩 '+remaining(r.deadline,now)+' · '+date(r.deadline)+' 北京时间';
}
function Highlights({rows,now}:{rows:Item[];now:number}){
  const distinct=new Set<string>();
  const picks=rows.filter(r=>r.benefit&&r.tags?.length&&(!r.deadline||r.deadline>now))
    .sort((a,b)=>(a.deadline||Infinity)-(b.deadline||Infinity))
    .filter(r=>{
      const label=r.tags![0];
      if(distinct.has(label))return false;
      distinct.add(label);return true;
    }).slice(0,3);
  if(!picks.length)return null;
  return <section className="bf-digest" aria-label="快速总结">
    <div className="bf-line"><strong>快速总结</strong><small>当前结果 · 原文摘句与试用建议</small></div>
    {picks.map(r=><div key={r.url} className="bf-pick">
      <span>{r.tags![0]}</span><div><a {...external} href={r.url}>{r.focus||r.summary||r.title} ↗</a>
      <small>{r.source.name} · {date(r.at)} {timing(r,now)}</small>
      <p>{r.benefit}</p></div></div>)}
  </section>;
}
function CopyPlan({row}:{row:Item}){
  const [state,setState]=useState('');
  const copy=async()=>{
    try{
      await navigator.clipboard.writeText([row.focus||row.summary||row.title,row.url,
        '试用建议：'+row.benefit,'先在隔离环境验证，记录对照结果和适用限制。'].join('\n'));
      setState('已复制');
    }catch{setState('无法复制，请手动选择');}
  };
  return <Button type="link" size="small" onClick={copy}>{state||'复制试用清单'}</Button>;
}
function TopicRows({rows,now,language}:{rows:Item[];now:number;language:string}){
  return <div>{rows.map(r=><article className="bf-story" key={r.url}>
    <div className="bf-line"><small>{r.source.name} · {date(r.at)} {r.growth?(' · +'+r.growth+' 分/时'):''}</small>
      <div>{r.tags?.map(tag=><Tag key={tag}>{tag}</Tag>)}</div></div>
    <a className="bf-headline" href={r.url} {...external}>
      {language==='原文'?r.title:language==='全文'?(r.zh||r.title):(r.focus||r.summary||r.zh||r.title)} ↗</a>
    {timing(r,now)&&<div className="bf-expiry">{timing(r,now)} · 以原站为准</div>}
    {!!r.chips?.length&&<div>原帖提及 · {r.chips.join('、')}</div>}
    {r.benefit&&<div className="bf-benefit">可以怎么用　{r.benefit} <CopyPlan row={r}/></div>}
    {(r.title!==(r.focus||r.summary)||r.zh)&&language!=='原文'&&<details><summary>查看原文摘录</summary><p>{r.title}</p></details>}
  </article>)}</div>;
}

export default function Briefing(){
  const feed=useFeed(0,60000);
  const {data,now}=feed;
  const [language,setLanguage]=useState('中文优先');
  const [tab,setTab]=useState(location.hash==='#ask'?'全部搜索':'全部');
  const [mode,setMode]=useState(location.hash==='#ask'?'问推文':'关键词');
  const [source,setSource]=useState('');
  const [query,setQuery]=useState('');
  const [limit,setLimit]=useState(25);
  const [topic,setTopic]=useState('');
  useEffect(()=>{document.title='AI 快讯 · GPM';},[]);
  const order=new Map(data?.hot?.map((url,i)=>[url,i]));
  const matching=posts(data).filter(r=>{
    if(source && r.source.name!==source)return false;
    const text=[r.title,r.zh,r.source.name,r.source.origin,...r.topics,...r.tags||[]].join(' ').toLowerCase();
    if(!query.trim().toLowerCase().split(/\s+/).every(term=>text.includes(term)))return false;
    if(tab==='热门')return order.size?order.has(r.url):r.topics.length>0;
    if(tab==='全部搜索'||tab==='全部')return true;
    if(tab==='前后端')return [...r.topics,...r.tags||[]].some(t=>t==='前端'||t==='后端');
    if(tab==='发现')return r.source.kind==='发现';
    if(tab==='X 原帖')return r.source.kind==='X';
    if(tab==='额度')return r.tags?.includes('额度重置');
    return r.topics.includes(tab);
  });
  const pool=Array.from(new Map(matching.map(item=>[item.url,item])).values());
  const rows=pool.filter(r=>!topic||r.tags?.includes(topic));
  if(tab==='热门'&&order.size)rows.sort((a,b)=>order.get(a.url)!-order.get(b.url)!);
  function select(name:string){setSource(name);setMode('关键词');setTab('全部');setTopic('');setLimit(25);}
  return <><GlobalHeader current="briefing"/>
    <main className="bf-page">
      <header className="bf-line"><h1>AI 快讯</h1><div className="bf-tools">
        <small>{data && (data.xAt?'X 每分钟检查 · '+date(data.xAt)+' 北京时间':'X 上次同步 '+date(data.at))+' · 社区每 10 分钟同步'}</small>
        <Button type="primary" href="/drafts/tech">技术口播</Button>
        <Button icon={<ReloadOutlined/>} loading={feed.busy} onClick={feed.refresh}>刷新</Button></div></header>
      <div className="bf-box"><Summary feed={feed}/></div>
      <div className="bf-layout">
        <section className="bf-box">
          <div className="bf-tools">{['全部','热门','X 原帖','发现','AI','前后端','额度','全部搜索'].map(t=>
            <Button key={t} type={tab===t?'primary':'text'} aria-pressed={tab===t} onClick={()=>{setTab(t);setSource('');setTopic('');setLimit(25);}}>{t}</Button>)}</div>
          {tab==='全部搜索' && <Segmented aria-label="搜索方式" options={['关键词','问推文']} value={mode} onChange={setMode}/>}
          {tab==='全部搜索' && mode==='问推文' ? <AskPosts shared={data?.shared}/> : <>
          <div className="bf-tools bf-filter">
            <Select aria-label="来源" value={source} style={{width:155}} onChange={v=>{setSource(v);setLimit(25);}}
              options={[{label:'全部来源',value:''},...(data?.sources||[]).filter(s=>tab==='X 原帖'?s.kind==='X':tab==='发现'?s.kind==='发现':true).map(s=>({label:s.name,value:s.name}))]}/>
            <Input allowClear placeholder={tab==='全部搜索'?'搜索全部快讯、作者或关键词':'搜索快讯'} aria-label="搜索快讯" style={{flex:1,minWidth:130}} value={query} onChange={e=>{setQuery(e.target.value);setLimit(25);}}/>
            <Segmented aria-label="X 帖子语言" options={['中文优先','全文','原文']} value={language} onChange={setLanguage}/>
            <small>{rows.length} 条</small>
          </div>
          <div className="bf-topics" role="group" aria-label="技术分项">
            {['',...specials].map(t=><button key={t} type="button" aria-pressed={topic===t} onClick={()=>{setTopic(t);setLimit(25);}}>
              {t||'全部专项'} <span>{t?pool.filter(r=>r.tags?.includes(t)).length:pool.length}</span></button>)}
          </div>
          <Highlights rows={rows} now={now}/>
          {tab==='发现' && <p className="bf-hint">技术作者的公开实践，每小时检查。下方实验建议由 GPM 提供，点击查看作者原帖。这里的动态不发飞书。</p>}
          {tab==='热门' && <p className="bf-hint">{order.size?'近 72 小时 · 综合技术相关性、互动量、近期增速和时效，分散同一来源。仅限已订阅内容。':'暂无热度数据，按发布时间展示技术快讯。'}</p>}
          {!rows.length && <p>{feed.busy?'读取中…':'当前范围没有匹配内容，可切换专项或来源。'}</p>}
          <TopicRows rows={rows.slice(0,limit)} now={now} language={language}/>
          {rows.length>limit && <Button block onClick={()=>setLimit(limit+25)}>显示更多</Button>}
          </>}
        </section>
        <aside className="bf-box"><strong>订阅来源</strong>
          <p>增速按近期加权互动折算，每小时计分。全部搜索覆盖已收录快讯。X 帖子显示规则分类和中文优先摘句，可切换原文。点击快讯查看原帖。</p>
          {data?.sources.map(s=><div className="bf-source" key={s.name}>
            <button type="button" onClick={()=>{select(s.name);setQuery('');window.scrollTo(0,0);}}>{s.kind==='发现'?'发现 · ':s.kind==='X'?'𝕏 · ':''}{s.name}</button>
            <small>{!s.checked?'未取到':(s.kind==='发现'?now-s.checked>3900:now-s.checked>1800)?'缓存':s.rows.length+' 条'}</small>
            <a {...external} aria-label={s.name+' 原站'} href={s.origin}>↗</a></div>)}
          <p><a {...external} href="https://x.com/search?q=Aaron%20AI&f=user">Aaron · 待确认账号 ↗</a></p>
          <small>FxTwitter 和 RSSHub 定期检查公开原帖，可能遗漏部分动态。保留近 30 天每源最多 30 条。云端检查 X，离线来源沿用缓存。优惠是公开线索，未核实库存、价格和到账情况。</small>
        </aside>
      </div>
    </main></>;
}
