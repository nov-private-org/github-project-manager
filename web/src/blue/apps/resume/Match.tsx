import Review from './Review'
import {useState} from 'react'
import {CircleCheck, CircleDashed,PenLine,Plus,Trash2,Copy} from '../../icons'
import {keys,sections,stats,termsFor,has,statuses,type Resume,type RecordItem} from './model'
import s from './resume.module.css'
export type Props={r:Resume,update:(patch:Partial<Resume>)=>void}
export function Match({r,update,edit,generate}:{edit:(k:keyof typeof sections)=>void,generate:()=>void}&Props){
 const [manual,setManual]=useState(false)
 const terms=termsFor(r)
 const body=keys.map(k=>r[k]).join('\n')
 const hits=terms.filter(t=>has(body,t))
 const gaps=terms.filter(t=>!hits.includes(t))
 const pct=Math.round(100*hits.length/(terms.length||1))
 return <div className={s.pad}>
 <label>岗位描述（JD）<textarea rows={6} value={r.jd} placeholder="粘贴目标岗位的招聘要求" onChange={e=>update({jd:e.target.value,terms:''})}/></label>
 <div className={s.compare}>
 <div className={s.ring} style={{background:'conic-gradient(#1560f5 '+pct+'%,#e2e9f7 0)'}}><b>{terms.length?pct+'%':'—'}</b></div>
 <div><strong>关键词覆盖率</strong><small>简历正文命中 {hits.length} / {terms.length} 项</small></div>
 <button aria-label="调整关键词" title="调整关键词" onClick={()=>setManual(!manual)}><PenLine/></button>
 </div>
 {manual&&<label>自定关键词（逗号分隔）<textarea placeholder={terms.join('，')} value={r.terms} onChange={e=>update({terms:e.target.value})}/><small>最多 40 项，每项最多 60 字，留空自动提取。修改 JD 后重置。</small></label>}
 {terms.length?<>{[gaps,hits].map((list,i)=><div key={i} className={i?s.hits:s.gaps}>
 <strong>{i?<CircleCheck/>:<CircleDashed/>}{i?'已覆盖':'未覆盖'} · {list.length}</strong>
 <div>{list.map(t=>{
 const found=keys.find(k=>has(r[k],t))
 return found?<button key={t} title={'编辑'+sections[found]} onClick={()=>edit(found)}>{t}</button>:<span key={t}>{t}</span>
 })}</div></div>)}</>:<p>还没有识别到关键词，可点铅笔手动指定。</p>}
 <button className={s.secondary} onClick={generate}><Copy/>生成岗位版本</button>
 <small>仅按匹配词调整原有项目、要点与技能顺序，不新增履历。覆盖率仅供核对。</small>
 </div>
}
export function Tracker({r,update,others}:Props & {others:Resume[]}){
 const {total,interviews,rate}=stats(r)
 const now=new Date()
 const [date,setDate]=useState(new Date(now.getTime()-now.getTimezoneOffset()*60000).toISOString().slice(0,10))
 const [company,setCompany]=useState('')
 function change(i:number,patch:Partial<RecordItem>){
  update({logs:r.logs.map((l,j)=>i===j?{...l,...patch}:l)})
 }
 return <div className={s.pad}>
 <strong>当前版本 · {r.label}</strong>
 <div className={s.stats}>{['已投递','获面试','面试率'].map((v,i)=><div key={v}><b>{[total,interviews,rate][i]}</b>{v}</div>)}</div>
 <Review r={r} others={others}/>
 <form onSubmit={e=>{e.preventDefault();if(!company.trim())return
 update({logs:[{company:company.trim(),date,status:'已投递'},...r.logs]});setCompany('')}}>
 <label>公司与岗位<input required value={company} placeholder="例如 云帆 · 产品设计师" onChange={e=>setCompany(e.target.value)}/></label>
 <label>投递日期<input required type="date" value={date} onChange={e=>setDate(e.target.value)}/></label>
 <button className={s.secondary}><Plus/>记录投递</button></form>
 {!total&&<small>暂无记录。面试率按获邀、面试后未过和录用合计。</small>}
 {r.logs.map((l,i)=><div className={s.log} key={i}><strong>{l.company}</strong>
 <small>{l.date}</small><select aria-label="投递状态" value={l.status} onChange={e=>change(i,{status:e.target.value as RecordItem['status']})}>{statuses.map(v=><option key={v}>{v}</option>)}</select>
 <button aria-label="删除记录" onClick={()=>{if(confirm('删除这条投递记录？'))update({logs:r.logs.filter((_,j)=>i!==j)})}}><Trash2/></button></div>)}
 </div>
}
