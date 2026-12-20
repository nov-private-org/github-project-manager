import {useEffect, useState} from 'react'
import {Button, Input, Checkbox, Segmented, Alert, Empty, Spin, Typography} from 'antd'
import {ArrowLeftOutlined, PlaySquareOutlined, ArrowRightOutlined} from '@ant-design/icons'
import './Video.css'

type Item={id:string;url:string;title:string;duration?:number;likes?:number;views?:number}
type Job={item:Item;status:string;text?:string;summary?:string;method?:string;saved?:string}
type Data={id:string;url:string;loading:boolean;complete?:boolean;error?:string;main?:Item;profile?:string;author?:string;collection?:string;works:Item[];season:Item[];parts:Item[];jobs:Job[];total?:number}
const running=(job:Job)=>['正在转写','正在总结','排队中','正在归档'].includes(job.status)
const number=(n?:number)=>n==null?'—':n.toLocaleString('zh-CN')
function duration(n?:number){return n?Math.floor(n/60)+':'+String(n%60).padStart(2,'0'):'—'}
async function request(action:string,params:object){
  const res=await fetch('/api/video',{method:'POST',headers:{'Content-Type':'application/json','x-repo-board':'1'},body:JSON.stringify({action,...params})})
  if(res.status===401)throw Error('请先回到工作台登录，再打开视频提取。')
  const d=await res.json()
  if(!res.ok)throw Error(d.error||'暂时无法处理')
  return d as Data
}
export default function Video(){
  const [input,setInput]=useState('')
  const [data,setData]=useState<Data>()
  const [err,setErr]=useState('')
  const [busy,setBusy]=useState(false)
  const [ids,setIds]=useState<string[]>([])
  const [tab,setTab]=useState('合集')
  const [sort,setSort]=useState<'likes'|'views'>('likes')
  const [filter,setFilter]=useState('')
  const [limit,setLimit]=useState(20)
  const waiting=!!(data?.loading||data?.jobs.some(running))
  useEffect(()=>{
    document.title='视频提取 · GitHub Project Manager'
    const id=sessionStorage.getItem('video-inspect')
    if(id)request('status',{id}).then(d=>{setData(d);setInput(d.url);setTab(d.season.length?'合集':'作者作品')}).catch(()=>sessionStorage.removeItem('video-inspect'))
  },[])
  useEffect(()=>{
    if(!waiting||!data||busy)return
    let stop=false
    const timer=setTimeout(()=>request('status',{id:data.id}).then(d=>{
      if(stop)return
      if(!data.main&&d.main)setTab(d.season.length?'合集':'作者作品')
      setData(d);setErr('')
    }).catch(e=>{if(!stop){setErr(e.message);setData({...data,loading:false,jobs:data.jobs.map(j=>running(j)?{...j,status:'连接中断'}:j)})}}),data.main?2500:1000)
    return ()=>{stop=true;clearTimeout(timer)}
  },[data,waiting,busy])
  async function submit(action:string,selected=ids){
    setBusy(true);setErr('')
    try{
      const d=await request(action,action==='inspect'?{url:input,refresh:data?.url===input}:{id:data?.id,ids:selected})
      sessionStorage.setItem('video-inspect',d.id)
      setData(d);setIds([]);setFilter('');setLimit(20)
      if(action==='inspect')setTab(d.season.length?'合集':'作者作品')
      else setTab('提取结果')
    }catch(e){setErr((e as Error).message)}finally{setBusy(false)}
  }
  const author=tab==='作者作品'
  const list=(author?[...(data?.works||[])].sort((a,b)=>(b[sort]??-1)-(a[sort]??-1)):tab==='分 P'?data?.parts:data?.season)||[]
  const shown=list.filter(v=>v.title.toLowerCase().includes(filter.toLowerCase()))
  const options=[...(data?.season.length?['合集']:[]),...(data?.parts.length?['分 P']:[]),'作者作品','提取结果']
  const toggle=(id:string)=>setIds(a=>a.includes(id)?a.filter(n=>n!==id):a.length<10?[...a,id]:a)
  return <div className="video-page"><div className="video-shell">
    <a href="/"><ArrowLeftOutlined/> 工作台</a>
    <h1><PlaySquareOutlined/> 视频提取</h1>
    <form onSubmit={e=>{e.preventDefault();submit('inspect')}}>
      <Input allowClear aria-label="视频链接" value={input} placeholder="粘贴 B 站或抖音视频链接，也可以直接粘贴分享文案" onChange={e=>setInput(e.target.value)}/>
      <Button loading={busy} disabled={!input.trim()} type="primary" htmlType="submit">解析链接 <ArrowRightOutlined/></Button>
    </form>
    {(err||data?.error)&&<Alert type="error" title={err||data?.error} showIcon/>}
    {!data&&<section className="video-intro"><b>从一个视频，找到这位作者的代表作</b>
      <p>先看原视频、所属合集和作者作品。按点赞或播放排序，勾选后才开始转写与总结。</p>
      <Button onClick={()=>setInput('https://www.bilibili.com/video/BV1bP41177cf')}>填入 B 站合集示例</Button></section>}
    {data?.loading&&!data.main&&<section><Spin/> 正在读取视频和合集…</section>}
    {data?.main&&<>
      <section className="video-main">
        <Checkbox checked={ids.includes(data.main.id)} onChange={()=>toggle(data.main!.id)} aria-label="选择原视频"/>
        <div><small>原视频　·　<a href={data.profile} target="_blank" rel="noreferrer">{data.author}</a></small>
        <h2><a href={data.main.url} target="_blank" rel="noreferrer">{data.main.title}</a></h2>
        <small>{duration(data.main.duration)}　点赞 {number(data.main.likes)}　播放 {number(data.main.views)}</small></div>
        <Button loading={busy} onClick={()=>submit('run',[data.main!.id])}>仅提取这条</Button>
      </section>
      <section className="video-board">
        <div className="video-tabs">{options.map(t=><button key={t} onClick={()=>{setTab(t);setFilter('');setLimit(20)}} aria-pressed={tab===t}>{t} <small>{t==='合集'?data.season.length:t==='作者作品'?data.works.length:t==='分 P'?data.parts.length:data.jobs.length}</small></button>)}</div>
        {tab==='提取结果'?<>{!data.jobs.length&&<Empty description="还没有提取任务"/>}
          {data.jobs.map(j=><article key={j.item.id}><b>{j.item.title}</b>
            <p>{running(j)&&<Spin size="small"/>} {j.method}　{j.status}　{j.saved&&<a href={j.saved} target="_blank" rel="noreferrer">查看归档 ↗</a>}
            {!running(j)&&!j.saved&&<Button size="small" onClick={()=>submit('run',[j.item.id])}>重试</Button>}</p>
            {j.summary&&<Typography.Paragraph copyable style={{whiteSpace:'pre-wrap'}}>{j.summary}</Typography.Paragraph>}
            {j.text&&<details><summary>展开转写原文 · {j.text.length} 字</summary><Typography.Paragraph copyable style={{whiteSpace:'pre-wrap'}}>{j.text}</Typography.Paragraph></details>}
          </article>)}</>:<>
          <div className="video-tools">
            {author?<Segmented value={sort} onChange={setSort} options={[{label:'点赞最高',value:'likes'},{label:'播放最多',value:'views'}]}/>:<b>{tab==='分 P'?'视频分段':data.collection}</b>}
            <Input style={{width:170}} value={filter} allowClear placeholder="筛选标题" onChange={e=>setFilter(e.target.value)}/>
          </div>
          {author&&<p className="video-note">{data.loading?'正在补充作品…':data.complete?'已覆盖公开投稿':'仅显示已读样本，未覆盖全部投稿'}　主页 {data.total??'未知'} 条 · 已读 {data.works.length} 条 · 有点赞数 {data.works.filter(v=>v.likes!=null).length} 条</p>}
          <div className="video-line video-columns"><span/><span>标题</span><span>时长</span><span>点赞</span><span>播放</span></div>
          {shown.slice(0,limit).map((v,n)=><label key={v.id} className={'video-line '+(ids.includes(v.id)?'picked':'')}>
            <Checkbox checked={ids.includes(v.id)} disabled={ids.length>=10&&!ids.includes(v.id)} onChange={()=>toggle(v.id)}/>
            <span><small>{n+1}　</small><a href={v.url} target="_blank" rel="noreferrer">{v.title}</a></span><span>{duration(v.duration)}</span><span>{number(v.likes)}</span><span>{number(v.views)}</span>
          </label>)}
          {!shown.length&&<Empty description={data.loading?'正在读取…':'暂无匹配作品'}/>}
          {shown.length>limit&&<Button block type="text" onClick={()=>setLimit(limit+40)}>显示更多（剩余 {shown.length-limit} 条）</Button>}
        </>}
      </section>
      {tab!=='提取结果'&&<footer><div>已选 <b>{ids.length}</b> / 10</div>
        <Button type="text" onClick={()=>setIds([])}>清空</Button>
        <Button onClick={()=>setIds(shown.filter(v=>!author||v[sort]!=null).slice(0,10).map(v=>v.id))}>选前 10 条</Button>
        <Button type="primary" loading={busy} disabled={!ids.length} onClick={()=>submit('run')}>转写并总结</Button>
      </footer>}
    </>}
  </div></div>
}
