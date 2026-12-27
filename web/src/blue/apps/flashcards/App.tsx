import {activity,begin} from './trial'
import {useEffect, useState} from 'react'
import {BarChart3, BookMarked, Brain, ChartNoAxesCombined, ChevronDown, ClipboardCheck, Database, Dna, Download, FilePlus2, FileText, HardDrive, Layers, Plus, Trash2, Upload} from '../../icons'
import {useHandoff} from '../../src/bridge'
import {itemKey,backup,key,read,samples,tsv,type Deck} from './model'
import {Importer, Modal, Report} from './Panels'
import {Study} from './Study'
import s from './style.module.css'

function load(){
  try{
    const raw=localStorage.getItem(key)
    if(raw!==null)return {decks:read(raw),persist:true,error:''}
  }catch{return {decks:samples(),persist:false,error:'本机存档无法读取，当前临时使用。重新开启保存会覆盖旧存档。'}}
  return {decks:samples(),persist:false,error:''}
}
function download(name:string,raw:string){
  const a=document.createElement('a')
  a.download=name
  a.href=URL.createObjectURL(new Blob([raw],{type:'text/plain;charset=utf-8'}))
  a.click()
  setTimeout(()=>URL.revokeObjectURL(a.href),10000)
}
const tabs=[
  ['card','闪卡复习',Layers],['quiz','随堂测验',ClipboardCheck],
  ['errors','错题本',BookMarked],['report','学习统计',BarChart3]
] as const
type Tab=typeof tabs[number][0]
export default function App(){
  const incoming=useHandoff()
  const [state,setState]=useState(load)
  const {decks,persist,error}=state
  const [id,setId]=useState(decks[0]?.id)
  const deck=decks.find(d=>d.id===id) || decks[0]
  const [modal,setModal]=useState<'import'|'incoming'|'data'|'decks'|null>(null)
  const [revision,bump]=useState(0)
  const [tab,setTab]=useState<Tab>('card')
  const [retry,setRetry]=useState<number>()
  const [received,setReceived]=useState(false)
  const [now,setNow]=useState(Date.now)
  useEffect(()=>{
    const id=setInterval(()=>setNow(Date.now()),30000)
    return ()=>clearInterval(id)
  },[])
  function update(next:Deck[],store=persist){
    setNow(Date.now())
    try{
      if(store)localStorage.setItem(key,backup(next))
      else if(persist)localStorage.removeItem(key)
      setState({decks:next,persist:store,error:store||persist?'':error})
    }catch{
      setState({decks:next,persist:false,error:'本机写入或清除失败，旧存档可能仍在。请导出备份，检查浏览器权限和容量。'})
    }
  }
  const close=()=>setModal(null)
  function select(list:Deck[],target=list[0]){
    bump(v=>v+1);update(list);setId(target?.id);setTab('card');setRetry(undefined);close()
  }
  async function restore(file?:File){
    if(!file)return
    try{
      if(file.size>20000000)throw Error()
      const list=read(await file.text())
      if(confirm('用备份中的 '+list.length+' 份讲义替换全部当前内容？'+(persist?'本机存档将同步替换。':'')))select(list)
    }catch{alert('无法恢复，请选择 20 MB 以内的知识闪卡 JSON 备份。')}
  }
  const errors=deck?.items.filter(i=>i.wrong) || []
  const library=<>
    <button className={s.primary} onClick={()=>setModal('import')}><Plus/>导入讲义</button>
    <div className={s.row}><h3>我的讲义</h3><small>{decks.length} 份</small></div>
    {decks.map(d=>{
      const Icon=d.sample?([Brain,ChartNoAxesCombined,Dna][['认知心理学','微观经济学','细胞生物学'].indexOf(d.title)]||FileText):FileText
      return <button key={d.id} className={s.deck} aria-current={d===deck} onClick={()=>{setId(d.id);setRetry(undefined);setTab('card');close()}}>
        <i><Icon/></i><span>{d.title}<small>{d.sample?'示例 · ':''}{d.items.length} 张卡片</small></span>
      </button>
    })}
    {!decks.length&&<small>暂时没有讲义</small>}
    <div className={s.manage}>
      <button onClick={()=>setModal('data')}><Database/>数据管理</button>
      <small><HardDrive/>{persist?'已保存至本机':'临时使用 · 刷新清空'}</small>
    </div>
  </>
  return <div className={s.app}>
    <aside>{library}</aside>
    <main className={s.main}>
      <div className={s.mobile}>
        <button onClick={()=>setModal('decks')}><Layers/>讲义库<ChevronDown/></button>
        <button aria-label="数据管理" onClick={()=>setModal('data')}><Database/></button>
        <button className={s.primary} onClick={()=>setModal('import')}><Plus/>导入讲义</button>
      </div>
      {error&&<p role="alert">{error}</p>}
      {incoming && !received && <button className={s.banner} onClick={()=>setModal('incoming')}><FilePlus2/>导入转来的文本 · {incoming.title}</button>}
      {deck?<div className={s.inner}>
        <div className={s.heading}>
          <h1>{deck.title}</h1>
          <span>{deck.items.filter(i=>i.due<=now).length} 张待复习</span>
          <button aria-label="导出 Anki TSV" title="导出 Anki TSV" onClick={()=>download(deck.title+'.tsv',tsv(deck))}><Download/><span>导出 Anki</span></button>
        </div>
        <nav>{tabs.map(([k,label,Icon])=><button key={k} aria-current={tab===k} onClick={()=>{setRetry(undefined);setTab(k)}}><Icon/>{label}{k==='errors'&&errors.length>0&&<em>{errors.length}</em>}</button>)}</nav>
        {tab==='report'?<Report decks={decks} deck={deck} download={download} replace={next=>update(decks.map(d=>d===deck?next:d))}/>:tab==='errors'?
          errors.length?<section>{errors.map(i=><article key={itemKey(i)}>
            <small>第 {i.line} 行 · 累计答错 {i.misses} 次</small><h3>{i.quiz.q}</h3>
            <p>上次错答：{i.wrong}</p><p>当前答案：{i.quiz.a}</p>
            <button onClick={()=>{setRetry(itemKey(i));setTab('quiz')}}>重新作答</button>
          </article>)}</section>:<div className={s.empty}><BookMarked/><h2>暂无错题</h2><p>测验答错的题会收录在这里，答对后自动移出。</p><button className={s.primary} onClick={()=>setTab('quiz')}>开始测验</button></div>:
          <Study key={JSON.stringify([revision,deck.id,tab,retry])} deck={deck} mode={tab} initialLine={retry} change={(updated,action)=>update(decks.map(d=>d===deck?{...d,trial:action&&d.trial?activity(decks,d.trial,action):d.trial,items:d.items.map(i=>itemKey(i)===itemKey(updated)?updated:i)}:d))}/>}
      </div>:<div className={s.empty}><Layers/><h2>导入第一份讲义</h2><p>粘贴自然段落挖空，或按“术语：解释”提取闪卡。</p><button className={s.primary} onClick={()=>setModal('import')}>新建讲义</button><button onClick={()=>select(samples())}>载入示例</button></div>}
    </main>
    {modal==='decks'&&<Modal title="讲义库" close={close}>{library}</Modal>}
    {(modal==='import'||modal==='incoming')&&<Importer persist={persist} initial={modal==='incoming'&&incoming?incoming:undefined} close={close} save={(d,generated,reselected)=>{if(generated)d.trial=begin(decks,generated,reselected);if(modal==='incoming')setReceived(true);select([d,...decks])}}/>}
    {modal==='data'&&<Modal title="数据管理" close={close}>
      <label className={s.toggle}><input type="checkbox" checked={persist} onChange={e=>{
        if(confirm(e.target.checked?'同意在此浏览器明文保存全部讲义、错答、统计与今后导入的内容？仅在私人设备上开启。':'删除本机存档？本次页面仍保留内容。'))update(decks,e.target.checked)
      }}/>在本机自动保存</label>
      <p>{persist?'关闭会移除本机存档。':'当前为临时模式，刷新或离开页面后清空。'}备份包含完整原文和学习记录，请妥善保管。</p>
      <div className={s.actions}>
        <button onClick={()=>download('知识闪卡.json',backup(decks))}><Download/>备份全部讲义</button>
        <label className={s.file}><Upload/>恢复 JSON 备份<input type="file" accept=".json" onChange={e=>{void restore(e.target.files?.[0]);e.target.value=''}}/></label>
        {deck&&<button onClick={()=>download(deck.title+'.tsv',tsv(deck))}><Download/>导出当前讲义 Anki TSV</button>}
        {deck&&<button className={s.danger} onClick={()=>{if(confirm('删除《'+deck.title+'》及其全部学习记录？'))select(decks.filter(d=>d!==deck))}}><Trash2/>删除当前讲义</button>}
        {decks.some(d=>d.sample)&&<button className={s.danger} onClick={()=>{if(confirm('清除所有示例及其学习记录？'))select(decks.filter(d=>!d.sample))}}><Trash2/>清除全部示例</button>}
      </div>
    </Modal>}
  </div>
}
