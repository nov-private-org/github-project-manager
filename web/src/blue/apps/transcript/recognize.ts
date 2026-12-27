import sample from './sample.wav'
import { parse } from './cues'

export function localOnly() {
  return ['127.0.0.1','localhost'].includes(location.hostname) && ['http:','https:'].includes(location.protocol)
}

export async function recognize(media: File|'sample', duration:number, signal:AbortSignal) {
  if (!localOnly()) throw Error('请在 localhost 或 127.0.0.1 打开工作台')
  if (duration>1800000) throw Error('媒体超过 30 分钟')
  const options:RequestInit = {signal, mode:'same-origin', credentials:'omit', redirect:'error', referrerPolicy:'no-referrer',cache:'no-store'}
  let body:Blob
  if(media==='sample'){
    const asset = await fetch(sample,options)
    if(!asset.ok) throw Error('无法读取内置样例')
    body = await asset.blob()
  }else body = media
  if(!body.size || body.size>150*1024*1024) throw Error('请使用非空且不超过 150 MiB 的文件')
  const response=await fetch('/api/blue/local/transcribe',{
    ...options, method:'POST', body,
    headers:{'X-Lab-Local':'1','Content-Type':'application/octet-stream'}
  })
  const data = await response.json().catch(()=>null)
  if(typeof data?.error==='string') throw Error(data.error.slice(0,180))
  if(!response.ok || typeof data?.srt!=='string') throw Error('本机服务不可用或返回格式有误')
  return parse(data.srt,'srt')
}
