import {useEffect,useState,useRef} from 'react'
import {Button,Image,Tag} from 'antd'
import {SyncOutlined} from '@ant-design/icons'
import {v2Req, type Stats} from '../v2'

type Recent={id?:string;at:number;kind:string;stage:string;retryAt?:number;text?:string;urls?:string[];thumbs?:string[];images?:string[];active?:boolean;
  module_id?:string|null;module_title?:string|null;triage_status?:string;handling_state?:string}
type Status={step?:string;recent?:Recent[];local:boolean;time?:string;queued?:boolean;offline?:boolean;running?:boolean;failed?:boolean;
  added?:number;recorded?:number;pending?:number;retry?:number;distilled?:number;synced?:number;stats?:Stats}
type Filter='all'|'unprocessed'|'grouped'|'processed'

const STATUS_META:Record<string,{label:string;color:string}> = {
  landed:{label:'已落地',color:'green'},
  draft_pending:{label:'草稿待审',color:'orange'},
  in_progress:{label:'进行中',color:'processing'},
  collected:{label:'已收藏',color:'cyan'},
  dismissed:{label:'已丢弃',color:'default'},
  grouped:{label:'已归模块',color:'blue'},
  unprocessed:{label:'未处理',color:'default'},
}
function messageState(r:Recent){
  if(r.triage_status && STATUS_META[r.triage_status]) return {...STATUS_META[r.triage_status],state:r.triage_status}
  if(r.handling_state && STATUS_META[r.handling_state]) return {...STATUS_META[r.handling_state],state:r.handling_state}
  if(r.module_id) return {...STATUS_META.grouped,state:'grouped'}
  return {...STATUS_META.unprocessed,state:'unprocessed'}
}
function groupOf(r:Recent):Exclude<Filter,'all'>{
  const s=messageState(r).state
  return s==='unprocessed'||s==='grouped'?s:'processed'
}

