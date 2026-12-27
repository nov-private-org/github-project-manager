import {useLayoutEffect,useRef,useState,type CSSProperties} from 'react'
import {MapPin,Phone,Mail,Link2,Minus,Plus,Scan,Eye} from '../../icons'
import {sections,type Resume,type Section} from './model'
import s from './resume.module.css'

export type Field = 'base'|Section
export default function Preview({r,edit,overflow,report}:{r:Resume,edit:(key:Field)=>void,overflow:boolean,report:(value:boolean)=>void}){
 const viewport=useRef<HTMLDivElement>(null)
 const paper=useRef<HTMLDivElement>(null)
 const [fit,setFit]=useState(0.7)
 const [zoom,setZoom]=useState<number>()
 const [height,setHeight]=useState(1122)
 const scale=zoom??fit
 useLayoutEffect(()=>{
  const observer=new ResizeObserver(()=>{
   const width=viewport.current?.clientWidth
   if(width)setFit(Math.min(1,(width-(width<480?24:56))/794))
  })
  observer.observe(viewport.current!)
  return ()=>observer.disconnect()
 },[])
 useLayoutEffect(()=>{
  if(!paper.current?.offsetHeight)return
  const h=paper.current.scrollHeight
  report(h>1122)
  setHeight(h)
 })
 const contact=[MapPin,Phone,Mail,Link2]
 return <div className={s.preview}>
  <div className={s.controls}><span><Eye size={16}/>实时预览</span>
  <div><button aria-label="缩小" disabled={scale<=.3} onClick={()=>setZoom(Math.max(.3,scale-.1))}><Minus/></button>
  <button onClick={()=>setZoom(undefined)} title="自适应宽度">{Math.round(scale*100)}%</button>
  <button aria-label="放大" disabled={scale>=1.5} onClick={()=>setZoom(Math.min(1.5,scale+.1))}><Plus/></button>
  <button aria-label="适应宽度" onClick={()=>setZoom(undefined)}><Scan/></button></div></div>
  {overflow&&<div className={s.warning}>已超出一页，请精简内容或切换紧凑排版</div>}
  <div ref={viewport} className={s.viewport}>
  <div className={s.frame} style={{width:794*scale,height:height*scale}}>
   <article ref={paper} className={s.paper} data-compact={r.compact} data-classic={r.classic}
    style={{'--ink':r.color,transform:'scale('+scale+')'} as CSSProperties}>
    <header onClick={()=>edit('base')}>
     <h1>{r.name||<i>填写姓名</i>}</h1>
     <strong>{r.role}</strong>
     <div>{[r.city,r.phone,r.email,r.link].map((item,i)=>{
      const Icon=contact[i]
      return item&&<span key={i}><Icon size={16}/>{item}</span>
     })}</div>
    </header>
    {r.order.map(k=>r[k].trim()&&<section key={k} onClick={()=>edit(k)}>
     <h2>{sections[k]}</h2>
     {k==='bio'||k==='skills'?<p>{r[k]}</p>:r[k].trim().split(/\n\s*\n/).map((block,i)=>{
      const [first,...lines]=block.split('\n')
      const [title,...period]=first.split('|')
      return <div key={i}><h3>{title}<time>{period.join('|')}</time></h3>
       {lines.length>0&&<ul>{lines.map((line,j)=><li key={j}>{line}</li>)}</ul>}</div>
     })}
    </section>)}
    {!r.order.some(k=>r[k].trim())&&<i onClick={()=>edit('work')}>添加真实经历，点击纸面可定位编辑</i>}
   </article>
  </div></div>
 </div>
}
