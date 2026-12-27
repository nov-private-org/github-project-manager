import {useState, type ReactNode} from 'react'
import {ArrowUpRight, ChartNoAxesCombined, Clock3, Target, Wallet, CalendarCheck} from '../../icons'
import {paths, scenarios, columns, fields, sensitivity, type Row, type Plan, type Result} from './model'
import {sendTo} from '../../src/bridge'

export const fmt=(n:number)=>n.toLocaleString('zh-CN',{maximumFractionDigits:2})
const money=(n:number)=>(n<0?'−':'')+'¥'+fmt(Math.abs(n))
const colors=['#1464f6','#099986','#e58b19']
const sign=(n:number)=>n<0?'negative':n>0?'positive':''
const pay=(r:Result)=>!r.rows[0].orders?'暂无销售':r.payback?'第 '+r.payback+' 月':'年内未回本'
const hourly=(r:Result)=>r.hourly===null?'—':money(r.hourly)
const threshold=(r:Result)=>r.threshold===null?'不可达':fmt(r.threshold)+' 人'
function Dot({i}:{i:number}) {return <i style={{background:colors[i]}}/>}
type Props={plans:Plan[], results:Result[], active:number, select:(i:number)=>void, mode:number, setMode:(i:number)=>void, all:Result[][]}
function Graph({results,active,select}:Props){
  const [hover,setHover]=useState<number|null>(null)
  const values=results.flatMap(r=>r.rows.map(row=>row.cumulative))
  const max=Math.max(0,...values), min=Math.min(0,...values)
  const raw=(max-min||4)/4, scale=10**Math.floor(Math.log10(raw))
  const step=([1,1.5,2,2.5,3,4,5,6,8,10].find(n=>n*scale>=raw)??10)*scale
  const lo=Math.floor(min/step),hi=Math.ceil(max/step)||(!min?4:0)
  const y=(v:number)=>(hi-v/step)/(hi-lo)*100
  const label=(n:number)=>Math.abs(n)>=1e8?fmt(n/1e8)+'亿':Math.abs(n)>=1e4?fmt(n/1e4)+'万':fmt(n)
  return <>
    <div className="legend">{paths.map((name,i)=><button key={name} aria-pressed={active===i} onClick={()=>select(i)}><Dot i={i}/>{name}</button>)}</div>
    <div className="plot" onPointerLeave={()=>setHover(null)}>
      {Array.from({length:hi-lo+1},(_,i)=><div key={i} className={'gridline '+(hi===i?'zero':'')} style={{top:y((hi-i)*step)+'%'}}><span>{label((hi-i)*step)}</span></div>)}
      <svg viewBox="0 0 1100 100" preserveAspectRatio="none" aria-label="三种路径首年累计利润折线图" role="img">
        {results.map((r,i)=><polyline key={i} points={r.rows.map((row,j)=>j*100+','+y(row.cumulative)).join(' ')} stroke={colors[i]} strokeWidth={i===active?3:2} vectorEffect="non-scaling-stroke" fill="none" strokeLinejoin="round"/>)}
      </svg>
      {results.map((r,i)=>r.rows.map((row,j)=><b key={i+'-'+j} style={{left:j/11*100+'%',top:y(row.cumulative)+'%',background:colors[i]}}/>))}
      {results[0].rows.map(({month},j)=><button key={month} className={'month '+(hover===j?'focus':'')} style={{left:j/11*100+'%'}} onPointerEnter={()=>setHover(j)} onFocus={()=>setHover(j)} onBlur={()=>setHover(null)} onClick={()=>setHover(j)}><span>{month}月</span></button>)}
      {hover!==null&&<div className="tip" style={hover<6?{right:0}:{left:0}}>第 {hover+1} 月 · 累计利润{results.map((r,i)=><div key={i}><Dot i={i}/>{paths[i]} <strong>{money(r.rows[hover].cumulative)}</strong></div>)}</div>}
    </div>
  </>
}
function Table({heads,children}:{heads:string[],children:ReactNode}){
  return <div className="scroll" tabIndex={0}><table><thead><tr>{heads.map(h=><th key={h}>{h}</th>)}</tr></thead><tbody>{children}</tbody></table></div>
}
export default function Report(props:Props){
  const {active,results,select,mode,setMode,plans,all}=props
  const r=results[active], p=plans[active]
  const [tab,setTab]=useState(0)
  const [confirm,setConfirm]=useState(false)
  const summary=paths[active]+' · '+scenarios[mode]+'模拟，首年流水 '+money(r.sum('gross'))+'，税前利润 '+money(r.profit)+'，工时 '+fmt(r.hours)+' 小时。'
  const metrics=[
    [Wallet,'首年利润',money(r.profit),'流水 '+money(r.sum('gross'))],
    [Target,'每月保本新增',threshold(r),'当前 '+fmt(p.sales)+' 人/月'],
    [CalendarCheck,'累计回本',pay(r),'首月计入前期投入'],
    [Clock3,'折算时薪',hourly(r),'总计 '+fmt(r.hours)+' 小时']
  ] as const
  return <div className="report">
    <section className="panel chart">
      <div className="line"><h3><ChartNoAxesCombined/>累计利润趋势 <small>元</small></h3>
      <div className="switch">{scenarios.map((s,i)=><button key={s} aria-pressed={i===mode} onClick={()=>setMode(i)}>{s}</button>)}</div></div>
      <div className="metrics">{metrics.map(([Icon,title,value,hint],i)=><div key={title}><span><Icon/>{title}</span><strong className={i===0?(r.profit<0?'negative':'blue'):''}>{value}</strong><small>{hint}</small></div>)}</div>
      <Graph {...props}/>
      <small className="caption">{paths[active]} · {scenarios[mode]}情景　{['月新增 −20%，每人获客费 +20%','采用当前经营参数','月新增 +20%，每人获客费 −20%'][mode]}</small>
    </section>
    <section className="panel detail">
      <nav>{['路径对比','逐月账单','三情景','敏感性'].map((s,i)=><button key={s} aria-pressed={i===tab} onClick={()=>setTab(i)}>{s}</button>)}</nav>
      {tab===0&&<Table heads={['路径','首年利润','退款','平台费','获客费','履约费','固定投入','时薪','保本新增/月']}>
        {results.map((v,i)=><tr key={i} className={active===i?'chosen':''}><th><button onClick={()=>select(i)}><Dot i={i}/>{paths[i]}</button></th><td className={sign(v.profit)}>{money(v.profit)}</td>{(['refund','fee','acquisition','service','fixed'] as const).map(k=><td key={k}>{fmt(v.sum(k))}</td>)}<td>{hourly(v)}</td><td>{threshold(v)}</td></tr>)}
      </Table>}
      {tab===1&&<Table heads={['月份','当月利润','累计利润',...Object.values(columns).slice(1,-2)]}>
        {r.rows.map(row=><tr key={row.month}><th>第 {row.month} 月</th><td className={sign(row.profit)}>{money(row.profit)}</td><td>{money(row.cumulative)}</td>{(Object.keys(columns) as (keyof Row)[]).slice(1,-2).map(k=><td key={k}>{fmt(row[k])}</td>)}</tr>)}
      </Table>}
      {tab===2&&<Table heads={['情景','首年利润','时薪','回本时间','每月新增','每人获客费','保本新增/月']}>
        {all.map((group,i)=>{const v=group[active];return <tr key={i} className={mode===i?'chosen':''}><th><button onClick={()=>setMode(i)}>{scenarios[i]}</button></th><td className={sign(v.profit)}>{money(v.profit)}</td><td>{hourly(v)}</td><td>{pay(v)}</td><td>{fmt(v.rows[0].orders)}</td><td>{money(p.cac/(1-(mode-1)*.2)*(1-(i-1)*.2))}</td><td>{threshold(v)}</td></tr>})}
      </Table>}
      {tab===3&&<Table heads={['单项变动','幅度','下调利润差','上调利润差']}>
        {sensitivity(p,active).map(({k,unit,down,up})=><tr key={k}><th>{fields[k][0]}</th><td>{unit?'1 个百分点':'10%'}</td>{[down,up].map((n,i)=><td key={i} className={sign(n)}>{n>0?'+':''}{money(n)}</td>)}</tr>)}
      </Table>}
      <div className="footer"><small>{tab===0?'三条路径':paths[active]} · {tab===2?'月新增与获客费反向变动 20%':scenarios[mode]+'模拟'} · 金额为元{tab===3?'，比例限制在 0–100%':''}</small>
      <button onClick={()=>setConfirm(true)}>转交估值工具 <ArrowUpRight/></button></div>
      {confirm&&<div className="handoff">{summary}<p>仅在本机转交上述摘要，请确认不含敏感信息。离开后未保存的输入会丢失。</p><button onClick={()=>setConfirm(false)}>取消</button> <button className="primary" onClick={()=>sendTo('valuation','副业盈亏模拟',summary)}>确认转交</button></div>}
    </section>
  </div>
}
