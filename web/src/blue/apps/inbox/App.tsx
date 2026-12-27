import {useEffect,useMemo,useRef,useState,type ReactNode} from 'react'
import {Inbox,Download,Plus,ListFilter,Search,ChevronRight,ChevronLeft,Copy,Check,ArrowUpRight,Trash2,X,FileDown,Layers,PenLine,Users,CodeXml,Folder,GitFork,CircleDashed,SlidersHorizontal,Undo2,ShieldCheck,FileText} from '../../icons'
import {sendTo,useHandoff} from '../../src/bridge'
import {defaults,samples,parse,route,sensitive,draft,report,rules,keywords,normalize,valid,type Project,type Data,type Idea,type Row,type Fields} from './engine'
import './inbox.css'

const key='bol:inbox:v1'
let memory:Data|undefined
function initial(){
  try{
    const raw=localStorage.getItem(key)
    if(raw){
      const data=JSON.parse(raw)
      if(valid(data))return {data:data as Data,save:true,error:''}
      throw Error()
    }
  }catch{return {data:memory??{projects:defaults,ideas:samples},save:false,error:'无法读取本地记录。当前仅在内存中操作。'}}
  return {data:memory??{projects:defaults,ideas:samples},save:false,error:''}
}
function download(name:string,body:string){
  const a=document.createElement('a')
  a.href=URL.createObjectURL(new Blob([body],{type:'text/markdown;charset=utf-8'}))
  a.download=name+'.md'
  a.click()
  setTimeout(()=>URL.revokeObjectURL(a.href),2000)
}
function Modal({title,close,children}:{title:string;close:()=>void;children:ReactNode}){
  const ref=useRef<HTMLDialogElement>(null)
  useEffect(()=>{const el=ref.current!;el.showModal();return ()=>el.close()},[])
  return <dialog className="ib-modal" ref={ref} onCancel={close} aria-label={title}>
    <header><h2>{title}</h2><button aria-label="关闭" onClick={close}><X/></button></header>{children}
  </dialog>
}
function Badge({p}:{p:Project}){
  const i=defaults.findIndex(x=>x.id===p.id)
  const Icon=[Layers,PenLine,Users,CodeXml][i]??Folder
  return <span className={'ib-badge ib-c'+i}><Icon/>{p.name}</span>
}
function RulesEditor({data,update,close}:{data:Data;update:(d:Data)=>void;close:()=>void}){
  const [editing,edit]=useState<Project>()
  const [wordList,setWords]=useState('')
  const [error,fail]=useState('')
  const start=(p:Project)=>{edit(p);setWords(p.words.join('，'));fail('')}
  const save=()=>{
    if(!editing)return
    const p={...editing,name:editing.name.trim(),words:keywords(wordList)}
    if(!p.name||!p.words.length||!p.output.trim()||!p.check.trim())return fail('请填写项目、关键词、交付物和验收。')
    if(data.projects.some(q=>q.id!==p.id&&normalize(q.name)===normalize(p.name)))return fail('已存在同名项目。')
    const projects=data.projects.some(q=>q.id===p.id)?data.projects.map(q=>q.id===p.id?p:q):[...data.projects,p]
    update({...data,projects});edit(undefined)
  }
  const remove=(p:Project)=>{
    const n=data.ideas.filter(i=>i.manual===p.id).length
    if(confirm('删除「'+p.name+'」？将解除 '+n+' 条人工指定并重新匹配。')){
      update({projects:data.projects.filter(q=>q!==p),ideas:data.ideas.map(i=>i.manual===p.id?{...i,manual:undefined}:i)})
    }
  }
  return <Modal title={editing?'编辑项目':'项目与规则'} close={close}>
    {editing?<><label>项目名称<input maxLength={50} value={editing.name} onChange={e=>edit({...editing,name:e.target.value})}/></label>
      <label>关键词 · 用逗号或换行分隔<textarea value={wordList} onChange={e=>setWords(e.target.value)}/></label>
      <label>默认交付物<textarea value={editing.output} onChange={e=>edit({...editing,output:e.target.value})}/></label>
      <label>默认验收<textarea value={editing.check} onChange={e=>edit({...editing,check:e.target.value})}/></label>
      <p>保存后重新匹配全部灵感，保留人工指定及手改字段。</p>
      {error&&<p role="alert">{error}</p>}
      <footer><button onClick={()=>edit(undefined)}>取消</button><button className="ib-primary" onClick={save}>保存规则</button></footer></>:
    <><p>命中任一关键词即列为候选。忽略大小写和全半角差异，纯英文数字按完整词匹配。多个候选需人工选择。</p>
      {data.projects.map(p=><div className="ib-rule" key={p.id}><button onClick={()=>start(p)}><Badge p={p}/><small>{p.words.join(' · ')}</small></button>
      <button aria-label={'编辑'+p.name} onClick={()=>start(p)}><PenLine/></button><button aria-label={'删除'+p.name} onClick={()=>remove(p)}><Trash2/></button></div>)}
      <footer><button onClick={()=>download('路由规则',rules(data.projects))}><FileDown/>导出规则</button>
      <button className="ib-primary" onClick={()=>start({id:crypto.randomUUID(),name:'',words:[],output:'一份实施记录和可复核的成果',check:'逐项对照原始需求，记录验证步骤和结果。'})}><Plus/>新建项目</button></footer></>}
  </Modal>
}
const tabs=['全部','未归类','多义','已归类']
export default function App(){
  const incoming=useHandoff()
  const [init]=useState(initial)
  const [data,setData]=useState<Data>(init.data)
  const [save,setSave]=useState(init.save)
  const [error,fail]=useState(init.error)
  const [page,open]=useState('')
  const [raw,type]=useState('')
  const [whole,mode]=useState(false)
  const [tab,filter]=useState('全部')
  const [query,search]=useState('')
  const [project,select]=useState('')
  const [selected,pick]=useState('')
  const [mobile,detail]=useState(false)
  const [message,say]=useState('')
  const [safe,approve]=useState(false)
  const close=()=>open('')
  useEffect(()=>{if(message){const id=setTimeout(()=>say(''),2600);return ()=>clearTimeout(id)}},[message])
  useEffect(()=>{
    memory=data
    if(save)try{localStorage.setItem(key,JSON.stringify(data));fail('')}
    catch{setSave(false);fail('保存失败，本次修改仅留在内存。上一次记录可能仍在本机。')}
  },[data,save])
  function toggle(){
    if(save||error){
      try{localStorage.removeItem(key);fail('');setSave(false)}
      catch{fail('无法清除本机记录，请检查存储权限。')}
    }else setSave(true)
  }
  const rows=useMemo(()=>data.ideas.map(i=>route(i,data.projects)),[data])
  const term=normalize(query)
  const found=rows.filter(r=>(!project||r.project?.id===project)&&(!term||normalize(r.idea.text).includes(term)))
  const visible=found.filter(r=>tab==='全部'||tab===r.status)
  const row=visible.find(r=>r.idea.id===selected)??visible[0]
  const body=row?draft(row):''
  const blocked=sensitive(body)
  const batch=useMemo(()=>parse(raw,whole,data.ideas.filter(i=>!i.sample)),[raw,whole,data.ideas])
  const reset=()=>{filter('全部');select('');search('');pick('');detail(false)}
  function add(){
    const added=batch.lines.map(text=>({id:crypto.randomUUID(),text}))
    if(!added.length)return
    setData({...data,ideas:[...added,...data.ideas]})
    reset()
    close()
    type('')
    mode(false)
    say('已导入 '+added.length+' 条灵感')
  }
  function change(patch:Partial<Idea>){
    setData({...data,ideas:data.ideas.map(i=>i===row.idea?{...i,...patch}:i)})
  }
  function assign(id:string){
    change({manual:id||undefined})
    pick(row.idea.id)
    filter('全部')
    select('')
    say(id?'已人工指定项目':'已恢复规则匹配')
  }
  function purge(){
    if(confirm('清除所有示例灵感及其修改？自建灵感与规则保留。')){
      setData({...data,ideas:data.ideas.filter(i=>!i.sample)});reset()
    }
  }
  function editor(r:Row){
    const {idea,project:p,hits,fields}=r
    const current=rows.indexOf(r)
    const next=rows.find((x,index)=>index>current&&!x.project)??rows.find(x=>x!==r&&!x.project)
    return <section className="ib-editor"  key={idea.id}>
      <div className="ib-line"><button className="ib-back" onClick={()=>detail(false)}><ChevronLeft/>列表</button>
        <strong>灵感详情</strong>{idea.sample&&<small>示例</small>}
        <div className="ib-end"/>
        {next&&<button onClick={()=>{reset();pick(next.idea.id);detail(true)}}>下一条待定<ChevronRight/></button>}
        <button aria-label="删除灵感" onClick={()=>{
          if(confirm('删除这条灵感和草稿？')){setData({...data,ideas:data.ideas.filter(i=>i!==idea)});detail(false)}
        }}><Trash2/></button></div>
      <h2>{idea.text}</h2>
      <div className="ib-evidence"><div className="ib-line"><GitFork/><b>匹配依据</b><small>{idea.manual?'人工指定优先':hits.length>1?'多个候选，需选择':hits.length?'唯一命中':'无命中'}</small></div>
      {hits.map(h=><div className="ib-hit" key={h.project.id}><Badge p={h.project}/>{h.words.map(w=><span key={w}>{w}</span>)}</div>)}
      {!hits.length&&<p>现有规则未覆盖这条灵感。可直接指定项目或添加关键词。</p>}</div>
      <div className="ib-line ib-heading"><FileText/><strong>任务草稿</strong>
        {idea.edits&&<button className="ib-end" onClick={()=>{if(confirm('放弃手动编辑的字段？'))change({edits:undefined})}}><Undo2/>还原模板</button>}</div>
      <label>项目<select value={idea.manual??''} onChange={e=>assign(e.target.value)}>
        <option value="">按规则匹配 · {hits.length===1?hits[0].project.name:'请选择项目'}</option>
        {data.projects.map(q=><option key={q.id} value={q.id}>指定 · {q.name}</option>)}
      </select></label>
      {!p?<button onClick={()=>open('rules')}><SlidersHorizontal/>管理项目与规则</button>:<>
        {(['instruction','output','check'] as (keyof Fields)[]).map((k,i)=><label key={k}>{['指令','交付物','验收'][i]}{idea.edits?.[k]!==undefined&&<small> · 已编辑，切换项目保留</small>}
          <textarea rows={2} value={fields[k]} onChange={e=>change({edits:{...idea.edits,[k]:e.target.value}})}/></label>)}
        {!body&&<p role="alert">请补全四项内容。</p>}
        <footer><button disabled={!body} onClick={async()=>{try{await navigator.clipboard.writeText(body);say('草稿已复制')}catch{open('copy')}}}><Copy/>复制草稿</button>
        <button className="ib-primary" disabled={!body} onClick={()=>{approve(false);open('send')}}>转交超支检查<ArrowUpRight/></button></footer></>}
    </section>
  }
  return <main className={'ib-app'+(mobile&&row?' ib-detail':'')}>
    <div className="ib-work">
    <div className="ib-tools"><h1><Inbox/>灵感收件箱</h1>
      <button onClick={()=>open('rules')}><SlidersHorizontal/>项目规则</button>
      <button onClick={()=>download('灵感方案',report(data))}><Download/>导出全部</button>
      <button className="ib-primary" onClick={()=>open('add')}><Plus/>导入灵感</button></div>
    {error&&<p role="alert">{error}<button onClick={toggle}>清除本机记录</button></p>}
    {incoming&&<button className="ib-incoming" onClick={()=>{type(raw?raw+'\n'+incoming.text:incoming.text);if(!raw)mode(true);open('add')}}>追加到导入框 · {incoming.title}</button>}
    <div className="ib-grid">
    <section className="ib-list">
      <div className="ib-tabs">{tabs.map(t=><button key={t} aria-pressed={tab===t} onClick={()=>{filter(t);pick('')}}>{t}<span>{t==='全部'?found.length:found.filter(r=>r.status===t).length}</span></button>)}</div>
      <div className="ib-filters"><div><Search/><input type="search" aria-label="搜索灵感" placeholder="搜索灵感" value={query} onChange={e=>search(e.target.value)}/></div>
      <div><ListFilter/><select aria-label="按项目筛选" value={project} onChange={e=>{select(e.target.value);filter('全部')}}><option value="">全部项目</option>{data.projects.map(p=><option key={p.id} value={p.id}>{p.name}</option>)}</select></div></div>
      <div className="ib-line ib-meta"><span>共 {visible.length} 条</span>
      {data.ideas.some(i=>i.sample)?<button onClick={purge}>清除示例</button>:<button onClick={()=>{setData({...data,ideas:[...data.ideas,...samples.filter(s=>!data.ideas.some(i=>i.text===s.text))]});reset()}}>载入示例</button>}
      <label className="ib-end"><input type="checkbox" checked={save} onChange={toggle}/>在本机保存内容与规则</label></div>
      <div className="ib-scroll">
      {visible.map(r=><button key={r.idea.id} className="ib-item" aria-current={r===row} onClick={()=>{pick(r.idea.id);detail(true)}}>
        <div><b>{r.idea.text}</b><small>{r.idea.sample?'示例 · ':''}{r.idea.manual?'人工指定 · ':''}{r.hits.length?r.hits.map(h=>h.words.join('、')).join(' / '):'无关键词命中'}</small></div>
        {r.project?<Badge p={r.project}/>:r.hits.length?<span className="ib-badge ib-amb"><GitFork/>多义 · {r.hits.length}</span>:<span className="ib-badge ib-none"><CircleDashed/>未归类</span>}<ChevronRight/></button>)}
      {!row&&<div className="ib-empty"><Inbox/><h2>{rows.length?'这里没有匹配的灵感':'收件箱已清空'}</h2>
      <button onClick={rows.length?reset:()=>open('add')}>{rows.length?'重置筛选':'导入第一条灵感'}</button></div>}</div>
    </section>
    {row?editor(row):<div className="ib-placeholder"><FileText/>选择灵感查看草稿</div>}</div></div>
    {page==='rules'&&<RulesEditor data={data} close={close} update={d=>{setData(d);reset();say('已更新规则')}}/>}
    {page==='add'&&<Modal title="导入灵感" close={close}>
      <div className="ib-tabs">{['每行一条','整段一条'].map((s,i)=><button key={s} aria-pressed={whole===!!i} onClick={()=>mode(!!i)}>{s}</button>)}</div>
      <textarea className="ib-source" autoFocus aria-label="灵感原文" rows={9} value={raw} placeholder={'粘贴任意文本，例如\n简化注册流程\n准备下周访谈提纲'} onChange={e=>type(e.target.value)}/>
      <p>可导入 {batch.lines.length} 条，跳过重复 {batch.skipped} 条。忽略空行，示例不参与去重。{save?'已开启本机保存。':'刷新将清空未保存的内容。'}</p>
      <footer><button onClick={()=>type('')}>清空输入</button><button disabled={!batch.lines.length} className="ib-primary" onClick={add}>确认导入 {batch.lines.length} 条</button></footer>
    </Modal>}
    {(page==='send'||page==='copy')&&<Modal title={page==='send'?'转交至 AI 任务超支与停止检查器':'请手动复制草稿'} close={close}>
      <textarea readOnly rows={9} value={body} onFocus={e=>e.target.select()}/>
      {page==='send'&&<><p><ShieldCheck/> 仅在工作台内传递上述四项，不写入 GPM。</p>
      {blocked?<p role="alert">疑似含有联系方式或凭据，请先在草稿中脱敏。</p>:<label className="ib-confirm"><input type="checkbox" checked={safe} onChange={e=>approve(e.target.checked)}/>已核对，无敏感信息</label>}
      <footer><button onClick={close}>取消</button><button className="ib-primary" disabled={blocked||!safe} onClick={()=>{if(safe&&!blocked&&!sendTo('budget','灵感任务草稿',body))say('转交失败')}}><Check/>确认转交</button></footer></>}
    </Modal>}
    {message&&!page&&<div role="status" className="ib-toast">{message}</div>}
  </main>
}
