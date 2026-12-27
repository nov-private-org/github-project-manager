import {useState,useEffect,useRef} from 'react'
import {ArrowDownToLine, ChevronRight} from '../../icons'
import type {Job} from './model'
import {anonymous,metrics,percentage,progress,sorted,summarize,type Metric} from './sources'

export function Sources({jobs,visit}:{jobs:Job[];visit:(j:Job)=>void}){
 const [agent,group]=useState(true)
 const [metric,choose]=useState<Metric>('unique')
 const [desc,reverse]=useState(true)
 const [label,drill]=useState('')
 const rows=sorted(summarize(jobs,agent),metric,desc)
 const selected=rows.find(r=>r.label===label)
 const panel=useRef<HTMLDivElement>(null)
 useEffect(()=>{if(label)panel.current?.scrollIntoView({block:"nearest"})},[label])
 function download(){
  const url=URL.createObjectURL(new Blob([anonymous(rows)],{type:'text/csv;charset=utf-8'}))
  const a=document.createElement('a')
  a.href=url
  a.download='编号汇总.csv'
  a.click()
  setTimeout(()=>URL.revokeObjectURL(url),1000)
 }
 return <div className="jr-report">
  <div className="jr-controls">
   <select aria-label="统计分组" value={agent?'agent':'source'} onChange={e=>{group(e.target.value==='agent');drill('')}}>
    <option value="agent">按猎头 / HR</option><option value="source">按来源</option>
   </select>
   <select aria-label="汇总排序" value={metric} onChange={e=>choose(e.target.value as Metric)}>
    {Object.entries(metrics).map(([key,title])=><option key={key} value={key}>{title}</option>)}
   </select>
   <button onClick={()=>reverse(!desc)}>{desc?'降序 ↓':'升序 ↑'}</button>
   <button disabled={!rows.length} className="jr-soft" onClick={download}><ArrowDownToLine/>导出编号汇总</button>
  </div>
  {!rows.length?<p>添加或导入岗位后，在这里按来源查看进展。</p>:<>
   <p>{jobs.every(j=>j.sample)?'仅展示虚构样例。':'仅统计自行录入的线索。'}{agent?'未填猎头代号时按来源归组。':''} 点名称查看原始岗位。</p>
   <table><thead><tr><th>分组 / 编号</th>{Object.values(metrics).map(t=><th key={t}>{t}</th>)}</tr></thead>
    <tbody>{rows.map(r=><tr key={r.code} className={r===selected?'jr-selected':''}>
     <th><button onClick={()=>drill(r===selected?'':r.label)} aria-expanded={r===selected}>{r.label}<ChevronRight/></button><small>{r.code}</small></th>
     {Object.entries(metrics).map(([key,t])=><td key={key} data-name={t}>{key==='rate'?percentage(r):r[key as Metric]}{key==='rate'&&r.applied<5&&<small>小样本</small>}</td>)}
    </tr>)}</tbody>
   </table>
   {selected&&<div ref={panel} className="jr-breakdown"><h3>{selected.label} · {selected.leads} 条线索</h3>
    {selected.items.map(j=>{
     const parent=jobs.find(x=>x.id===j.parent)
     return <button key={j.id} onClick={()=>visit(j)}><span>{j.title} · {j.company}
      <small>{[j.source,j.agent,j.status,progress(j)==='面试中'?'进入面试':progress(j)||'无投递记录'].filter(Boolean).join(' · ')}</small>
      <small>{parent?'重复，主记录归属 '+[parent.agent,parent.source].filter(Boolean).join(' / '):'保留为主记录'}</small></span><ChevronRight/></button>
    })}</div>}
   <p>每条线索归原填报方。多人报同岗，人工合并后仅主记录计独有，其余计重复。待复核仍独立计数。</p>
   <p>投递和面试按各自记录归因，同组同岗只计一次，跨组不可相加。进入面试计入投递，录用、结束或跟进日期本身不推算进展。</p>
   <p>面试率 = 进入面试岗位 ÷ 实际投递岗位。零投递显示 —，不足 5 次标小样本。排序仅供核对，不评价个人。导出仅含本次编号与统计值。</p>
  </>}
 </div>
}
