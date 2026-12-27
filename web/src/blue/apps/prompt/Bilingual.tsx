import {useEffect, useRef, useState} from 'react'
import {ArrowLeft, Check, ChevronLeft, ChevronRight, Download, FilePenLine, FlipHorizontal2, Pause, Play, Plus, Trash2, X} from '../../icons'
import {clock} from './script'
import './bilingual.css'

type Pair={zh:string,en:string,seconds:number}
type RecordRow={ms:number,done:boolean}
const blank=():Pair=>({zh:'',en:'',seconds:15})
const samples=[
  {name:'展台介绍',title:'拾光灯 · 展台 60 秒',pairs:[
    {seconds:15,zh:'您好，欢迎来到拾光灯展台。您在酒店房间里拍过产品视频吗？天花板的灯总会在产品上留下一道阴影。',en:'Welcome to the GlowFold booth. Have you ever tried filming a product in a hotel room? The ceiling light always seems to cast a shadow right across your product.'},
    {seconds:15,zh:'这是我们的折叠摄影灯。它合起来只有一本笔记本大。打开两翼，放在手机左右两边，就能从两侧柔和补光。',en:'This is our folding studio light. It packs down to the size of a notebook. Open the wings and place them on either side of your phone for soft light from both directions.'},
    {seconds:15,zh:'请看这个表盘。我慢慢转动左边的灯，玻璃上的反光就移开了。现在，即使手机的位置没有变，您也能看清每个数字。',en:'Take a look at this watch. As I slowly turn the left panel, the glare moves off the glass. Now you can read every number without moving the phone.'},
    {seconds:15,zh:'您也可以试试。把自己的产品放在这张桌上，拍两段短片，一段开灯，一段关灯。我们一起看看哪种角度最适合您。',en:'Would you like to try it? Put your product on this table and record two short clips, one with the light on and one without. Let’s find the best angle together.'}
  ]},
  {name:'技术答问',title:'拾光灯 · 技术项目答问',pairs:[
    {seconds:6,zh:'问：为什么不用蓝牙来控制灯光？',en:'Q: Why did you leave Bluetooth out of the design?'},
    {seconds:14,zh:'答：我们希望参展者拿起来就能用。两个独立旋钮直接控制左右灯板，不需要配对，也不需要下载应用。',en:'A: We wanted visitors to start immediately. Two independent dials control the panels directly. There is no pairing step and no app to install.'},
    {seconds:6,zh:'问：这样设计的代价是什么？',en:'Q: What trade-off did you make?'},
    {seconds:12,zh:'答：用户无法远程切换场景。下一轮原型测试，我们会比较实体旋钮与有线遥控器的操作时间。',en:'A: Users cannot switch scenes remotely. In the next prototype test, we will compare setup times with physical dials and a wired remote.'}
  ]},
  {name:'我的稿件',title:'我的双语稿',pairs:[blank()]}
]
const emptyLog=(pairs:Pair[])=>pairs.map(()=>({ms:0,done:false}))
function report(pair:Pair,log:RecordRow){
  const extra=Math.ceil(log.ms/1000-pair.seconds)
  return [log.done?'已确认':log.ms?'未确认':'遗漏（未计时）',extra>0?'超时 '+extra+' 秒':'',!pair.zh?'缺中文':'',!pair.en?'缺英文':''].filter(Boolean).join(' · ')
}

