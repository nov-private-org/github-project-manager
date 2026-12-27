import {useEffect,useRef,useState,type ReactNode} from 'react'
import {ArrowLeftRight,Check,ChevronRight,Copy,Download,HardDrive,Info,Plus,SlidersHorizontal,Trash2,X} from '../../icons'
import {useHandoff,sendTo} from '../../src/bridge'
import {blank,compact,csv,fields,forecast,fmt,imported,keys,nameOf,samples,valid,type Key,type Project} from './model'
import Detail from './Detail'
import s from './valuation.module.css'

const storage='bol:valuation:projects:v1'
function restore(){
  try{
    const raw=localStorage.getItem(storage)
    if(raw===null)return {list:samples,saved:false,error:''}
    const list:Project[]=JSON.parse(raw)
    if(Array.isArray(list)&&list.every(valid))return {list,saved:true,error:''}
  }catch{/* Treat unavailable storage like an unreadable record. */}
  return {list:samples,saved:false,error:'无法读取本机记录。当前仅显示示例，开启保存将尝试覆盖旧记录。'}
}
function Modal({title,children,close}:{title:string;children:ReactNode;close:()=>void}){
  const ref=useRef<HTMLDialogElement>(null)
  useEffect(()=>{ref.current?.showModal()},[])
  return <dialog className={s.dialog} ref={ref} onCancel={close}>
    <div className={s.sectionTitle}><h2>{title}</h2><button aria-label="关闭" onClick={close}><X/></button></div>
    {children}
  </dialog>
}
function Amount({field,p,change}:{field:Key;p:Project;change:(v:number)=>void}){
  const [raw,setRaw]=useState<string|null>(null)
  const [label,unit,max]=fields[field]
  const min=field==='month'?1:field==='cap'?p.start:0
  const upper=field==='start'?p.cap:max
  const original=useRef(p[field])
  const accepts=(input:string)=>{
    const n=Number(input)
    return /^\d+(\.\d{0,2})?$/.test(input)&&n>=min&&n<=upper&&(field!=='month'||Number.isInteger(n))
  }
  const validInput=raw===null||accepts(raw)
  return <label className={s.field}>{label}
    <span><input aria-label={label} type="text" inputMode={field==='month'?'numeric':'decimal'} value={raw??p[field]} aria-invalid={!validInput}
      onFocus={()=>{original.current=p[field]}}
      onChange={e=>{
        const text=e.target.value.trim()
        const input=/^\d{1,3}(,\d{3})+(\.\d{0,2})?$/.test(text)?text.replaceAll(',',''):text
        setRaw(input)
        if(accepts(input))change(Number(input))
      }} onBlur={()=>{
        if(!validInput&&original.current!==p[field])change(original.current)
        setRaw(null)
      }}/><i>{unit}</i></span>
    {!validInput&&<small role="alert">限 {fmt(min)}–{fmt(upper)}{field==='month'?' 整数':'，最多两位小数'}，失焦还原</small>}
  </label>
}
type Action='转交机会成本'|'删除项目'|'清除示例'|'开启本机保存'|'关闭本机保存'|'导入盈亏模拟'|'新建项目'
export default function App(){
  const incoming=useHandoff()
  const [initial]=useState(restore)
  const [list,setList]=useState(initial.list)
  const [saved,setSaved]=useState(initial.saved)
  const [error,setError]=useState(initial.error)
  const [index,select]=useState(0)
  const [capacity,setCapacity]=useState(false)
  const [action,ask]=useState<Action|null>(null)
  const [draft,setDraft]=useState('')
  const [used,setUsed]=useState(false)
  const [copyStatus,setCopyStatus]=useState('')
  const editor=useRef<HTMLElement>(null)
  const detail=useRef<HTMLDivElement>(null)
  const p=list[index]
  const results=list.map(entry=>({a:forecast(entry),b:forecast(entry,true)}))
  const active=results[index]
  const firstYear=active?.a.rows.slice(0,12).reduce((sum,row)=>sum+row.profit,0)
  const avgIncome=active?.a.rows.slice(0,12).reduce((sum,row)=>sum+row.income,0)/12
  const summary=p?`创业项目模拟（人民币，税前）\n首年经营利润：${fmt(firstYear)} 元\n首年月均经营利润：${fmt(firstYear/12)} 元\n首年月均收入：${fmt(avgIncome)} 元\n首年月均总成本：${fmt(avgIncome-firstYear/12)} 元\n一次性启动支出：${fmt(p.cost)} 元\n满产月利润：${fmt(active.a.limit)} 元\n断崖后满产月利润：${fmt(active.b.limit)} 元\n断崖资金缺口：${fmt(active.b.gap)} 元\n36 个月净现值：${fmt(active.a.value)} 元。未计税与终值，需核实创始人工时及可分配收入。`:''
  const preview=incoming?.from==='breakeven'?imported(incoming.text):null
  const demos=list.filter(x=>x.sample).length
  function save(next:Project[]){
    try{
      localStorage.setItem(storage,JSON.stringify(next))
      setSaved(true)
      setError('')
    }catch{
      setSaved(false)
      setError('写入失败，现有修改仅在当前页有效。本机可能仍有旧记录。')
    }
  }
  function update(next:Project[]){
    setList(next)
    if(saved)save(next)
  }
  function edit(patch:Partial<Project>){
    update(list.map((item,i)=>i===index?{...item,...patch,sample:false}:item))
  }
  function append(entry:Project){
    update([...list,entry])
    select(list.length)
    requestAnimationFrame(()=>editor.current?.scrollIntoView({block:'start'}))
  }
  function confirm(){
    switch(action){
      case '新建项目': append({...blank,name:draft.trim()}); break
      case '导入盈亏模拟': if(preview){append(preview);setUsed(true)} break
      case '删除项目': update(list.filter((_,i)=>i!==index));select(Math.max(0,index-1));break
      case '清除示例': {
        const next=list.filter(item=>!item.sample)
        update(next);select(Math.max(0,next.indexOf(p)));break
      }
      case '开启本机保存': save(list);break
      case '关闭本机保存':
        try{localStorage.removeItem(storage);setSaved(false);setError('')}
        catch{setError('未能清除记录，请检查浏览器存储权限。')}
        break
      case '转交机会成本':
        if(!sendTo('choice','创业项目模拟',summary))setError('未能转交，请检查目标工具。')
        break
    }
    ask(null)
  }
  function download(){
    const url=URL.createObjectURL(new Blob([csv(list)],{type:'text/csv;charset=utf-8'}))
    const link=document.createElement('a')
    link.href=url;link.download='项目估值与现金流.csv';link.click()
    setTimeout(()=>URL.revokeObjectURL(url),1000)
  }
  return <main className={s.app}>
    <header className={s.header}>
      <div><h1>项目估值</h1><small>36 个月预测 · 人民币 · 税前</small></div>
      <div className={s.actions}>
        <button aria-pressed={saved} onClick={()=>ask(saved?'关闭本机保存':'开启本机保存')}>{saved?<Check/>:<HardDrive/>}{saved?'本机已保存':'本机保存'}</button>
        <button disabled={!list.length} onClick={download}><Download/>导出 CSV</button>
        <button className={s.primary} onClick={()=>{setDraft('');ask('新建项目')}}><Plus/>新建项目</button>
      </div>
    </header>
    {error&&<p className={s.warn} role="alert">{error}</p>}
    {preview&&!used&&<div className={s.incoming}><Info/>收到盈亏模拟摘要<button className={s.link} onClick={()=>ask('导入盈亏模拟')}>查看并导入</button></div>}
    {list.length===0?<section className={s.empty}><ArrowLeftRight/><h2>还没有项目</h2><p>新建项目填写经营假设，或载入三个虚构示例进行比较。</p><button onClick={()=>update(samples)}>载入示例</button></section>:
    <div className={s.grid}>
      <div className={s.main}>
        <section className={s.panel}>
          <div className={s.sectionTitle}><h2><ArrowLeftRight/>项目对比 <small>{list.length}</small></h2>
            {demos>0&&<button className={s.link} onClick={()=>ask('清除示例')}>清除示例</button>}</div>
          <div className={s.switcher}>
            <div className={s.segment}>
              <button aria-pressed={!capacity} onClick={()=>setCapacity(false)}>项目净现值</button>
              <button aria-pressed={capacity} onClick={()=>setCapacity(true)}>满产收入与利润</button>
            </div>
          </div>
          <div className={s.scroll}><table className={s.compare+' '+(capacity?s.capacity:s.valuation)}>
            <thead><tr>{['项目','到顶时间','月收入上限','满产月利润','基准净现值','断崖净现值',''].map(t=><th key={t}><span className={s.wide}>{t}</span><span className={s.narrow}>{({'到顶时间':'到顶','月收入上限':'月收入','满产月利润':'月利润','基准净现值':'基准','断崖净现值':'断崖后'} as Record<string,string>)[t]??t}</span></th>)}</tr></thead>
            <tbody>{list.map((item,i)=>{
              const {a,b}=results[i]
              return <tr key={i} className={index===i?s.selected:''} onClick={()=>select(i)}>
                <td><button aria-pressed={index===i} onClick={()=>select(i)}><i style={{background:['#1764f6','#0fa181','#8960e8','#d7782c'][i%4]}}/><b title={nameOf(item)}>{nameOf(item)}</b>{item.sample&&<em>示例</em>}</button></td>
                <td>{a.top}</td><td>{compact(item.cap)}</td><td className={a.limit<0?s.warn:''}>{compact(a.limit)}</td>
                <td><b>{compact(a.value)}</b></td><td className={b.value<0?s.warn:''}>{compact(b.value)}</td><td><ChevronRight/></td>
              </tr>
            })}</tbody>
          </table></div>
          <div className={s.caption}><span className={s.wide}>净现值按 36 个月净现金流折现，扣除启动支出，不计终值。</span><span className={s.narrow}>{capacity?'按月收入上限测算，金额为元。':'36 个月现金流折现，扣除启动支出。'}</span><button className={s.mobile} onClick={()=>editor.current?.scrollIntoView()}>编辑假设</button></div>
        </section>
        <div ref={detail}><Detail p={p} a={active.a} b={active.b} handoff={()=>{setCopyStatus('');ask('转交机会成本')}}/></div>
      </div>
      <aside ref={editor} className={s.panel}>
        <div className={s.sectionTitle}><h2><SlidersHorizontal/>经营假设</h2>
          <div className={s.actions}><button aria-label="复制项目" title="复制项目" onClick={()=>append({...p,name:nameOf(p).slice(0,43)+' 副本',sample:false})}><Copy/></button>
          <button aria-label="删除项目" title="删除项目" onClick={()=>ask('删除项目')}><Trash2/></button></div>
        </div>
        <div className={s.form} key={index}>
          <label className={s.field}>项目名称<input maxLength={48} value={p.name} placeholder="未命名项目" onChange={e=>edit({name:e.target.value})}/></label>
          {['收入与成本','资金与折现','渠道断崖'].map((title,i)=><div key={title}>
            <h3>{title}</h3>
            <div className={s.fields}>{(i===0?(['cap','start',...keys.slice(2,6)] as Key[]):keys.slice([0,6,9][i],[6,9,12][i])).map(k=><Amount key={k} field={k} p={p} change={v=>edit({[k]:v})}/>)}</div>
            {i===2&&<small>冲击后收入保留 {fmt(100-active.b.hit*100)}%，固定费用不变。</small>}
          </div>)}
          <label className={s.field}>假设依据与风险<textarea maxLength={1600} rows={4} value={p.note} placeholder="记录日期、数据来源及待验证条件" onChange={e=>edit({note:e.target.value})}/></label>
          <small>{saved?'修改自动保存至此浏览器。':'修改即时生效，刷新或离开后丢失。'}{p.sample?'编辑后转为自建项目。':''}</small>
          <button className={s.mobile} onClick={()=>detail.current?.scrollIntoView()}>查看预测</button>
        </div>
      </aside>
    </div>}
    {action&&<Modal title={action} close={()=>ask(null)}>
      <form onSubmit={e=>{e.preventDefault();confirm()}}>
        {action==='新建项目'&&<><label className={s.field}>项目名称<input autoFocus maxLength={48} required value={draft} onChange={e=>setDraft(e.target.value)} placeholder="例如：内容订阅"/></label><p>请先填写月收入上限，再填首月收入。年折现率默认 15%，可自行调整。</p></>}
        {action==='清除示例'&&<p>清除 {demos} 个未编辑示例，保留所有自建项目及修改过的示例。</p>}
        {action==='删除项目'&&<p>确认删除「{nameOf(p)}」及其假设？删除后无法恢复。</p>}
        {action==='开启本机保存'&&<p>允许将全部项目、财务参数及备注保存在此浏览器？后续更改自动保存，包括对已有本机记录的覆盖。共用设备上的其他人也可能看到。</p>}
        {action==='关闭本机保存'&&<p>清除此工具保存在浏览器中的全部记录。当前页面仍可继续编辑。</p>}
        {action==='导入盈亏模拟'&&preview&&<><p>{preview.note}</p><p>新增独立项目，首月收入 ¥{fmt(preview.start)}，固定费用 ¥{fmt(preview.fixed)}。不修改现有项目。</p></>}
        {action==='转交机会成本'&&<><p>{summary}</p><p>仅在本机转交上方匿名摘要，请确认不含敏感信息。若目标工具未自动导入，可先复制摘要，按首年月均收入、月均总成本和启动支出填写，避免重复扣费。{!saved&&'当前未保存，跳转将丢失编辑。'}</p>
          <button type="button" onClick={async()=>{
            try{await navigator.clipboard.writeText(summary);setCopyStatus('已复制')}
            catch{setCopyStatus('复制失败，请选中上方文字复制')}
          }}><Copy/>复制摘要</button> <small role="status">{copyStatus}</small>
        </>}
        <div className={s.actions}><button type="button" onClick={()=>ask(null)}>取消</button><button className={s.primary} disabled={action==='新建项目'&&!draft.trim()}>{action==='新建项目'?'创建':'确认'+action}</button></div>
      </form>
    </Modal>}
  </main>
}
