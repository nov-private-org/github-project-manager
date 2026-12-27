import Inquiry from './Inquiry'
import {useEffect,useMemo,useRef,useState, type ReactNode} from 'react'
import {FileText, FileUp, Pencil, Plus, Download, CheckCheck, ListChecks, CircleCheck, MessagesSquare, NotebookPen, ArrowUpRight, X, LockKeyhole, Copy, CalendarDays, UserRound, Trash2, TriangleAlert, Check, ArrowLeftRight, Save, RotateCcw, Send, ChevronRight, ArrowUp, ArrowDown} from '../../icons'
import {useHandoff,sendTo} from '../../src/bridge'
import {readPdf} from "./pdf"
import {transferText,revise,move,createDoc,groups,pieces,compare,markdown,sensitive,type Doc,type Item,type Kind} from './model'
import './minutes.css'

const key='bol:minutes:draft-v1'
const limit=60000
const labels=['会议决定','争议与待确认','行动清单','其他记录']
const symbols=[CircleCheck,MessagesSquare,ListChecks,NotebookPen]
let session:Doc|undefined
function initial(){
 if(session)return session
 try{
  const d=JSON.parse(localStorage.getItem(key)||'null')
  if(d&&typeof d.title==='string'&&typeof d.source==='string'&&d.source.length<=limit&&Array.isArray(d.items)&&d.items.every((t:Item)=>t&&Number.isInteger(t.id)&&Number.isInteger(t.line)&&groups.includes(t.kind)&&[t.text,t.owner,t.due,t.raw].every(x=>typeof x==='string')))return d as Doc
 }catch{/* Storage may be disabled. */}
 return createDoc()
}
function Marked({text}:{text:string}){
 return <>{pieces(text).map((x,i)=>i%2?<mark key={i}>{x}</mark>:x)}</>
}
function Modal({title,close,children}:{title:string,close:()=>void,children:ReactNode}){
 const ref=useRef<HTMLDialogElement>(null)
 useEffect(()=>{const d=ref.current!;d.showModal();return ()=>d.close()},[])
 return <dialog ref={ref} aria-label={title} onCancel={close}>
  <header><strong>{title}</strong><button className="icon" aria-label="关闭" onClick={close}><X/></button></header>
  {children}
 </dialog>
}
type Mode='input'|'edit'|'export'|'clear'|'rename'|'save'|'share'|''
export default function App(){
 const incoming=useHandoff()
 const [fair,setFair]=useState(false)
 const [doc,setDoc]=useState<Doc>(initial)
 const [stored,setStored]=useState(()=>{try{return !!localStorage.getItem(key)}catch{return false}})
 const [mode,setMode]=useState<Mode>('')
 const [editing,setEditing]=useState<Item>()
 const [title,setTitle]=useState('')
 const [revising,setRevising]=useState(false)
 const [source,setSource]=useState('')
 const [tab,setTab]=useState<'notes'|'audit'|'source'>('notes')
 const [selected,setSelected]=useState<number>()
 const [issuesOnly,setIssuesOnly]=useState(false)
 const [quotes,setQuotes]=useState(false)
 const [target,setTarget]=useState('prompt')
 const [transfer,setTransfer]=useState('')
 const [safe,setSafe]=useState(false)
 const [msg,setMsg]=useState('')
 const [error,setError]=useState('')
 const file=useRef<HTMLInputElement>(null)
 const root=useRef<HTMLDivElement>(null)
 const read=useRef(0)
 const request=useRef<AbortController|null>(null)
 const [reading,setReading]=useState(false)
 const [pages,setPages]=useState(0)
 useEffect(()=>()=>request.current?.abort(),[])
 function cancelRead(){read.current++;request.current?.abort();request.current=null;setReading(false);setPages(0)}
 const focused=doc.items.find(t=>t.id===selected)
 const rows=useMemo(()=>doc.items.flatMap(item=>compare(item).map(r=>({...r,item}))),[doc])
 const problems=rows.filter(r=>r.before!==r.after)
 const bad=new Set(problems.map(r=>r.item.id))
 const empty=!doc.items.length
 const md=mode==='export'?markdown(doc,quotes):''
 const lines=useMemo(()=>doc.source.split('\n'),[doc.source])
 useEffect(()=>{session=doc},[doc])
 useEffect(()=>{if(!msg)return;const timer=setTimeout(()=>setMsg(''),3000);return ()=>clearTimeout(timer)},[msg])
 function open(m:Mode){cancelRead();setError('');setMsg('');setMode(m)}
 function close(){open('');setEditing(undefined);setSource('');setTitle('');setTransfer('');setSafe(false)}
 function input(value='',name='',revision=false){setRevising(revision);setSource(value);setTitle(name);open('input')}
 function replace(d:Doc){
  try{if(stored)localStorage.removeItem(key)}catch{setError('无法删除本机旧稿，请检查浏览器存储权限。');return}
  setStored(false);setDoc(d);setTab('notes');setIssuesOnly(false);setSelected(undefined);close()
 }
 function update(item:Item){setDoc({...doc,items:doc.items.map(t=>t.id===item.id?item:t)})}
 function locate(t:Item,where:'source'|'notes'){
  setSelected(t.id)
  if(where==='notes'||matchMedia('(max-width: 850px)').matches)setTab(where)
  requestAnimationFrame(()=>root.current?.querySelector('[data-'+where+'="'+(where==='source'?t.line:t.id)+'"]')?.scrollIntoView({block:'nearest'}))
 }
 function edit(t:Item){
  if(matchMedia('(max-width: 850px)').matches)setSelected(t.id)
  else locate(t,'source')
  setEditing(t);open('edit')
 }
 async function load(f:File){
  cancelRead();setError('')
  const id=read.current
  if(/\.pdf$/i.test(f.name)){
   const controller=new AbortController()
   request.current=controller;setReading(true)
   const timer=setTimeout(()=>controller.abort(),45000)
   try{
    const pdf=await readPdf(f,controller.signal)
    if(id!==read.current)return
    input(pdf.text.replace(/\r\n?/g,'\n'),f.name.slice(0,-4))
    setPages(pdf.pages)
   }catch(e){
    if(id===read.current)setError(controller.signal.aborted?'读取超时，请拆分或粘贴文字。':e instanceof Error?e.message:'读取失败，请粘贴文字。')
   }finally{
    clearTimeout(timer)
    if(id===read.current)setReading(false)
   }
   return
  }
  if(!/\.(txt|md|markdown|srt|vtt)$/i.test(f.name)||f.size>limit*4){setError('请选择不超过 6 万字的 UTF-8 文本、Markdown 或字幕文件。');return}
  try{
   const value=new TextDecoder('utf-8',{fatal:true}).decode(await f.arrayBuffer())
   if(id!==read.current)return
   if(!value.trim()||value.includes('\0')||value.length>limit)throw Error()
   input(value.replace(/\r\n?/g,'\n'),f.name.replace(/\.[^.]+$/,''))
  }catch{if(id===read.current)setError('读取失败，请检查文件是否为空、超过 6 万字或不是 UTF-8 文本。')}
 }
 function download(){
  const a=document.createElement('a')
  a.href=URL.createObjectURL(new Blob([md],{type:'text/markdown;charset=utf-8'}))
  a.download=doc.title.replace(/[^\p{L}\d _-]/gu,'_').slice(0,80)+'.md'
  a.click();setTimeout(()=>URL.revokeObjectURL(a.href),10000)
 }
 function persist(remove=false){
  try{
   if(remove)localStorage.removeItem(key)
   else localStorage.setItem(key,JSON.stringify(doc))
   setStored(!remove);close();setMsg(remove?'本机副本已删除':'当前版本已保存到本机')
  }catch{setError('存储不可用或空间不足，请检查浏览器权限。')}
 }
 function handoff(slug:string){
  setTarget(slug);setSafe(false)
  setTransfer(transferText(doc,slug))
  open('share')
 }
 const tooLong=target==='prompt'?(transfer.length>30000||transfer.split('\n').filter(s=>s.trim()).length>500):target==='flashcards'&&transfer.length>100000
 const warning=problems.length>0&&<div className="warn"><TriangleAlert/>{problems.length} 项数字有差异，建议先核对。</div>
 const incomingButton=incoming&&<button onClick={()=>input(incoming.text,incoming.title)}>查看转入内容<ArrowUpRight/></button>
 const tooMany=mode==='input'&&source.split(/[。；;！\n]/,3002).length>3001
 const alert=error&&<p role="alert" className="warn">{error}</p>
 if(fair)return <Inquiry back={()=>setFair(false)}/>
 return <div className="mn26" ref={root}>
  <input hidden type="file" ref={file} accept=".txt,.md,.markdown,.srt,.vtt,.pdf" onChange={e=>{const f=e.target.files?.[0];if(f)void load(f);e.target.value=''}}/>
  <div className="bar">
   <div className="heading">
    <button className="rename" disabled={empty} onClick={()=>{setTitle(doc.title);open('rename')}}><span>{doc.title||'新建会议纪要'}</span>{!empty&&<Pencil/>}</button>
    {doc.sample&&<small>示例</small>}
   </div>
   <div className="tools">
    {incomingButton}
    <button onClick={()=>setFair(true)}><NotebookPen/>展会询盘单</button>
    <button onClick={()=>input()}><Plus/>新建</button>
    <button onClick={()=>{input();file.current?.click()}}><FileUp/>导入</button>
    <button className="primary" disabled={empty} onClick={()=>open('export')}><Download/>导出与分享</button>
   </div>
  </div>
  {empty?<div className="empty"><NotebookPen/><h2>从一份会议记录开始</h2><p>粘贴文字或导入文本文件，用本地规则整理决定、争议和行动。</p>
   <button className="primary" onClick={()=>input()}><Plus/>粘贴会议记录</button>
   <button onClick={()=>replace(createDoc())}>载入示例</button></div>:
  <>
  <div className="mobile">
   {(['source','notes','audit'] as const).map((v,i)=><button key={v} aria-pressed={tab===v} onClick={()=>setTab(v)}>{['原文','整理稿','数字核对'][i]}</button>)}
  </div>
  <div className="panels" data-view={tab}>
   <section className="source">
    <header><FileText/><strong>原始记录</strong><span>{lines.length} 行</span>
     <button className="link" onClick={()=>input(doc.source,doc.title,true)}><Pencil/>编辑原文</button>
    </header>
    <div className="scroll">
     {lines.map((line,i)=><button className="line" key={i} data-source={i+1} data-active={focused?.line===i+1} disabled={!line.trim()} onClick={()=>{const t=doc.items.find(x=>x.line===i+1);if(t)locate(t,'notes')}}>
      <span>{String(i+1).padStart(2,'0')}</span><div><Marked text={line}/></div>
     </button>)}
    </div>
    <footer><span className="legend"/>数字与日期高亮<button className="link" onClick={()=>open('clear')}><Trash2/>清空</button></footer>
   </section>
   <section className="result">
    <header className="tabs">
     <button aria-pressed={tab!=='audit'} onClick={()=>setTab('notes')}><ListChecks/>整理稿 <span>{doc.items.length}</span></button>
     <button aria-pressed={tab==='audit'} onClick={()=>{setTab('audit');setIssuesOnly(false)}}><ArrowLeftRight/>数字核对 <span>{rows.length}</span></button>
     <button className={bad.size?'status problem':'status'} onClick={()=>{setTab('audit');setIssuesOnly(!!bad.size)}}>{bad.size?<TriangleAlert/>:<CheckCheck/>}{bad.size?problems.length+' 项差异':rows.length?'数字一致':'暂无数字'}</button>
    </header>
    {tab==='audit'?<div className="scroll audit">
     <div className="summary"><b>{rows.length-problems.length} / {rows.length} 一致</b><label><input type="checkbox" checked={issuesOnly} onChange={e=>setIssuesOnly(e.target.checked)}/>只看差异</label></div>
     <p>按原句逐项匹配数值、单位与日期，重复值单独计数。点击行号回看原文，点击数值修订整理稿。</p>
     <div className="grid"><span>出处</span><span>原文</span><span>整理稿</span><span>结果</span></div>
     {(issuesOnly?problems:rows).map(({before,after,item},i)=><div key={i} className={'grid '+(before!==after?'diff':'')}>
      <button className="cite" onClick={()=>locate(item,'source')}>L{item.line}</button>
      <button className="pair" onClick={()=>edit(item)}><span>{before||'—'}</span><span>{after||'—'}</span><span>{before===after?<Check/>:!after?'遗漏':!before?'新增':'变化'}</span></button>
     </div>)}
     {(!rows.length||issuesOnly&&!bad.size)&&<p>{!rows.length?'没有识别到可核对的数字。':'没有发现数字差异。'}</p>}
    </div>:<div className="scroll notes">
     {groups.map((kind,i)=>{
      const list=doc.items.filter(t=>t.kind===kind),Icon=symbols[i]
      if(!list.length)return null
      return <div className={'group g'+i} key={kind}>
       <h3><Icon/>{labels[i]}<span>{list.length}</span>{i===2&&<em>已完成 {list.filter(t=>t.done).length}/{list.length}</em>}</h3>
       {list.map((t,index)=><div className="note" key={t.id} data-notes={t.id} data-active={selected===t.id}>
        {i===2?<input type="checkbox" aria-label={'完成 '+t.text} checked={t.done} onChange={()=>update({...t,done:!t.done})}/>:<i/>}
        <button className="bodytext" onClick={()=>edit(t)}>
         <div style={{textDecoration:i===2&&t.done?'line-through':''}}><Marked text={t.text||'（已省略）'}/></div>
         {(i===2||t.owner||t.due)&&<div className="meta"><UserRound/>{t.owner||'待分配'}<CalendarDays/>{t.due||'待定'}</div>}
        </button>
        {bad.has(t.id)&&<TriangleAlert className="issue"/>}
        <button className="cite" aria-label={'定位原文第'+t.line+'行'} onClick={()=>locate(t,'source')}>L{t.line}</button>
        {selected===t.id&&list.length>1&&<div className="move">
         <button aria-label="向上移动" disabled={!index} onClick={()=>{setDoc(move(doc,t,-1));locate(t,'notes')}}><ArrowUp/></button>
         <button aria-label="向下移动" disabled={index===list.length-1} onClick={()=>{setDoc(move(doc,t,1));locate(t,'notes')}}><ArrowDown/></button>
        </div>}
        <button className="icon" aria-label={'编辑第'+t.line+'行'} onClick={()=>edit(t)}><Pencil/></button>
       </div>)}
      </div>
     })}
    </div>}
   </section>
  </div>
  <div className="bottom"><LockKeyhole/>本地规则整理 · {stored?'本机有副本，修改需重新保存':'刷新后丢失未保存内容'}
   <button className="link" onClick={()=>open('save')}><Save/>保存到本机</button>
   <button className="link mobileClear" onClick={()=>open('clear')}><Trash2/>清空</button>
  </div>
  </>}
  {msg&&<div className="toast" role="status">{msg}</div>}
  {mode==='input'&&<Modal title="整理会议记录" close={close}>
   <label>会议标题<input value={title} onChange={e=>setTitle(e.target.value)} placeholder="未命名会议"/></label>
   <div className="summary"><b>原始记录</b><button onClick={()=>file.current?.click()}><FileUp/>选择文件</button></div>
   <p role="status">{reading?'正在本机读取 PDF…':pages?'已读取 '+pages+' 页，请核对文字顺序和数字。':'仅选择自有文件。文字版 PDF 限 16 MB，由本机启动器读取，静态版请粘贴文字。'}</p>
   <textarea aria-label="原始记录" rows={10} value={source} onChange={e=>{cancelRead();setError('');setSource(e.target.value)}} placeholder={'在这里粘贴文字，建议一行一条。支持 UTF-8 的 TXT、MD、SRT 和 VTT 文件。\n\n决定：保留试用版。\n争议：是否扩大范围？\n行动：由小林负责，周五提交报告。'}/>
   <p>{source.length} / 60000 字 · 仅按关键词归类，不确定内容保留在其他记录。</p>
   {!empty&&<p>{revising?'仅保留原文未变且唯一的条目修改与完成状态，按原文重新排序。旧本机副本将删除。':'重新整理会替换当前文档、人工修改和本机副本。'}</p>}
   {tooMany&&<p className="warn">段落过多，请按 3000 个分隔符以内分批整理。</p>}{source.length>limit&&<p className="warn">已超过 6 万字，请分段整理。</p>}{alert}
   <footer><button onClick={close}>取消</button><button className="primary" disabled={reading||tooMany||!source.trim()||source.length>limit} onClick={()=>replace(revising?revise(doc,source,title.trim()||'未命名会议'):createDoc(source,title.trim()||'未命名会议',false))}><ListChecks/>{empty?'开始整理':'替换并整理'}</button></footer>
  </Modal>}
  {mode==='rename'&&<Modal title="修改标题" close={close}><input aria-label="会议标题" value={title} onChange={e=>setTitle(e.target.value)}/><footer><button className="primary" disabled={!title.trim()} onClick={()=>{setDoc({...doc,title:title.trim()});close()}}>确定</button></footer></Modal>}
  {mode==='edit'&&editing&&<Modal title="调整条目" close={close}>
   <blockquote>原文 L{editing.line}　<Marked text={editing.raw}/></blockquote>
   <label>归类<select value={editing.kind} onChange={e=>setEditing({...editing,kind:e.target.value as Kind})}>{groups.map(k=><option key={k}>{k}</option>)}</select></label>
   <label>整理内容<textarea rows={4} value={editing.text} onChange={e=>setEditing({...editing,text:e.target.value})}/></label>
   <div className="fields"><label>负责人<input value={editing.owner} onChange={e=>setEditing({...editing,owner:e.target.value})}/></label><label>截止日期<input value={editing.due} onChange={e=>setEditing({...editing,due:e.target.value})}/></label></div>
   {compare(editing).filter(r=>r.before!==r.after).map((r,i)=><p className="warn" key={i}><TriangleAlert/>{r.before||'新增'} → {r.after||'遗漏'}</p>)}
   <footer><button onClick={()=>setEditing(createDoc(doc.source).items[editing.id])}><RotateCcw/>恢复原稿</button><button className="primary" onClick={()=>{update(editing);close();if(tab==='source')setTab('notes')}}>保存修改</button></footer>
  </Modal>}
  {mode==='clear'&&<Modal title="清空当前文档？" close={close}><p>原文、整理稿和本机副本将一并删除，无法撤销。</p>{alert}<footer><button onClick={close}>取消</button><button className="danger" onClick={()=>replace(createDoc('','',false))}>确认清空</button></footer></Modal>}
  {mode==='save'&&<Modal title="保存当前版本" close={close}><p>将原文、整理稿及负责人以明文保存在此浏览器，覆盖旧副本。共用设备请勿保存敏感内容。后续修改需要再次保存。</p>{alert}<footer>{stored&&<button onClick={()=>persist(true)}>删除本机副本</button>}<button className="primary" onClick={()=>persist()}>同意并保存</button></footer></Modal>}
  {mode==='export'&&<Modal title="导出与分享" close={close}>
   {warning}
   <div className="summary"><b>Markdown 预览</b><label><input type="checkbox" checked={quotes} onChange={e=>setQuotes(e.target.checked)}/>附原文引用</label></div>
   <textarea aria-label="Markdown 预览" readOnly rows={8} value={md}/>
   <footer><button onClick={async()=>{try{await navigator.clipboard.writeText(md);setError('已复制')}catch{setError('请在预览框中手动复制')}}}><Copy/>复制</button><button className="primary" onClick={download}><Download/>下载 .md</button></footer>
   {error&&<p role="status">{error}</p>}
   <h3>转交工作台</h3><p>闪卡与提词稿包含原文行号和截止时间，默认省略负责人字段。下一步请检查并删除敏感内容。离开前请保存，刷新会丢失未保存的修改。</p>
   <div className="tools">{[['prompt','提词器'],['flashcards','知识闪卡'],['privacy','隐私归档']].map(([slug,name])=><button key={slug} onClick={()=>handoff(slug)}>{name}<ChevronRight/></button>)}</div>
  </Modal>}
  {mode==='share'&&<Modal title="核对转交内容" close={close}>
   <p>仅转交下方文字。请删除姓名、联系方式及内部信息。自动检查只能发现部分风险。</p>
   <textarea aria-label="转交内容" rows={9} value={transfer} onChange={e=>{setTransfer(e.target.value);setSafe(false)}}/>
   {tooLong&&<p className="warn">{target==='prompt'?'提词器限 3 万字、500 段，请分批转交。':'闪卡限 10 万字，请分批转交。'}</p>}
   {sensitive(transfer)&&<p className="warn">发现疑似敏感信息，请先移除。</p>}
   <label><input type="checkbox" checked={safe} onChange={e=>setSafe(e.target.checked)}/>我已逐项检查，确认没有敏感内容</label>{alert}
   <footer><button onClick={()=>open('export')}>返回</button><button className="primary" disabled={tooLong||!safe||!transfer.trim()||sensitive(transfer)} onClick={()=>{if(!sendTo(target,'会议纪要',transfer))setError('无法转交，请返回导出。')}}><Send/>确认转交</button></footer>
  </Modal>}
 </div>
}
