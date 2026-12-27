const fallback='请使用本机 GPM读取 PDF，或粘贴文档文字。'
export async function readPdf(file:File,signal:AbortSignal){
 if(!file.size)throw Error('PDF 文件为空，请重新选择。')
 if(file.size>16*1024*1024)throw Error('PDF 不能超过 16 MB，请拆分后再导入。')
 if(!['127.0.0.1','localhost','[::1]'].includes(location.hostname)||!/^https?:$/.test(location.protocol))throw Error(fallback)
 if(!(await file.slice(0,1024).text()).includes('%PDF-'))throw Error('未识别到 PDF 文件头，请检查文件格式。')
 const response=await fetch('/api/blue/local/read-pdf',{
  method:'POST',headers:{'Content-Type':'application/pdf','X-Lab-Local':'1'},
  body:file,signal,mode:'same-origin',redirect:'error',credentials:'omit'
 }).catch(()=>{throw Error(fallback)})
 const data=await response.json().catch(()=>null)
 if(typeof data?.error==='string'&&data.error)throw Error(data.error.slice(0,240)+' 请检查文件或粘贴文字。')
 if(!response.ok||typeof data?.text!=='string'||!Number.isInteger(data.pages)||data.pages<1)throw Error(fallback)
 if(!data.text.trim()||data.text.includes('\0'))throw Error('未提取到有效文字。扫描件请先识别文字后粘贴。')
 return {text:data.text as string,pages:data.pages as number}
}
