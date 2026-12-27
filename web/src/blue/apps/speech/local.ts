export function parseSrt(source:string){
  return source.replace(/^\uFEFF/,'').replace(/\r\n?/g,'\n').trim().split(/\n[ \t]*\n+/).flatMap(block=>{
    const lines=block.split('\n')
    if(/^\d+$/.test(lines[0].trim()))lines.shift()
    if(!/^\s*\d{2}:\d{2}:\d{2}[,.]\d{3}\s*-->\s*\d{2}:\d{2}:\d{2}[,.]\d{3}/.test(lines[0]??''))return []
    return lines.slice(1).map(line=>line.trim()).filter(Boolean)
  }).join('\n')
}

export function canTranscribe(host:string,size:number,seconds:number){
  return ['127.0.0.1','localhost'].includes(host)&&size>0&&size<=150*1024*1024&&seconds>0&&seconds<=1800
}

export async function transcribe(blob:Blob,seconds:number,signal:AbortSignal){
  if(!canTranscribe(location.hostname,blob.size,seconds))throw Error('invalid recording')
  const response=await fetch(new URL('/api/blue/local/transcribe',location.origin),{
    method:'POST',body:blob,signal,mode:'same-origin',credentials:'omit',redirect:'error',
    referrerPolicy:'no-referrer',cache:'no-store',
    headers:{'X-Lab-Local':'1','Content-Type':'application/octet-stream'}
  })
  if(!response.ok)throw Error('service unavailable')
  const data=await response.json()
  if(data?.error||typeof data?.srt!=='string')throw Error('invalid result')
  return parseSrt(data.srt)
}
