import {useEffect, useRef, useState} from 'react'
import {Alert, Button, Checkbox, Empty, Input, Pagination, Spin, Typography} from 'antd'
import {ArrowLeftOutlined, ArrowRightOutlined, AudioOutlined, BookOutlined, CheckOutlined, ClockCircleOutlined, ExportOutlined, FileTextOutlined, InboxOutlined, LikeOutlined, LinkOutlined, PlayCircleOutlined, PlaySquareOutlined, SearchOutlined, ThunderboltOutlined} from '@ant-design/icons'
import './Video.css'

type Item={id:string;url:string;title:string;author?:string;duration?:number;likes?:number;views?:number}
type RecordData={item:Item;at:number;text?:string;summary?:string;method?:string;saved?:string}
type Mode='text'|'summary'
type Job=RecordData & {status:string;mode:Mode}
type Tab='season'|'parts'|'works'
type Data={id:string;url:string;loading:boolean;complete?:boolean;error?:string;main?:Item;profile?:string;author?:string;collection?:string;rows:Item[];list:Tab;counts:Record<Tab,number>;known:number;page:number;matchCount:number;total?:number;jobs:Job[]}
type Library={total:number;page:number;rows:(RecordData&{hasText:boolean;hasSummary:boolean;preview:string})[];warning?:string;syncing?:boolean}
type Query={page:number;filter:string;sort:'likes'|'views';list?:Tab}
const initial:Query={page:1,filter:'',sort:'likes'}
const running=(j:Job)=>['正在转写','正在总结','排队中','正在归档'].includes(j.status)
const number=(n?:number)=>n==null?'—':n.toLocaleString('zh-CN')
const platform=(item:Item)=>item.url.includes('bilibili.com')?'B 站':'抖音'
function duration(n?:number){return n?Math.floor(n/60)+':'+String(n%60).padStart(2,'0'):'—'}
async function request<T>(action:string,params:object):Promise<T>{
  const res=await fetch('/api/video',{method:'POST',headers:{'Content-Type':'application/json','x-repo-board':'1'},body:JSON.stringify({action,...params})})
  if(res.status===401)throw Error('请先回到工作台登录，再打开视频提取。')
  const d=await res.json()
  if(!res.ok)throw Error(d.error||'暂时无法处理')
  return d
}
function Pager({page,count,change}:{page:number;count:number;change:(v:number)=>void}){
  return <div className="vp-pager"><span>共 {count} 条 · 每页 10 条</span>
    <Pagination current={page} total={count} pageSize={10} showSizeChanger={false} showLessItems size="small" onChange={change}/>
  </div>
}
function Reading({entry,onOpen,preferText}:{entry:RecordData;preferText?:boolean;onOpen?:(url:string)=>void}){
  const [view,setView]=useState<Mode>(entry.summary&&!preferText?'summary':'text')
  return <div className="vp-reading">
    <div className="vp-meta"><span>{platform(entry.item)}</span>{entry.item.author&&<b>{entry.item.author}</b>}{entry.method&&<span>{entry.method}</span>}
      <a href={entry.item.url} target="_blank" rel="noreferrer">查看原视频 <ExportOutlined/></a></div>
    <div className="vp-tabs">
      <button aria-pressed={view==='summary'} onClick={()=>setView('summary')}>AI 总结</button>
      <button aria-pressed={view==='text'} onClick={()=>setView('text')}>转写原文 {entry.text&&<small>{entry.text.length} 字</small>}</button>
    </div>
    {entry[view]?<Typography.Paragraph copyable={{tooltips:['复制内容','已复制']}} style={{whiteSpace:'pre-wrap'}}>{entry[view]}</Typography.Paragraph>
      :<div className="vp-missing">{view==='text'?'这条历史笔记没有保存转写原文。':'这条视频还没有生成总结。'}
        {onOpen&&<Button onClick={()=>onOpen(entry.item.url)}>回到提取页补充</Button>}</div>}
  </div>
}
function Archive({onOpen}:{onOpen:(url:string)=>void}){
  const [filter,setFilter]=useState('')
  const [page,setPage]=useState(1)
  const [list,setList]=useState<Library>()
  const [entry,setEntry]=useState<RecordData>()
  const [error,setError]=useState('')
  const [busy,setBusy]=useState(true)
  const [retry,setRetry]=useState(0)
  useEffect(()=>{
    let live=true,attempts=0
    let timer:ReturnType<typeof setTimeout>
    async function load(){
      try{
        const d=await request<Library>('history',{filter,page})
        if(!live)return
        setList(d)
        if(d.syncing&&++attempts<12)timer=setTimeout(load,1800)
      }catch(e){if(live)setError((e as Error).message)}
      finally{if(live)setBusy(false)}
    }
    timer=setTimeout(()=>{setBusy(true);setError('');load()},200)
    return ()=>{live=false;clearTimeout(timer)}
  },[filter,page,retry])
  async function read(videoId:string){
    setBusy(true);setError('')
    try{setEntry(await request<RecordData>('detail',{videoId}));window.scrollTo(0,0)}
    catch(e){setError((e as Error).message)}finally{setBusy(false)}
  }
  return <div>
    <div className="vp-heading"><h1>视频归档</h1>{entry?<Button icon={<ArrowLeftOutlined/>} onClick={()=>setEntry(undefined)}>返回列表</Button>:
      <Input aria-label="搜索归档" className="vp-filter" prefix={<SearchOutlined/>} value={filter} allowClear placeholder="搜索标题、作者或摘要" onChange={e=>{setFilter(e.target.value);setPage(1)}}/>}</div>
    {error&&<Alert type="error" title={error} action={<Button onClick={()=>setRetry(n=>n+1)}>重试</Button>}/>}
    {list?.syncing&&!entry&&<div className="vp-meta"><Spin size="small"/> 正在同步私仓笔记</div>}
    {list?.warning&&!entry&&<Alert type="warning" title={list.warning}/>}
    <Spin spinning={busy}>
      {entry?<section className="vp-card vp-detail"><h2>{entry.item.title}</h2><Reading entry={entry} onOpen={onOpen}/></section>:
        <section className="vp-card vp-library">
          {list?.rows.map(row=><button className="vp-entry" key={row.item.id} onClick={()=>read(row.item.id)}>
            <span className="vp-icon"><FileTextOutlined/></span>
            <span><strong>{row.item.title}</strong><span className="vp-meta">
              {platform(row.item)} {row.item.author||''}　{row.at?new Date(row.at).toLocaleDateString('zh-CN'):'历史导入'}
              {row.hasText&&<em>转写</em>}{row.hasSummary&&<em>总结</em>}</span>
              <span className="vp-preview">{row.preview}</span></span>
            <ArrowRightOutlined/>
          </button>)}
          {!busy&&!list?.rows.length&&<Empty description={filter?'没有匹配的笔记':'完成转写或总结后，笔记会出现在这里'}/>}
          {!!list?.total&&<Pager page={list.page} count={list.total} change={setPage}/>}
        </section>}
    </Spin>
  </div>
}

