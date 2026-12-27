const fallback='PDF 仅支持本机 GPM，云端请粘贴文字。'
export async function readPdf(file:File,signal:AbortSignal){
  if(!file.size || file.size>16*1024*1024)throw Error('请选择非空且不超过 16 MB 的 PDF。')
  if(!['127.0.0.1','localhost','[::1]'].includes(location.hostname))throw Error(fallback)
  let response:Response
  try{
    response=await fetch('/api/blue/local/read-pdf',{method:'POST',headers:{'Content-Type':'application/pdf','X-Lab-Local':'1'},body:file,signal,redirect:'error',mode:'same-origin',credentials:'omit'})
  }catch{throw Error(fallback)}
  const data=await response.json().catch(()=>null)
  if(typeof data?.error==='string')throw Error(data.error.slice(0,180)+' 请尝试粘贴文字。')
  if(!response.ok || typeof data?.text!=='string' || !Number.isInteger(data.pages))throw Error(fallback)
  if(!data.text.trim())throw Error('没有可提取文字，不支持扫描件 OCR，请粘贴文字。')
  return {text:data.text as string,pages:data.pages as number}
}
