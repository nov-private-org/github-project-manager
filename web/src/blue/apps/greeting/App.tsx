import Team from './Team'
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { Download, Eye, FileCode2, ImagePlus, Maximize2, PenLine, Plus, RotateCcw, Save, Share2, Trash2, X } from '../../icons'
import { draw, sample, themes, type Card } from './card'
import './style.css'

const key='bol:greeting:draft'
const empty={...sample,title:'',summary:'',wish:'',author:'',events:[]}
function load():Card{
 try{
   const d=JSON.parse(localStorage.getItem(key)||'null')
   if(d && Object.entries(sample).every(([k,v])=>typeof d[k]===typeof v)
    && Array.isArray(d.events)&&d.events.length<=5&&d.events.every((v:unknown)=>typeof v==='string'&&v.length<=40)
    && d.summary.length<=160&&d.wish.length<=80&&d.author.length<=16&&d.title.length<=16
    && /^\d{0,4}$/.test(d.year)&&[0,1,2].includes(d.theme)&&d.zoom>=1&&d.zoom<=3
    && [d.x,d.y].every(v=>v>=0&&v<=100)&&(!d.photo||d.photo.startsWith('data:image/jpeg;base64,')))return d
 }catch{/* 浏览器可能禁用本地存储 */}
 return sample
}
const crop={x:50,y:50,zoom:1}
export default function App(){
 const [team,setTeam]=useState(false)
 const [d,set]=useState(load)
 const [img,image]=useState<HTMLImageElement>()
 const [busy,working]=useState(false)
 const [notice,tell]=useState('')
 const [preview,show]=useState(false)
 const [mode,dialog]=useState<'clear'|'export'|'zoom'|'sample'|'save'>()
 const canvas=useRef<HTMLCanvasElement>(null),modal=useRef<HTMLDialogElement>(null)
 const generation=useRef(0)
 const ready=!busy&&(!d.photo||img?.src===d.photo)
 const valid=ready&&!!(d.photo||[d.title,d.summary,...d.events,d.wish,d.author].some(v=>v.trim()))
 function patch(p:Partial<Card>){set(prev=>({...prev,...p}));tell('')}
 useEffect(()=>{
   if(!d.photo){image(undefined);return}
   const pic=new Image()
   pic.onload=()=>image(pic)
   pic.onerror=()=>{patch({photo:''});tell('图片无法读取，请重新选择')}
   pic.src=d.photo
   return ()=>{pic.onload=pic.onerror=null}
 },[d.photo])
 useLayoutEffect(()=>{if(canvas.current)draw(canvas.current,d,d.photo&&ready?img:undefined)},[d,img,ready,team])
 useEffect(()=>{
   if(mode)modal.current?.showModal()
   else modal.current?.close()
 },[mode])
 async function upload(file:File){
   const id=++generation.current
   working(true);tell('')
   try{
     if(!/^image\/(jpeg|png|webp)$/.test(file.type)||file.size>25*1024*1024)throw Error()
     const pic=await createImageBitmap(file,{imageOrientation:'from-image'})
     try{
       if(id!==generation.current)return
       const tmp=document.createElement('canvas')
       const ratio=Math.min(1,2200/Math.max(pic.width,pic.height))
       tmp.width=Math.max(1,Math.round(pic.width*ratio));tmp.height=Math.max(1,Math.round(pic.height*ratio))
       const ctx=tmp.getContext('2d')!
       ctx.fillStyle='white';ctx.fillRect(0,0,tmp.width,tmp.height)
       ctx.imageSmoothingQuality='high';ctx.drawImage(pic,0,0,tmp.width,tmp.height)
       const photo=tmp.toDataURL('image/jpeg',.9)
       if(!photo.startsWith('data:image/jpeg;'))throw Error()
       patch({photo,...crop})
     }finally{pic.close()}
   }catch{if(id===generation.current)tell('图片无法读取，请选用 25 MB 内的 JPG、PNG 或 WebP')}
   finally{if(id===generation.current)working(false)}
 }
 async function output(type:'html'|'png'|'share'){
   if(!valid)return
   try{
     const url=canvas.current!.toDataURL('image/png')
     if(!url.startsWith('data:image/png;'))throw Error()
     const name='时光贺卡'+d.year
     if(type==='share'){
       const bytes=Uint8Array.from(atob(url.split(',')[1]),v=>v.charCodeAt(0))
       const files=[new File([bytes],name+'.png',{type:'image/png'})]
       if(!navigator.canShare?.({files}))throw Error()
       await navigator.share({files})
     }else{
       const a=document.createElement('a')
       a.download=name+'.'+type
       a.href=type==='png'?url:URL.createObjectURL(new Blob([`<!doctype html><html lang="zh"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta http-equiv="Content-Security-Policy" content="default-src 'none';img-src data:;style-src 'unsafe-inline'"><title>时光贺卡</title><style>body{margin:0;background:#212431;display:grid;place-items:center;min-height:100vh}img{width:min(100%,680px);height:auto}</style><img alt="时光贺卡" src="${url}"></html>`],{type:'text/html'}))
       a.click()
       if(type==='html'){const href=a.href;setTimeout(()=>URL.revokeObjectURL(href),30000)}
     }
     dialog(undefined);tell(type==='share'?'已调用系统分享':'已请求下载，请在浏览器中查看文件')
   }catch(error){
     if((error as Error).name!=='AbortError'){dialog(undefined);tell(type==='share'?'此设备无法分享文件，请下载 PNG 后手动分享':'导出失败，请缩短文字或更换浏览器')}
   }
 }
 function confirm(){
   try{
     if(mode==='save'){localStorage.setItem(key,JSON.stringify(d));tell('草稿已存到此浏览器')}
     else{
       generation.current++;working(false)
       set(mode==='sample'?sample:empty);tell('')
       if(mode==='clear')localStorage.removeItem(key)
     }
   }catch{tell('本地存储不可用或空间不足，请检查浏览器设置')}
   dialog(undefined)
 }
 if(team)return <Team back={()=>setTeam(false)}/>
 return <main className="tg" data-preview={preview}>
   <header>
     <h1>时光贺卡</h1>
     <button className="teamEntry" onClick={()=>{setTeam(true);window.scrollTo(0,0)}}>团队致谢</button>
     <button className="mobile" onClick={()=>show(!preview)}>{preview?<PenLine/>:<Eye/>}{preview?'编辑':'预览'}</button>
     <button disabled={!valid} onClick={()=>dialog('save')}><Save/>存草稿</button>
     <button className="primary" disabled={!valid} onClick={()=>dialog('export')}><Download/>导出</button>
   </header>
   {notice&&<div role="status">{notice}<button aria-label="关闭提示" onClick={()=>tell('')}><X/></button></div>}
   <div className="desk">
    <section className="edit">
     <div className="row"><h2>贺卡内容</h2><button onClick={()=>dialog('sample')}><RotateCcw/>示例</button><button onClick={()=>dialog('clear')}><Trash2/>清空</button></div>
     <div className="row"><label className="year">年份<input inputMode="numeric" value={d.year} onChange={e=>patch({year:e.target.value.replace(/\D/g,'').slice(0,4)})}/></label>
     <label>标题<input maxLength={16} placeholder="写给未来的我们" value={d.title} onChange={e=>patch({title:e.target.value})}/></label></div>
     <label><small>{d.summary.length}/160</small>年度总结<textarea rows={3} maxLength={160} placeholder="回想这一年，你最想记住什么？" value={d.summary} onChange={e=>patch({summary:e.target.value})}/></label>
     <div className="row"><strong>里程碑</strong><button disabled={d.events.length>=5} onClick={()=>patch({events:[...d.events,'']})}><Plus/>添加 {d.events.length}/5</button></div>
     {d.events.map((v,i)=><div className="row event" key={i}><span>0{i+1}</span><input aria-label={'里程碑'+(i+1)} placeholder="记录一个重要时刻" maxLength={40} value={v} onChange={e=>patch({events:d.events.map((a,j)=>i===j?e.target.value:a)})}/><button aria-label={'删除里程碑'+(i+1)} onClick={()=>patch({events:d.events.filter((_,j)=>j!==i)})}><X/></button></div>)}
     <label><small>{d.wish.length}/80</small>祝福<textarea rows={2} maxLength={80} placeholder="愿你新年如意" value={d.wish} onChange={e=>patch({wish:e.target.value})}/></label>
     <label>署名<input maxLength={16} value={d.author} placeholder="你的名字" onChange={e=>patch({author:e.target.value})}/></label>
     <label className="photo"><ImagePlus/>{busy?'处理中…':d.photo?'替换照片':'添加封面照片'}<input type="file" accept="image/jpeg,image/png,image/webp" onChange={e=>{const f=e.target.files?.[0];if(f)void upload(f);e.target.value=''}}/></label>
     {d.photo&&<><div className="row"><button onClick={()=>patch(crop)}>重置取景</button><button onClick={()=>patch({photo:''})}>移除照片</button></div>
       {(['zoom','x','y'] as const).map((k,i)=><label className="row" key={k}>{['缩放','左右','上下'][i]}<input type="range" min={i?0:1} max={i?100:3} step={i?1:.05} value={d[k]} onChange={e=>patch({[k]:+e.target.value})}/></label>)}</>}
     <p>照片仅在本机处理。未存草稿的修改会在刷新或离开后丢失。</p>
    </section>
    <section className="stage">
      <div className="themes">{themes.slice(0,3).map((t,i)=><button key={i} aria-pressed={i===d.theme} onClick={()=>patch({theme:i})}><i style={{background:'linear-gradient(150deg,'+t.sky[1]+' 55%,'+t.layers[3]+' 55%)'}}/>{t.name}</button>)}</div>
      <canvas ref={canvas} role="img" aria-label={'贺卡预览 '+d.title} onClick={()=>dialog('zoom')}/>
      <button className="full" onClick={()=>dialog('zoom')}><Maximize2/>放大预览</button>
      {!valid&&<p>{busy?'正在处理图片':'填写内容或添加照片后即可导出'}</p>}
    </section>
   </div>
   <dialog ref={modal} onCancel={()=>dialog(undefined)} aria-label="贺卡操作" className={mode==='zoom'?'zoom':''}>
     <button className="close" aria-label="关闭" onClick={()=>dialog(undefined)}><X/></button>
     {mode==='zoom'?<img alt="贺卡大图" src={canvas.current?.toDataURL()}/>:mode==='export'?<>
       <h2>导出贺卡</h2><p>仅包含预览画面 · 1080 × {canvas.current?.height} 像素</p>
       <button className="primary" onClick={()=>output('png')}><Download/>下载 PNG 图片</button>
       <button onClick={()=>output('html')}><FileCode2/>下载离线 HTML</button>
       {typeof navigator.share==='function'&&<button onClick={()=>output('share')}><Share2/>系统分享图片</button>}
     </>:<>
       <h2>{mode==='save'?'保存到此浏览器？':mode==='sample'?'载入示例？':'清空贺卡？'}</h2>
       <p>{mode==='save'?'文字和照片会保留在此设备，覆盖上次草稿。共用设备请谨慎。':mode==='sample'?'将替换当前编辑内容，已保存的草稿仍会保留。':'将移除当前内容和此浏览器中的草稿，无法撤销。'}</p>
       <button className="primary" onClick={confirm}>确认{mode==='save'?'保存':mode==='sample'?'载入':'清空'}</button>
     </>}
   </dialog>
 </main>
}
