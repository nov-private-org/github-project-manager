import {useMemo, useRef, useEffect, useState, type ReactNode} from 'react'
import {ArrowUpRight, Check, ChevronRight, CircleHelp, Download, FileSpreadsheet, Heart, Layers2, Play, RotateCcw, Send, Trash2, Upload, Users, X} from '../../icons'
import {useHandoff,sendTo} from '../../src/bridge'
import {analyze,parse,unique,csv,header,ratio,type Group,type Work,type Metric} from './model.ts'
import {sample} from './sample.ts'
import './compare.css'

const labels={views:'播放',likes:'点赞'}
const fmt=(n:number|null)=>n===null?'—':n.toLocaleString('en-US')
function multiple(n:number|null,m:number|null){
  const r=ratio(n,m)
  return r?(r==='0.00'&&n?'<0.01':r)+'×':'—'
}
function download(name:string,content:string){
  const a=document.createElement('a')
  const url=URL.createObjectURL(new Blob(['\uFEFF',content],{type:'text/csv;charset=utf-8'}))
  a.href=url
  a.download=name+'.csv'
  a.click()
  setTimeout(()=>URL.revokeObjectURL(url),10000)
}
function Dialog({title,close,children}:{title:string;close:()=>void;children:ReactNode}){
  const ref=useRef<HTMLDialogElement>(null)
  useEffect(()=>{
    const d=ref.current!
    d.showModal()
    return ()=>d.close()
  },[])
  return <dialog ref={ref} aria-label={title} onCancel={close}>
    <header><h2>{title}</h2><button aria-label="关闭" onClick={close}><X size={18}/></button></header>
    {children}
  </dialog>
}
function Board({group:g,metric:k,open}:{group:Group;metric:Metric;open:(w:Work)=>void}){
  const {top,n,median}=g[k]
  const Icon=k==='views'?Play:Heart
  return <section className={'bc-board '+k}>
    <header><h3><Icon size={17} fill="currentColor"/>{labels[k]}前五</h3><small>{n} 条有效 · 中位数 {fmt(median)}</small></header>
    {top.map((w,i)=><button className="bc-line" key={w.id} onClick={()=>open(w)}>
      <b>{i+1}</b>
      <span className="bc-track"><span><span className="bc-clip">{w.title}</span>{g.both.includes(w)&&<em>双榜</em>}</span>
        <span className="bc-bar"><span style={{width:100*w[k]!/(top[0][k]||1)+'%'}}/></span>
      </span>
      <strong>{fmt(w[k])}</strong><span className="bc-factor">{multiple(w[k],median)}</span>
    </button>)}
    {n<5&&<p className="bc-short">{n?'仅有 '+n+' 条有效记录':'暂无有效数据'}，缺失值不参与排名</p>}
  </section>
}
function Detail({group:g,work:w,close}:{group:Group;work:Work;close:()=>void}){
  return <Dialog title="作品详情" close={close}>
    <h3>{w.title}</h3><p>{w.author} · {w.day} · ID {w.id}</p>
    <div className="bc-stats">
      {(['views','likes'] as const).map(k=>{
        const i=g[k].top.indexOf(w)
        return <section key={k}><small>{labels[k]}{i>=0?' · 第 '+(i+1)+' 名':w[k]===null?' · 缺失':' · 未入榜'}</small>
          <h2>{fmt(w[k])}</h2>中位数 {fmt(g[k].median)} · {multiple(w[k],g[k].median)}</section>
      })}
    </div>
    <footer><span>分享 {fmt(w.shares)}</span>{w.url?<a href={w.url} target="_blank" rel="noopener noreferrer">打开来源<ArrowUpRight size={16}/></a>:<small>未提供来源链接</small>}</footer>
  </Dialog>
}
function Importer({close,existing,apply,incoming}:{close:()=>void;existing:Work[];apply:(rows:Work[])=>void;incoming?:string}){
  const [value,setValue]=useState('')
  const [files,setFiles]=useState<{name:string;text:string}[]>([])
  const [error,setError]=useState('')
  const [busy,setBusy]=useState(false)
  const [append,setAppend]=useState(existing.length>0)
  const preview=useMemo(()=>{
    const rows:Work[]=[], issues:string[]=[]
    let fatal=false
    const sources=[...files,...(value.trim()?[{name:'粘贴内容',text:value}]:[])]
    for(const source of sources){
      try{
        const data=parse(source.text)
        for(const work of data.works)rows.push(work)
        for(const msg of data.errors)issues.push(source.name+' · '+msg)
        if(!data.works.length)issues.push(source.name+' · 无可用行')
      }catch(e){fatal=true;issues.push(source.name+' · '+(e as Error).message)}
    }
    const all=append?[...existing,...rows]:rows
    const result=unique(all)
    return {rows,issues,fatal,result,dupes:all.length-result.length}
  },[files,value,append,existing])
  return <Dialog title="导入作品" close={close}>
    <p>支持 UTF-8 CSV 或直接粘贴表格，首行需要表头。作者、作品ID、发布时间必填，播放和点赞至少提供一列。</p>
    <div className="bc-actions">
      <label className="bc-picker"><FileSpreadsheet size={17}/>选择文件（可多选）
        <input type="file" multiple accept=".csv,.tsv,.txt" disabled={busy} onChange={async e=>{
          const list=Array.from(e.currentTarget.files??[])
          e.currentTarget.value=''
          setBusy(true);setError('')
          try{
            const next=await Promise.all(list.map(async f=>({name:f.name,text:await f.text()})))
            setFiles(old=>old.concat(next))
          }catch{setError('文件读取失败，请重选或粘贴')}
          finally{setBusy(false)}
        }}/>
      </label>
      <button onClick={()=>download('作品导入模板',header+'\r\n')}><Download size={16}/>下载模板</button>
    </div>
    {files.map((f,i)=><button className="bc-file" key={i} onClick={()=>setFiles(files.filter((_,j)=>j!==i))}>{f.name}<X size={16}/></button>)}
    {incoming&&<button disabled={!!value} onClick={()=>setValue(incoming)}>填入工作台转交的内容</button>}
    <textarea aria-label="粘贴表格" value={value} onChange={e=>setValue(e.target.value)} placeholder={header+'\n小林,001,开店日记,2026-12-01,8500,420,32,'}/>
    {existing.length>0?<select aria-label="合并方式" value={append?'append':'replace'} onChange={e=>setAppend(e.target.value==='append')}>
      <option value="append">合并到当前数据</option><option value="replace">替换当前数据</option>
    </select>:<small>导入后替换示例或空白数据</small>}
    <p>同作者同 ID 保留最后一行，粘贴内容排在文件之后。日期按原表年月日，空白或无效计数按缺失处理。</p>
    {error&&<p role="alert">{error}</p>}
    {preview.issues.length>0&&<div role="alert">{preview.issues.slice(0,5).map((msg,i)=><div key={i}>{msg}</div>)}共 {preview.issues.length} 项提示</div>}
    {!!preview.rows.length&&<div className="bc-preview">
      读取 {preview.rows.length} 条 · 重复 {preview.dupes} 条 · 合并后 {preview.result.length} 条
      <div>导入行缺失　播放 {preview.rows.filter(w=>w.views===null).length} · 点赞 {preview.rows.filter(w=>w.likes===null).length} · 分享 {preview.rows.filter(w=>w.shares===null).length}</div>
      <small>首条　{preview.rows[0].author} · {preview.rows[0].title} · {preview.rows[0].day}</small>
    </div>}
    <footer><small>仅本页使用，刷新后清除</small><button className="bc-primary" disabled={busy||preview.fatal||!!error||!preview.rows.length} onClick={()=>apply(preview.result)}><Check size={16}/>确认导入</button></footer>
  </Dialog>
}

