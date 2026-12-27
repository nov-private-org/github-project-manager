import {useId,useState,useRef,useEffect} from 'react'
import {compact,fmt,type Result} from './model'
import s from './valuation.module.css'

const metrics={profit:'月利润',income:'月收入',balance:'现金余额'}
type Metric=keyof typeof metrics
export default function Curve({a,b,month}:{a:Result;b:Result;month:number}){
  const [metric,setMetric]=useState<Metric>('profit')
  const [selected,select]=useState<number|null>(null)
  const container=useRef<HTMLDivElement>(null)
  const [w,width]=useState(720)
  const id=useId()
  useEffect(()=>{
    const observer=new ResizeObserver(([entry])=>width(Math.max(240,entry.contentRect.width)))
    observer.observe(container.current!)
    return ()=>observer.disconnect()
  },[])
  const values=[...a.rows,...b.rows].map(r=>r[metric])
  const min=Math.min(0,...values),max=Math.max(0,...values)
  const step=10**Math.floor(Math.log10((max-min||4)/4))
  const tick=[1,2,2.5,5,10].find(t=>t*step>=(max-min)/4)!*step
  const bottom=Math.floor(min/tick),top=Math.ceil(max/tick)||(!bottom?4:0)
  const ticks=Array.from({length:top-bottom+1},(_,i)=>(bottom+i)*tick)
  const label=(v:number)=>Math.abs(v)>=1e8?fmt(v/1e8)+'亿':compact(v)
  const left=Math.max(...ticks.map(t=>label(t).length))*7+18
  const x=(i:number)=>left+(w-left-16)*i/35
  const y=(v:number)=>214-190*(v/tick-bottom)/(top-bottom)
  const line=(r:Result)=>r.rows.map((row,i)=>(i?'L':'M')+x(i)+' '+y(row[metric])).join(' ')
  const dx=x(month-1)
  const point=selected??month-1
  return <>
    <div className={s.chartHead}>
      <div className={s.segment}>{(Object.keys(metrics) as Metric[]).map(k=><button key={k} aria-pressed={metric===k} onClick={()=>setMetric(k)}>{metrics[k]}</button>)}</div>
      <div className={s.legend}><span/>基准<span/>渠道断崖</div>
    </div>
    <div className={s.chart} ref={container} role="slider" aria-label="查看预测月份" aria-valuemin={1} aria-valuemax={36} aria-valuenow={point+1}
      aria-valuetext={`第 ${point+1} 月，基准 ${fmt(a.rows[point][metric])} 元，断崖 ${fmt(b.rows[point][metric])} 元`}
      tabIndex={0} onKeyDown={e=>{
        if(['ArrowLeft','ArrowRight'].includes(e.key)){
          e.preventDefault()
          select(Math.min(35,Math.max(0,point+(e.key==='ArrowLeft'?-1:1))))
        }
      }} onFocus={()=>select(point)} onBlur={()=>select(null)}
      onPointerMove={e=>select(Math.max(0,Math.min(35,Math.round((e.clientX-e.currentTarget.getBoundingClientRect().left-left)/(w-left-16)*35))))}
      onPointerLeave={e=>{if(e.pointerType==='mouse')select(null)}}>
      <svg width="100%" height="248" aria-hidden="true">
        <defs><linearGradient id={id} x2="0" y2="1"><stop stopColor="#1464ff" stopOpacity=".16"/><stop offset="1" stopColor="#1464ff" stopOpacity=".01"/></linearGradient></defs>
        {ticks.map(v=><g key={v}><text x={left-10} y={y(v)+4} textAnchor="end">{label(v)}</text><line x1={left} x2={w-16} y1={y(v)} y2={y(v)} stroke={v===0?'#a7b5cc':'#e4eaf3'} strokeDasharray={v===0?'':'4 3'}/></g>)}
        {(w<430?[1,12,24,36]:[1,6,12,18,24,30,36]).map(m=><text key={m} x={x(m-1)} y="238" textAnchor="middle">{m}月</text>)}
        <path d={line(a)+' L'+x(35)+' 214 L'+left+' 214 Z'} fill={`url(#${id})`}/>
        <line x1={dx} x2={dx} y1={23} y2={214} stroke="#e8945c" strokeDasharray="3 4"/>
        <text x={dx+(dx>w-96?-4:4)} textAnchor={dx>w-96?'end':'start'} y="14" style={{fill:'#af5119'}}>第 {month} 月冲击</text>
        <path d={line(a)} fill="none" stroke="#1260fa" strokeWidth={2.7} strokeLinejoin="round"/>
        <path d={line(b)} fill="none" stroke="#e47932" strokeWidth={2.4} strokeDasharray="6 4"/>
        {selected!==null&&<line x1={x(point)} x2={x(point)} y1={24} y2={214} stroke="#8392ad"/>}
        {[a,b].map((r,i)=><circle key={i} cx={x(point)} cy={y(r.rows[point][metric])} fill={i?'#e47932':'#1260fa'} r="4.5" stroke="white" strokeWidth="2"/>)}
      </svg>
      {selected!==null&&<div className={s.tooltip} style={{left:Math.max(0,Math.min(w-184,x(point)+(x(point)>w/2?-184:10)))}}>
        第 {point+1} 月 · {metrics[metric]}<br/>基准　¥{fmt(a.rows[point][metric])}<br/>断崖　¥{fmt(b.rows[point][metric])}
      </div>}
    </div>
  </>
}
