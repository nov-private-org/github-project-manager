import {useEffect, useMemo, useRef, useState, type ReactNode} from 'react'
import {Check, FileUp, X} from '../../icons'
import {analyze, blank} from './cloze'
import {readPdf} from './pdf'
import {extract, stats, type Deck, type Item, type Mode} from './model'
import {activeClock,csv,measured,metrics,modes,names,reuse,type Measured} from './trial'
import s from './style.module.css'

export function Modal({title,close,children}:{title:string;close:()=>void;children:ReactNode}){
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(()=>{
    const el = ref.current!
    el.showModal()
    return ()=>el.close()
  },[])
  return <dialog ref={ref} className={s.dialog} aria-label={title} onCancel={close}>
    <header><h2>{title}</h2><button onClick={close} aria-label="关闭"><X/></button></header>
    {children}
  </dialog>
}

export function Importer({initial,save,close,persist}:{
  initial?:{text:string;title:string};save:(d:Deck,generated:number,reselected:number)=>void;close:()=>void;persist:boolean
}){
  const [include,setInclude]=useState(!initial)
  const [title,setTitle]=useState(initial?.title.slice(0,80) || '')
  const [text,setText]=useState(initial?.text || '')
  const [err,setErr]=useState('')
  const [mode,setMode]=useState<'term'|'cloze'|null>(null)
  const [selected,setSelected]=useState<Record<number,number>>({})
  const [page,setPage]=useState(0)
  const [pdf,setPdf]=useState<File>()
  const [notice,setNotice]=useState('')
  const [busy,setBusy]=useState(false)
  const abort=useRef<AbortController|null>(null)
  useEffect(()=>()=>abort.current?.abort(),[])
  const terms=useMemo(()=>text.length<=100000 ? extract(text) : [],[text])
  const cloze=mode ? mode==='cloze' : text.trim().length>=6 && (!terms.length || /^(决定|争议|其他|行动)：/m.test(text) || (!/[：:\t]/.test(text) && /[。！？]/.test(text)))
  const rows=useMemo(()=>cloze && text.length<=100000 ? analyze(text) : [],[text,cloze])
  const items=useMemo(()=>cloze ? rows.flatMap((r,n)=>selected[n]===-1?[]:[blank(r,selected[n]??0)]) : terms,[cloze,rows,selected,terms])
  function replace(raw:string,file?:File){
    setText(raw);setSelected({});setPage(0);setErr('');setNotice('');setPdf(undefined)
    if(file)setTitle(file.name.replace(/\.[^.]+$/,'').slice(0,80))
  }
  async function load(file?:File){
    if(!file || busy)return
    setErr('');setPdf(undefined)
    if(/\.pdf$/i.test(file.name)){
      if(!file.size || file.size>16*1024*1024)return setErr('请选择非空且不超过 16 MB 的 PDF。')
      setPdf(file);return
    }
    if(file.size>400000 || !/\.(txt|md|tsv)$/i.test(file.name))return setErr('请选择 400 KB 以内的 TXT、MD 或 TSV 文本，或 16 MB 以内的 PDF。')
    if(text && !confirm('用文件替换当前输入与选词？'))return
    setBusy(true)
    try{
      const raw=await file.text()
      if(raw.includes('\0') || raw.includes('\uFFFD')) throw Error()
      replace(raw,file)
    }catch{setErr('读取失败，请使用 UTF-8 纯文本。')}
    finally{setBusy(false)}
  }
  async function parsePdf(){
    if(!pdf || busy || (text && !confirm('读取成功后替换当前输入与选词？')))return
    const controller=new AbortController()
    abort.current=controller
    const timer=setTimeout(()=>controller.abort(),45000)
    setBusy(true);setErr('')
    try{
      const data=await readPdf(pdf,controller.signal)
      replace(data.text,pdf)
      setNotice('已读取 '+data.pages+' 页 · 请核对文本顺序和换行')
    }catch(e){setErr(controller.signal.aborted?'读取超时，请粘贴文字。':e instanceof Error?e.message:'读取失败，请粘贴文字。')}
    finally{setBusy(false);clearTimeout(timer)}
  }
  return <Modal title="导入讲义" close={close}>
    <label>讲义名称<input maxLength={80} value={title} onChange={e=>setTitle(e.target.value)} placeholder="例如：心理学第三讲"/></label>
    <div className={s.row}><strong>讲义原文</strong><label className={s.file}><FileUp/>选择文本或 PDF<input disabled={busy} type="file" accept=".txt,.md,.tsv,.pdf" onChange={e=>{void load(e.target.files?.[0]);e.target.value=''}}/></label></div>
    <small>PDF ≤ 16 MB，仅本机启动器读取文字，不支持扫描件 OCR。静态版请粘贴文字。</small>
    {pdf && <div className={s.row}><small>{pdf.name}</small><button disabled={busy} onClick={parsePdf}>{busy?'正在读取…':'本机读取 PDF'}</button></div>}
    {notice && <small>{notice}</small>}
    {err && <p role="alert">{err}</p>}
    <textarea disabled={busy} aria-label="讲义原文" rows={4} value={text} onChange={e=>replace(e.target.value)} placeholder="粘贴自然段落，或每行一组“术语：解释”"/>
    <div className={s.switcher}>
      <button aria-pressed={!cloze} onClick={()=>setMode('term')}>术语模式</button>
      <button aria-pressed={cloze} onClick={()=>setMode('cloze')}>原文挖空</button>
    </div>
    <small>{cloze?'本机分词，按数值、名称和词频选词。闪卡和测验均补原词，修改原文会重置选词。':'本地规则按冒号、制表符或“是”“为”提取。闪卡看词忆义，测验看义写词。'}</small>
    {cloze && rows.length ? <>
      <div className={s.row}><strong>保留 {items.length} / {rows.length} 题</strong><small>可改选答案或取消勾选</small></div>
      <div className={s.preview}>{rows.slice(page*8,page*8+8).map((r,j)=>{
        const n=page*8+j
        const value=selected[n]??0
        const w=r.words[Math.max(value,0)]
        return <section key={n} className={s.choice}>
          <label><input type="checkbox" checked={value!==-1} onChange={e=>setSelected({...selected,[n]:e.target.checked?0:-1})}/> 第 {r.line} 行 · 第 {n+1} 题</label>
          <div>{r.text.slice(0,w.at)}<mark>____</mark>{r.text.slice(w.at+w.text.length)}</div>
          <select aria-label={'第 '+(n+1)+' 题挖空词'} disabled={value===-1} value={Math.max(value,0)} onChange={e=>setSelected({...selected,[n]:Number(e.target.value)})}>
            {r.words.map((word,k)=><option key={k} value={k}>{word.text}</option>)}
          </select>
        </section>
      })}</div>
      {rows.length>8&&<div className={s.row}><button disabled={!page} onClick={()=>setPage(page-1)}>上一页</button>{page+1} / {Math.ceil(rows.length/8)}<button disabled={(page+1)*8>=rows.length} onClick={()=>setPage(page+1)}>下一页</button></div>}
    </> : items.length ? <><p>识别到 <b>{items.length}</b> 组 · 跳过 {text.split('\n').filter(x=>x.trim()).length-items.length} 个重复或未匹配行</p>
      <div className={s.preview}>{items.map(i=><div key={i.line}><small>行 {i.line}</small><b>{i.card.q}</b>　{i.card.a}</div>)}</div></> :
      text && <p role="alert">{text.length>100000?'讲义不能超过 10 万字':cloze?'未找到合适原词，请换用完整句子或切换术语模式。':'未找到词义对，请改成“术语：解释”。'}</p>}
    <label className={s.toggle}><input type="checkbox" checked={include} onChange={e=>setInclude(e.target.checked)}/>纳入匿名试用统计（示例请取消）</label>
    <p>{persist?'本机保存已开启，将保存完整讲义与作答记录。':'仅本次使用，刷新或离开会清空。可在数据管理中开启本机保存。'}</p>
    <button className={s.primary} disabled={!items.length || !title.trim() || busy} onClick={()=>save({id:crypto.randomUUID(),title:title.trim(),source:text,items,sample:false},include?(cloze?rows.length:items.length):0,cloze?Object.values(selected).filter(v=>v>0).length:0)}>导入并开始学习</button>
  </Modal>
}
export function Editor({item,mode,source,save,close}:{item:Item;mode:Mode;source:string;save:(i:Item)=>void;close:()=>void}){
  const p=item[mode]
  const [q,setQ]=useState(p.q)
  const [a,setA]=useState(p.a)
  const [clock]=useState(()=>activeClock(performance.now(),document.hasFocus()&&!document.hidden))
  const tick=(interaction=false)=>clock(performance.now(),document.hasFocus()&&!document.hidden,interaction)
  const [seconds,setSeconds]=useState(0)
  useEffect(()=>{
    const activity=()=>tick(true)
    const visibility=()=>tick()
    const events=['pointerdown','keydown','input','wheel','touchmove']
    events.forEach(e=>window.addEventListener(e,activity))
    document.addEventListener('visibilitychange',visibility)
    window.addEventListener('blur',visibility)
    window.addEventListener('focus',visibility)
    const id=setInterval(()=>setSeconds(Math.floor(tick()/1000)),500)
    return ()=>{
      clearInterval(id)
      events.forEach(e=>window.removeEventListener(e,activity))
      document.removeEventListener('visibilitychange',visibility)
      window.removeEventListener('blur',visibility)
      window.removeEventListener('focus',visibility)
    }
  },[clock])
  function finish(){
    const edited=p.q!==q.trim() || p.a!==a.trim()
    const elapsed=tick()
    const next={...p,q:q.trim(),a:a.trim(),checks:p.checks+1,edits:p.edits+Number(edited),ms:p.ms+elapsed,correction:(p.correction??0)+(edited?elapsed:0)}
    save(mode==='card'?{...item,card:next,...(edited?{interval:0,due:0}:{})}:{...item,quiz:next})
  }
  return <Modal title={mode==='card'?'校对闪卡':'校对测验'} close={close}>
    <small>原文 · 第 {item.line} 行</small>
    <blockquote>{source.split('\n')[item.line-1]}</blockquote>
    <label>{mode==='card'?'正面':'题干'}<textarea rows={3} value={q} onChange={e=>setQ(e.target.value)}/></label>
    <label>答案<textarea rows={3} value={a} onChange={e=>setA(e.target.value)}/></label>
    <small>仅修改当前模式。{mode==='card'?'修改后重置此卡复习间隔。':'历史错答需重测答对后移出。'}</small>
    <footer><span>有效校对 {seconds} 秒</span><button className={s.primary} disabled={!a.trim()||!q.trim()} onClick={finish}><Check/>完成校对</button></footer>
  </Modal>
}
const seconds=(ms:number)=>Number((ms/1000).toFixed(3))+' 秒'
function Manual({deck,replace}:{deck:Measured;replace:(d:Deck)=>void}){
  const [values,setValues]=useState<(string|number)[]>(()=>modes.map(mode=>(deck.trial.manual[mode]??0)/1000||''))
  const [saved,setSaved]=useState(false)
  const invalid=values.some(v=>v!==''&&(!Number.isFinite(Number(v))||Number(v)<0.001||Number(v)>86400))
  return <form className={s.manual} onSubmit={e=>{
    e.preventDefault()
    if(invalid)return
    const manual=Object.fromEntries(modes.flatMap((mode,n)=>values[n]!==''?[[mode,Math.round(Number(values[n])*1000)]]:[]))
    replace({...deck,trial:{...deck.trial,manual}})
    setSaved(true)
  }}>
    <strong>手工对照 · 同一材料各制作 {deck.items.length} 题</strong>
    <small>填写独立手工制作的实测总秒数，未测留空。保存空值可清除样本。</small>
    <div>{modes.map((mode,n)=>{
      const m=metrics([deck],mode)
      const manual=deck.trial.manual[mode]
      return <label key={mode}>{names[mode]}（秒）
        <input type="number" min="0.001" max="86400" step="0.001" placeholder="未测" value={values[n]} onChange={e=>{
          setValues(values.map((v,k)=>k===n?e.target.value:v));setSaved(false)
        }}/>
        <small>{!manual?'未录入样本':m.checked!==m.retained?'全量校对后可比较':('手工减校对 '+seconds(manual-m.ms))}</small>
      </label>
    })}</div>
    {invalid&&<p role="alert">请输入 0.001 至 86400 秒。</p>}
    <button className={s.primary} disabled={invalid}>保存手工用时</button>
    {saved&&<span role="status">已更新本次试用记录</span>}
  </form>
}
function measurements(ds:Measured[],mode:Mode){
  const m=metrics(ds,mode)
  return <div className={s.measure} key={mode}>
    <strong>{names[mode]}</strong>
    <span>{m.checked} / {m.retained}</span>
    <span>{m.checked?seconds(m.ms):'—'}</span>
    <span>{m.edited}</span>
    <span>{m.edited?seconds(m.correction/m.edited):'—'}</span>
  </div>
}
function Measures({ds}:{ds:Measured[]}){
  return <>
    <div className={s.measure}><span>模式</span><span>校对 / 保留</span><span>有效校对</span><span>更正题数</span><span>每题订正</span></div>
    {modes.map(m=>measurements(ds,m))}
  </>
}
export function Report({decks,deck,replace,download}:{decks:Deck[];deck:Deck;replace:(d:Deck)=>void;download:(name:string,raw:string)=>void}){
  const real=decks.filter(measured)
  return <section className={s.report}>
    <div className={s.row}>
      <h2>匿名试用统计</h2>
      <button className={s.primary} disabled={!real.length} onClick={()=>download('匿名试用统计.csv',csv(real))}>导出匿名 CSV</button>
    </div>
    <p>纳入 {real.length} 份材料，排除示例、未勾选材料及旧版记录。默认仅本次页面有效。</p>
    <div className={s.reuse}>
      {(['visits',...modes] as const).map(key=>{
        const r=reuse(real,key)
        return <div key={key}><small>{key==='visits'?'学习或导入':names[key]+'学习'}复用率</small>
          <b>{r.started?Number((100*r.returned/r.started).toFixed(1))+'%':'—'}</b>
          <small>{r.returned} / {r.started} 人</small>
        </div>
      })}
    </div>
    <small>同一存档视为一位匿名学习者。跨日或间隔至少 30 分钟后再次主动使用算新一轮。分母为有记录者，分子为至少两轮者。闪卡只计评分，测验只计提交，总体另计成功导入。浏览和校对不计。</small>
    <h3>全部入组材料</h3>
    <Measures ds={real}/>
    <p>题数去重。有效校对累计已保存的前台时间，连续无操作超过 30 秒暂停。每题订正为实际修改并保存的有效用时总和 ÷ 更正题数。未测显示 —。</p>
    <h3>当前材料 · {deck.title}</h3>
    {measured(deck)?<>
      <small>生成 {deck.trial.generated} · 保留 {deck.items.length} · 预览改选 {deck.trial.reselected}（两模式共享，单列）</small>
      <Measures ds={[deck]}/>
      <p>闪卡学习 {deck.trial.card.length} 轮 · 测验学习 {deck.trial.quiz.length} 轮</p>
      <Manual key={deck.id} deck={deck} replace={replace}/>
    </>:<p>当前材料未纳入试用统计。</p>}
    <details open><summary>当前材料历史记录（含旧版）</summary>
      {modes.map(mode=>{
        const r=stats([deck],mode)
        const total=stats(real,mode)
        return <div key={mode}>
          <div className={s.row}>
            <strong>{names[mode]}</strong><span>{r.edits} 次修改</span>
            <span>{r.checks} 次校对</span><span>{r.days} 天</span>
          </div>
          <small>累计 {seconds(r.ms)} · 每次 {r.checks?seconds(r.ms/r.checks):'—'} · 入组讲义跨日复用 {total.started?Math.round(100*total.returned/total.started)+'%（'+total.returned+'/'+total.started+'）':'—'}</small>
        </div>
      })}
    </details>
    <p>CSV 不含标题、原文、答题内容或时间戳。汇总时按随机学习者码去重，同一人的多份导出仅保留最新完整文件。共用设备或清空存档可能导致人数偏差。</p>
  </section>
}
