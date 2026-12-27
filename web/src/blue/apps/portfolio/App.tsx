import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import {
  ArrowDown, ArrowUp, Check, ChevronDown, ChevronRight, CircleAlert, CircleCheck,
  Download, Eye, FileCode2, FileText, FolderOpen, ImagePlus, Layers3, LockKeyhole,
  Maximize2, Minimize2, Monitor, PencilLine, Plus, Printer, RotateCcw, Save, Send,
  Settings2, ShieldCheck, Smartphone, Trash2, UserRound, X
} from '../../icons'
import { sendTo, useHandoff } from '../../src/bridge'
import { blank, check, demo, emptyProject, gaps, key, resize, restore, risks, summary, visible, type Book, type Project } from './model'
import { render } from './render'
import { backend, outline } from './interview'
import { pipeline } from './samples'
import Redact from './Redact'
import './portfolio.css'

const tabs=[{name:'项目案例',icon:Layers3},{name:'个人介绍',icon:UserRound},{name:'投递设置',icon:Settings2}]
const themes=['山林绿','数据蓝','纸本棕']
const modes={talk:'面试讲述提纲',mask:'遮挡图片隐私',save:'保存到这台设备',clear:'清空作品集',sample:'载入虚构示例',delete:'删除项目',export:'导出投递版',send:'转交简历工坊',import:'从简历新增项目',forget:'删除本机草稿'}
type Mode=keyof typeof modes
type FieldProps={label:string;value:string;set:(s:string)=>void;hint?:string;rows?:number;max?:number}
function Field({label,value,set,hint,rows,max}:FieldProps){
  const attrs={value,placeholder:hint,maxLength:max??(rows?1800:100)}
  return <label className="pf-field">{label}{rows
    ?<textarea {...attrs} rows={rows} onChange={e=>set(e.target.value)}/>
    :<input {...attrs} onChange={e=>set(e.target.value)}/>}</label>
}
function Toggle({on,set,children}:{on:boolean;set:(v:boolean)=>void;children:ReactNode}){
  return <label className="pf-toggle"><input type="checkbox" checked={on} onChange={e=>set(e.target.checked)}/>{children}</label>
}
function Dialog({title,close,children}:{title:string;close:()=>void;children:ReactNode}){
  const ref=useRef<HTMLDialogElement>(null)
  useEffect(()=>{const el=ref.current!;el.showModal();return ()=>el.close()},[])
  return <dialog ref={ref} onCancel={close} aria-labelledby="pf-title">
    <div className="pf-row"><h2 id="pf-title">{title}</h2><button aria-label="关闭" onClick={close}><X/></button></div>
    {children}
  </dialog>
}
function download(html:string){
  const url=URL.createObjectURL(new Blob([html],{type:'text/html;charset=utf-8'}))
  const link=document.createElement('a')
  link.href=url
  link.download='作品集-投递版.html'
  link.click()
  setTimeout(()=>URL.revokeObjectURL(url),30000)
}
export default function App(){
  const incoming=useHandoff()
  const [initial]=useState(restore)
  const [book,setBook]=useState(initial.book)
  const [saved,setSaved]=useState<Book|null>(initial.saved?initial.book:null)
  const [fault,setFault]=useState(initial.error)
  const [index,setIndex]=useState(0)
  const [tab,setTab]=useState(0)
  const [full,setFull]=useState(false)
  const [phone,setPhone]=useState(false)
  const [modal,setModal]=useState<Mode|null>(null)
  const [approved,approve]=useState(false)
  const [transfer,setTransfer]=useState('')
  const [received,setReceived]=useState(false)
  const [busy,setBusy]=useState(false)
  const [message,setMessage]=useState('')
  const [error,setError]=useState('')
  const [loaded,setLoaded]=useState('')
  const frame=useRef<HTMLIFrameElement>(null)
  const scroll=useRef(0)
  const jump=useRef<number|null>(null)
  const editor=useRef<HTMLDivElement>(null)
  const detail=useRef<HTMLDivElement>(null)
  const file=useRef<HTMLInputElement>(null)
  const uploadId=useRef(0)
  const p=book.projects[index]
  const list=visible(book)
  const html=useMemo(()=>render(book),[book])
  const warnings=check(book)
  const hasSamples=book.projects.some(item=>item.sample)
  const dirty=saved?book!==saved:book!==demo&&book!==blank
  const valid=list.length>0&&list.every(item=>item.title.trim())
  const missing=p?gaps(p):[]
  const fictional=p?.sample||p?.image===pipeline
  const talkText=(fictional?'【虚构练习】项目、素材及全部数据均为示例。\n':'')+transfer.trim()
  const talkDisabled=!approved||!transfer.trim()||!!risks(transfer).length
  const privateWords=p?risks(summary(p)+'\n'+p.caption):[]
  const close=()=>{setModal(null);setError('');approve(false);setTransfer('')}
  const open=(mode:Mode)=>{
    if(mode==='talk'&&p)setTransfer(outline(p))
    if(mode==='send'&&p)setTransfer((fictional?'【虚构练习】项目、素材及全部数据均为示例。\n':'')+summary(p))
    if(mode==='export'&&window.matchMedia('(max-width:850px)').matches)setFull(true)
    if(mode==='import'&&incoming)setTransfer(incoming.text)
    setError('');approve(false);setModal(mode)
  }
  useEffect(()=>{
    if(!message)return
    const t=setTimeout(()=>setMessage(''),3500)
    return ()=>clearTimeout(t)
  },[message])
  useEffect(()=>{
    if(!dirty)return
    const warn=(e:BeforeUnloadEvent)=>{e.preventDefault();e.returnValue=true}
    window.addEventListener('beforeunload',warn)
    return ()=>window.removeEventListener('beforeunload',warn)
  },[dirty])
  useEffect(()=>()=>{uploadId.current++},[])
  function change(delta:Partial<Book>){
    scroll.current=frame.current?.contentWindow?.scrollY??0
    setBook(b=>({...b,...delta}))
  }
  function update(delta:Partial<Project>){
    change({projects:book.projects.map((item,i)=>i===index?{...item,...delta}:item)})
  }
  function focusPreview(i:number){
    const win=frame.current?.contentWindow
    const article=win?.document.querySelectorAll('article')[i]
    win?.scrollTo(0,i>0&&article?article.offsetTop:0)
  }
  function select(i:number){
    setIndex(i)
    if(detail.current&&detail.current.getBoundingClientRect().top>window.innerHeight*.6)detail.current.scrollIntoView({block:'start'})
    if(book.projects[i].include)focusPreview(list.indexOf(book.projects[i]))
  }
  function move(i:number,offset:number){
    const items=[...book.projects]
    const [item]=items.splice(i,1)
    items.splice(i+offset,0,item)
    change({projects:items})
    setIndex(items.indexOf(p))
    jump.current=items.filter(x=>x.include).indexOf(item)
  }
  function switchTab(n:number){
    editor.current?.scrollTo(0,0)
    setTab(n)
    focusPreview(n===0?list.indexOf(p):0)
  }
  function add(item:Project={...emptyProject}){
    switchTab(0)
    jump.current=list.length
    setIndex(book.projects.length)
    change({projects:[...book.projects,item]})
    requestAnimationFrame(()=>detail.current?.scrollIntoView({block:'start'}))
  }
  async function upload(f:File){
    const id=++uploadId.current
    setBusy(true)
    try{
      const image=await resize(f)
      if(id===uploadId.current){
        setBook(b=>({...b,projects:b.projects.map((item,i)=>i===index?{...item,image,caption:'',showImage:false}:item)}))
        setMessage('图片已导入。检查画面后勾选「投递时展示图片」。')
      }
    }catch{
      if(id===uploadId.current)setMessage('图片无法读取，请选择 10 MB 以内的 JPG、PNG 或 WebP。')
    }finally{if(id===uploadId.current)setBusy(false)}
  }
  function confirm(){
    try{
      if(modal==='save'){
        localStorage.setItem(key,JSON.stringify(book))
        setSaved(book);setFault('');setMessage('已保存本机草稿')
      }else if(modal==='forget'||modal==='clear'){
        if(modal==='clear')localStorage.setItem(key,JSON.stringify(blank))
        else localStorage.removeItem(key)
        setSaved(null);setFault('')
        if(modal==='clear'){
          setBook(blank);setSaved(blank);setIndex(0);switchTab(0);setFull(false)
          setMessage('已清空，刷新后仍为空白。')
        }else setMessage('已删除本机草稿，当前编辑仍保留')
      }else if(modal==='sample'){
        setBook({...demo});setIndex(0);switchTab(0);setFull(false)
      }else if(modal==='delete'){
        change({projects:book.projects.filter((_,i)=>i!==index)})
        setIndex(Math.max(0,index-1));jump.current=0
      }else if(modal==='import'){
        add({...emptyProject,work:transfer,include:false})
        setReceived(true)
      }else if(modal==='send'){
        if(!sendTo('resume','作品集项目摘要',transfer.trim())){setError('当前无法转交，请稍后重试。');return}
      }
      close()
    }catch{setError('本机存储不可用或空间不足。请减少图片或先导出投递版。')}
  }
  const projectField=(k:keyof Project,label:string,hint:string,rows?:number)=>
    <Field label={label} value={String(p[k])} hint={hint} rows={rows} set={v=>update({[k]:v})}/>
  const profileField=(k:'name'|'position'|'bio'|'contact'|'target'|'pitch',label:string,hint:string,rows?:number)=>
    <Field label={label} value={book[k]} hint={hint} rows={rows} set={v=>change({[k]:v})}/>
  const actions=<div className="pf-actions">
    <button aria-label="保存草稿" onClick={()=>open('save')} disabled={busy}><Save/>保存<span className="pf-wide">草稿</span></button>
    <button onClick={()=>{setFull(!full);if(!full)requestAnimationFrame(()=>focusPreview(tab===0?list.indexOf(p):0))}}>{full?<><PencilLine/>编辑</>:<><Eye/>预览</>}</button>
    <button aria-label="导出投递版" className="pf-primary" disabled={busy} onClick={()=>open('export')}><Download/>导出<span className="pf-wide">投递版</span></button>
  </div>
  return <div className={'pf-studio'+(full?' pf-full':'')}>
    <div className="pf-toolbar">
      <div className="pf-brand"><span className="pf-logo"><FolderOpen/></span><h1>作品工坊</h1>
        <span className="pf-status">{saved===book?'已保存到本机':dirty?'更改未保存':hasSamples?'虚构示例':'仅本次编辑'}</span>
      </div>{actions}
    </div>
    <div className="pf-main">
      <div className="pf-editor">
        <div className="pf-tabs">{tabs.map(({name,icon:Icon},i)=><button key={name} aria-pressed={i===tab} onClick={()=>switchTab(i)}><Icon/>{name}</button>)}</div>
        <div className="pf-scroll" ref={editor}>
          {fault&&<p className="pf-alert">{fault}</p>}
          {incoming?.from==='resume'&&!received&&<button className="pf-import" disabled={busy} onClick={()=>open('import')}><Plus/>查看简历内容并新增项目</button>}
          {tab===0&&<>
            <div className="pf-guide">
              <p>先选项目填写证据，再到「投递设置」筛选。也可以只练当前项目的面试讲述。</p>
              <button disabled={busy} onClick={()=>add({...backend})}><Plus/>添加工程项目示例</button>
            </div>
            <div className="pf-row"><h2>我的项目 <small>{book.projects.length}</small></h2>
            <button className="pf-link" disabled={busy} onClick={()=>add()}><Plus/>新增项目</button></div>
            <div className="pf-list">{book.projects.map((item,i)=><div className={'pf-item'+(index===i?' chosen':'')} key={i}>
              <button className="pf-pick" disabled={busy} aria-pressed={i===index} onClick={()=>select(i)}>
                {item.image?<img src={item.image} alt=""/>:<span className="pf-thumb"><ImagePlus/></span>}
                <span><b>{item.title||'未命名项目'}</b><small>{item.include?(item.sample?'虚构示例':'已选入'):'不投递'} · {item.role||'待填角色'}</small></span>
                <ChevronRight/>
              </button>
            </div>)}</div>
            {!p?<div className="pf-empty"><FolderOpen/><h2>添加第一个项目</h2><p>从你解决的问题和能验证的结果开始。</p><button className="pf-primary" onClick={()=>add()}>新建空白项目</button></div>:<>
              <div ref={detail} className="pf-row pf-section"><h2>项目详情</h2>
              <div className="pf-actions">
                <button title="上移项目" aria-label="上移项目" disabled={busy||index===0} onClick={()=>move(index,-1)}><ArrowUp/></button>
                <button title="下移项目" aria-label="下移项目" disabled={busy||index===book.projects.length-1} onClick={()=>move(index,1)}><ArrowDown/></button>
                <button title="删除项目" aria-label="删除项目" disabled={busy} onClick={()=>open('delete')}><Trash2/></button>
              </div></div>
              <div className={'pf-check'+(missing.length?' incomplete':'')}><CircleCheck/>HR 证据 {6-missing.length}/6 · {missing.length?'待补'+missing.join('、'):'关键字段已填'}</div>
              <button className="pf-talk" onClick={()=>open('talk')} disabled={busy||!summary(p).trim()}><FileText/>面试讲述提纲<ChevronRight/></button>
              {privateWords.length>0&&<p className="pf-alert">请检查{privateWords.join('、')}，可将非公开内容移至私有备注。</p>}
              {projectField('title','项目名称','例如：新用户注册流程优化')}
              <div className="pf-grid">{projectField('role','我的角色','负责的工作')}{projectField('period','项目时间','2026.01 — 03')}</div>
              <div className="pf-grid">{projectField('metric','结果数值','如 +12%')}{projectField('result','指标名称','如注册完成率')}</div>
              {projectField('challenge','项目挑战','谁在什么场景遇到了什么问题？',3)}
              {projectField('work','我的贡献','你做了哪些关键决策？团队承担了什么？',4)}
              {projectField('proof','验证依据','写清来源、样本量、对比基线和时间范围',4)}
              <h2 className="pf-section">项目配图</h2>
              <input hidden type="file" accept="image/jpeg,image/png,image/webp" ref={file} onChange={e=>{const f=e.target.files?.[0];e.target.value='';if(f)void upload(f)}}/>
              {p.image&&<img className="pf-picture" src={p.image} alt="项目配图"/>}
              <div className="pf-actions"><button disabled={busy} onClick={()=>file.current?.click()}><ImagePlus/>{busy?'处理中…':p.image?'更换图片':'选择图片'}</button>
              {p.image.startsWith('data:image/jpeg')&&<button disabled={busy} onClick={()=>open('mask')}>遮挡隐私</button>}
              {p.image&&<button disabled={busy} onClick={()=>update({image:'',caption:''})}>移除图片</button>}</div>
              <p>JPG、PNG 或 WebP，最大 10 MB。请先遮挡截图中的姓名、账号和客户数据。</p>
              {p.image&&<><Toggle on={p.showImage} set={showImage=>update({showImage})}>投递时展示图片和图注</Toggle>{projectField('caption','图片说明','画面展示了什么？')}</>}
              <h2 className="pf-section"><LockKeyhole/>私有备注</h2>
              {projectField('note','仅自己可见，不导出或转交','记录待核实的数据或授权情况，请勿填写凭据',2)}
              <Toggle on={p.include} set={include=>update({include})}>本次投递包含此项目</Toggle>
              {p.image===pipeline?<p>工程示意图和数据均为虚构。替换示例内容并移除示意图后，才可取消示例标记。</p>:p.sample&&<Toggle on={p.sample} set={sample=>update({sample})}>标记为虚构示例（替换为真实内容后取消）</Toggle>}
              <button onClick={()=>open('send')} disabled={busy||!summary(p).trim()}><Send/>转交当前项目到简历工坊</button>
            </>}
          </>}
          {tab===1&&<>
            <h2>作品集封面</h2>
            {profileField('name','署名','姓名或公开昵称')}
            {profileField('position','职业方向','例如：产品设计师')}
            {profileField('bio','个人简介','用一两句话介绍你的专长和经验',4)}
            {profileField('contact','联系方式','建议使用求职专用邮箱')}
            <Toggle on={book.showContact} set={showContact=>change({showContact})}>同意在投递版公开联系方式</Toggle>
            <p>默认隐藏联系方式。保存草稿会保留以上字段。</p>
          </>}
          {tab===2&&<>
            <h2>定制投递版</h2>
            {profileField('target','目标岗位 / 公司','例如：户外产品 · 高级交互设计师')}
            {profileField('pitch','岗位匹配说明','重点介绍与岗位相关的成果，留空不显示',3)}
            <h2 className="pf-section">项目顺序 <small>已选 {list.length} 项</small></h2>
            {book.projects.map((item,i)=><div key={i} className="pf-row">
              <Toggle on={item.include} set={include=>change({projects:book.projects.map((v,n)=>n===i?{...v,include}:v)})}>{item.title||'未命名项目'}</Toggle>
              <div className="pf-actions">
                <button aria-label={'上移第'+(i+1)+'项'} disabled={busy||!i} onClick={()=>move(i,-1)}><ArrowUp/></button>
                <button aria-label={'下移第'+(i+1)+'项'} disabled={busy||i===book.projects.length-1} onClick={()=>move(i,1)}><ArrowDown/></button>
              </div></div>)}
            <h2 className="pf-section"><ShieldCheck/>投递前检查</h2>
            {!valid&&<div className="pf-alert">至少选择一个项目，并补齐已选项目名称。</div>}
            {list.map((item,i)=><p key={i}>{item.title||'未命名项目'} · {gaps(item).length?'待补'+gaps(item).join('、'):'证据字段齐全'}</p>)}
            <p>{warnings.length?'可能包含'+warnings.join('、'):'文字规则未发现常见敏感信息。'} 请自行核对材料的真实性、授权和图片隐私。</p>
            <button aria-label="导出投递版" className="pf-primary" disabled={busy} onClick={()=>open('export')}><Download/>导出投递版</button>
          </>}
          <div className="pf-footer">
            <p>仅手动保存。离开工具前请保存更改。</p>
            <div className="pf-actions">
              <button onClick={()=>open('clear')} disabled={busy}>清空作品集</button>
              <button onClick={()=>open('sample')} disabled={busy}><RotateCcw/>载入示例</button>
              {(saved||fault)&&<button onClick={()=>open('forget')}>删除草稿</button>}
            </div>
          </div>
        </div>
      </div>
      <div className="pf-preview">
        <div className="pf-row pf-options">
          <div className="pf-actions"><strong>投递预览</strong>
            <label className="pf-template">
              <i style={{background:['#166653','#2457de','#954127'][book.theme]}}/>
              <select aria-label="作品集模板" value={book.theme} onChange={e=>change({theme:Number(e.target.value)})}>
                {themes.map((t,i)=><option key={t} value={i}>{t} · {['图文','分栏','杂志'][i]}</option>)}
              </select><ChevronDown/>
            </label>
          </div>
          <div className="pf-actions pf-device">
            <button title="桌面预览" aria-label="桌面预览" aria-pressed={!phone} onClick={()=>setPhone(false)}><Monitor/></button>
            <button title="手机预览" aria-label="手机预览" aria-pressed={phone} onClick={()=>setPhone(true)}><Smartphone/></button>
            <button title={full?'退出预览':'放大预览'} aria-label={full?'退出预览':'放大预览'} onClick={()=>setFull(!full)}>{full?<Minimize2/>:<Maximize2/>}</button>
          </div>
        </div>
        <div className="pf-canvas">
          {list.length?<iframe title="投递作品集" ref={frame} sandbox="allow-same-origin allow-modals" className={phone?'pf-phone':''} srcDoc={html} onLoad={()=>{
            setLoaded(html)
            if(jump.current!==null){focusPreview(jump.current);jump.current=null}
            else frame.current?.contentWindow?.scrollTo(0,scroll.current)
          }}/>:<div className="pf-empty"><FileText/><h2>暂无投递项目</h2><p>请添加项目，或在投递设置中勾选。</p>
            <button onClick={()=>{setFull(false);switchTab(book.projects.length?2:0)}}>返回编辑</button></div>}
        </div>
      </div>
    </div>
    {message&&<div className="pf-toast" role="status">{message}</div>}
    {modal&&<Dialog title={modes[modal]} close={close}>
      {modal==='talk'&&<>
        <p>按当前项目生成，长段落用省略号截取。可在此修改，关闭后不保留改写。转交会离开本页，请先保存项目。</p>
        {fictional&&<div className="pf-alert">【虚构练习】项目、素材及全部数据均为示例。</div>}
        <textarea className="pf-sheet" aria-label="讲述提纲内容" maxLength={1600} value={transfer} onChange={e=>{setTransfer(e.target.value);approve(false);setError('')}}/>
        {risks(transfer).length>0&&<p className="pf-alert">请先移除{risks(transfer).join('、')}。</p>}
        <Toggle on={approved} set={approve}>已预览全文，确认不含敏感信息并允许传递</Toggle>
        <div className="pf-actions">
          <button disabled={talkDisabled} onClick={async()=>{
            try{await navigator.clipboard.writeText(talkText);close();setMessage('提纲已复制')}
            catch{setError('无法写入剪贴板，请下载 TXT。')}
          }}>复制</button>
          <button disabled={talkDisabled} onClick={()=>{
            const link=document.createElement('a')
            link.href=URL.createObjectURL(new Blob([talkText],{type:'text/plain;charset=utf-8'}))
            link.download='面试讲述提纲.txt';link.click()
            setTimeout(()=>URL.revokeObjectURL(link.href),30000)
          }}>下载 TXT</button>
          <button className="pf-primary" disabled={talkDisabled} onClick={()=>{if(!sendTo('speech','面试讲述提纲',talkText))setError('无法转交，请下载 TXT。')}}><Send/>转交口述练习</button>
        </div>
      </>}
      {modal==='mask'&&<Redact image={p.image} apply={image=>{update({image,showImage:false});close();setMessage('遮挡已写入图片。请核对后重新勾选展示。')}}/>}
      {modal==='save'&&<p>将覆盖此浏览器中的一份草稿，包含隐藏内容、联系方式、图片和私有备注。数据未加密，同一浏览器的其他使用者可能查看。请勿在共享设备保存。</p>}
      {modal==='forget'&&<p>删除已保存的草稿。当前编辑内容仍在，刷新后无法恢复。</p>}
      {modal==='clear'&&<p>将永久删除本机草稿及当前全部内容。刷新后仍为空白。</p>}
      {modal==='sample'&&<p>示例将替换当前编辑内容，未保存的更改会丢失。已保存的草稿保持不变。</p>}
      {modal==='delete'&&<p>从当前编辑中移除「{p.title||'未命名项目'}」和它的图片、备注。再次保存后更新本机草稿。</p>}
      {(modal==='send'||modal==='import')&&<>
        <p>{modal==='send'?'仅转交下方文字。离开后未保存的编辑会丢失，请先保存。':'以新项目导入到「我的贡献」，默认不参与投递。请删去联系方式和私密信息。'}</p>
        <Field label="确认文字" rows={7} value={transfer} set={v=>{setTransfer(v);approve(false)}}/>
        {transfer.length>1800&&<p className="pf-alert">请精简至 1800 字以内。</p>}
        {risks(transfer).length>0&&<p className="pf-alert">请移除{risks(transfer).join('、')}后继续。</p>}
        <Toggle on={approved} set={approve}>已核对，不含敏感信息或未授权内容</Toggle>
      </>}
      {modal==='export'&&<>
        <p>{themes[book.theme]} · {list.length} 个项目 · {book.showContact&&book.contact?'公开联系方式':'隐藏联系方式'} · 已排除私有备注</p>
        {!valid&&<p className="pf-alert">请至少选择一个项目，并补齐已选项目名称。</p>}
        {list.some(item=>item.sample)&&<p className="pf-alert">含虚构示例，仅适合测试。真实投递前请替换。</p>}
        {warnings.length>0&&<p className="pf-alert"><CircleAlert/>可能包含{warnings.join('、')}，请返回检查。</p>}
        <p>任何收到文件的人都能查看并转发。无需共享账户或密码。请手动检查文字、截图和客户授权。</p>
        <Toggle on={approved} set={approve}>已核对投递预览及图片，确认可以分享</Toggle>
        <div className="pf-actions">
          <button className="pf-primary" disabled={!approved||!valid} onClick={()=>{download(html);close()}}><FileCode2/>下载 HTML</button>
          <button disabled={!approved||!valid||loaded!==html} onClick={()=>{
            try{const win=frame.current?.contentWindow;if(!win)throw Error();win.print()}catch{setError('请下载 HTML 后使用浏览器打印。')}
          }}><Printer/>打印 / 存为 PDF</button>
        </div>
        <p>HTML 可离线打开。打印时选择「另存为 PDF」并关闭页眉页脚。如浏览器拦截，请打开下载的 HTML 打印。</p>
      </>}
      {error&&<p role="alert" className="pf-alert">{error}</p>}
      {modal!=='talk'&&modal!=='export'&&modal!=='mask'&&<div className="pf-actions pf-end">
        <button onClick={close}>取消</button>
        <button className={['delete','forget','clear'].includes(modal)?'pf-danger':'pf-primary'} disabled={(modal==='send'||modal==='import')&&(!approved||!!risks(transfer).length||!transfer.trim()||transfer.length>1800)} onClick={confirm}><Check/>确认{({save:'保存',delete:'删除',clear:'清空',forget:'删除',sample:'载入',send:'转交',import:'导入'})[modal]}</button>
      </div>}
    </Dialog>}
  </div>
}
