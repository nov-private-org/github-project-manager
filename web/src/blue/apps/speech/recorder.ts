import { useEffect, useRef, useState } from 'react'

export function useRecorder(onDone:(i:number,url:string,seconds:string,blob:Blob)=>void){
  const [active,setActive]=useState<number|null>(null)
  const [elapsed,setElapsed]=useState(0)
  const [ready,setReady]=useState(false)
  const [error,setError]=useState('')
  const session=useRef<{rec?:MediaRecorder,timer?:number} | undefined>(undefined)
  const urls=useRef(new Map<number,string>())
  function remove(i:number){
    const url=urls.current.get(i)
    if(url) URL.revokeObjectURL(url)
    urls.current.delete(i)
  }
  function cancel(){
    const s=session.current
    session.current=undefined
    clearInterval(s?.timer)
    s?.rec?.stream.getTracks().forEach(t=>t.stop())
    if(s?.rec?.state==='recording') s.rec.stop()
    setReady(false)
    setActive(null)
    setError('')
  }
  useEffect(()=>{
    window.addEventListener('pagehide',cancel)
    return ()=>{
      window.removeEventListener('pagehide',cancel)
      cancel()
      remove(0)
      remove(1)
    }
  },[])
  async function start(i:number){
    if(session.current) return
    const s:{rec?:MediaRecorder,timer?:number}={}
    session.current=s
    setActive(i)
    setElapsed(0)
    setError('')
    let stream:MediaStream|undefined
    function fail(){
      stream?.getTracks().forEach(t=>t.stop())
      if(session.current!==s)return
      cancel()
      setError('录音失败，请检查麦克风权限、设备和浏览器支持。也可以直接填写文本与秒数。')
    }
    try{
      stream=await navigator.mediaDevices.getUserMedia({audio:true})
      if(session.current!==s){stream.getTracks().forEach(t=>t.stop());return}
      const rec=s.rec=new MediaRecorder(stream)
      const chunks:Blob[]=[]
      rec.ondataavailable=e=>{if(e.data.size)chunks.push(e.data)}
      rec.onerror=fail
      const began=performance.now()
      rec.onstop=()=>{
        if(session.current!==s)return
        if(!chunks.length){fail();return}
        const blob=new Blob(chunks,{type:rec.mimeType})
        const url=URL.createObjectURL(blob)
        remove(i)
        urls.current.set(i,url)
        cancel()
        onDone(i,url,String(Math.max(1,Math.round((performance.now()-began)/1000))),blob)
      }
      rec.start()
      setReady(true)
      s.timer=window.setInterval(()=>{
        const time=Math.floor((performance.now()-began)/1000)
        setElapsed(time)
        if(time>=600 && rec.state==='recording') rec.stop()
      },250)
    }catch{fail()}
  }
  return {active,ready,elapsed,error,start,cancel,remove,stop:()=>{
    const rec=session.current?.rec
    if(rec?.state==='recording')rec.stop()
  }}
}
