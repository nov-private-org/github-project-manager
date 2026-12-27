import { useState, useId } from 'react'
import { Flag, Plus } from '../../icons'
import { actions, total, type Show } from './model'
export function Trend({show,base,edit}:{show:Show,base?:Show,edit:(i:number)=>void}){
  const [mode,setMode]=useState(0)
  const [cursor,move]=useState<number|null>(null)
  const id=useId()
  const value=[total,actions][mode]
  const high=Math.max(1,...[show,base].flatMap(s=>s?.points.map(value)??[]))
  const step=10**Math.floor(Math.log10(high/4))
  const max=Math.ceil(high/4/step)*step*4
  const duration=Math.max(show.duration,base?.duration??0)
  const x=(t:number)=>100*t/duration
  const y=(n:number)=>100-100*n/max
  const path=(s:Show)=>s.points.map((p,i)=>(i?'H'+x(p.t)+'V':'M0 ')+y(value(p))).join('')+'H'+x(s.duration)
  const peak=show.points.reduce((a,b)=>value(b)>value(a)?b:a)
  const idx=show.points.findLastIndex(p=>p.t<=(cursor??peak.t))
  const point=show.points[idx]
  const marks=show.points.flatMap((p,i)=>p.note?[i]:[])
  const ticks=Math.min(4,duration)
  return <section className="lv-trend">
    <div className="lv-row"><h2>分时趋势</h2><div className="lv-switch">{['同时在线','有效互动'].map((m,i)=><button key={m} aria-pressed={i===mode} onClick={()=>setMode(i)}>{m}</button>)}</div></div>
    <div className="lv-legend"><span>本场（{mode?'次 / 段':'人'}）</span>{base&&<span>对照场</span>}<small>开播后 · 分钟</small></div>
    <div className="lv-plot" onPointerMove={e=>{
      const r=e.currentTarget.getBoundingClientRect()
      move(Math.min(show.duration-0.01,Math.max(0,(e.clientX-r.left)/r.width*duration)))
    }} onPointerLeave={()=>move(null)} onClick={()=>edit(idx)}>
      {[0,1,2,3,4].map(n=><div key={n} className="lv-gridline" style={{bottom:n*25+'%'}}><span>{+(max*n/4).toFixed(2)}</span></div>)}
      {Array.from({length:ticks+1},(_,i)=>Math.round(i*duration/ticks)).map(t=><small key={t} style={{left:x(t)+'%'}}>{t}</small>)}
      <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-label="按采样区间绘制，点击编辑标记">
        <defs><linearGradient id={id} x1="0" x2="0" y1="0" y2="1"><stop stopColor="#146aff" stopOpacity=".22"/><stop offset="1" stopColor="#146aff" stopOpacity=".015"/></linearGradient></defs>
        <path d={path(show)+'V100H0Z'} fill={'url(#'+id+')'}/>
        {base&&<path d={path(base)} fill="none" vectorEffect="non-scaling-stroke" stroke="#93a1ba" strokeWidth="2" strokeDasharray="5 4"/>}
        <path d={path(show)} fill="none" vectorEffect="non-scaling-stroke" stroke="#095dff" strokeWidth="2.5"/>
      </svg>
      {marks.map(i=><i key={i} style={{left:x(show.points[i].t)+'%'}}/>)}
      <b style={{left:x(point.t)+'%',top:y(value(point))+'%'}}><strong style={{transform:'translateX('+(x(point.t)>75?'-95%':x(point.t)<25?'0':'-50%')+')'}}>{cursor===null?'峰值':point.t+'′'} · {value(point).toLocaleString()}</strong></b>
    </div>
    <div className="lv-tags">{marks.map(i=><button key={i} onFocus={()=>move(show.points[i].t)} onBlur={()=>move(null)} onClick={()=>edit(i)}><Flag size={13}/>{show.points[i].t}′ {show.points[i].note}</button>)}<button onClick={()=>edit(idx)}><Plus size={15}/>添加标记</button></div>
    {mode===1&&<small>每段统计有效评论和分享次数，采样间隔不同时请结合区间长度比较。</small>}
  </section>
}