function bounds(rows:Work[]){
  let first=rows[0]?.day??'',last=first
  for(const w of rows){
    if(w.day<first)first=w.day
    if(w.day>last)last=w.day
  }
  return [first,last]
}
const demo=()=>parse(sample).works
const tabs=['双榜对照','重合作品','全部作品']
export default function App(){
  const handoff=useHandoff()
  const campaign=handoff?.from==='campaign'?handoff:null
  const incoming=campaign?null:handoff
  const [noteState,setNoteState]=useState<'pending'|'accepted'|'removed'>('pending')
  const note=noteState==='accepted'?campaign?.text:undefined
  const [rows,setRows]=useState(demo)
  const [example,setExample]=useState(true)
  const [author,setAuthor]=useState('')
  const [start,setStart]=useState(()=>bounds(rows)[0])
  const [end,setEnd]=useState(()=>bounds(rows)[1])
  const [tab,setTab]=useState(0)
  const [modal,setModal]=useState('')
  const [detail,setDetail]=useState<{work:Work;group:Group}|null>(null)
  const authors=useMemo(()=>Array.from(new Set(rows.map(w=>w.author))),[rows])
  const period=useMemo(()=>bounds(rows),[rows])
  const groups=useMemo(()=>analyze(rows,start,end,author),[rows,start,end,author])
  const count=groups.reduce((n,g)=>n+g.items.length,0)
  const both=groups.reduce((n,g)=>n+g.both.length,0)
  const reset=()=>{setAuthor('');setStart(period[0]);setEnd(period[1])}
  function replace(next:Work[],isDemo=false){
    const [first,last]=bounds(next)
    setRows(next);setExample(isDemo);setAuthor('');setStart(first);setEnd(last);setTab(0);setModal('')
  }
  const close=()=>setModal('')
  const transfer=(example?'【虚构示例】':'')+'共 '+groups.length+' 位作者，'+count+' 条作品，双榜重合 '+both+' 条。\n'+groups.map((g,i)=>
    '作者 '+(i+1)+' · 播放中位数 '+fmt(g.views.median)+'，点赞中位数 '+fmt(g.likes.median)+'，双榜 '+g.both.length+' 条').join('\n')
  return <main className="bol-compare">
    <header className="bc-title">
      <div><h1>作品对比</h1>{example&&<em>示例数据</em>}<button aria-label="统计说明" onClick={()=>setModal('help')}><CircleHelp size={18}/></button></div>
      <div className="bc-actions">
        {!!rows.length&&<button aria-label="清空数据" title="清空数据" onClick={()=>setModal('clear')}><Trash2 size={16}/></button>}
        <button disabled={!count} onClick={()=>setModal('export')}><Download size={16}/>导出</button>
        <button className="bc-primary" onClick={()=>setModal('import')}><Upload size={16}/>导入作品</button>
      </div>
    </header>
    {campaign&&noteState!=='removed'&&<aside className="bc-note-panel">
      <details key={noteState} open={noteState==='pending'}>
        <summary>推广归因台账 · {note?'对照笔记':'待确认摘要'}</summary>
        <pre>{campaign.text}</pre>
        <small>整份分析共用这条笔记，不参与排名，也不代表单条作品的投放效果。确认后随 CSV 导出，刷新即清除。</small>
      </details>
      <div className="bc-actions">
        <button onClick={()=>setNoteState('removed')}>{note?'清除笔记':'拒绝接收'}</button>
        {!note&&<button className="bc-primary" onClick={()=>setNoteState('accepted')}>接收为对照笔记</button>}
      </div>
    </aside>}
    {incoming&&<button onClick={()=>setModal('import')}>查看转交 · {incoming.title}</button>}
    {!!rows.length&&<>
      <div className="bc-filters">
        <label><Users size={16}/><select aria-label="创作者" value={author} onChange={e=>setAuthor(e.target.value)}><option value="">全部作者</option>{authors.map(a=><option key={a}>{a}</option>)}</select></label>
        <div className="bc-dates" title="发布日期（含首尾）"><input type="date" aria-label="开始日期" value={start} onChange={e=>setStart(e.target.value)}/>至<input type="date" aria-label="结束日期" value={end} onChange={e=>setEnd(e.target.value)}/></div>
        {(start!==period[0]||end!==period[1]||author)&&<button onClick={reset}><RotateCcw size={14}/>重置</button>}
        <small>{groups.length} 位作者 · {count} 条作品</small>
      </div>
      <nav>{tabs.map((t,i)=><button key={t} aria-pressed={i===tab} onClick={()=>setTab(i)}>{t}{i>0&&<span>{i===1?both:count}</span>}</button>)}</nav>
    </>}
    {!rows.length?<div className="bc-empty"><FileSpreadsheet size={38}/><h2>还没有作品</h2><p>导入带表头的 CSV 或粘贴表格，按作者查看两份前五榜单。</p><button onClick={()=>replace(demo(),true)}>载入示例</button><button className="bc-primary" onClick={()=>setModal('import')}>开始导入</button></div>
    :!count?<div className="bc-empty"><h2>{end&&start>end?'开始日期不能晚于结束日期':'当前范围没有作品'}</h2><button onClick={reset}>重置筛选</button></div>
    :groups.map((g,i)=><article key={g.name}>
      <header className="bc-author">
        <b style={{background:['#2869ed','#7354d8','#148379'][i%3]}}>{Array.from(g.name)[0]}</b>
        <h2>{g.name}</h2><small>{g.items.length} 条作品</small>
        <button onClick={()=>setTab(tab===1?0:1)}><Layers2 size={16}/>双榜重合 {g.both.length} 条<ChevronRight size={15}/></button>
      </header>
      {tab===0?<div className="bc-pair">{(['views','likes'] as const).map(k=><Board key={k} group={g} metric={k} open={work=>setDetail({work,group:g})}/>)}</div>
      :<div className="bc-table">
        <div><span>作品 / 发布日期</span><span>播放</span><span>点赞</span><span>分享</span><span>播放 / 赞排名</span></div>
        {(tab===1?g.both:g.items).map(w=><button key={w.id} onClick={()=>setDetail({group:g,work:w})}>
          <span className="bc-clip">{w.title}<small>{w.day} · {w.id}</small></span><span>{fmt(w.views)}</span><span>{fmt(w.likes)}</span><span>{fmt(w.shares)}</span><span>{g.views.top.indexOf(w)+1||'—'} / {g.likes.top.indexOf(w)+1||'—'}</span>
        </button>)}
        {tab===1&&!g.both.length&&<p>两榜暂无重合</p>}
      </div>}
    </article>)}
    {!!count&&<p className="bc-note">倍数按同一作者在所选发布期内的有效作品中位数计算。点击作品查看分享数与来源。</p>}
    {modal==='import'&&<Importer close={close} existing={example?[]:rows} apply={replace} incoming={incoming?.text}/>}
    {modal==='clear'&&<Dialog title="清空全部作品？" close={close}><p>将移除所有作者的 {rows.length} 条作品，包含筛选外的数据。清空后无法撤销。</p><footer><button onClick={close}>取消</button><button className="bc-danger" onClick={()=>replace([])}>确认清空</button></footer></Dialog>}
    {modal==='help'&&<Dialog title="统计说明" close={close}>
      <p>按作品发布日期筛选，包含首尾两天。空日期不限。各作者独立按播放与点赞降序取前五，同值优先日期较新，再按 ID 升序。</p>
      <p>双榜指同一作品进入两份前五。横条相对本榜第一名。倍数为指标值除以该作者同期该项中位数，包含作品自身。中位数为零或缺指标时显示 —。</p>
      <p>播放、点赞相互独立，零值有效。每榜不足五条时取全部有效记录，少量样本的重合不代表稳定表现。榜外名次显示 —。</p>
      <p>仅在内存处理。刷新或离开页面后恢复虚构示例，请先导出。示例不含真实来源。</p>
    </Dialog>}
    {modal==='export'&&<Dialog title="导出对比结果" close={close}>
      <p>当前筛选共 {count} 条{example?'虚构示例':''}作品。CSV 包含原始字段、榜单名次、重合标识、中位数和倍数。</p>
      {note&&<p>以下 CSV 均附推广归因台账的全局对照笔记，不随筛选变化。</p>}
      <div className="bc-options">{(['all','top','both'] as const).map((scope,i)=><button key={scope} disabled={scope==='both'&&!both} onClick={()=>download((example?'示例-':'')+'作品对比-'+scope,csv(groups,scope,note))}><Download size={16}/>{['全部作品','两榜入选作品（去重）','仅双榜重合'][i]} CSV</button>)}</div>
      <h3>转交推广归因台账</h3><pre>{transfer}</pre>
      <footer><small>仅传递以上匿名汇总，离开将清除当前作品。</small><button onClick={()=>sendTo('campaign','作品双榜汇总',transfer)}><Send size={16}/>确认转交</button></footer>
    </Dialog>}
    {detail&&<Detail {...detail} close={()=>setDetail(null)}/>}
  </main>
}
