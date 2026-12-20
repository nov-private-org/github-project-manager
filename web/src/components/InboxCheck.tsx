import {useEffect,useState,useRef} from 'react'
import {Button} from 'antd'
import {SyncOutlined} from '@ant-design/icons'

type Status={recent?:{at:number;kind:string;stage:string}[];local:boolean;time?:string;queued?:boolean;offline?:boolean;running?:boolean;failed?:boolean;
  added?:number;recorded?:number;pending?:number;retry?:number;distilled?:number;synced?:number}

export default function InboxCheck({request}:{request:<T>(action:string,params:object)=>Promise<T>}){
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
    :starting||data?.running?'正在检查并蒸馏…':data?.failed?'上次检查异常，已保留进度':data?.time?
      data.time.replace('T',' ')+' · 新增 '+(data.added??0)+' 条':'等待首次检查'
  return <section className="vp-inbox">
    <div><strong>灵感收件箱</strong> <span role="status">{line}</span>
      {data?.offline&&!data.queued&&<span> · Mac 暂未同步</span>}
      {data?.recorded!=null&&<div>已记录 {data.recorded} 条消息　待处理 {data.pending} 条（含重试 {data.retry} 条）　已蒸馏 {data.distilled} 篇　私仓已同步 {data.synced} 篇</div>}
      {!!data?.recent?.length&&<details open><summary>最近 {data.recent.length} 条消息</summary>
        {data.recent.map((r,i)=><div key={i}>{new Date(r.at).toLocaleString('zh-CN')}　{r.kind}　
          <b style={{color:r.stage==='待重试'?'#a44b12':'#17694c'}}>{r.stage}</b></div>)}
      </details>}
    </div>
    <Button icon={<SyncOutlined/>} loading={!!busy} onClick={()=>update(true)}>{busy?'检查中':'立即检查'}</Button>
  </section>
}
