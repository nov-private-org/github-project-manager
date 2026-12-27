import {useState} from 'react'
import {Download, Save, Trash2, RotateCcw, SlidersHorizontal, Calculator, Info, BookOpen, Package, RefreshCw} from '../../icons'
import {calculate, scenario, scenarios, paths, keys, fields, examples, valid, isPlans, csv, type Key, type Plan} from './model'
import Report from './Report'
import './style.css'

const storage='bol:breakeven:v1'
function load(){
  try{
    const raw=localStorage.getItem(storage)
    if(!raw)return {plans:examples,msg:''}
    const data:unknown=JSON.parse(raw)
    if(isPlans(data))return {plans:data,msg:'已读取本机快照'}
  }catch{}
  return {plans:examples,msg:'无法读取本机快照，已显示模拟示例'}
}
const groups:{name:string,items:Key[]}[]=[
  {name:'销售与获客',items:['price','sales','refund','fee','cac','churn']},
  {name:'履约与支持',items:['service','minutes']},
  {name:'固定投入与时间',items:['setup','fixed','build','ops']}
]
const blank=examples.map(()=>Object.fromEntries(keys.map(k=>[k,0])) as Plan)
const icons=[RefreshCw,Package,BookOpen]
export default function App(){
  const [initial]=useState(load)
  const [plans,setPlans]=useState(initial.plans)
  const [message,setMessage]=useState(initial.msg)
  const [active,setActive]=useState(0)
  const [expanded,setExpanded]=useState(false)
  const [mode,setMode]=useState(1)
  const [errors,setErrors]=useState<Key[]>([])
  const [version,setVersion]=useState(0)
  const [sample,setSample]=useState(initial.plans===examples)
  const empty=plans.every(p=>keys.every(k=>!p[k]))
  const disabled=!!errors.length||empty
  const variants=scenarios.map((_,i)=>plans.map(p=>scenario(p,i)))
  const all=variants.map(group=>group.map(calculate))
  function update(k:Key,value:string){
    const n=Number(value)
    const ok=value.trim()!==''&&valid(k,n)
    setErrors(old=>[...old.filter(key=>key!==k),...(ok?[]:[k])])
    setMessage('修改尚未保存')
    if(ok)setPlans(old=>old.map((p,i)=>i===active?{...p,[k]:n}:p))
  }
  function reset(clear:boolean){
    if(!window.confirm(clear?'清空三条路径和本机快照？':'用模拟示例替换当前输入？已保存的快照不变。'))return
    setExpanded(clear)
    setPlans(clear?blank:examples)
    setVersion(v=>v+1)
    setSample(!clear)
    setErrors([])
    setMode(1)
    setMessage(clear?'已清空':'示例未保存')
    if(clear)try{localStorage.removeItem(storage)}catch{setMessage('本机快照删除失败')}
  }
  function save(){
    try{localStorage.setItem(storage,JSON.stringify(plans));setMessage('已保存到本机，刷新可恢复')}
    catch{setMessage('保存失败，请导出 CSV')}
  }
  function download(){
    const a=document.createElement('a')
    a.href=URL.createObjectURL(new Blob([csv(plans)],{type:'text/csv;charset=utf-8'}))
    a.download='副业盈亏-首年模拟.csv'
    a.click()
    setTimeout(()=>URL.revokeObjectURL(a.href),5000)
  }
  return <div className="be-lab">
    <header><div><h2>副业盈亏模拟 <em>{sample?'模拟示例':'自定义模拟'}</em></h2><small role="status">{message||'首年测算 · 仅在本机计算，不构成收益承诺'}</small></div>
    <div className="tools">
      <button onClick={()=>reset(false)}><RotateCcw/>载入示例</button>
      <button onClick={()=>reset(true)}><Trash2/>清空</button>
      <button className="border" disabled={disabled} onClick={save}><Save/>保存到本机</button>
      <button className="primary" disabled={disabled} onClick={download}><Download/>导出 CSV</button>
    </div></header>
    <div className="layout">
    <section className={'panel settings '+(expanded?'expanded':'')}><div className="line"><h3><SlidersHorizontal/>经营参数</h3><button className="toggle" disabled={!!errors.length} aria-expanded={expanded} onClick={()=>setExpanded(!expanded)}>{expanded?'收起参数':'修改参数'}</button></div>
      <div className="switch">{paths.map((s,i)=>{const Icon=icons[i];return <button key={s} disabled={!!errors.length} aria-pressed={i===active} onClick={()=>setActive(i)}><Icon/>{s.slice(2)}</button>})}</div>
      <div className="inputs" key={version+'-'+active}>
      {groups.map(({name,items})=><div key={name} className="group"><h4>{name}</h4>
        {items.filter(k=>!active||k!=='churn').map(k=>{
          const [label,unit,max]=fields[k]
          return <label key={k}>{k==='price'&&active===0?'订阅月费':label}
            <span><input type="number" inputMode={k==='sales'?'numeric':'decimal'} aria-label={label} defaultValue={plans[active][k]} onFocus={e=>e.target.select()} min="0" max={max} step={k==='sales'?1:0.01} aria-invalid={errors.includes(k)} onChange={e=>update(k,e.target.value)}/>{unit}</span>
            {errors.includes(k)&&<small role="alert">请输入 0–{max}{k==='sales'?' 的整数':'，最多两位小数'}</small>}
          </label>
        })}
      </div>)}</div>
      <details><summary><Info/>计算口径与限制</summary>
        每月新增付费人数恒定。订阅每月按上月未退款客户扣除流失后续费，买断和课程只收一次。单量为期望值，可含小数。
        <p>退款按全额计算，平台费按原流水收取。每笔计费均产生履约费和支持时间，获客费仅计新增。买断和课程的后续支持请折算至首单。</p>
        前期投入及工时计入首月。利润未扣税和本人工资，时薪为首年利润除以总工时。保本量为年底不亏所需每月新增人数，向上取整。回本指累计利润持续非负至年末。情景与敏感性只作模拟，无收益保证。
      </details>
    </section>
    {disabled?<section className="panel empty"><Calculator/><h3>{empty&&!errors.length?'从一笔销售开始':'请检查经营参数'}</h3><p>{errors.length?'修正标红的输入后再计算。':'填写单价与月新增付费人数，或载入模拟数据。'}</p><button className="border" onClick={()=>reset(false)}>恢复模拟示例</button></section>:
      <Report all={all} results={all[mode]} plans={variants[mode]} active={active} select={setActive} mode={mode} setMode={setMode}/>}
    </div>
  </div>
}
