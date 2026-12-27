import { useEffect, useRef, useState } from 'react'
import { AudioLines, Check, ChevronDown, ChevronUp, CircleCheck, CirclePlay, Clock3, Download, FileText, Forward, HardDrive, ListChecks, Plus, Replace, Search, Timer, Trash2, Undo2, Upload, X } from '../../icons'
import { useHandoff, sendTo } from '../../src/bridge'
import { blank, issue, millis, parse, render, stamp, type Cue } from './cues'
import { Player, type Controller, type Media } from './Player'
import sample from './recognized.srt?raw'
import { localOnly, recognize } from './recognize'
import './style.css'

const demo = '如何做好一次用户访谈'
const targets = [['minutes','文档整理'],['flashcards','知识闪卡'],['speech','表达练习'],['privacy','隐私归档']]
const modes = {import:'导入本地材料', export:'导出校对结果', share:'转交文稿', time:'校准时间', local:'本机离线识别'}
type Modal = keyof typeof modes
const fresh = () => parse(sample)
const clock = (t:number)=>stamp(t,false)
const emptyKey = 'bol:transcript:empty'

export default function App() {
  const incoming = useHandoff()
  const [initial] = useState(()=>{try{return !localStorage.getItem(emptyKey)} catch{return true}})
  const [rows,setRows] = useState<Cue[]>(()=>initial?fresh():[])
  const [media,setMedia] = useState<Media>(initial?'sample':null)
  const [name,setName] = useState(initial?demo:'')
  const [duration,setDuration] = useState(0)
  const [active,setActive] = useState(0)
  const [query,setQuery] = useState('')
  const [replacement,setReplacement] = useState('')
  const [replaceMode,setReplaceMode] = useState(false)
  const [pending,setPending] = useState(false)
  const [following,setFollowing] = useState(true)
  const [message,setMessage] = useState('')
  const [modal,setModal] = useState<Modal>('import')
  const [paste,setPaste] = useState('')
  const [times,setTimes] = useState(['',''])
  const [elapsed,setElapsed] = useState(0)
  const [running,setRunning] = useState(false)
  const [drag,setDrag] = useState(false)
  const [accepted,setAccepted] = useState(false)
  const [dest,setDest] = useState('minutes')
  const [draft,setDraft] = useState('')
  const dialog = useRef<HTMLDialogElement>(null)
  const picker = useRef<HTMLInputElement>(null)
  const player = useRef<Controller>(null)
  const list = useRef<HTMLDivElement>(null)
  const undo = useRef<Cue[][]>([])
  const dirty = useRef(false)

  const done = rows.filter(c=>c.done).length
  const problems = rows.map((_,i)=>issue(rows,i,duration))
  const invalid = problems.filter(Boolean).length
  const matches = rows.flatMap((r,i)=>query && r.text.includes(query)?[i]:[])
  const [timing,setTiming] = useState(0)
  const [busy,setBusy] = useState(false)
  const job = useRef<AbortController|null>(null)
  const [recognizing,setRecognizing] = useState(false)
  const [result,setResult] = useState<Cue[]|null>(null)
  const [notice,setNotice] = useState('')
  const tooLarge = dest==='privacy' && new Blob([draft]).size>1024*1024

  useEffect(()=>()=>{job.current?.abort();job.current=null},[])
  function cancelRecognition(reason='') {
    job.current?.abort()
    job.current=null
    setRecognizing(false);setNotice(reason);setResult(null)
  }
  async function transcribe() {
    if (!media || job.current || busy) return
    const task = new AbortController()
    job.current=task
    setRecognizing(true);setNotice('');setMessage('')
    const timer=window.setTimeout(()=>{
      if(job.current===task)cancelRecognition('识别超时，可重试或手动导入字幕。')
    },600000)
    try {
      const next=await recognize(media,duration,task.signal)
      if(job.current!==task)return
      if(dirty.current || (media!=='sample' && rows.length) || dialog.current?.open) {
        setResult(next)
      } else {
        reset(next,media,name)
        setNotice('已在本机识别 '+next.length+' 段，请逐段核对。')
      }
    } catch(e) {
      if(job.current===task)setNotice((e instanceof TypeError?'无法连接本机识别服务':(e as Error).message)+'。原稿保留，可重试或手动导入字幕。')
    } finally {
      clearTimeout(timer)
      if(job.current===task){job.current=null;setRecognizing(false)}
    }
  }

  useEffect(()=>{
    const guard = (e:BeforeUnloadEvent)=>{if(dirty.current)e.preventDefault()}
    const pause = ()=>{if(document.hidden)setRunning(false)}
    window.addEventListener('beforeunload',guard)
    document.addEventListener('visibilitychange',pause)
    return ()=>{window.removeEventListener('beforeunload',guard);document.removeEventListener('visibilitychange',pause)}
  },[])
  useEffect(()=>{
    if (!running) return
    const start = performance.now()
    const id = setInterval(()=>setElapsed(elapsed + performance.now()-start),250)
    return ()=>clearInterval(id)
  },[running])
  function open(m:Modal) {
    setMessage('');setModal(m);setAccepted(false)
    if (m!=='time') setRunning(false)
    player.current?.pause()
    if(m==='share')setDraft(render(rows,'log'))
    dialog.current?.showModal()
  }
  function close(){dialog.current?.close();setDraft('');setMessage('');setPaste('')}
  function go(i:number,follow=false) {
    if (follow && (!following || list.current?.contains(document.activeElement) && document.activeElement?.tagName==='TEXTAREA')) return
    setActive(i)
    requestAnimationFrame(()=>{
      const box = list.current, node = box?.querySelector<HTMLElement>('[data-row="'+i+'"]')
      if (!node || !box) return
      const y=node.getBoundingClientRect(), b=box.getBoundingClientRect()
      if(y.top<b.top || y.bottom>b.bottom) box.scrollTop+=y.top-b.top-12
    })
  }
  function save(next:Cue[],checkpoint=true) {
    if(checkpoint) undo.current=[...undo.current.slice(-29),rows]
    dirty.current=true;setRows(next);setMessage('')
    setActive(i=>Math.max(0,Math.min(i,next.length-1)))
  }
  function edit(i:number,patch:Partial<Cue>,checkpoint=true) {
    save(rows.map((c,j)=>j===i?{...c,done:false,...patch}:c),checkpoint)
  }
  function reset(next:Cue[],file:Media,title:string) {
    cancelRecognition()
    dirty.current=false;undo.current=[]
    setRunning(false);setElapsed(0);setQuery('');setReplacement('');setPending(false);setReplaceMode(false)
    setRows(next);setMedia(file);setName(title);go(0);close()
    try{ if(file==='sample')localStorage.removeItem(emptyKey);else localStorage.setItem(emptyKey,'1') }catch{}
  }
  function accept(cues:Cue[]|null,file:File|null,title:string) {
    const replace = !!cues || media==='sample'
    if (replace && (rows.length || dirty.current) && (dirty.current || media!=='sample') && !confirm('将替换当前文稿并重置计时，继续吗？')) return
    if (replace) reset(cues||[],file || (media==='sample'?null:media),title)
    else {cancelRecognition();setMedia(file);if(!name)setName(title);close();try{localStorage.setItem(emptyKey,'1')}catch{}}
  }
  async function load(files: File[]) {
    if (!files.length || busy) return
    setBusy(true)
    try{
      const texts=files.filter(f=>/\.(srt|vtt|txt)$/i.test(f.name))
      const audio=files.filter(f=>!texts.includes(f) && (/^(audio|video)\//.test(f.type)||/\.(wav|mp3|m4a|ogg|webm|mp4|mov|aac|flac)$/i.test(f.name)))
      if(texts.length>1 || audio.length>1 || texts.length+audio.length!==files.length) throw Error('每次可选一份音视频和一份 SRT、VTT 或 TXT')
      const t=texts[0]
      if(t?.size>2000000)throw Error('文本文件不能超过 2 MB')
      const parsed=t?parse(new TextDecoder('utf8',{fatal:true}).decode(await t.arrayBuffer()),t.name.split('.').pop()!.toLowerCase()):null
      accept(parsed,audio[0]||null,(t||audio[0]).name.replace(/\.[^.]+$/,''))
    } catch(e){setMessage(e instanceof TypeError?'请转换为 UTF-8 编码':(e as Error).message)}
    finally{setBusy(false)}
  }
  function importText(text:string,title:string){
    try{accept(parse(text),null,title)}catch(e){setMessage((e as Error).message)}
  }
  function add(){
    setPending(false)
    const i=rows.length?active+1:0
    save([...rows.slice(0,i),blank(),...rows.slice(i)]);go(i)
    requestAnimationFrame(()=>list.current?.querySelector('article[data-row="'+i+'"] textarea')?.scrollIntoView({block:'nearest'}))
  }
  function audit() {
    return [
      '校对记录 · '+(name||'未命名文稿'),
      '媒体：'+(media==='sample'?'sample.wav':media?.name||'未关联'),
      '计时：'+(elapsed/1000).toFixed(2)+' 秒，确认 '+done+' / '+rows.length+' 段',
      ...rows.map((row,i)=>[
        '#'+(i+1)+' '+(row.done?'已确认':'待校对')+' '+problems[i],
        render([row],'log').trimEnd(),
        row.source!==row.text?'原文：'+row.source:''
      ].filter(Boolean).join('\n'))
    ].join('\n\n')
  }
  function download(format:string) {
    const url=URL.createObjectURL(new Blob([format==='audit'?audit():render(rows,format)],{type:'text/plain;charset=utf-8'}))
    const a=document.createElement('a')
    a.href=url;a.download=(name||'校对稿')+(format==='audit'?'-校对记录.txt':format==='log'?'-时间戳.txt':'.'+format)
    a.click();setTimeout(()=>URL.revokeObjectURL(url),3000);close()
  }
  function find(dir:number) {
    setPending(false)
    const hit=dir>0?matches.find(i=>i>active)??matches[0]:matches.findLast(i=>i<active)??matches.at(-1)
    if(hit!==undefined)go(hit)
  }
  function timingDialog(i:number) {
    setTiming(i);setTimes([rows[i].start,rows[i].end].map(n=>n===null?'':stamp(n)));open('time')
  }
  function applyTime() {
    try {
      const start=millis(times[0]),end=millis(times[1])
      if(end<=start || duration && end>duration) throw Error('结束时间须晚于开始，且不能超出媒体')
      edit(timing,{start,end});close()
    } catch(e){setMessage((e as Error).message)}
  }
  const alert=message && <div className="st-alert" role="alert">{message}<button aria-label="关闭提示" onClick={()=>setMessage('')}><X/></button></div>
  const pick=()=>picker.current?.click()
  return <main className="st-app" onDragOver={e=>{e.preventDefault();setDrag(true)}} onDragLeave={e=>{if(!(e.relatedTarget instanceof Node) || !e.currentTarget.contains(e.relatedTarget))setDrag(false)}}
    onDrop={e=>{e.preventDefault();setDrag(false);if(dialog.current?.open && modal!=='import')return;void load([...e.dataTransfer.files])}}>
    <input hidden type="file" multiple ref={picker} accept="audio/*,video/*,.srt,.vtt,.txt" onChange={e=>{void load(Array.from(e.target.files||[]));e.target.value=''}}/>
    {drag && <div className="st-drag">松开导入音视频和字幕</div>}
    <div className="st-head">
      <div className="st-icon"><AudioLines/></div><h1>声声探</h1>
      <span className="st-privacy"><HardDrive/>仅本机处理 · 离开前请导出</span>
      <button className="st-border" onClick={()=>open('import')}><Upload/>导入</button>
      <button className="st-border" disabled={!rows.length} onClick={()=>open('share')}><Forward/>转交</button>
      <button className="st-blue" disabled={!rows.length} onClick={()=>open('export')}><Download/>导出</button>
    </div>
    {!dialog.current?.open && alert}
    {incoming && <button className="st-link" disabled={dirty.current || (media!=='sample' && !!rows.length)} onClick={()=>importText(incoming.text,incoming.title)}>导入来自 {incoming.from} 的文稿 · {incoming.title}</button>}
    <div className="st-grid">
      <aside>
        <div className="st-panel">
          <div className="st-line"><h2 title={name}>{name||'未命名文稿'}</h2>
            {(media||rows.length>0) && <button aria-label="清空工作区" onClick={()=>{if(confirm('清空媒体、文稿和计时？'))reset([],null,'')}}><Trash2/></button>}
          </div>
          <div className="st-meta">{media==='sample'?'示例 · 合成语音 / SenseVoice 离线识别':media?.name||'未关联音视频'}</div>
          <Player {...{media,rows,duration,setDuration}} controller={player} follow={i=>go(i,true)} report={setMessage} pick={pick}/>
          {media && <div className="st-recognize">
            {recognizing ? <button className="st-border" onClick={()=>cancelRecognition('已取消，原稿保留。')}><X/>取消识别</button> :
              result ? <div className="st-line">
                <button className="st-blue" onClick={()=>{if(confirm('将覆盖当前文稿并重置校对进度，请先导出。确认替换？'))reset(result,media,name)}}>替换为识别稿</button>
                <button onClick={()=>cancelRecognition('已保留原稿。')}>保留原稿</button>
              </div> :
              <button className="st-blue" disabled={busy||!localOnly()} onClick={transcribe}><AudioLines/>{media==='sample'?'离线识别示例':'离线识别'}</button>}
            <small role="status">{!localOnly()?'识别仅限 localhost 或 127.0.0.1':recognizing?'本机识别中，最长等待 10 分钟…':result?'已识别 '+result.length+' 段，尚未覆盖当前文稿。':notice||'仅发送至本机 · ≤ 150 MiB · ≤ 30 分钟'}</small>
          </div>}
          <div className="st-line st-foot">
            <button onClick={pick}><Upload/>{media?'更换文件':'添加文件'}</button>
            <button onClick={()=>open('local')} className="st-link">离线识别说明</button>
          </div>
        </div>
        <div className="st-panel st-stats">
          <div className="st-line"><h3><ListChecks/>校对进度</h3><span>{done} / {rows.length} 段</span></div>
          <div className="st-progress"><i style={{width:(done/(rows.length||1)*100)+'%'}}/></div>
          <div className="st-line"><span><Timer/>校对用时 <b>{clock(Math.floor(elapsed))}</b></span>
            <button className="st-link" onClick={()=>setRunning(!running)}>{running?'暂停计时':elapsed?'继续计时':'开始计时'}</button>
          </div>
          <div className="st-meta">已改 {rows.filter(r=>r.text!==r.source).length} 段 · {done?'每段平均 '+(elapsed/1000/done).toFixed(1)+' 秒':'勾选后统计平均用时'}</div>
        </div>
      </aside>
      <section className="st-panel st-editor">
        <div className="st-line"><h2>逐段校对 <small>{rows.length}</small></h2>
          <label><input type="checkbox" checked={following} onChange={()=>setFollowing(!following)}/>跟随播放</label>
          <button className={pending?'st-link':''} aria-pressed={pending} onClick={()=>setPending(!pending)}>只看未校</button>
          <button aria-label="撤销" disabled={!undo.current.length} onClick={()=>{const prev=undo.current.pop();if(prev)save(prev,false)}}><Undo2/></button>
          <button aria-label="新增段落" onClick={add}><Plus/></button>
        </div>
        <div className="st-search">
          <Search/><input aria-label="搜索文稿" placeholder="搜索文稿" value={query} onChange={e=>{setQuery(e.target.value);setPending(false)}} onKeyDown={e=>{if(e.key==='Enter'&&!e.nativeEvent.isComposing)find(e.shiftKey?-1:1)}}/>
          {query && <><small>{matches.length} 段</small><button aria-label="上一个" onClick={()=>find(-1)}><ChevronUp/></button><button aria-label="下一个" onClick={()=>find(1)}><ChevronDown/></button></>}
          <button aria-pressed={replaceMode} onClick={()=>setReplaceMode(!replaceMode)}><Replace/>替换</button>
        </div>
        {replaceMode && <div className="st-search"><input aria-label="替换为" placeholder="替换为（留空删除）" value={replacement} onChange={e=>setReplacement(e.target.value)}/>
          <button disabled={!matches.includes(active)} onClick={()=>edit(active,{text:rows[active].text.replaceAll(query,()=>replacement)})}>替换本段</button>
          <button disabled={!matches.length} onClick={()=>save(rows.map(c=>c.text.includes(query)?{...c,done:false,text:c.text.replaceAll(query,()=>replacement)}:c))}>全部替换</button></div>}
        {invalid>0 && <button className="st-warn" onClick={()=>{setPending(false);go(problems.findIndex(Boolean))}}>{invalid} 段待修正，定位首处</button>}
        <div className="st-list" ref={list}>
          {rows.map((row,i)=>pending && row.done?null:<article key={i} data-row={i} className={active===i?'st-active':query&&row.text.includes(query)?'st-hit':''} onClick={()=>setActive(i)}>
            <button className="st-play" aria-label={'回放第 '+(i+1)+' 段'} onClick={()=>player.current?.play(i)}><CirclePlay/></button>
            <div className="st-content">
              <div className="st-line">
                <button className="st-time" aria-label={'编辑第 '+(i+1)+' 段时间'} onClick={()=>timingDialog(i)}><Clock3/>{row.start===null?'设置时间':clock(row.start)+' – '+clock(row.end!)}</button>
                {problems[i] && <small className="st-warn">{problems[i]}</small>}
                <button className="st-delete" aria-label={'删除第 '+(i+1)+' 段'} onClick={e=>{e.stopPropagation();save(rows.filter((_,j)=>j!==i))}}><Trash2/></button>
              </div>
              <textarea spellCheck={false} rows={1} aria-label={'第 '+(i+1)+' 段正文'} value={row.text} onFocus={()=>setActive(i)}
                onChange={e=>edit(i,{text:e.target.value})}/>
            </div>
            <button className={row.done?'st-checked':'st-check'} aria-label={'确认第 '+(i+1)+' 段'} aria-pressed={row.done} disabled={!row.text.trim()} onClick={()=>edit(i,{done:!row.done})}><CircleCheck/></button>
          </article>)}
          {!rows.length && <div className="st-empty"><FileText/><h3>从一份文稿开始</h3>拖入 SRT、VTT 或 TXT，可同时添加音视频。
            <button className="st-blue" onClick={()=>open('import')}>导入材料</button>
            <button className="st-link" onClick={()=>{if(!media||confirm('用示例替换当前媒体？'))reset(fresh(),'sample',demo)}}>打开访谈示例</button></div>}
          {pending && !!rows.length && done===rows.length && <div className="st-empty"><Check/>全部校对完成<button onClick={()=>setPending(false)}>显示全部</button></div>}
        </div>
      </section>
    </div>
    <dialog ref={dialog} onCancel={close}>
      <div className="st-line"><h2>{modes[modal]}</h2><button aria-label="关闭" onClick={close}><X/></button></div>
      {alert}
      {modal==='import' && <>
        <button className="st-drop" disabled={busy} onClick={pick}><Upload/>选择或拖入音视频与字幕</button>
        <p>仅本机处理，离开前请导出。一次可选一份音视频和一份 UTF-8 字幕（SRT、VTT）或 TXT。纯文本按行分段，需要手动标时。仅导入音视频不会自动转写。</p>
        <button className="st-link" onClick={()=>open('local')}>如何在本机转写音视频？</button>
        <textarea spellCheck={false} rows={5} placeholder="也可在这里粘贴字幕或逐行文稿" value={paste} onChange={e=>setPaste(e.target.value)}/>
        <button className="st-blue" disabled={!paste.trim()||busy} onClick={()=>importText(paste,'粘贴文稿')}>导入粘贴内容</button>
      </>}
      {modal==='time' && <>
        <p>按分秒或时分秒填写，可精确到毫秒。</p>
        {times.map((t,j)=><div key={j} className="st-line st-field"><label>{j?'结束':'开始'}<input value={t} placeholder="00:00:00.000" onChange={e=>setTimes(times.map((v,k)=>j===k?e.target.value:v))}/></label>
          <button disabled={!duration} onClick={()=>setTimes(times.map((v,k)=>j===k?stamp(player.current!.position()):v))}>取播放点</button></div>)}
        <button className="st-blue" onClick={applyTime}>保存时间</button>
      </>}
      {modal==='export' && <>
        <p>导出全部 {rows.length} 段，已确认 {done} 段。{invalid?'请先修正 '+invalid+' 处问题才能导出字幕。':''}</p>
        {['纯文稿 TXT','带时间戳 TXT','字幕 SRT','字幕 VTT','校对记录 TXT'].map((label,i)=><button key={i} className="st-option" disabled={(i===2||i===3)&&!!invalid} onClick={()=>download(['txt','log','srt','vtt','audit'][i])}><Download/>{label}</button>)}
      </>}
      {modal==='share' && <>
        <p>仅转交以下文字。请删除敏感信息，并先导出文稿，离开后当前编辑将清空。</p>
        <select aria-label="转交目标" value={dest} onChange={e=>{setDest(e.target.value);setAccepted(false)}}>{targets.map(([slug,title])=><option key={slug} value={slug}>{title}</option>)}</select>
        {dest==='privacy' && <p>隐私归档仅接收获授权的文本（最多 1 MiB），需在接收页再次确认，按行导入并替换原批次。</p>}
        {tooLarge && <p role="alert">文本超过 1 MiB，请删减后再转交。</p>}
        <textarea spellCheck={false} rows={7} aria-label="转交预览" value={draft} onChange={e=>{setDraft(e.target.value);setAccepted(false)}}/>
        <label><input type="checkbox" checked={accepted} onChange={()=>setAccepted(!accepted)}/>确认文稿不含敏感信息{dest==='privacy'?'且我有权处理并转交此文本':''}</label>
        <button className="st-blue" disabled={tooLarge||!accepted||!draft.trim()} onClick={()=>{if(!sendTo(dest,'声声探校对稿',draft))setMessage('无法转交')}}>确认转交</button>
      </>}
      {modal==='local' && <>
        <p>在这台 Mac 的 GPM 里导入音视频，再点「离线识别」。只交给本机转写程序，不上传云端。取消时会停止识别。</p>
        <p>云端可直接导入字幕和校对。要生成字幕，请在运行服务的 Mac 打开本机 GPM，重新选择媒体。</p>
        <a href="http://127.0.0.1:8935/blue#/app/transcript" target="_blank" rel="noreferrer">打开本机 GPM ↗</a>
        <p>完成后将 SRT 与原音视频一起拖回此处。网页不访问设备、不下载模型。</p>
        <button className="st-blue" onClick={()=>open('import')}>导入字幕</button>
      </>}
    </dialog>
  </main>
}