export default function Video(){
  const [library,setLibrary]=useState(location.hash==='#archive')
  const [input,setInput]=useState('')
  const [data,setData]=useState<Data>()
  const [err,setErr]=useState('')
  const [busy,setBusy]=useState(false)
  const [ids,setIds]=useState<string[]>([])
  const [results,setResults]=useState(false)
  const [query,setQuery]=useState(initial)
  const [id,setId]=useState(()=>sessionStorage.getItem('video-inspect')||'')
  const [reload,setReload]=useState(0)
  const seq=useRef(0)
  useEffect(()=>{
    const nav=()=>{setLibrary(location.hash==='#archive');window.scrollTo(0,0)}
    window.addEventListener('hashchange',nav)
    return ()=>window.removeEventListener('hashchange',nav)
  },[])
  useEffect(()=>{document.title=(library?'视频归档':'视频提取')+' · GitHub Project Manager'},[library])
  useEffect(()=>{
    if(!id||busy||library)return
    const n=++seq.current
    let timer:ReturnType<typeof setTimeout>
    async function refresh(){
      try{
        const next=await request<Data>('status',{id,...query})
        if(seq.current!==n)return
        setData(next);setInput(prev=>prev||next.url);setErr('')
        if(next.loading||next.jobs.some(running))timer=setTimeout(refresh,next.main?2600:900)
      }catch(e){
        if(seq.current!==n)return
        const msg=(e as Error).message
        setErr(msg)
        if(msg.includes('过期')){sessionStorage.removeItem('video-inspect');setId('')}
      }
    }
    timer=setTimeout(refresh,query.filter?200:0)
    return ()=>{seq.current++;clearTimeout(timer)}
  },[id,query,busy,library,reload])
  async function submit(url?:string,mode:Mode='summary',selected=ids){
    seq.current++;setBusy(true);setErr('')
    try{
      const d=url?await request<Data>('inspect',{url,refresh:data?.url===url}):await request<Data>('run',{id,ids:selected,mode,...query})
      sessionStorage.setItem('video-inspect',d.id)
      setId(d.id);setData(d);setResults(!url)
      if(url){setIds([]);setQuery(initial);setInput(url)}
      else setIds(prev=>prev.filter(k=>!selected.includes(k)))
    }catch(e){setErr((e as Error).message)}finally{setBusy(false)}
  }
  function openFromArchive(url:string){location.hash='extract';setLibrary(false);setInput(url);submit(url)}
  function change(q:Partial<Query>){setQuery(prev=>({...prev,page:1,...q}))}
  const rows=data?.rows||[]
  const checked=rows.filter(v=>ids.includes(v.id)).length
  const all=!!rows.length&&checked===rows.length
  const author=data?.list==='works'
  const pick=(keys:string[],remove=false)=>{
    const next=remove?ids.filter(k=>!keys.includes(k)):[...new Set([...ids,...keys])]
    if(next.length>10){setErr('每次最多选 10 条。请先处理或清空已选视频，再全选这一页。');return}
    setErr('');setIds(next)
  }
  const source=data?.main
  const actions=(single?:string)=><div className="vp-actions">
    <Button icon={<AudioOutlined/>} disabled={busy||(!single&&!ids.length)} onClick={()=>submit(undefined,'text',single?[single]:ids)}>{single?'转写':'批量转写'}</Button>
    <Button type="primary" icon={<ThunderboltOutlined/>} disabled={busy||(!single&&!ids.length)} onClick={()=>submit(undefined,'summary',single?[single]:ids)}>{single?'总结':'批量总结'}</Button>
  </div>
  return <div className="vp">
    <aside>
      <a href="/" className="vp-back"><ArrowLeftOutlined/> 返回工作台</a>
      <nav><a className={!library?'active':''} href="#extract"><PlaySquareOutlined/>视频提取</a>
        <a className={library?'active':''} href="#archive"><BookOutlined/>视频归档</a></nav>
    </aside>
    <main>{library?<Archive onOpen={openFromArchive}/>:<>
      <div className="vp-heading"><h1>视频提取</h1></div>
      <form onSubmit={e=>{e.preventDefault();if(input.trim())submit(input)}}>
        <Input prefix={<LinkOutlined/>} allowClear aria-label="视频链接" value={input} placeholder="粘贴 B 站或抖音链接，也可以粘贴分享文案" onChange={e=>setInput(e.target.value)}/>
        <Button loading={busy} disabled={!input.trim()} type="primary" htmlType="submit">解析链接 <ArrowRightOutlined/></Button>
      </form>
      {(err||data?.error)&&<Alert type="warning" title={err||data?.error} showIcon closable={{onClose:()=>setErr('')}} action={id&&err?<Button onClick={()=>setReload(x=>x+1)}>刷新</Button>:undefined}/>}
      {!data&&!busy&&<section className="vp-card vp-intro"><PlayCircleOutlined/><h2>从一条视频，找到作者的代表作</h2>
        <p>查看合集和作者作品，选中感兴趣的视频转写或总结。</p>
        <Button onClick={()=>setInput('https://www.bilibili.com/video/BV1bP41177cf')}>填入 B 站合集示例</Button></section>}
      {data?.loading&&!source&&<section className="vp-card vp-intro"><Spin/> 正在读取视频和合集…</section>}
      {source&&data&&<>
        <section className="vp-card vp-main">
          <div><div className="vp-meta"><em>原视频</em>{platform(source)}<a href={data.profile} target="_blank" rel="noreferrer">{data.author} <ExportOutlined/></a></div>
          <h2><a href={source.url} target="_blank" rel="noreferrer">{source.title}</a></h2>
          <div className="vp-meta"><span><ClockCircleOutlined/> {duration(source.duration)}</span><span><LikeOutlined/> {number(source.likes)}</span><span><PlayCircleOutlined/> {number(source.views)}</span></div></div>
          {actions(source.id)}
        </section>
        <section className="vp-card vp-board">
          <div className="vp-tabs">
            {(['season','parts','works'] as const).map(key=>key==='works'||data.counts[key]?<button key={key} onClick={()=>{setResults(false);change({list:key,filter:''})}} aria-pressed={!results&&data.list===key}>{{season:'合集',parts:'分 P',works:'作者作品'}[key]} <small>{data.counts[key]}</small></button>:null)}
            <button aria-pressed={results} onClick={()=>setResults(true)}>提取结果 <small>{data.jobs.length}</small></button>
          </div>
          {results?<>{!data.jobs.length&&<Empty description="还没有提取任务"/>}
            {data.jobs.map(j=><article key={j.item.id}>
              <div className="vp-heading"><b>{j.item.title}</b><span>{running(j)?<Spin size="small"/>:j.status==='完成'?<CheckOutlined/>:null} {j.status}</span></div>
              {(j.status==='完成'||j.status==='已归档，私仓待同步')&&<a href="#archive"><InboxOutlined/> 查看视频归档</a>}
              {!running(j)&&j.status!=='完成'&&<Button onClick={()=>submit(undefined,j.mode,[j.item.id])}>{j.status==='已归档，私仓待同步'?'重试同步':'重试'}</Button>}
              {j.text&&!j.summary&&!running(j)&&<Button onClick={()=>submit(undefined,'summary',[j.item.id])}>生成总结</Button>}
              {j.text&&<Reading key={j.mode+(j.summary?'summary':'text')} entry={j} preferText={j.mode==='text'}/>}
            </article>)}</>:<>
            <div className="vp-tools">
              {author?<div className="vp-sort">{(['likes','views'] as const).map(key=><button key={key} aria-pressed={query.sort===key} onClick={()=>change({sort:key})}>{key==='likes'?'点赞最高':'播放最多'}</button>)}</div>:<b>{data.list==='parts'?'视频分段':data.collection}</b>}
              <Input className="vp-filter" prefix={<SearchOutlined/>} value={query.filter} allowClear placeholder="筛选标题" onChange={e=>change({filter:e.target.value})}/>
            </div>
            {author&&<div className="vp-note">{data.loading?<><Spin size="small"/> 正在补充作品</>:data.complete?'已覆盖公开投稿':'仅对已读取的作品排序'}　已读 {data.counts.works}{data.total?' / '+data.total:''} 条 · {data.known} 条有点赞数据</div>}
            <div className="vp-line vp-columns"><Checkbox aria-label="全选本页" title="全选本页" checked={all} indeterminate={checked>0&&!all} disabled={!rows.length} onChange={()=>pick(rows.map(v=>v.id),all)}/><span>标题</span><span>时长</span><span>点赞</span><span>播放</span></div>
            {rows.map((v,n)=><div key={v.id} className={'vp-line '+(ids.includes(v.id)?'picked':'')}>
              <Checkbox aria-label={'选择 '+v.title} checked={ids.includes(v.id)} disabled={ids.length>=10&&!ids.includes(v.id)} onChange={()=>pick([v.id],ids.includes(v.id))}/>
              <span><small>{(data.page-1)*10+n+1}</small><a href={v.url} target="_blank" rel="noreferrer">{v.title}</a></span>
              <span>{duration(v.duration)}</span><span>{number(v.likes)}</span><span>{number(v.views)}</span>
            </div>)}
            {!rows.length&&<Empty description={data.loading?'正在读取…':'暂无匹配作品'}/>}
            <Pager page={data.page} count={data.matchCount} change={page=>change({page})}/>
          </>}
        </section>
        {!results&&<footer><div>已选 <b>{ids.length}</b> / 10 <Button type="text" disabled={!ids.length} onClick={()=>{setIds([]);setErr('')}}>清空</Button></div>{actions()}</footer>}
      </>}
    </>}</main>
  </div>
}
