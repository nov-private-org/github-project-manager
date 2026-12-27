import {useRef,useState} from 'react'
import {ArrowDown, ArrowUp, ArrowRight, AudioLines, Check, Copy, Download, FileText, Mic, ShieldCheck, SlidersHorizontal, Square, Trash2, X} from '../../icons'
import {sendTo,useHandoff} from '../../src/bridge'
import {delta,dictionary,empty,example,labels,metrics,split,type Take} from './model'
import {useRecorder} from './recorder'
import LocalDraft from './LocalDraft'
import './speech.css'

const topicExample='怎样让团队早会更高效？'
const hints=['先说你主张什么','为什么这样判断？','给一个具体场景或数据','用一句话落到行动']
const names=['初次口述','梳理后复述']
const units=['时长（秒）','文本字数','口头禅（次）','语速（字 / 分）']
const hasData=(t:Take)=>!!(t.audio||t.parts.join('')||t.seconds)

export default function App(){
  const incoming=useHandoff()
  const [pending,setPending]=useState(incoming?.text??'')
  const [topic,setTopic]=useState(pending?incoming?.title||'':topicExample)
  const [takes,setTakes]=useState<Take[]>(()=>pending?[empty(),empty()]:example())
  const [dict,setDict]=useState(dictionary)
  const [notes,setNotes]=useState('')
  const [review,setReview]=useState('')
  const [hint,setHint]=useState('')
  const dialog=useRef<HTMLDialogElement>(null)
  const panel=useRef<HTMLElement>(null)
  const sample=takes.some(t=>t.sample)
  function change(i:number,patch:Partial<Take>){
    setTakes(old=>old.map((t,j)=>i===j?{...t,...patch}:t))
  }
  const [transcribing,setTranscribing]=useState(false)
  const mic=useRecorder((i,audio,seconds,blob)=>{
    change(i,{audio,seconds,blob,draft:undefined,parts:takes[i].sample?empty().parts:takes[i].parts,sample:false})
  })
  const busy=mic.active!==null||transcribing
  const stats=takes.map(t=>metrics(t,dict))
  const values=stats.map(s=>[s.seconds,s.length,s.hits,s.speed])
  const filled=takes.some(hasData)
  const compare=stats.every(s=>s.length)
  const missing=labels.filter((_,j)=>!stats[1].sizes[j])
  const reflection=missing.length
    ? '复述还没有单独标出'+missing.join('、')+'，回听确认是否需要补充或调整分段。'
    : '回听开头和结尾，听众能否说出你的主张和下一步行动？'
  function reset(demo=false){
    if((filled||topic||notes||pending||dict!==dictionary)&&!confirm('清除两轮录音、文本、待导入内容和复盘设置？此操作无法撤销。'))return
    setTranscribing(false)
    mic.cancel()
    mic.remove(0)
    mic.remove(1)
    setTakes(demo?example():[empty(),empty()])
    setTopic(demo?topicExample:'')
    setDict(dictionary)
    setPending('')
    setNotes('')
    setReview('')
    setHint('')
  }
  function exportReport(){
    const lines=['表达练习 · '+(topic||'未命名练习'),new Date().toLocaleString(), '',
      '指标 | 初次 | 复述 | 变化',...units.map((u,k)=>[u,values[0][k]??'—',values[1][k]??'—',delta(values[0][k],values[1][k])].join(' | ')),
      '口头禅词表：'+(dict||'未设置'),'按段逐字匹配，长词优先。字数仅计文字、数字。语速按文本和时长估算。']
    takes.forEach((t,i)=>lines.push('',names[i]+(t.sample?'（示例练习）':t.audio?'（本次录音）':'（手填）'),
      stats[i].counts,...labels.map((l,j)=>l+'（'+stats[i].sizes[j]+' 字）：'+t.parts[j])))
    if(compare)lines.push('',reflection)
    lines.push('','下次练习：'+notes)
    const link=document.createElement('a')
    link.href=URL.createObjectURL(new Blob(['\ufeff'+lines.join('\n')],{type:'text/plain;charset=utf-8'}))
    link.download='表达复盘.txt'
    link.click()
    setTimeout(()=>URL.revokeObjectURL(link.href),1500)
  }
  return <main className="spe" ref={panel}>
    <header><div><h1>同题表达练习</h1><small><ShieldCheck/>仅本页暂存，刷新或离开即清除</small></div>
      <div className="sp-actions">
        {!sample&&<button disabled={busy} onClick={()=>reset(true)}><FileText/>载入示例</button>}
        <button onClick={()=>reset()}><Trash2/>{takes.every(t=>t.sample)?'清除示例':'全部清除'}</button>
        <button className="sp-primary" disabled={!filled||busy} onClick={exportReport}><Download/>导出报告</button>
      </div>
    </header>
    {pending&&<div className="sp-import">收到{incoming?.title||'工作台文本'}（{pending.length} 字符）
      {names.map((n,i)=><button key={n} disabled={busy||!!takes[i].parts.join('')} onClick={()=>{
        change(i,{parts:[pending,'','','']});setPending('')
      }}>导入{n}</button>)}<button onClick={()=>setPending('')}>丢弃</button></div>}
    <label className="sp-topic">练习题目<input value={topic} onChange={e=>setTopic(e.target.value)} placeholder="输入两次口述的共同话题"/>{sample&&<span>示例练习</span>}</label>
    <section className="sp-stats" aria-label="前后差异">
      {units.map((u,k)=>{
        const a=values[0][k],b=values[1][k],diff=delta(a,b)
        return <div key={u}><small>{u}</small><div className="sp-value">{a??'—'}<ArrowRight/><strong>{b??'—'}</strong>
        {diff!=='—'&&<span aria-label={'变化 '+diff}>{diff==='0'?'持平':diff}</span>}</div></div>
      })}
    </section>
    <details><summary><SlidersHorizontal/>口头禅词表与统计说明</summary>
      <input aria-label="口头禅词表" value={dict} maxLength={256} onChange={e=>setDict(e.target.value)} placeholder="用顿号或空格分隔"/>
      <p>按段精确匹配，长词优先，不重复计数。正常用词也可能命中，请结合回听判断。字数只计文字和数字，语速按文本和整段秒数估算。变化为复述减初次，缺数据记为 —。</p>
    </details>
    {mic.error&&<p role="alert">{mic.error}</p>}
    <div className="sp-pair">
      {takes.map((t,i)=>{
        const recording=mic.active===i
        const s=stats[i]
        const update=(parts:string[])=>change(i,{parts})
        return <section key={i} className="sp-take">
          <div className="sp-row"><h2><b>0{i+1}</b>{names[i]}</h2>
            {hasData(t)&&<button className="sp-quiet" disabled={busy} aria-label={'清除'+names[i]} onClick={()=>{
              if(confirm('删除这一轮的录音、时长和文本？')){
                mic.remove(i);change(i,{...empty(),audio:undefined,blob:undefined,draft:undefined,sample:false})
              }
            }}><Trash2/>清除</button>}
          </div>
          <div className="sp-rec">
            {recording?<><button className="sp-stop" disabled={!mic.ready} onClick={mic.stop}><Square fill="currentColor"/>停止录音</button>
              <strong>{mic.ready?mic.elapsed+' 秒 / 600 秒':'等待麦克风许可'}</strong><button onClick={mic.cancel}>取消</button></>:
              <>
                <button disabled={busy||!!pending} onClick={()=>{
                  if(t.sample&&!confirm('成功后会清除本轮示例文本并替换时长。继续吗？'))return
                  if(!t.sample&&hasData(t)&&!confirm('会保留本轮提纲，录音成功后替换旧音频和时长。请回听核对文本。继续吗？'))return
                  panel.current?.querySelectorAll('audio').forEach(el=>el.pause())
                  void mic.start(i)
                }}><Mic/>{t.audio?'重新录音':'开始录音'}</button>
                {t.audio?<audio controls src={t.audio} aria-label={names[i]+'回听'} onPlay={e=>{
                  const player=e.currentTarget
                  panel.current?.querySelectorAll('audio').forEach(el=>{if(el!==player||busy)el.pause()})
                }}/>:<span>{t.sample?'示例无音频':'最长 10 分钟'}</span>}
                <label><input aria-label={names[i]+'时长'} inputMode="numeric" readOnly={!!t.audio} value={t.seconds} placeholder="秒数" onChange={e=>{
                  if(/^\d{0,5}$/.test(e.target.value))change(i,{seconds:e.target.value.replace(/^0+/,'')})
                }}/> 秒</label>
              </>}
          </div>
          {t.blob&&!recording&&t.draft===undefined&&<LocalDraft key={t.audio} name={names[i]} blob={t.blob} seconds={Number(t.seconds)}
            busy={busy} lock={setTranscribing} receive={text=>{
              setTakes(old=>old.map((item,k)=>{
                if(k!==i||item.blob!==t.blob)return item
                return item.parts.join('')?{...item,draft:text}:{...item,parts:[text,'','','']}
              }))
            }}/>}
          {t.draft!==undefined&&!recording&&<div className="sp-asr">
            <small>已保留原文。核对转写草稿后追加，未追加的内容不计入报告。</small>
            <textarea aria-label={names[i]+'转写草稿'} value={t.draft} onChange={e=>change(i,{draft:e.target.value})}/>
            <button disabled={!t.draft.trim()} onClick={()=>{
              const parts=[...t.parts]
              const last=Math.max(0,parts.findLastIndex(Boolean))
              parts[last]=[parts[last],t.draft].filter(Boolean).join('\n')
              change(i,{parts,draft:undefined})
            }}>追加到文末</button>
            <button onClick={()=>change(i,{draft:undefined})}>丢弃草稿</button>
          </div>}
          <div className="sp-row sp-caption"><small><AudioLines/>回听后手填或粘贴，不自动转写</small>
            {i===1&&<button className="sp-quiet" disabled={!stats[0].length||busy} onClick={()=>{
              if(!t.parts.join('')||confirm('用初次文本替换复述文本？'))update([...takes[0].parts])
            }}><Copy/>复制初稿</button>}
          </div>
          <div className="sp-bar" aria-label="各段字数占比">{s.sizes.map((size,j)=><div key={j} style={{width:(100*size/(s.length||1))+'%'}}/>)}</div>
          {labels.map((l,j)=><div className="sp-part" key={l}>
            <label htmlFor={'sp'+i+j}><i/>{l}<small>{s.sizes[j]} 字</small></label>
            <textarea id={'sp'+i+j} aria-label={names[i]+l} placeholder={j===0?'可粘贴全文，在分段处点右侧 ↓':hints[j]} value={t.parts[j]} disabled={recording}
              onChange={e=>update(t.parts.map((p,k)=>k===j?e.target.value:p))}/>
            <div>{[-1,1].map(d=>{
              const action=d===1?'光标后移到下一段':'光标前移到上一段'
              return j+d>=0&&j+d<4&&<button title={action} aria-label={names[i]+l+action} disabled={recording||!t.parts[j]} key={d} onClick={()=>{
                const field=document.getElementById('sp'+i+j) as HTMLTextAreaElement
                const pos=field.selectionStart
                if((d===1&&pos===field.value.length)||(d===-1&&!pos)){
                  field.focus();setHint('请先在文本中点选分段位置，向下移动光标后的文字，向上移动光标前的文字。');return
                }
                update(split(t.parts,j,pos,d));setHint('')
                document.getElementById('sp'+i+(j+d))?.focus()
              }}>{d===1?<ArrowDown/>:<ArrowUp/>}</button>
            })}</div>
          </div>)}
          <div className="sp-count">口头禅　{s.counts.split('　').filter(Boolean).map(k=><span key={k}>{k}</span>)}{!s.counts&&(s.hits===0?'未命中':'—')}</div>
        </section>
      })}
    </div>
    <p role="status">{hint||'调整分段时，先点选文字中的分界处。↓ 将光标后的文字移到下一段，↑ 将前面的文字移到上一段。'}</p>
    {compare&&<section className="sp-reflect">
      <h2>分段对照 <small>初次 → 复述（字）</small></h2>
      <div>{labels.map((l,j)=><span key={l}>{l}　{stats[0].sizes[j]} → <b>{stats[1].sizes[j]}</b></span>)}</div>
      <p>{reflection}</p>
    </section>}
    <section className="sp-notes"><h2>下次练习</h2>
      <input value={notes} onChange={e=>setNotes(e.target.value)} aria-label="下次练习" placeholder="对照回听，写下一处想保留或改善的表达"/>
      <button disabled={busy||!stats[1].length} onClick={()=>{
        setReview(takes[1].parts.filter(Boolean).join('\n'));dialog.current?.showModal()
      }}>转到演讲提词<ArrowRight/></button>
    </section>
    <dialog ref={dialog} onClose={()=>setReview('')}>
      <div className="sp-row"><h2>检查复述稿</h2><button aria-label="关闭" onClick={()=>dialog.current?.close()}><X/></button></div>
      <p>请删去敏感信息。仅将下方文字交给本机提词工具。离开后本页两轮练习和录音都会清除，请先导出报告。</p>
      <textarea aria-label="待转交文本" value={review} onChange={e=>setReview(e.target.value)}/>
      <button className="sp-primary" disabled={!review.trim()} onClick={()=>sendTo('prompt','复述练习',review)}><Check/>已确认无敏感信息，继续</button>
    </dialog>
  </main>
}
