import {useEffect,useState,useRef} from 'react'
import {Button,Image} from 'antd'
import {SyncOutlined} from '@ant-design/icons'

type Status={step?:string;recent?:{at:number;kind:string;stage:string;retryAt?:number;text?:string;urls?:string[];thumbs?:string[];images?:string[];active?:boolean}[];local:boolean;time?:string;queued?:boolean;offline?:boolean;running?:boolean;failed?:boolean;
  added?:number;recorded?:number;pending?:number;retry?:number;distilled?:number;synced?:number}

export default function InboxCheck({request}:{request:<T>(action:string,params:object)=>Promise<T>}){
  const [tasks,setTasks]=useState(false)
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
  const rows=tasks?videos:messages
  const current=recent.find(r=>r.active)
  return <section className="fi">
    <div className="fi-card">
      <div className="fi-tools"><span role="status">{line}{data?.offline&&!data.queued&&' · Mac 暂未同步'}</span>
        <Button type="primary" icon={<SyncOutlined/>} loading={!!busy} onClick={()=>update(true)}>{busy?'检查中':'立即检查'}</Button></div>
      {current&&<button className="fi-now" onClick={()=>setTasks(current.kind==='视频补证')}>当前 · {current.kind}　{current.urls?.[0]||current.text||new Date(current.at).toLocaleTimeString('zh-CN')}</button>}
      <div className="fi-stats">{[['已记录',data?.recorded],['首次处理',data?.pending==null?undefined:Math.max(0,data.pending-(data.retry||0))],['待重试',data?.retry],['已蒸馏',data?.distilled],['已同步',data?.synced]].map(([name,num])=>
        <div key={name}><small>{name}</small><strong>{num??'—'}</strong></div>)}</div>
    </div>
    <div className="fi-tabs"><button aria-pressed={!tasks} onClick={()=>setTasks(false)}>最近消息 {messages.length}</button>
      <button aria-pressed={tasks} onClick={()=>setTasks(true)}>视频任务 {videos.length}</button>
      <a href="#archive/feishu/all">查看飞书视频归档 →</a></div>
    <div className="fi-card"><Image.PreviewGroup>
      {rows.map((r,i)=><article key={r.at+'-'+i} className={r.active?'fi-active':''}>
        <div className="fi-info"><b>{tasks?'视频':r.kind}</b><time>{new Date(r.at).toLocaleString('zh-CN',{hour12:false})}</time>
          <span data-stage={r.stage}>{r.active?'处理中':r.stage}</span></div>
        {!!r.text&&<p>{r.text}</p>}
        {!!r.retryAt&&!r.active&&<small>{r.retryAt>Date.now()?'最早 '+new Date(r.retryAt).toLocaleString('zh-CN',{hour12:false})+' 后重试':'已到重试时间，等待检查'}</small>}
        {!!r.thumbs?.length&&<div className="fi-photos">{r.thumbs.map((img,j)=>
          <Image key={j} width={108} height={108} alt={'消息图片 '+(j+1)} src={'data:image/jpeg;base64,'+img}/>)}</div>}
        {!!r.images?.length&&<div className="fi-photos">{r.images.map((src,j)=><Image key={j} width={108} height={108} alt={'云端收件图片 '+(j+1)} src={src}/>)}</div>}
        {r.kind==='图片'&&!r.thumbs?.length&&!r.images?.length&&<small>图片尚未下载到云端收件目录</small>}
        {r.urls?.map((url,j)=><a className="fi-url" key={j} href={url} target="_blank" rel="noreferrer">{r.urls!.length>1?(j+1)+'. ':''}{url}</a>)}
      </article>)}
      {!rows.length&&<p className="fi-empty">{data?tasks?'最近没有视频任务':'最近没有消息':error?'请重新检查':'正在读取收件箱…'}</p>}
    </Image.PreviewGroup></div>
  </section>
}