export default function InboxCheck({request,hideCheckButton}:{request:<T>(action:string,params:object)=>Promise<T>;hideCheckButton?:boolean}){
  const [tasks,setTasks]=useState(false)
  const [filter,setFilter]=useState<Filter>('all')
  const [data,setData]=useState<Status>()
  const [stats,setStats]=useState<Stats|null>(null)
  const [error,setError]=useState(false)
  const [starting,setStarting]=useState(false)
  const sequence=useRef(0)
  useEffect(()=>{
    const load=()=>void v2Req<Stats>('/api/v2/stats').then(setStats).catch(()=>{})
    load()
    const t=setInterval(load,30000)
    return ()=>clearInterval(t)
  },[])
  async function update(start=false){
    const id=++sequence.current
    if(start)setStarting(true)
    try{
      const next=await request<Status>(start?'inboxCheck':'inboxStatus',{})
      if(start&&next.local)await new Promise(resolve=>setTimeout(resolve,1100))
      const result=start&&next.local?await request<Status>('inboxStatus',{}):next
      if(sequence.current===id){setData(result);setError(false)}
    }catch{if(sequence.current===id)setError(true)}
    finally{if(start)setStarting(false)}
  }
  useEffect(()=>{
    function openCard(){
      if(location.hash!=='#check-inbox'||document.hidden||window.top!==window)return
      if(document.referrer&&!/^(localhost|127\.0\.0\.1|gpm\.quads\.ltd|(.+\.)?feishu\.cn)$/.test(new URL(document.referrer).hostname))return
      history.replaceState(null,'',location.pathname+location.search+'#inbox')
      void update(true)
    }
    openCard()
    window.addEventListener('hashchange',openCard)
    document.addEventListener('visibilitychange',openCard)
    return ()=>{
      window.removeEventListener('hashchange',openCard)
      document.removeEventListener('visibilitychange',openCard)
    }
  },[])
  const busy=starting||data?.running||data?.queued&&!data.offline
  useEffect(()=>{
    if(starting||!data&&sequence.current>0&&!error)return
    const timer=setTimeout(()=>update(),!data&&!error?0:busy?4000:30000)
    return ()=>clearTimeout(timer)
  },[data,starting,error,busy])
  const line=error?'检查服务暂不可用，请重试':data?.queued?(data.offline?'等待 Mac 上线':'已排队，等待 Mac 接收（约 2 分钟）')
    :starting||data?.running?(data?.step||'正在检查新消息…'):data?.failed?'上次检查异常，已保留进度':data?.time?
      data.time.replace('T',' ')+' · 新增 '+(data.added??0)+' 条':'等待首次检查'
  const recent=data?.recent||[]
  const videos=recent.filter(r=>r.kind==='视频补证')
  const messages=recent.filter(r=>r.kind!=='视频补证')
  const baseRows=tasks?videos:messages
  const counts={
    all:baseRows.length,
    unprocessed:baseRows.filter(r=>groupOf(r)==='unprocessed').length,
    grouped:baseRows.filter(r=>groupOf(r)==='grouped').length,
    processed:baseRows.filter(r=>groupOf(r)==='processed').length,
  }
  const rows=filter==='all'?baseRows:baseRows.filter(r=>groupOf(r)===filter)
  const current=recent.find(r=>r.active)
  const rawStats=stats?.raw
  const modStats=stats?.modules
  const rawUnprocessed=(rawStats?.unprocessed??0)+(rawStats?.grouped??0)
  const rawHandled=(rawStats?.collected??0)+(rawStats?.dismissed??0)+(rawStats?.in_tasks??0)+(rawStats?.landed??0)
  const modHandled=(modStats?.processed??0)+(modStats?.archived??0)
  return <section className="fi">
    <div className="fi-card">
      <div className="fi-tools"><span role="status">{line}{data?.offline&&!data.queued&&' · Mac 暂未同步'}</span>
        {!hideCheckButton&&<Button type="primary" icon={<SyncOutlined/>} loading={!!busy} onClick={()=>update(true)}>{busy?'检查中':'立即检查'}</Button>}</div>
      {current&&<button className="fi-now" onClick={()=>setTasks(current.kind==='视频补证')}>当前 · {current.kind}　{current.urls?.[0]||current.text||new Date(current.at).toLocaleTimeString('zh-CN')}</button>}
      {rawStats&&<div className="fi-stats">
        <div><small>原始消息</small><strong>{rawStats.total??0}</strong><small>未处理 {rawUnprocessed} · 已处理 {rawHandled}</small></div>
        {modStats&&<div><small>灵感模块</small><strong>{modStats.total??0}</strong><small>未处理 {modStats.unprocessed??0} · 已处理 {modHandled} · 不考虑 {modStats.dismissed??0}</small></div>}
        {!!data?.retry&&<div><small>待重试</small><strong>{data.retry}</strong></div>}
      </div>}
    </div>
    <div className="fi-tabs">
      <button aria-pressed={!tasks} onClick={()=>setTasks(false)}>最近消息 {messages.length}</button>
      <button aria-pressed={tasks} onClick={()=>setTasks(true)}>视频任务 {videos.length}</button>
      <span className="fi-filter" role="group" aria-label="消息处理状态筛选">
        {([['all','全部'],['unprocessed','未处理'],['grouped','已归模块'],['processed','已处理']] as const).map(([key,label])=>
          <button key={key} aria-pressed={filter===key} onClick={()=>setFilter(key)}>{label} {counts[key]}</button>)}
      </span>
      <a href="/video#archive/feishu/all">查看飞书视频归档 →</a></div>
    <div className="fi-card"><Image.PreviewGroup>
      {rows.map((r,i)=>{
        const st=messageState(r)
        return <article key={(r.id||'')+'-'+r.at+'-'+i} className={r.active?'fi-active':''}>
        <div className="fi-info"><b>{tasks?'视频':r.kind}</b><time>{new Date(r.at).toLocaleString('zh-CN',{hour12:false})}</time>
          <span data-stage={r.stage}>{r.active?'处理中':r.stage}</span>
          <Tag color={st.color} style={{marginInlineStart:6}}>{st.label}</Tag>
          {r.module_id&&<a href={'/ideas?module='+encodeURIComponent(r.module_id)} style={{fontSize:12}} title={r.module_title||'查看所属模块'}>模块：{r.module_title?r.module_title.slice(0,18):r.module_id.slice(0,8)} →</a>}
        </div>
        {!!r.text&&<p>{r.text}</p>}
        {!!r.retryAt&&!r.active&&<small>{r.retryAt>Date.now()?'最早 '+new Date(r.retryAt).toLocaleString('zh-CN',{hour12:false})+' 后重试':'已到重试时间，等待检查'}</small>}
        {!!r.thumbs?.length&&<div className="fi-photos">{r.thumbs.map((img,j)=>
          <Image key={j} width={108} height={108} alt={'消息图片 '+(j+1)} src={'data:image/jpeg;base64,'+img}/>)}</div>}
        {!!r.images?.length&&<div className="fi-photos">{r.images.map((src,j)=><Image key={j} width={108} height={108} alt={'云端收件图片 '+(j+1)} src={src}/>)}</div>}
        {r.kind==='图片'&&!r.thumbs?.length&&!r.images?.length&&<small>图片尚未下载到云端收件目录</small>}
        {r.urls?.map((url,j)=><a className="fi-url" key={j} href={url} target="_blank" rel="noreferrer">{r.urls!.length>1?(j+1)+'. ':''}{url}</a>)}
      </article>})}
      {!rows.length&&<p className="fi-empty">{data?tasks?'最近没有视频任务':filter==='all'?'最近没有消息':'当前筛选下没有消息':error?'请重新检查':'正在读取收件箱…'}</p>}
    </Image.PreviewGroup></div>
  </section>
}
