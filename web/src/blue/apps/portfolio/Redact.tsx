import { useRef, useState, type PointerEvent } from 'react'
import { Check, Undo2 } from '../../icons'

type Point={x:number;y:number}
type Box={start:Point;end:Point}
function position({start,end}:Box){
  return {x:Math.min(start.x,end.x),y:Math.min(start.y,end.y),w:Math.abs(end.x-start.x),h:Math.abs(end.y-start.y)}
}
function point(e:PointerEvent<HTMLDivElement>){
  const rect=e.currentTarget.getBoundingClientRect()
  return {x:Math.max(0,Math.min(1,(e.clientX-rect.left)/rect.width)),y:Math.max(0,Math.min(1,(e.clientY-rect.top)/rect.height))}
}
export default function Redact({image,apply}:{image:string;apply:(image:string)=>void}){
  const ref=useRef<HTMLImageElement>(null)
  const [areas,setAreas]=useState<Box[]>([])
  const [drag,setDrag]=useState<Box|null>(null)
  const [error,setError]=useState(false)
  function begin(e:PointerEvent<HTMLDivElement>){
    if(!e.isPrimary||e.button!==0)return
    e.currentTarget.setPointerCapture(e.pointerId)
    setDrag({start:point(e),end:point(e)})
  }
  function finish(e:PointerEvent<HTMLDivElement>){
    if(!drag||!e.isPrimary)return
    const box={...drag,end:point(e)}
    const {w,h}=position(box)
    if(w&&h)setAreas([...areas,box])
    setDrag(null)
  }
  function bake(){
    try{
      const img=ref.current!
      const canvas=document.createElement('canvas')
      const w=canvas.width=img.naturalWidth
      const h=canvas.height=img.naturalHeight
      const ctx=canvas.getContext('2d')
      if(!ctx||!w||!h)throw Error()
      ctx.drawImage(img,0,0)
      ctx.fillStyle='#101725'
      for(const box of areas){
        const r=position(box)
        ctx.fillRect(Math.floor(r.x*w),Math.floor(r.y*h),Math.ceil(r.w*w)+1,Math.ceil(r.h*h)+1)
      }
      apply(canvas.toDataURL('image/jpeg',.92))
    }catch{setError(true)}
  }
  return <>
    <p>拖动框选敏感部分，可重复多次。请留出边缘，完整遮住文字。应用后会替换编辑中的图片，已有草稿需再次保存。</p>
    <div className="pf-mask" onPointerDown={begin} onPointerMove={e=>{if(drag&&e.isPrimary)setDrag({...drag,end:point(e)})}} onPointerUp={finish} onPointerCancel={()=>setDrag(null)}>
      <img ref={ref} src={image} alt="拖动框选要遮挡的部分" draggable={false}/>
      {(drag?[...areas,drag]:areas).map((box,i)=>{
        const {x,y,w,h}=position(box)
        return <i key={i} style={{left:x*100+'%',top:y*100+'%',width:w*100+'%',height:h*100+'%'}}/>
      })}
    </div>
    {error&&<p className="pf-alert">图片无法处理。请重新导入或移除图片后投递。</p>}
    <div className="pf-row">
      <button disabled={!areas.length} onClick={()=>setAreas(areas.slice(0,-1))}><Undo2/>撤销一处</button>
      <button className="pf-primary" disabled={!areas.length||!!drag} onClick={bake}><Check/>应用遮挡</button>
    </div>
  </>
}
