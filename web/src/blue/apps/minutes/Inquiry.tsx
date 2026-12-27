import {useRef,useState} from 'react'
import {ArrowLeft,ClipboardList,Copy,Download,FileText,MapPin,RotateCcw} from '../../icons'
import {confirmation,contact,demo,entry,extractInquiry,fields,validEntry,type Entry} from './fairModel'
import './inquiry.css'

export default function Inquiry({back}:{back:()=>void}){
 const [source,setSource]=useState(demo)
 const [sample,setSample]=useState(true)
 const [rows,setRows]=useState(()=>extractInquiry(demo.split('\n')))
 const [draft,setDraft]=useState<string|null>(null)
 const [review,setReview]=useState(false)
 const [notice,setNotice]=useState('')
 const [active,setActive]=useState(0)
 const refs=useRef<(HTMLButtonElement|null)[]>([])
 const preview=useRef<HTMLTextAreaElement>(null)
 const lines=source.split('\n')
 const count=rows.filter(t=>t.text).length
 const valid=rows.every((t,i)=>validEntry(lines,t,i))
 const risky=contact(source)||rows.some(t=>contact(t.text))
 const output=confirmation(rows,sample,lines)
 const ready=valid&&!risky&&review&&count>0&&draft===null
 const draftValid=draft!==null&&draft.trim()&&draft.length<=12000&&draft.split('\n').length<=150&&!contact(draft)
 function reset(){setNotice('');setReview(false)}
 function load(text:string,isDemo:boolean){
  setSource(text);setSample(isDemo||text.trim()===demo);setDraft(null)
  setRows(extractInquiry(text.split('\n')));setActive(0);reset()
 }
 function change(i:number,next:Entry){
  setRows(rows.map((row,j)=>j===i?next:row));reset();setActive(next.line)
 }
 function supplement(i:number){
  const text=rows[i].text.trim()
  const next=source+'\n人工补录 · '+fields[i][0]+'：'+text
  if(!text||next.length>12000||lines.length>=150||contact(text))return
  setSource(next)
  change(i,{line:lines.length+1,text})
 }
 function locate(line:number){
  setActive(line)
  refs.current[line-1]?.scrollIntoView({block:'center'})
  refs.current[line-1]?.focus({preventScroll:true})
 }
 function download(){
  if(!ready)return
  const a=document.createElement('a')
  a.href=URL.createObjectURL(new Blob([output],{type:'text/plain;charset=utf-8'}))
  a.download=(sample?'示例-':'')+'展会询盘确认单.txt'
  a.click();setTimeout(()=>URL.revokeObjectURL(a.href),10000)
 }
 async function copy(){
  if(!ready)return
  try{await navigator.clipboard.writeText(output);setNotice('已复制确认单')}
  catch{preview.current?.select();setNotice('已选中确认单，请手动复制')}
 }
 const blocked=()=>!sample&&!!source&&!window.confirm('当前询盘未保存，确定舍弃？')
 return <div className="mn26"><div className="miFair">
  <div className="bar">
   <div className="heading"><button className="link" onClick={()=>{if(!blocked())back()}}><ArrowLeft/>会议整理</button>
    <h2>展会询盘单</h2><small>{sample?'虚构示例':'本次询盘'}</small></div>
   <div className="tools">
    <button onClick={()=>{if(!blocked())load(demo,true)}}><RotateCcw/>载入示例</button>
    <button className="primary" onClick={()=>{if(!blocked()){load('',false);setDraft('')}}}><ClipboardList/>新建询盘</button>
   </div>
  </div>
  <div className="miColumns">
   <section>
    <header><FileText/><strong>展会原文</strong><span>{source?lines.length:0} 行</span>
     {draft===null&&<button className="link" onClick={()=>{setDraft(source);reset()}}>编辑原文</button>}
    </header>
    <div className="miPad">
     {draft!==null?<><p>仅粘贴已获授权的纪要。每行一项，用中英文冒号分隔标签与内容。请移除联系方式，负责人使用岗位或团队。</p>
      <textarea autoFocus aria-label="展会纪要" rows={10} placeholder={'品类：帆布袋\nQuantity: 500 pcs\n下一步：确认图稿'} value={draft} onChange={e=>setDraft(e.target.value)}/>
      {contact(draft)&&<p role="alert" className="warn">疑似含联系方式或长号码，请移除后再整理。</p>}
      {(draft.length>12000||draft.split('\n').length>150)&&<p role="alert">每份限 12000 字、150 行，请拆分材料。</p>}
      <p>重新提取会重置字段与复核状态。示例修改后仍带示例标记。</p>
      <div className="tools"><button disabled={!source} onClick={()=>setDraft(null)}>取消</button><button className="primary" disabled={!draftValid} onClick={()=>load(draft!,sample)}>提取字段</button></div>
     </>:<>
      <p>选择原文行可高亮对应字段。只在当前页面处理，离开后清除。</p>
      {lines.map((line,i)=>line.trim()&&<button key={i} ref={el=>{refs.current[i]=el}} className="miLine" data-active={active===i+1} onClick={()=>setActive(i+1)}><b>L{i+1}</b><span>{line}</span></button>)}
     </>}
    </div>
   </section>
   <section>
    <header><ClipboardList/><strong>逐项核对</strong><span>已填 {count} / 8</span></header>
    <div className="miPad">
     <p>选择来源行可重新填入。重复标签需手选。保留完整原值和单位，修改已有数值请编辑原文。空白项可手填，补录后另列来源。</p>
     {fields.map(([name,en],i)=>{
      const t=rows[i]
      return <div className="miRow" key={name} data-active={!!active&&active===t.line}>
       <label htmlFor={'mi-field-'+i}>{name}<span>{en}</span></label>
       <div className="miInput">
        <select disabled={draft!==null} aria-label={name+'来源'} value={t.line} onChange={e=>change(i,entry(lines,Number(e.target.value),i))}>
         <option value={0}>未填</option>
         {lines.map((line,j)=>line.trim()&&<option key={j} value={j+1}>L{j+1} · {line.slice(0,50)}</option>)}
        </select>
        <input id={'mi-field-'+i} disabled={draft!==null} aria-label={name} placeholder="待确认" value={t.text} onChange={e=>change(i,{...t,text:e.target.value})}/>
        <button className="icon" aria-label={'定位'+name} disabled={!t.line||draft!==null} onClick={()=>locate(t.line)}><MapPin/></button>
       </div>
       {!t.line&&t.text&&<button className="link" disabled={draft!==null||!t.text.trim()||lines.length>=150||source.length+t.text.length+name.length+9>12000||contact(t.text)} onClick={()=>supplement(i)}>作为人工补录追加到原文</button>}
       {!!t.line&&!validEntry(lines,t,i)&&<button className="link" onClick={()=>change(i,entry(lines,t.line,i))}>与原文不一致，恢复 L{t.line} 原值</button>}
      </div>
     })}
    </div>
   </section>
  </div>
  <section className="miOutput">
   <header><strong>双语确认单</strong><span>双语标签 · 原文保留 · 不自动翻译</span></header>
   <div className="miPad">
    <textarea ref={preview} readOnly aria-label="确认单预览" rows={10} value={valid&&!risky&&count&&draft===null?output:'请先提取并核对字段。'}/>
    {risky&&<p role="alert">请移除疑似联系方式或长号码。</p>}
    <label><input type="checkbox" disabled={!valid||risky||!count||draft!==null} checked={review} onChange={e=>{setReview(e.target.checked);setNotice('')}}/>我已核对原文、数值、币种和单位，确认无个人联系方式。此单仅供询问，不作报价或承诺。</label>
    <div className="tools"><button disabled={!ready} onClick={copy}><Copy/>复制确认单</button><button className="primary" disabled={!ready} onClick={download}><Download/>导出 TXT</button><span role="status">{notice}</span></div>
   </div>
  </section>
 </div></div>
}
