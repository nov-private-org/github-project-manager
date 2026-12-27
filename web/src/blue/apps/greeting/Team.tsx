import {useLayoutEffect,useRef,useState} from 'react'
import {ChevronLeft,ChevronRight,Download,Trash2} from '../../icons'
import {draw} from './card'
import {example,filename,gift,numberOf,parseList} from './recipients'

export default function Team({back}:{back:()=>void}){
 const [raw,list]=useState(example)
 const [index,select]=useState(0)
 const [title,setTitle]=useState('感谢一路同行')
 const [milestone,setMilestone]=useState('从第一张草图，到第一次交付')
 const [author,setAuthor]=useState('项目组')
 const [message,tell]=useState('')
 const canvas=useRef<HTMLCanvasElement>(null)
 const {people,error}=parseList(raw)
 const person=people[index]
 useLayoutEffect(()=>{
   if(person&&canvas.current)draw(canvas.current,gift(person,title,milestone,author))
 },[person?.alias,person?.thanks,title,milestone,author])
 function change(text:string){list(text);select(0);tell('')}
 function download(){
   if(!person||!canvas.current)return
   try{
     const a=document.createElement('a')
     a.href=canvas.current.toDataURL('image/png')
     if(!a.href.startsWith('data:image/png;'))throw Error()
     a.download=filename(index)
     a.click()
     const next=index+1<people.length
     tell('已请求下载 '+a.download+(next?'，请核对下一张。':'，已到最后一张。'))
     if(next)select(index+1)
   }catch{tell('下载失败，请重试或更换浏览器。')}
 }
 return <main className="tg tgTeam">
   <header><button onClick={()=>{if(!raw.trim()||window.confirm('返回个人贺卡将清除本次名单及团队编辑内容，继续吗？'))back()}}><ChevronLeft/>个人贺卡</button><h1>导师与团队致谢</h1></header>
   <div className="desk">
    <section className="edit" onChange={()=>tell('')}>
     <div className="row"><h2>收礼名单</h2><button onClick={()=>change('')}><Trash2/>清空名单</button></div>
     <label>别名 ｜ 一句感谢<textarea rows={6} value={raw} autoComplete="off" spellCheck={false} placeholder="每人一行，如 小林｜谢谢你的耐心指导" onChange={e=>change(e.target.value)}/></label>
     {error&&<p role="alert">{error}</p>}
     <p>每行一人，最多 20 人。可粘贴表格两列。名单不保存，退出或刷新即清除。</p>
     <h2>所有人共用</h2>
     <label>致谢标题<input maxLength={16} value={title} onChange={e=>setTitle(e.target.value)}/></label>
     <label>团队里程碑<input maxLength={40} value={milestone} onChange={e=>setMilestone(e.target.value)}/></label>
     <label>署名<input maxLength={16} value={author} onChange={e=>setAuthor(e.target.value)}/></label>
     <p>以上三项印在每张卡上，请勿填写个人信息。每次下载一张，文件仅按名单顺序编号。</p>
    </section>
    <section className="stage">
     {person?<>
       <div className="row">
         <button aria-label="上一张" disabled={!index} onClick={()=>{select(index-1);tell('')}}><ChevronLeft/></button>
         <select aria-label="收礼人" value={index} onChange={e=>{select(+e.target.value);tell('')}}>
           {people.map((p,i)=><option key={i} value={i}>{numberOf(i)} / {people.length}　{p.alias}</option>)}
         </select>
         <button aria-label="下一张" disabled={index===people.length-1} onClick={()=>{select(index+1);tell('')}}><ChevronRight/></button>
       </div>
       <canvas ref={canvas} aria-label="致谢卡预览"/>
       <button className="primary" onClick={download}><Download/>下载第 {numberOf(index)} 张 PNG{index+1<people.length?' 并预览下一张':''}</button>
       <p aria-live="polite">{message}</p>
     </>:<p>{error?'请先修正名单':'填入名单后即可逐张预览'}</p>}
    </section>
   </div>
 </main>
}
