import { useEffect, useRef, useState, useMemo, useLayoutEffect } from 'react'
import { ArrowDownToLine, BookOpenText, Check, ChevronLeft, ChevronRight, CircleHelp, Clock3, FilePenLine, FlipHorizontal2, Lightbulb, ListOrdered, Maximize, Minimize, Pause, Play, RotateCcw, SlidersHorizontal, Square, Timer, Trash2, Upload, X } from '../../icons'
import Bilingual from './Bilingual'
import { useHandoff } from '../../src/bridge'
import { clock, parse, sample, validate } from './script'
import './prompt.css'

type Panel = '编辑文稿' | '导入文稿' | '提词设置' | '段落导航' | '演讲复盘' | '操作指南' | '清空文稿' | ''
type Run = { pos:number, elapsed:number, pauses:number, mode:'idle'|'count'|'play'|'pause'|'end', left:number }
const fresh: Run = {pos:0,elapsed:0,pauses:0,mode:'idle',left:0}
const key = 'bol:prompt:document'
function load() {
  try {
    const value = JSON.parse(localStorage.getItem(key) || 'null')
    if (typeof value?.title==='string' && typeof value?.text==='string' && !validate(value.text)) return value as typeof sample
  } catch { /* Storage can be disabled. */ }
  return null
}
export default function App() {
  const [dual,setDual] = useState(false)
  const incoming = useHandoff()
  const [saved,setSaved] = useState(load)
  const [doc,setDoc] = useState(saved || sample)
  const [draft,setDraft] = useState(doc)
  const [persist,setPersist] = useState(!!saved)
  const [error,setError] = useState('')
  const [panel,setPanel] = useState<Panel>('')
  const [speed,setSpeed] = useState(220)
  const [font,setFont] = useState(()=>window.innerWidth<650?28:42)
  const [contrast,setContrast] = useState(false)
  const [mirror,setMirror] = useState(false)
  const [delay,setDelay] = useState(3)
  const [first,setFirst] = useState(false)
  const [full,setFull] = useState(false)
  const [run,setRun] = useState(fresh)
  const {rows,total} = useMemo(()=>parse(doc.text),[doc])
  const index = Math.max(0,rows.findLastIndex(r=>r.start<=run.pos))
  const row = rows[index]
  const playing = run.mode==='play', counting = run.mode==='count', ended = run.mode==='end'
  const stage = useRef<HTMLDivElement>(null)
  const track = useRef<HTMLDivElement>(null)
  const modal = useRef<HTMLDialogElement>(null)
  const focus = useRef<HTMLButtonElement>(null)
  const drag = useRef<number|null>(null)
  const fileRequest = useRef(0)
  const [layout,setLayout] = useState(0)
  function pause(){
    setRun(r=>({...r,mode:r.mode==='play'?'pause':r.mode==='count'?(r.elapsed?'pause':'idle'):r.mode, pauses:r.pauses+Number(r.mode==='play')}))
  }
  function toggle(){
    if (!total) return
    if (playing || counting) return pause()
    setFirst(false)
    setRun(r=>({...ended?fresh:r,mode:(r.mode==='pause'||!delay)?'play':'count',left:delay}))
  }
  function seek(pos:number){
    if (!total) return
    pause()
    setFirst(false)
    setRun(r=>({...r.mode==='end'?fresh:r,pos:Math.max(0,Math.min(total-0.01,pos))}))
  }
  function jump(n:number){ seek(rows[Math.max(0,Math.min(rows.length-1,n))]?.start || 0) }
  function open(name:Panel){
    pause()
    fileRequest.current++
    setError('')
    setDraft(name==='编辑文稿'?doc:{title:'',text:''})
    setPersist(name==='编辑文稿' && !!saved)
    setPanel(name)
  }
  function finish(){
    setRun(r=>({...r,mode:'end'}))
    setPanel('演讲复盘')
  }
  function apply(clear=false){
    const issue = clear?'':validate(draft.text)
    if (issue) return setError(issue)
    const next = clear?{title:'',text:''}:{title:draft.title.trim()||'未命名文稿',text:draft.text.trim()}
    try {
      if (persist&&!clear) localStorage.setItem(key,JSON.stringify(next))
      else if (saved) localStorage.removeItem(key)
    } catch { return setError('本机存储不可用，请检查浏览器权限或空间') }
    setSaved(persist&&!clear?next:null)
    setDoc(next)
    setRun(fresh)
    setFirst(false)
    setPanel('')
  }
  async function read(file: File){
    const id=++fileRequest.current
    if (!/\.(txt|md)$/i.test(file.name)||file.size>150000) return setError('请选择不超过 150 KB 的 TXT 或 MD 文件')
    try {
      const text = await file.text()
      if (id!==fileRequest.current) return
      setError(validate(text))
      setDraft({title:file.name.replace(/\.[^.]+$/,'').slice(0,60),text})
    } catch { if(id===fileRequest.current) setError('读取失败，请重新选择文件') }
  }
  async function fullscreen(){
    if(full){
      if(document.fullscreenElement===stage.current) await document.exitFullscreen()
      setFull(false)
    } else {
      setFull(true)
      try { await stage.current?.requestFullscreen() } catch { /* CSS fills the viewport on mobile. */ }
    }
  }
  useEffect(()=>{
    const sync=()=>setFull(document.fullscreenElement===stage.current)
    const hide=()=>{if(document.hidden) pause()}
    document.addEventListener('fullscreenchange',sync)
    document.addEventListener('visibilitychange',hide)
    return ()=>{document.removeEventListener('fullscreenchange',sync);document.removeEventListener('visibilitychange',hide)}
  },[])
  useLayoutEffect(()=>{
    if (panel) modal.current?.showModal()
    else modal.current?.close()
  },[panel])
  useEffect(()=>{
    if(!playing&&!counting) return
    let prev=performance.now(), frame:number
    function tick(now:number){
      const dt=Math.max(0,(now-prev)/1000)
      prev=now
      setRun(r=>{
        if(r.mode==='count') return {...r,left:r.left-dt,mode:r.left<=dt?'play':'count'}
        if(r.mode!=='play') return r
        const pos=Math.min(total,r.pos+dt*speed/60)
        return {...r,pos,elapsed:r.elapsed+dt,mode:pos>=total?'end':'play'}
      })
      frame=requestAnimationFrame(tick)
    }
    frame=requestAnimationFrame(tick)
    return ()=>cancelAnimationFrame(frame)
  },[playing,counting,speed,total])
  useEffect(()=>{if(ended) setPanel('演讲复盘')},[ended])
  useLayoutEffect(()=>{
    const observer=new ResizeObserver(()=>setLayout(n=>n+1))
    if(track.current) observer.observe(track.current)
    return ()=>observer.disconnect()
  },[doc])
  useLayoutEffect(()=>{
    const current=track.current?.children[index] as HTMLElement|undefined
    if(!current||!track.current) return
    const next=current.nextElementSibling as HTMLElement|null
    const distance=next ? next.offsetTop-current.offsetTop : Math.max(0,current.clientHeight-font*2.28)
    const fraction=(run.pos-row.start)/row.length
    const bodyHeight=Math.max(0,current.clientHeight-font*2.28)
    const blend=Math.min(1,Math.max(0,(fraction-.78)/.22))
    const offset=current.offsetTop+bodyHeight*fraction+(distance-bodyHeight)*blend*blend*(3-2*blend)
    track.current.style.transform='translateY(-'+offset+'px)'
  },[index,row,run.pos,font,layout])
  useEffect(()=>{focus.current?.scrollIntoView({block:'nearest'})},[index,doc])
  useEffect(()=>{
    function keys(e: KeyboardEvent){
      if(dual||panel||e.metaKey||e.ctrlKey||e.altKey||!total) return
      if(e.target instanceof HTMLInputElement && e.key.startsWith('Arrow')) return
      switch(e.code){
        case 'Space': if(!e.repeat) toggle(); break
        case 'ArrowLeft': case 'ArrowUp': jump(index-1);break
        case 'ArrowRight': case 'ArrowDown': jump(index+1);break
        case 'Home': seek(0);break
        case 'KeyH': pause();setFirst(v=>!v);break
        case 'KeyF': void fullscreen();break
        case 'Escape': if(full) setFull(false);else pause();break
        default:return
      }
      e.preventDefault()
    }
    window.addEventListener('keydown',keys)
    return ()=>window.removeEventListener('keydown',keys)
  })
  const outline=(popup=false)=><div className="ptRows">{rows.map((r,i)=><button key={i} ref={!popup&&index===i?focus:undefined} aria-current={i===index} onClick={()=>{jump(i);if(popup)setPanel('')}}>
    <b>{String(i+1).padStart(2,'0')}</b><span>{r.body}</span>
  </button>)}</div>
  const sidebar=useMemo(()=>outline(),[rows,index])
  const paragraphs=useMemo(()=>rows.map((r,i)=><p key={i} className={index===i?'ptCurrent':''}>{r.body}</p>),[rows,index])
  const ranges=<>
    <label>语速 <input aria-label="语速" type="range" min="60" max="480" step="10" value={speed} onChange={e=>setSpeed(+e.target.value)}/><strong>{speed} 字/分</strong></label>
    <label>字号 <input aria-label="字号" type="range" min="20" max="72" step="2" value={font} onChange={e=>setFont(+e.target.value)}/><strong>{font} px</strong></label>
  </>
  const estimated=Math.ceil(total*60/speed)
  return <div className={'ptApp'+(dual?' ptDual':'')}>
    <Bilingual active={dual} leave={()=>setDual(false)}/>
    <div className="ptHeader">
      <div><h2>{doc.title||'新建文稿'}</h2><small>{saved?'已存本机':doc===sample?'示例文稿':'仅本次'}　{total} 字　预计 {clock(estimated)}</small></div>
      <button aria-label="中英对照演练" onClick={()=>{pause();setDual(true)}}>中英<span className="ptWide">对照演练</span></button>
      <button onClick={()=>open('导入文稿')}><Upload/>{incoming?'导入来稿':'导入'}</button>
      <button className="ptBlue" onClick={()=>open('编辑文稿')}><FilePenLine/>编辑<span className="ptWide">文稿</span></button>
    </div>
    <div className="ptBody">
      <aside><div className="ptAsideTitle"><ListOrdered/>段落导航 <small>{rows.length} 段</small></div>{sidebar}
        <div className="ptAsideFoot"><button onClick={()=>open('操作指南')}><CircleHelp/>操作指南</button><button disabled={!total} onClick={()=>open('清空文稿')} title="清空文稿"><Trash2/></button></div>
      </aside>
      <div ref={stage} className={'ptStage'+(full?' ptFull':'')+(contrast?' ptHigh':'')}>
        <div className="ptScreen">
          <div className="ptTop">
            <span className={'ptStatus '+run.mode}>{({idle:'待开始',count:'准备中',play:'提词中',pause:'已暂停',end:'已结束'})[run.mode]}</span>
            <span className="ptTime"><Clock3/>{clock(run.elapsed)}</span>
            <button title="水平镜像" aria-pressed={mirror} onClick={()=>setMirror(!mirror)}><FlipHorizontal2/><span className="ptWide">镜像</span></button>
            <button title={full?'退出全屏':'全屏'} onClick={fullscreen}>{full?<Minimize/>:<Maximize/>}</button>
          </div>
          {total?<><div className={'ptWindow'+(mirror?' ptFlip':'')} style={{fontSize:font}} onPointerDown={e=>{drag.current=e.clientY;e.currentTarget.setPointerCapture(e.pointerId)}} onPointerCancel={()=>drag.current=null} onPointerUp={e=>{
            if(drag.current===null)return
            const delta=e.clientY-drag.current
            drag.current=null
            if(Math.abs(delta)<18)toggle()
            else jump(index+(delta<0?1:-1))
          }}>
            <div className="ptTrack" ref={track}>{paragraphs}</div>
            {counting&&<div className="ptCount">{Math.ceil(run.left)}</div>}
          </div>
          <button className={'ptCue'+(first?' ptFirst':'')+(mirror?' ptFlip':'')} onClick={()=>{pause();setFirst(!first)}} title="切换本段和下段首句并暂停">
            <b><Lightbulb/>{first||!rows[index+1]?'本段':'下段'}</b><span>{(first?row:rows[index+1]||row).cue}</span><small hidden={!rows[index+1]}>{first?'看下段':'忘词提示'} <kbd>H</kbd></small>
          </button></>:<div className="ptBlank"><BookOpenText/>还没有文稿<button onClick={()=>open('编辑文稿')}>开始写稿</button><button onClick={()=>setDoc(sample)}>载入示例</button></div>}
        </div>
        <div className="ptControl">
          <div className="ptSeek"><button disabled={!total} onClick={()=>open('段落导航')}><ListOrdered/>{total?index+1:0} / {rows.length}</button>
            <input disabled={!total} aria-label="文稿进度" type="range" min="0" max={total||1} step="any" value={run.pos} onChange={e=>seek(+e.target.value)}/>
            <span>{Math.floor(100*run.pos/(total||1))}%</span>
          </div>
          <div className="ptTransport">
            <button title="从头开始" disabled={!total} onClick={()=>{setRun(fresh);setFirst(false)}}><RotateCcw/></button>
            <button title="上一段" disabled={!index} onClick={()=>jump(index-1)}><ChevronLeft/></button>
            <button disabled={!total} className="ptBlue" onClick={toggle}>{playing||counting?<Pause fill="currentColor"/>:<Play fill="currentColor"/>}{playing?'暂停':counting?'取消':ended?'重播':run.mode==='pause'?'继续':'开始提词'}</button>
            <button title="下一段" disabled={!rows[index+1]} onClick={()=>jump(index+1)}><ChevronRight/></button>
            <button title="结束并复盘" disabled={!run.elapsed} onClick={finish}><Square/></button>
            <button title="提词设置" onClick={()=>open('提词设置')}><SlidersHorizontal/></button>
          </div>
          <div className="ptRanges">{ranges}<button onClick={()=>open('提词设置')}><Timer/>倒计时 {delay} 秒</button></div>
        </div>
        <dialog ref={modal} aria-label={panel} onCancel={()=>setPanel('')}>
          <div className="ptHeading">{panel}<button title="关闭" onClick={()=>setPanel('')}><X/></button></div>
          {panel==='段落导航'&&outline(true)}
          {(panel==='编辑文稿'||panel==='导入文稿')&&<>
            {panel==='导入文稿'&&<div className="ptActions">
              <label className="ptFile"><ArrowDownToLine/>选择 TXT / MD<input type="file" accept=".txt,.md" onChange={e=>{const file=e.target.files?.[0];if(file)void read(file);e.target.value=''}}/></label>
              {incoming&&<button onClick={()=>{fileRequest.current++;setDraft({title:incoming.title.slice(0,60),text:incoming.text});setError(validate(incoming.text))}}>读取{incoming.from==='speech'?'演讲稿':incoming.from==='minutes'?'会议纪要':'传入文稿'}</button>}
            </div>}
            <input aria-label="标题" type="text" value={draft.title} maxLength={60} placeholder="文稿标题" onChange={e=>setDraft({...draft,title:e.target.value})}/>
            <textarea aria-label="正文" placeholder="输入或粘贴正文，每行作为一段" value={draft.text} onChange={e=>{fileRequest.current++;setError('');setDraft({...draft,text:e.target.value})}}/>
            <small>换行分段，空行自动略过 · {parse(draft.text).rows.length} 段</small>
            <label><input type="checkbox" checked={persist} onChange={e=>setPersist(e.target.checked)}/>在这台设备保存文稿</label>
            <small>{saved&&!persist?'应用后将删除旧的本机副本。':persist?'仅保留这份文稿，同一浏览器可查看。':'刷新或离开后不保留这份文稿。'}应用会重置进度。</small>
            <div className="ptActions">
              <button disabled={!total} onClick={()=>open('清空文稿')}><Trash2/>清空文稿</button>
              <button className="ptBlue" onClick={()=>apply()}><Check/>{panel==='编辑文稿'?'应用修改':'替换当前文稿'}</button>
            </div>
          </>}
          {panel==='清空文稿'&&<><p>清空当前文稿、提词进度和本机保存的副本？此操作无法撤销。</p><div className="ptActions"><button onClick={()=>setPanel('')}>取消</button><button className="ptBlue" onClick={()=>apply(true)}>确认清空</button></div></>}
          {error&&<p role="alert">{error}</p>}
          {panel==='提词设置'&&<>
            {ranges}
            <label>开始倒计时<select aria-label="倒计时" value={delay} onChange={e=>setDelay(+e.target.value)}>{[0,3,5,10].map(n=><option key={n} value={n}>{n?n+' 秒':'关闭'}</option>)}</select></label>
            <label><input type="checkbox" checked={contrast} onChange={()=>setContrast(!contrast)}/>高对比度 · 纯黑背景</label>
            <label><input type="checkbox" checked={mirror} onChange={()=>setMirror(!mirror)}/>水平镜像 · 反射式提词器</label>
            <button onClick={()=>open('操作指南')}><CircleHelp/>操作指南</button>
            <button className="ptBlue" onClick={()=>setPanel('')}>完成</button>
          </>}
          {panel==='操作指南'&&<><p>轻点正文或按空格开始、暂停或继续。倒计时只在首次启动时出现。切到后台会暂停。</p>
            <p>上下滑动正文或用方向键换段。拖动进度条可在长段内定位。按 Home 回到开头。</p>
            <p>轻点灯泡或按 H 暂停，在本段和下段首句间切换。按 F 切换全屏。方框键结束并复盘，回转箭头重置计时。</p>
            <p>按设定速度自动滚动，标点计入字数，不使用麦克风。</p></>}
          {panel==='演讲复盘'&&<>
            <small>{run.pos>=total?'已滚动至文末':'手动结束'} · 实际播放时间</small>
            <div className="ptResult">{clock(run.elapsed)}</div>
            <p>全稿预计 {clock(estimated)}　暂停 {run.pauses} 次　停在第 {index+1} / {rows.length} 段</p>
            <small>播放时间不含倒计时和暂停。预计时长按当前语速计算，跳段会影响对比。</small>
            <div className="ptActions"><button onClick={()=>setPanel('')}>返回提词屏</button><button className="ptBlue" onClick={()=>{setPanel('');toggle()}}>再练一次</button></div>
          </>}
        </dialog>
      </div>
    </div>
  </div>
}
