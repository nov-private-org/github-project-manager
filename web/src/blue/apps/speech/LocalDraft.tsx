import {useEffect,useRef,useState} from 'react'
import {FileText} from '../../icons'
import {canTranscribe,transcribe} from './local'

type Props={
  blob:Blob,seconds:number,name:string,busy:boolean,
  lock:(locked:boolean)=>void,receive:(text:string)=>void
}

export default function LocalDraft({blob,seconds,name,busy,lock,receive}:Props){
  const [working,setWorking]=useState(false)
  const [message,setMessage]=useState('')
  const request=useRef<AbortController|null>(null)
  function cancel(){
    request.current?.abort()
    request.current=null
    setWorking(false)
    lock(false)
    setMessage('已取消，仍可手填。')
  }
  useEffect(()=>{
    const leave=()=>{if(request.current)cancel()}
    window.addEventListener('pagehide',leave)
    return ()=>{
      window.removeEventListener('pagehide',leave)
      request.current?.abort()
    }
  },[])
  async function run(){
    if(busy||request.current||!confirm('仅将「'+name+'」这段录音交给本机服务转写？不会发送文本，已有文字会保留。'))return
    const controller=new AbortController()
    request.current=controller
    lock(true)
    setWorking(true)
    setMessage('本机转写中，可继续编辑…')
    const timeout=window.setTimeout(()=>{
      cancel()
      setMessage('本机转写超时，可重试或手填。')
    },600000)
    controller.signal.addEventListener('abort',()=>clearTimeout(timeout),{once:true})
    try{
      const text=await transcribe(blob,seconds,controller.signal)
      if(controller.signal.aborted)return
      if(text)receive(text)
      setMessage(text?'请回听核对转写稿。':'未识别到有效字幕，请手填或重试。')
    }catch{
      if(!controller.signal.aborted)setMessage('本机转写失败，请检查服务后重试，或直接手填。')
    }finally{
      clearTimeout(timeout)
      if(request.current===controller){
        request.current=null
        lock(false)
        setWorking(false)
      }
    }
  }
  if(!canTranscribe(location.hostname,blob.size,seconds))return <small>仅本机可转写 150 MiB、30 分钟以内的录音，可手填。</small>
  return <div className="sp-asr">
    {working?<button onClick={cancel}>取消转写</button>:
      <button disabled={busy} onClick={run}><FileText/>本机转写</button>}
    <small role="status">{message}</small>
  </div>
}
