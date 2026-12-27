import {useState} from 'react'
import {Plus,Send} from '../../icons'
import {sections,type Section} from './model'
import s from './resume.module.css'

type Props={
 section:Section
 value:string
 onChange:(value:string)=>void
 share:()=>void
}

export default function Entry({section,value,onChange,share}:Props){
 const [adding,setAdding]=useState(false)
 const [title,setTitle]=useState('')
 const [period,setPeriod]=useState('')
 const [details,setDetails]=useState('')
 const structured=section!=='bio'&&section!=='skills'
 function append(){
  const heading=[title.trim(),period.trim()].filter(Boolean).join(' | ')
  const block=[heading,...details.split('\n').map(line=>line.trim()).filter(Boolean)].join('\n')
  onChange([value.trimEnd(),block].filter(Boolean).join('\n\n'))
  setTitle('')
  setPeriod('')
  setDetails('')
  setAdding(false)
 }
 return <div className={s.entry}>
  {structured&&<small>首行写标题 | 时间，逐行写要点，空行分隔条目。</small>}
  <textarea aria-label={sections[section]} rows={section==='work'&&value?13:6} value={value}
   placeholder="填写真实内容，留空将隐藏本模块" onChange={e=>onChange(e.target.value)}/>
  {structured&&!adding&&<button onClick={()=>setAdding(true)}><Plus/>添加条目</button>}
  {section==='projects'&&!adding&&<button onClick={share}><Send/>转到作品集</button>}
  {adding&&<div className={s.builder}>
   <label>{section==='work'?'公司与职位':section==='projects'?'项目名称与职责':'院校、专业与学历'}
    <input value={title} onChange={e=>setTitle(e.target.value)}/>
   </label>
   <label>时间范围<input placeholder="如 2024.01 — 至今" value={period} onChange={e=>setPeriod(e.target.value)}/></label>
   <label>工作与成果（每行一项）
    <textarea rows={4} placeholder="具体做了什么？结果如何验证？" value={details} onChange={e=>setDetails(e.target.value)}/>
   </label>
   <button className={s.primary} disabled={!title.trim()} onClick={append}>加入简历</button>
   <button onClick={()=>setAdding(false)}>取消</button>
  </div>}
 </div>
}
