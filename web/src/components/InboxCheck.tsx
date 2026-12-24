import {useEffect,useState,useRef} from 'react'
import {Button,Image,Tag} from 'antd'
import {SyncOutlined} from '@ant-design/icons'

type Stats={raw?:{unprocessed?:number;grouped?:number;collected?:number;dismissed?:number;in_tasks?:number;landed?:number;total?:number};modules?:{unprocessed?:number;processed?:number;archived?:number;total?:number}}
type Recent={id?:string;at:number;kind:string;stage:string;retryAt?:number;text?:string;urls?:string[];thumbs?:string[];images?:string[];active?:boolean;
  module_id?:string|null;module_title?:string|null;triage_status?:string;handling_state?:string}
type Status={step?:string;recent?:Recent[];local:boolean;time?:string;queued?:boolean;offline?:boolean;running?:boolean;failed?:boolean;
  added?:number;recorded?:number;pending?:number;retry?:number;distilled?:number;synced?:number;stats?:Stats}

const STATUS_META:Record<string,{label:string;color:string;group:'unprocessed'|'processed'}> = {
  landed:{label:'已落地',color:'green',group:'processed'},
  draft_pending:{label:'草稿待审',color:'orange',group:'processed'},
  in_progress:{label:'进行中',color:'processing',group:'processed'},
  collected:{label:'已收藏',color:'cyan',group:'processed'},
  dismissed:{label:'已丢弃',color:'default',group:'processed'},
  grouped:{label:'已归模块',color:'blue',group:'unprocessed'},
  unprocessed:{label:'未处理',color:'default',group:'unprocessed'},
}
function messageState(r:Recent){
  if(r.triage_status && STATUS_META[r.triage_status]) return STATUS_META[r.triage_status]
  if(r.handling_state && STATUS_META[r.handling_state]) return STATUS_META[r.handling_state]
  if(r.module_id) return STATUS_META.grouped
  return STATUS_META.unprocessed
}

export default function InboxCheck({request,hideCheckButton}:{request:<T>(action:string,params:object)=>Promise<T>;hideCheckButton?:boolean}){
  const [tasks,setTasks]=useState(false)
  const [filter,setFilter]=useState<'all'|'unprocessed'|'processed'>('all')
  const [data,setData]=useState<Status>()
  const [error,setError]=useState(false)
  const [starting,setStarting]=useState(false)
  const sequence=useRef(0)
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
  const rows=baseRows.filter(r=>{
    if(filter==='all')return true
    const group=messageState(r).group
    return filter==='unprocessed'?group==='unprocessed':group==='processed'
  })
  const current=recent.find(r=>r.active)
  const rawStats=data?.stats?.raw
  const modStats=data?.stats?.modules
  return <section className="fi">
    <div className="fi-card">
      <div className="fi-tools"><span role="status">{line}{data?.offline&&!data.queued&&' · Mac 暂未同步'}</span>
        {!hideCheckButton&&<Button type="primary" icon={<SyncOutlined/>} loading={!!busy} onClick={()=>update(true)}>{busy?'检查中':'立即检查'}</Button>}</div>
      {current&&<button className="fi-now" onClick={()=>setTasks(current.kind==='视频补证')}>当前 · {current.kind}　{current.urls?.[0]||current.text||new Date(current.at).toLocaleTimeString('zh-CN')}</button>}
      <div className="fi-stats">{[['已记录',data?.recorded],['首次处理',data?.pending==null?undefined:Math.max(0,data.pending-(data.retry||0))],['待重试',data?.retry],['已蒸馏',data?.distilled],['已同步',data?.synced]].map(([name,num])=>
        <div key={name}><small>{name}</small><strong>{num??'—'}</strong></div>)}
        {rawStats&&<div><small>原始未处理</small><strong>{(rawStats.unprocessed??0)+(rawStats.grouped??0)}</strong></div>}
        {rawStats&&<div><small>原始已处理</small><strong>{(rawStats.collected??0)+(rawStats.dismissed??0)+(rawStats.in_tasks??0)+(rawStats.landed??0)}</strong></div>}
        {modStats&&<div><small>模块未处理/已处理</small><strong>{modStats.unprocessed??0} / {modStats.processed??0}</strong></div>}
      </div>
    </div>
    <div className="fi-tabs">
      <button aria-pressed={!tasks} onClick={()=>setTasks(false)}>最近消息 {messages.length}</button>
      <button aria-pressed={tasks} onClick={()=>setTasks(true)}>视频任务 {videos.length}</button>
      <span className="fi-filter" role="group" aria-label="消息处理状态筛选">
        {([['all','全部'],['unprocessed','未处理'],['processed','已处理']] as const).map(([key,label])=>
          <button key={key} aria-pressed={filter===key} onClick={()=>setFilter(key)}>{label}</button>)}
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
