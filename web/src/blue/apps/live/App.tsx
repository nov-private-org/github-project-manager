import Tool from '../../../fieldkit/Tool';
import { useEffect, useRef, useState } from 'react'
import { ArrowUpRight, ChevronDown, CircleCheck, Database, Download, FileUp, Flag, Info, Pencil, Trash2, X } from '../../icons'
import { sendTo, useHandoff } from '../../src/bridge'
import { actions, csv, day, days, issues, parse, previousPeriod, reached, sample, span, stats, total, type Show } from './model'
import { Trend } from './Trend'
import './live.css'

type Source={start:string,text:string}
type Data={list:Show[],demo:boolean,sources?:Source[]}
function validSource(value:unknown):value is Source{
  return !!value && typeof value==='object' && 'start' in value && typeof value.start==='string'
    && 'text' in value && typeof value.text==='string' && !!value.text.trim()
}
const key='bol:live:v1'
const demo=()=>({list:sample(),demo:true})
function initial():Data{
  try{
    const raw=localStorage.getItem(key)
    if(raw){
      const data=JSON.parse(raw)
      const list:Show[]=data.list.length?parse(csv(data.list,false)):[]
      const sources:Source[]=Array.isArray(data.sources)?data.sources.filter(validSource):[]
      return {demo:data.demo===true,list,sources:sources.filter(n=>list.some(s=>s.start===n.start))}
    }
  }catch{return {list:[],demo:false}}
  return demo()
}
const fmt=(n:number)=>n.toLocaleString('zh-CN',{maximumFractionDigits:1})
const pct=(a:number,b:number)=>b?fmt(a/b*100)+'%':'—'
function download(name:string,content:string){
  const a=document.createElement('a')
  a.href=URL.createObjectURL(new Blob(['\uFEFF',content],{type:'text/plain;charset=utf-8'}))
  a.download=name
  a.click()
  setTimeout(()=>URL.revokeObjectURL(a.href),1000)
}
function summary(list:Show[]){
  const s=stats(list)
  return [list.length+' 场 · '+s.duration+' 分钟','场内去重观众合计 '+s.uv+' 人次','时长加权平均在线 '+fmt(s.avg)+' 人 · 采样峰值 '+s.peak+' 人','自然 / 付费在线人分钟 '+s.free+' / '+s.paid,'有效互动 '+s.events+' 次（有效评论 '+s.comments+'，分享 '+s.shares+'），每百观众 '+(s.uv?fmt(s.events*100/s.uv):'—')+' 次','待核对 '+list.reduce((n,item)=>n+issues(item).length,0)+' 项'].join('\n')
}
export default function App(){
  const [data,setData]=useState(initial)
  const {list,demo:isDemo,sources=[]}=data
  const incoming=useHandoff()
  const [dismissed,dismiss]=useState(false)
  const [includeSource,include]=useState(false)
  const [target,setTarget]=useState('')
  const pending=!dismissed&&incoming?.from==='campaign'?incoming.text.trim():''
  const duplicate=sources.some(n=>n.start===target&&n.text===pending)
  function updateSources(next:Source[]){
    setData({...data,sources:next})
    change(true);tell('');open('')
  }
  const [tab,setTab]=useState(0)
  const [index,select]=useState(0)
  const [ref,setRef]=useState(1)
  const [lo,from]=useState('')
  const [hi,to]=useState('')
  const [modal,open]=useState('')
  const dialog=useRef<HTMLDialogElement>(null)
  const [message,tell]=useState('')
  const [raw,input]=useState('')
  const [error,warn]=useState('')
  const [pos,seek]=useState(0)
  const [note,write]=useState('')
  const [dirty,change]=useState(false)
  const [goal,setGoal]=useState('1000')
  useEffect(()=>{if(modal)dialog.current?.showModal()},[modal])
  useEffect(()=>{
    if(!dirty)return
    const prevent=(e:BeforeUnloadEvent)=>{e.preventDefault();e.returnValue=true}
    window.addEventListener('beforeunload',prevent)
    return ()=>window.removeEventListener('beforeunload',prevent)
  },[dirty])
  const show=list[index], base=list[ref]
  const first=lo||dayOrEmpty(list.at(-1)), last=hi||dayOrEmpty(list[0])
  const range=list.filter(s=>day(s)>=first&&day(s)<=last)
  const selected=tab===1?range:tab===2?list:show?[show]:[]
  const prior=tab===1?previousPeriod(list,first,last):null
  const compare=prior?.list??(tab===0&&base?[base]:[])
  const current=stats(selected), prev=compare.length?stats(compare):null
  const compareTitle=prior?'前期 '+prior.first+' 至 '+prior.last:base?'对照场 '+base.start+' '+base.title:''
  const compareText=prev?[compareTitle,summary(compare),...compare.flatMap(issues)]:[]
  const hit=reached(selected,+goal)
  const goalText=+goal>0?'在线 ≥ '+fmt(+goal)+' 人 · 达标 '+hit.count+' 场，累计 '+hit.minutes+' 分钟，单场最长连续 '+hit.longest+' 分钟':''
  const frequency=range.length?'每 7 天 '+fmt(range.length*7/days(first,last))+' 场':''
  const alerts=list.flatMap((s,i)=>issues(s).map(reason=>({s,i,reason})))
  const nums=(s:ReturnType<typeof stats>)=>[s.avg,s.peak,s.uv,s.events]
  function replace(next:Data){
    setData(next);select(0);setRef(1);setTab(0);from('');to('');open('');change(true);tell('')
  }
  function persist(next:Data){
    if(next.list.length && csv(next.list,false).length>2000000){warn('数据量过大，请导出备份。');return}
    try{
      localStorage.setItem(key,JSON.stringify(next))
      change(false);tell(next.list.length?'已保存到本机':'已清空');open('')
    }catch{warn('本机存储不可用或空间不足，请导出备份。')}
  }
  function choose(i:number){
    if(i===ref)setRef(index)
    select(i);setTab(0)
  }
  function edit(i:number){seek(i);write(show.points[i].note);open('时间轴标记')}
  function updateNote(value:string){
    const copy=structuredClone(data)
    copy.list[index].points[pos].note=value
    setData(copy);change(true);tell('');open('')
  }
  function startImport(){input('');warn('');open('导入场次')}
  function preview(){
    try{return {list:parse(raw),error:''}}catch(e){return {list:[],error:(e as Error).message}}
  }
  const draft=modal==='导入场次'&&raw?preview():null
  const label=(s:Show)=>s.start.slice(5,10).replace('-','/')+' · '+s.title+(list.some(item=>item!==s&&day(item)===day(s)&&item.title===s.title)?' '+s.start.slice(11):'')
  const attached=sources.filter(n=>selected.some(s=>s.start===n.start))
  const report=selected.length?[(isDemo?'【示例】':'')+'直播复盘',...(tab===1?[first+' 至 '+last+' · '+frequency]:[]),summary(selected),goalText,...selected.map(s=>[s.start+' '+s.title,summary([s]),...issues(s),...(includeSource?attached.filter(n=>n.start===s.start).map(n=>'来源备注 · 推广归因（咨询线索，不计入观众或互动）\n'+n.text):[]),...s.points.filter(p=>p.note).map(p=>p.t+' 分钟 · '+p.note)].join('\n')), ...compareText].join('\n\n'):''
  const share=(isDemo?'【示例】':'')+summary(selected)+(goalText?'\n'+goalText:'')+(prev?'\n对照场\n'+summary(compare):'')
  return <main className="lv">
    <header className="lv-row">
      <div><h1>直播复盘</h1>{isDemo&&<em>示例数据</em>}{dirty&&<small>未保存</small>}{!dirty&&message&&<small role="status">{message}</small>}</div>
      <div>
        <Tool name="live">两场对比</Tool>
        {list.length>0&&<><button onClick={()=>{warn('');open('本机数据')}}><Database/>本机数据</button><button disabled={!selected.length} onClick={()=>{include(false);open('导出复盘')}}><Download/>导出</button></>}
        <button className="lv-primary" onClick={startImport}><FileUp/>导入场次</button>
      </div>
    </header>
    {pending&&<section className="lv-source lv-row">
      <div><b>收到推广归因摘要</b><small>仅作来源备注，未计入直播数据</small></div>
      <div><button onClick={()=>dismiss(true)}>忽略</button>
        <button className="lv-primary" onClick={()=>{setTarget(show?.start??'');open('预览推广归因')}}>预览摘要</button></div>
    </section>}
    {!list.length?<section className="lv-empty"><FileUp size={38}/><h2>还没有直播场次</h2><p>导入 CSV 查看并发趋势，或用示例体验对照复盘。</p><button onClick={()=>replace(demo())}>载入示例</button></section>:<>
    <nav>{['单场复盘','多场分析','异常核对'].map((name,i)=><button key={name} aria-pressed={tab===i} onClick={()=>setTab(i)}>{name}{i===2&&alerts.length>0&&<em>{alerts.length}</em>}</button>)}<button onClick={()=>open('指标口径')}><Info/>指标口径</button></nav>
    {attached.length>0&&<section className="lv-source">
      <h2>来源备注 · 推广归因</h2><p>咨询线索不计入观众、在线或互动。修改后需保存到本机才会保留。</p>
      {attached.map((n,i)=><article key={i}>
        <div className="lv-row"><b>{n.start} · {list.find(s=>s.start===n.start)?.title}</b>
        <button onClick={()=>updateSources(sources.filter(item=>item!==n))}><Trash2/>删除备注</button></div>
        <p>{n.text}</p>
      </article>)}
    </section>}
    {tab===2?<section className="lv-review"><h2>待核对 · {alerts.length}</h2><p>检查全部场次。提示不自动剔除数据，修正后可重新导入覆盖同一开播时间。</p>
      {alerts.length===0&&<p><CircleCheck size={18}/> 未发现峰值越界、稀疏采样或突变</p>}
      {alerts.map(({s,i,reason})=><div className="lv-row" key={s.start+reason}><span><b>{label(s)}</b>　{reason}</span><button onClick={()=>choose(i)}>查看场次</button></div>)}</section>:<>
    <div className="lv-row lv-filters">{tab===0?<><div>
      <label>本场<select value={index} onChange={e=>choose(+e.target.value)}>{list.map((s,i)=><option key={s.start} value={i}>{label(s)}</option>)}</select><ChevronDown/></label>
      <label>对照<select value={base?ref:-1} onChange={e=>setRef(+e.target.value)}><option value={-1}>不对照</option>{list.map((s,i)=>i!==index&&<option key={s.start} value={i}>{label(s)}</option>)}</select><ChevronDown/></label>
    </div><small>{show.start} 开播　·　{show.duration} 分钟</small></>:<><div><label>从<input type="date" value={first} onChange={e=>from(e.target.value)}/></label><label>至<input type="date" value={last} onChange={e=>to(e.target.value)}/></label><button onClick={()=>{from('');to('')}}>全部</button></div><b>{range.length} 场　{frequency}</b></>}</div>
    {!selected.length?<section className="lv-empty">{first>last?'开始日期不能晚于结束日期':'区间内没有直播'}</section>:<>
    {prior&&<p className="lv-prior">{compareTitle} · {prev?prior.list.length+' 场，每 7 天 '+fmt(prior.list.length*7/days(first,last))+' 场':'无记录'}。仅比较已导入场次。</p>}
    <div className="lv-kpis">{['平均在线','峰值在线',tab?'去重观众合计':'去重观众','有效互动'].map((name,i)=>{
      const n=nums(current)[i],b=prev?nums(prev)[i]:0
      return <div key={name}><span>{name}</span><strong>{fmt(n)} <small>{i===3?'次':i===2&&tab?'人次':'人'}</small></strong>
        {prev?<small>{tab?'较前期':'较对照'} <b className={n>b?'lv-up':n<b?'lv-down':''}>{b?(n>b?'+':'')+pct(n-b,b):'—'}</b></small>:<small>{['按时长加权','采样最大值','按场去重','有效评论 + 分享'][i]}</small>}</div>
    })}</div>
    <div className="lv-columns">
      {tab===0?<Trend key={show.start} show={show} base={base} edit={edit}/>:<section className="lv-multi"><h2>场次表现</h2><p>按开播日筛选 · 共 {current.duration} 分钟，{new Set(range.map(day)).size} 个开播日</p>
        {range.map(s=><button key={s.start} onClick={()=>choose(list.indexOf(s))}><span>{label(s)}</span><i><b style={{width:pct(stats([s]).avg,current.peak)}}/></i>{fmt(stats([s]).avg)} 人</button>)}<small>条长为平均在线占区间最高峰值的比例，点击查看单场。</small></section>}
      <aside><h2>在线来源</h2><p>按观看人分钟占比</p><div className="lv-bar"><i style={{width:pct(current.free,current.free+current.paid)}}/><i style={{width:pct(current.paid,current.free+current.paid)}}/></div>
      {['自然','付费'].map((v,i)=>{const n=i?current.paid:current.free;return <div className="lv-row" key={v}><span><i/>{v}</span><small>平均 {fmt(n/current.duration)} 人</small><b>{pct(n,current.free+current.paid)}</b></div>})}
      <hr/><h2>互动构成</h2><div className="lv-row"><span>有效评论</span><b>{fmt(current.comments)}</b></div><div className="lv-row"><span>分享</span><b>{fmt(current.shares)}</b></div><div className="lv-row"><small>点赞（不计入）</small><small>{fmt(current.likes)}</small></div>
      <p>每百观众有效互动 {current.uv?fmt(100*current.events/current.uv):'—'} 次</p></aside>
    </div>
    <section className="lv-goal">
      <label>在线目标<input inputMode="numeric" value={goal} aria-label="在线目标" onChange={e=>{if(/^\d{0,9}$/.test(e.target.value))setGoal(e.target.value)}}/>人</label>
      {+goal>0?<><div><b>{hit.minutes} 分钟</b> 累计达标 · 占直播时长 {pct(hit.minutes,current.duration)}</div><div>最长连续 <b>{hit.longest} 分钟</b></div>
      <div>{tab?<span>达标 <b>{hit.count} / {selected.length} 场</b></span>:prev?'对照达标 '+reached(compare,+goal).minutes+' 分钟':'按采样区间估算'}</div></>:<span>请输入正整数</span>}
    </section>
    <section className="lv-detail"><div className="lv-row"><h2>{tab?'场次明细':'采样明细'}</h2><button onClick={()=>{warn('');open('转交推广归因')}}>转交推广归因<ArrowUpRight/></button></div>
    <div className="lv-scroll"><table><thead><tr>{(tab?['场次','时长 / 分','去重观众','平均在线','峰值在线','有效互动','付费占比']:['分钟区间','同时在线','自然','付费','有效评论','分享','点赞','标记']).map(h=><th key={h}>{h}</th>)}</tr></thead>
    <tbody>{tab?range.map(s=>{const m=stats([s]);return <tr key={s.start}><td><button onClick={()=>choose(list.indexOf(s))}>{label(s)}</button></td>{[s.duration,s.uv,m.avg,m.peak,m.events].map((n,i)=><td key={i}>{fmt(n)}</td>)}<td>{pct(m.paid,m.paid+m.free)}</td></tr>}):show.points.map((p,i)=><tr key={p.t}><td>{p.t} – {p.t+span(show,i)}</td>{[total(p),p.free,p.paid,p.comments,p.shares,p.likes].map((n,j)=><td key={j}>{fmt(n)}</td>)}<td><button onClick={()=>edit(i)}>{p.note?<Flag/>:<Pencil/>}{p.note||'标记'}</button></td></tr>)}</tbody></table></div></section>
    </>}</>}</>}
    {modal&&<dialog ref={dialog} onCancel={()=>open('')}>
      <div className="lv-row"><h2>{modal}</h2><button aria-label="关闭" onClick={()=>open('')}><X/></button></div>
      {modal==='预览推广归因'&&<>
        <p>仅将以下内容附到所选场次。咨询线索与观众、在线人数和互动次数分开记录。</p>
        <pre>{pending}</pre>
        {list.length?<><label>附到场次<select aria-label="附到场次" value={target} onChange={e=>setTarget(e.target.value)}>
          {list.map(s=><option value={s.start} key={s.start}>{s.start} · {s.title}</option>)}
        </select><ChevronDown/></label>
        {duplicate&&<p role="alert">该场次已有相同备注</p>}
        <button className="lv-primary" disabled={duplicate||!target} onClick={()=>{
          updateSources([...sources,{start:target,text:pending}])
          choose(list.findIndex(s=>s.start===target))
          dismiss(true)
        }}>确认附为来源备注</button></>:<><p>暂无直播场次，请先导入后再预览附注。</p><button onClick={startImport}>导入场次</button></>}
      </>}
      {modal==='导入场次'&&<>
        <p>每个采样区间一行，首段从第 0 分钟开始。自然和付费填互斥的在线人数，互动填该段新增次数。去重观众填整场平台值，每行相同。</p>
        <div className="lv-actions"><button onClick={()=>download('直播模板.csv',csv([sample()[0]]))}><Download/>下载示例模板</button>
        <input type="file" accept=".csv,.txt" aria-label="选择 CSV" onChange={async e=>{
          const file=e.target.files?.[0]
          if(!file)return
          e.target.value=''
          input('');warn('')
          try{if(file.size>6000000)throw Error();input(await file.text())}catch{warn('文件超过 6 MB 或读取失败')}
        }}/></div>
        <textarea aria-label="粘贴 CSV" placeholder="粘贴带表头的 UTF-8 CSV" value={raw} onChange={e=>{input(e.target.value);warn('')}}/>
        {draft?.error&&<p role="alert">{draft.error}</p>}
        {draft?.list.length?<><p>识别 {draft.list.length} 场 · {draft.list.reduce((n,s)=>n+s.points.length,0)} 段 · {draft.list.flatMap(issues).length} 项待核对。导入仅改变当前页面，保存后才覆盖本机记录。{sources.length>0&&'替换全部会移除来源备注，追加时按开播时间保留。'}</p>
        <div className="lv-actions"><button className="lv-primary" onClick={()=>replace({list:draft.list,demo:false})}>{list.length?'替换全部场次':'确认导入'}</button>
        {!isDemo&&list.length>0&&<button onClick={()=>{
          const merged=[...list.filter(s=>!draft.list.some(d=>d.start===s.start)),...draft.list]
          try{replace({list:parse(csv(merged,false)),demo:false,sources})}catch(e){warn((e as Error).message)}
        }}>追加并覆盖同开播时间</button>}</div></>:null}
      </>}
      {modal==='本机数据'&&<><p>明确保存后，本浏览器会保留全部 {list.length} 场、标记及来源备注，替换上次保存的数据。请避免在公用设备保存。</p>
      <div className="lv-actions"><button className="lv-primary" onClick={()=>persist(data)}>保存到本机</button><button onClick={()=>open('确认清空')}><Trash2/>清空全部</button></div></>}
      {modal==='确认清空'&&<><p>清除当前场次、标记及本机保存的全部记录，刷新后保持空白。</p><button onClick={()=>{const empty={list:[],demo:false};replace(empty);persist(empty)}}>确认清空</button></>}
      {modal==='时间轴标记'&&<><p>标记将附在采样段起点，修改已有内容将覆盖原标记。</p>
      <select aria-label="标记位置" value={pos} onChange={e=>{seek(+e.target.value);write(show.points[+e.target.value].note)}}>{show.points.map((p,i)=><option key={p.t} value={i}>第 {p.t} 分钟 · 在线 {total(p)} 人 · 互动 {actions(p)} 次</option>)}</select>
      <input maxLength={80} aria-label="事件名称" placeholder="输入事件，例如开始投流" value={note} onChange={e=>write(e.target.value)}/>
      <div className="lv-actions"><button className="lv-primary" disabled={!note.trim()} onClick={()=>updateNote(note.trim())}>保存标记</button>{show.points[pos].note&&<button onClick={()=>updateNote('')}>删除标记</button>}</div></>}
      {modal==='指标口径'&&<><p>平均在线 = 各段（自然在线 + 付费在线）× 区间分钟之和 ÷ 总直播分钟。每段沿用起始采样，末段到下播。峰值仅取采样最大值。目标达标时长按整段估算，最长连续不跨场，目标值刷新后恢复 1000。</p><p>去重观众取平台单场人数，不能用累计观看次数代替。多场相加为人次，无法跨场去重。频次按首尾日期均包含的自然天数折算至 7 天。</p><p>有效互动 = 已过滤垃圾及重复内容的评论次数 + 分享次数，不含点赞，不代表人数。每百观众以场内去重观众合计为分母。对照相对变化以对照场为基数，分母为零显示 —。</p></>}
      {modal==='导出复盘'&&<>{attached.length>0&&<label className="lv-include">
        <input type="checkbox" checked={includeSource} onChange={e=>include(e.target.checked)}/>报告包含推广归因备注（{attached.length} 条）
      </label>}<pre>{report}</pre><div className="lv-actions"><button className="lv-primary" onClick={()=>download('复盘报告.txt',report)}>下载报告</button><button onClick={()=>download('场次明细.csv',csv(selected))}>下载明细 CSV（{selected.length} 场）</button></div></>}
      {modal==='转交推广归因'&&<><p>仅转交以下汇总。离开后未保存的修改会丢失。</p><pre>{share}</pre><button className="lv-primary" onClick={()=>sendTo('campaign','直播复盘',share)}>{dirty?'不保存并转交':'确认转交'}</button>{dirty&&<button onClick={()=>open('本机数据')}>先保存到本机</button>}</>}
      {error&&['导入场次','本机数据','确认清空'].includes(modal)&&<p role="alert">{error}</p>}
    </dialog>}
  </main>
}
function dayOrEmpty(s?:Show){return s?day(s):''}
