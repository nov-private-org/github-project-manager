import {useEffect,useRef,useState} from 'react'
import {FileUser,Plus,ChevronDown,Download,Upload,Printer,Trash2,ShieldCheck,CloudOff,Ellipsis,UserRound,BriefcaseBusiness,GraduationCap,FolderOpen,Wrench,Text,ChevronUp,ArrowUp,ArrowDown,Check,X,Send,Files,FilePlus2,PenLine,Archive,RotateCcw} from '../../icons'
import {useHandoff,sendTo} from '../../src/bridge'
import {blank,example,stats,parse,sections,colors,tailor,type Resume} from './model'
import Entry from "./Entry"
import Preview,{type Field} from './Preview'
import {Match,Tracker} from './Match'
import s from './resume.module.css'

const store='bol:resume:v1'
function read(){
 try{
  const raw=localStorage.getItem(store)
  if(raw)return {list:parse(raw),save:true,error:''}
 }catch{return {list:[blank()],save:false,error:'无法读取本机数据，已进入临时模式'}}
 return {list:[example()],save:false,error:''}
}
const icons={base:UserRound,bio:Text,work:BriefcaseBusiness,projects:FolderOpen,education:GraduationCap,skills:Wrench}
const names={base:'基本信息',...sections}
const fields={name:'姓名',role:'求职意向',city:'所在城市',phone:'电话',email:'电子邮箱',link:'个人网站'}
const backupNotice='JSON 备份含所有版本、联系方式、岗位与投递记录，文件未加密。请保存在私人设备上，关闭自动保存不会删除下载的文件。'
const dialogs={preview:'预览转交内容',create:'生成岗位版本',manage:'版本管理',more:'数据与隐私',share:'转到作品集',export:'导出简历',rename:'重命名版本'}
type Dialog=keyof typeof dialogs
export default function App(){
 const incoming=useHandoff()
 const project=incoming?.from==='portfolio'
 const [transfer,setTransfer]=useState(incoming?.text??'')
 const [init]=useState(read)
 const [list,setList]=useState(init.list)
 const [save,setSave]=useState(init.save)
 const [error,setError]=useState(init.error)
 const [index,select]=useState(0)
 const [modal,open]=useState<Dialog>()
 const [style,showStyle]=useState(false)
 const [track,showTrack]=useState(false)
 const [panel,setPanel]=useState(0)
 const [expanded,expand]=useState<Field|null>('base')
 const [over,report]=useState(false)
 const [draft,setDraft]=useState({role:'',label:'',jd:''})
 const [rename,setRename]=useState(0)
 const [share,setShare]=useState('')
 const [checked,check]=useState(false)
 const [received,receive]=useState(false)
 const dialog=useRef<HTMLDialogElement>(null)
 const editor=useRef<HTMLDivElement>(null)
 const file=useRef<HTMLInputElement>(null)
 const r=list[index]
 function update(patch:Partial<Resume>){setList(prev=>prev.map((item,i)=>i===index?{...item,...patch}:item))}
 useEffect(()=>{
  if(save)try{localStorage.setItem(store,JSON.stringify(list))}
  catch{setSave(false);setError('写入失败，本机可能仍有旧版本，请导出备份')}
 },[list,save])
 useEffect(()=>{
  if(modal)dialog.current?.showModal()
  else dialog.current?.close()
 },[modal])
 function edit(k:Field){
  showStyle(false);setPanel(0);expand(k)
  requestAnimationFrame(()=>{
   const node=editor.current?.querySelector<HTMLElement>('[data-field="'+k+'"]')
   node?.scrollIntoView({block:'nearest'})
   node?.querySelector<HTMLElement>('input,textarea')?.focus({preventScroll:true})
  })
 }
 function change(i:number){
  select(i);open(undefined);expand('base');showStyle(false);setPanel(0)
  editor.current?.scrollTo(0,0)
 }
 function add(items:Resume[]){
  setList([...list,...items]);change(list.length)
 }
 function generate(){
  setDraft({role:r.role,label:r.role+' · '+(list.length+1),jd:r.jd});open('create')
 }
 function download(){
  const url=URL.createObjectURL(new Blob([JSON.stringify(list,null,2)],{type:'application/json'}))
  const a=document.createElement('a')
  a.href=url;a.download='简历工坊-全部版本.json';a.click()
  setTimeout(()=>URL.revokeObjectURL(url),1000)
 }
 async function load(f:File){
  try{
   if(f.size>10000000)throw Error()
   const items=parse(await f.text())
   setList(prev=>[...prev,...items]);open('manage');setError('')
  }catch{setError('导入失败，请选择 10 MB 内的工坊 JSON 备份。原有版本已保留。')}
 }
 function remove(i:number){
  if(!confirm('删除「'+list[i].label+'」及其投递记录？'))return
  const rest=list.filter((_,j)=>i!==j)
  setList(rest.length?rest:[blank()]);change(i===index?0:index-Number(i<index))
 }
 const badShare=/(?:@|https?:|www\.|\d{7}|电话|地址|姓名|邮箱|身份证)/i.test(share.replace(/[\s()-]/g,''))||[r.name,r.phone,r.email,r.link].some(v=>v.trim()&&share.includes(v.trim()))
 return <div className={s.app}>
 <div className={s.bar}>
 <h2><FileUser/>简历工坊</h2>
 <button className={s.version} title="切换或管理版本" onClick={()=>open('manage')}><span>{r.label}</span>{r.sample&&<em>示例</em>}<ChevronDown/></button>
 <button className={s.new} aria-label="新建版本" onClick={generate}><Plus/><span>新建版本</span></button>
 <div className={s.space}/>
 <button className={s.save} aria-label="保存设置" onClick={()=>open('more')}>{save?<ShieldCheck/>:<CloudOff/>}<span>{save?'已存本机':'临时编辑'}</span></button>
 <button aria-label="更多操作" onClick={()=>open('more')}><Ellipsis/></button>
 <button className={s.primary} onClick={()=>open('export')}><Download/>导出</button>
 </div>
 {error&&!modal&&<div role="alert" className={s.warning}>{error}<button onClick={()=>setError('')}><X/></button></div>}
 {incoming&&!received&&(project||incoming.from==='jobs')&&<div className={s.notice}>
  {project?'收到作品集项目摘要':'收到岗位信息'}
  <button onClick={()=>open('preview')}>预览并编辑</button>
  <button onClick={()=>receive(true)}>忽略</button>
 </div>}
 <div className={s.mobile}>{['编辑','预览','岗位与投递'].map((v,i)=><button key={v} aria-pressed={panel===i} onClick={()=>setPanel(i)}>{v}</button>)}</div>
 <div className={s.grid} data-panel={panel}>
 <div className={s.side}>
 <div className={s.tabs}>{['简历内容','排版设置'].map((v,i)=><button key={v} aria-pressed={style===!!i} onClick={()=>showStyle(!!i)}>{v}</button>)}</div>
 <div className={s.scroll} ref={editor}>
 {style?<div className={s.pad}>
 <strong>主题色</strong><div className={s.swatches}>{colors.map((c,i)=><button key={c} aria-label={['蓝','黑','绿','紫','橙'][i]} style={{background:c}} onClick={()=>update({color:c})}>{r.color===c&&<Check/>}</button>)}</div>
 <label>字体<select value={+r.classic} onChange={e=>update({classic:!!Number(e.target.value)})}><option value={0}>现代黑体</option><option value={1}>经典宋体</option></select></label>
 <label>行间距<select value={+r.compact} onChange={e=>update({compact:!!Number(e.target.value)})}><option value={0}>标准</option><option value={1}>紧凑</option></select></label>
 <strong>模块顺序</strong>
 {r.order.map((k,i)=><div className={s.row} key={k}>{sections[k]}<div className={s.space}/>{[-1,1].map(d=><button key={d} aria-label={(d<0?'上移':'下移')+sections[k]} disabled={!r.order[i+d]} onClick={()=>{
 const order=[...r.order];order.splice(i,1);order.splice(i+d,0,k);update({order})
 }}>{d<0?<ArrowUp/>:<ArrowDown/>}</button>)}</div>)}</div>:
 (['base',...r.order] as Field[]).map(k=>{
 const Icon=icons[k]
 return <div className={s.group} key={k} data-field={k}>
 <button aria-expanded={expanded===k} onClick={()=>expanded===k?expand(null):edit(k)}><Icon/>{names[k]}<div className={s.space}/>{expanded===k?<ChevronUp/>:<ChevronDown/>}</button>
 {expanded===k&&(k==='base'?<div className={s.form}>
 {(Object.keys(fields) as (keyof typeof fields)[]).map(f=><label key={f}>{fields[f]}<input value={r[f]} placeholder={f==='link'?'选填':fields[f]} onChange={e=>update({[f]:e.target.value})}/></label>)}
 </div>:<Entry key={index} section={k} value={r[k]} onChange={v=>update({[k]:v})}
 share={()=>{setShare('');check(false);open('share')}}/>)}</div>})}
 {!style&&r.sample&&<button className={s.reset} onClick={()=>remove(index)}><Trash2/>清除此示例</button>}
 </div></div>
 <Preview r={r} edit={edit} overflow={over} report={report}/>
 <div className={s.side}>
 <div className={s.tabs}>{['JD 匹配','投递记录'].map((v,i)=><button key={v} aria-pressed={track===!!i} onClick={()=>showTrack(!!i)}>{v}</button>)}</div>
 <div className={s.scroll} key={index}>{track?<Tracker r={r} others={list.filter(v=>v!==r&&!v.sample)} update={update}/>:<Match edit={edit} r={r} update={update} generate={generate}/>}</div>
 </div></div>
 <input hidden type="file" accept=".json" ref={file} onChange={e=>{const f=e.target.files?.[0];if(f)void load(f);e.target.value=''}}/>
 <dialog ref={dialog} onCancel={()=>open(undefined)}>
 <div className={s.row}><strong>{modal&&dialogs[modal]}</strong><div className={s.space}/><button aria-label="关闭" onClick={()=>open(undefined)}><X/></button></div>
 {error&&<p role="alert" className={s.warning}>{error}</p>}
 {modal==='preview'&&<>
 <p>将追加到「{r.label}」的{project?'项目经历':'岗位描述'}，保留原文。{save?'确认后会自动明文保存到本机。':'仅临时编辑，离开或刷新即丢失。'}</p>
 <label>{project?'作品集项目摘要':'岗位信息'}
 <textarea aria-label="待追加内容" rows={7} value={transfer} onChange={e=>setTransfer(e.target.value)}/></label>
 <button className={s.primary} disabled={!transfer.trim()} onClick={()=>{
  const text=transfer.trim()
  open(undefined)
  receive(true)
  if(project){
   update({projects:[r.projects,text].filter(Boolean).join('\n\n')})
   edit('projects')
  }else{
   update({jd:[r.jd,text].filter(Boolean).join('\n'),terms:''})
   showTrack(false)
   setPanel(2)
  }
 }}>{project?'追加到项目经历':'追加到 JD'}</button>
 <button onClick={()=>open(undefined)}>取消</button></>}
 {modal==='create'&&<>
 <p>复制当前版，按岗位关键词优先展示已有经历。投递记录独立统计。{r.sample&&'当前为示例，填写自己的经历请从空白开始。'}</p>
 <label>版本名称<input value={draft.label} onChange={e=>setDraft({...draft,label:e.target.value})}/></label>
 <label>目标岗位<input value={draft.role} onChange={e=>setDraft({...draft,role:e.target.value})}/></label>
 <label>岗位描述<textarea aria-label="岗位描述" rows={4} value={draft.jd} onChange={e=>setDraft({...draft,jd:e.target.value})}/></label>
 <div className={s.row}><button onClick={()=>add([blank()])}><FilePlus2/>从空白开始</button><div className={s.space}/><button className={s.primary} disabled={!draft.label.trim()||!draft.role.trim()} onClick={()=>add([tailor(r,draft.label,draft.role,draft.jd)])}>生成新版</button></div></>}
 {modal==='manage'&&<>
 {list.map((v,i)=><div className={s.row} key={i}><button className={s.item} onClick={()=>change(i)}>{i===index?<Check/>:<Files/>}{v.label}{v.sample?'（示例）':''}<small>{v.logs.length} 投递 · 面试率 {stats(v).rate}</small></button>
 <button aria-label="重命名" onClick={()=>{setRename(i);setDraft({...draft,label:v.label});open('rename')}}><PenLine/></button>
 <button aria-label="删除版本" onClick={()=>remove(i)}><Trash2/></button></div>)}
 <button onClick={()=>add([blank()])}><FilePlus2/>新建空白简历</button>
 <button onClick={generate}><Plus/>生成岗位版本</button></>}
 {modal==='rename'&&<><label>版本名称<input value={draft.label} onChange={e=>setDraft({...draft,label:e.target.value})}/></label><button className={s.primary} disabled={!draft.label.trim()} onClick={()=>{setList(list.map((v,i)=>i===rename?{...v,label:draft.label.trim()}:v));open('manage')}}>确定</button></>}
 {modal==='more'&&<>
 <label className={s.opt}><input type="checkbox" checked={save} onChange={e=>{
 if(!e.target.checked)try{localStorage.removeItem(store)}catch{setError('本机副本删除失败');return}
 setError('');setSave(e.target.checked)
 }}/>允许在本机自动保存全部版本</label>
 <p>含联系方式、岗位和投递记录，浏览器明文保存。关闭会删除本机副本，临时内容刷新或离开即丢失。</p>
 <p>{backupNotice}</p>
 <p>恢复时仅选择可信的工坊备份。选定文件会追加为新版本，保留现有简历。{save?'恢复的内容也会自动保存到本机。':'恢复的内容仅供本次编辑。'}</p>
 <button onClick={()=>file.current?.click()}><Upload/>导入 JSON 为新版本</button>
 <button onClick={download}><Archive/>备份全部版本与记录</button>
 <button onClick={()=>add([example()])}><RotateCcw/>添加示例简历</button>
 <button onClick={()=>{setShare('');check(false);open('share')}}><Send/>转到作品集</button>
 <button onClick={()=>{if(confirm('清空所有版本和记录？')){setList([blank()]);change(0)}}}><Trash2/>清空全部内容</button></>}
 {modal==='share'&&<>
 <p>仅传递手写的公开项目摘要。请移除身份信息、联系方式及保密内容。{!save&&'离开后临时内容会丢失，请先备份。'}</p>
 <textarea aria-label="公开项目摘要" rows={5} value={share} onChange={e=>{setShare(e.target.value);check(false)}}/>
 {badShare&&<p>请移除疑似个人信息</p>}
 <label className={s.opt}><input type="checkbox" checked={checked} onChange={e=>check(e.target.checked)}/>确认仅包含可公开内容</label>
 <button className={s.primary} disabled={!checked||!share.trim()||badShare} onClick={()=>sendTo('portfolio','公开项目摘要',share)}>确认转交</button></>}
 {modal==='export'&&<>
 <p>选择 A4、无边距、缩放 100%，关闭页眉页脚。打印目标选择“另存为 PDF”。{r.sample&&'当前包含示例内容，请勿直接投递。'}</p>
 {over&&<p className={s.warning}>内容超过一页，请先调整排版</p>}
 <button className={s.primary} disabled={over||!r.name.trim()} onClick={()=>{open(undefined);requestAnimationFrame(()=>window.print())}}><Printer/>打印 / 另存为 PDF</button>
 {!r.name.trim()&&<small>请先填写姓名</small>}
 <p>{backupNotice}</p>
 <button onClick={download}><Download/>导出全部版本 JSON</button></>}
 </dialog>
 </div>
}