export default function Bilingual({active,leave}:{active:boolean,leave:()=>void}){
  const [books,setBooks]=useState(()=>samples.map(s=>({...s,logs:emptyLog(s.pairs),index:0})))
  const [book,setBook]=useState(0)
  const {title,pairs,index,logs}=books[book]
  const [lang,setLang]=useState('双语')
  const [mirror,setMirror]=useState(false)
  const [running,setRunning]=useState(false)
  const [draft,setDraft]=useState<Pair[]>([])
  const [name,setName]=useState('')
  const [error,setError]=useState('')
  const [panel,setPanel]=useState<'编辑对照稿'|'逐段复盘'|''>('')
  const dialog=useRef<HTMLDialogElement>(null)
  const started=useRef<number|null>(null)
  const update=(patch:Partial<typeof books[number]>)=>setBooks(old=>old.map((b,i)=>i===book?{...b,...patch}:b))
  const target=pairs.reduce((n,p)=>n+p.seconds,0)
  const total=logs.reduce((n,l)=>n+l.ms,0)
  const current=pairs[index]
  const elapsed=logs[index].ms
  const exceeded=elapsed>current.seconds*1000
  function flush(){
    if(started.current===null)return
    const now=performance.now()
    const dt=now-started.current
    started.current=now
    setBooks(old=>old.map((b,i)=>i!==book?b:{...b,logs:b.logs.map((l,j)=>j===index?{...l,ms:l.ms+dt}:l)}))
  }
  function stop(){
    flush()
    started.current=null
    setRunning(false)
  }
  function toggle(){
    if(running)return stop()
    started.current=performance.now()
    setRunning(true)
  }
  function move(to:number,done=false){
    flush()
    if(to>=pairs.length)stop()
    setBooks(old=>old.map((b,i)=>i!==book?b:{...b,index:Math.min(pairs.length-1,to),
      logs:b.logs.map((l,j)=>done&&index===j?{...l,done:true}:l)}))
    if(to>=pairs.length)setPanel('逐段复盘')
  }
  useEffect(()=>{
    if(!running)return
    const timer=window.setInterval(flush,100)
    const hide=()=>{if(document.hidden)stop()}
    document.addEventListener('visibilitychange',hide)
    return ()=>{clearInterval(timer);document.removeEventListener('visibilitychange',hide)}
  },[running,index,book])
  useEffect(()=>{
    if(panel) dialog.current?.showModal()
    else dialog.current?.close()
  },[panel])
  useEffect(()=>{
    if(!active||panel)return
    function key(e:KeyboardEvent){
      if(e.ctrlKey||e.metaKey||e.altKey)return
      if(e.code==='Space'){e.preventDefault();if(!e.repeat)toggle()}
      if(e.key==='ArrowLeft'&&index)move(index-1)
      if(e.key==='ArrowRight'&&pairs[index+1])move(index+1)
    }
    window.addEventListener('keydown',key)
    return ()=>window.removeEventListener('keydown',key)
  })
  if(!active)return null
  function edit(){
    stop()
    setDraft(pairs)
    setName(title)
    setError('')
    setPanel('编辑对照稿')
  }
  function save(){
    const rows=draft.map(p=>({...p,zh:p.zh.trim(),en:p.en.trim()}))
    const bad=rows.findIndex(p=>!p.en&&!p.zh||!Number.isInteger(p.seconds)||p.seconds<1||p.seconds>600)
    if(bad!==-1)return setError('第 '+(bad+1)+' 段请填写至少一种语言，目标时间须为 1 至 600 的整数秒')
    update({title:name.trim()||'未命名双语稿',pairs:rows,index:0,logs:emptyLog(rows)})
    setPanel('')
  }
  function download(){
    const text=[title,'目标 '+clock(target)+' · 用时 '+clock(total/1000)+' · 遗漏按计时和手动确认判断',
      ...pairs.map((p,i)=>[i+1+'　'+clock(logs[i].ms/1000)+' / '+clock(p.seconds)+'　'+report(p,logs[i]),p.zh||'（缺中文）',p.en||'（缺英文）'].join('\n'))].join('\n\n')
    const url=URL.createObjectURL(new Blob(['\ufeff',text],{type:'text/plain;charset=utf-8'}))
    const a=document.createElement('a')
    a.href=url
    a.download=title.replace(/[^\p{L}\p{N} -]/gu,'_')+'-排练稿.txt'
    a.click()
    setTimeout(()=>URL.revokeObjectURL(url),5000)
  }
  const lines=(p:Pair)=><>{lang!=='中文'&&<span lang="en">{p.en||'（缺英文）'}</span>}{lang!=='英文'&&<span lang="zh">{p.zh||'（缺中文）'}</span>}</>
  return <section className="ptBi">
    <div className="biBar">
      <button onClick={()=>{stop();leave()}}><ArrowLeft/>普通稿</button>
      <b>中英对照演练</b>
      <button onClick={edit}><FilePenLine/>编辑对照稿</button>
      <button className="ptBlue" onClick={()=>{stop();setPanel('逐段复盘')}}>复盘与导出</button>
    </div>
    <div className="biTabs">{books.map((b,i)=><button key={i} aria-pressed={book===i} onClick={()=>{stop();setBook(i);if(!b.pairs[0].zh&&!b.pairs[0].en){setDraft(b.pairs);setName(b.title);setError('');setPanel('编辑对照稿')}}}>{b.name}</button>)}<small>虚构示例 · 稿件仅本次有效</small></div>
    <div className="ptStage">
      <div className="ptScreen">
        <div className="biInfo"><strong>{title}</strong><span>{index+1} / {pairs.length} 段</span><span className={exceeded?'biLate':''}>{exceeded?'超时 +'+Math.ceil(elapsed/1000-current.seconds)+' 秒':clock(elapsed/1000)} / {clock(current.seconds)}</span></div>
        <progress value={elapsed} max={current.seconds*1000}/>
        <div key={book+'-'+index+'-'+lang} className={'biRead'+(mirror?' ptFlip':'')}>{lines(current)}</div>
        <div className={'biNext'+(mirror?' ptFlip':'')}><b>{pairs[index+1]?'下段':'末段'}</b><div>{pairs[index+1]?lines(pairs[index+1]):'确认后查看复盘'}</div></div>
      </div>
      <div className="biOptions">
        {['双语','英文','中文'].map(l=><button key={l} aria-pressed={lang===l} onClick={()=>setLang(l)}>{l}</button>)}
        <button title="对照镜像" aria-pressed={mirror} onClick={()=>setMirror(!mirror)}><FlipHorizontal2/></button>
        <small>总计 {clock(total/1000)} / {clock(target)}</small>
      </div>
      <div className="biControls">
        <button title="回到上段" disabled={!index} onClick={()=>move(index-1)}><ChevronLeft/></button>
        <button className="ptBlue" disabled={!current.zh&&!current.en} onClick={toggle}>{running?<Pause/>:<Play/>}{running?'暂停':elapsed?'继续':'开始计时'}</button>
        <button disabled={!current.zh&&!current.en} onClick={()=>move(index+1,true)}><Check/>{pairs[index+1]?'已讲，下一段':'确认结束'}</button>
        <button title="跳过本段" onClick={()=>move(index+1)}><ChevronRight/></button>
      </div>
      <small>按 ✓ 确认已讲并换段，按 › 跳过。超时继续计时。</small>
    </div>
    <dialog ref={dialog} aria-label={panel} onCancel={()=>setPanel('')}>
      <div className="ptHeading">{panel}<button title="关闭面板" onClick={()=>setPanel('')}><X/></button></div>
      {panel==='编辑对照稿'&&<>
        <small>中英文独立填写，同一组对齐。不会自动翻译。应用后重置本稿计时，离开前请导出。</small>
        <input aria-label="对照稿标题" type="text" maxLength={60} value={name} onChange={e=>setName(e.target.value)}/>
        <div className="biList">{draft.map((p,i)=>{
          const change=(patch:Partial<Pair>)=>{setError('');setDraft(draft.map((v,j)=>i===j?{...v,...patch}:v))}
          return <div key={i}><div className="biRow"><b>第 {i+1} 段</b><input aria-label={'目标秒数'+(i+1)} type="number" min={1} max={600} value={p.seconds||''} onChange={e=>change({seconds:Number(e.target.value)})}/>秒
            <button title="移除本段" onClick={()=>setDraft(draft.length===1?[blank()]:draft.filter((_,j)=>j!==i))}><Trash2/></button></div>
            {(['zh','en'] as const).map(k=><textarea key={k} aria-label={k+(i+1)} placeholder={k==='zh'?'中文':'English'} maxLength={2000} value={p[k]} onChange={e=>change({[k]:e.target.value})}/>)}</div>
        })}</div>
        {error&&<small role="alert">{error}</small>}
        <div className="ptActions"><button disabled={draft.length>=100} onClick={()=>{setDraft([...draft,blank()]);requestAnimationFrame(()=>dialog.current?.querySelector<HTMLTextAreaElement>('.biList>div:last-child textarea')?.focus())}}><Plus/>新增段落</button><button className="ptBlue" onClick={save}>应用稿件</button></div>
      </>}
      {panel==='逐段复盘'&&<>
        <strong>总用时 {clock(total/1000)} / {clock(target)}</strong>
        <small>未计时且未确认视为遗漏。点段落返回补练。未使用语音识别。</small>
        <div className="biList">{pairs.map((p,i)=><button key={i} onClick={()=>{move(i);setPanel('')}}><b>第 {i+1} 段　{clock(logs[i].ms/1000)} / {clock(p.seconds)}</b><span>{report(p,logs[i])}</span></button>)}</div>
        <div className="ptActions"><button onClick={()=>{update({index:0,logs:emptyLog(pairs)});setPanel('')}}>重置计时</button><button className="ptBlue" onClick={download}><Download/>导出排练稿</button></div>
      </>}
    </dialog>
  </section>
}
