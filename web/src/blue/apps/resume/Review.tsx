import {useRef,useState} from 'react'
import {Download,FileChartColumn,X} from '../../icons'
import {has,keys,lexicon,stats,termsFor,type Resume} from './model'
import s from './resume.module.css'

const publicTerms=new Set([...lexicon,...'figma photoshop sketch sql python java react typescript javascript excel css html c++ c# go vue rust node.js git docker ui ux saas seo ai a/b测试'.split(' ')])
const ratio=(n:number,d:number)=>d?n+'/'+d+'（'+Math.round(n/d*100)+'%）':'0/0（暂无数据）'

function funnel(versions:Resume[]){
 const logs=versions.flatMap(v=>v.logs)
 const replies=logs.filter(l=>l.status!=='已投递').length
 const interviews=versions.reduce((sum,v)=>sum+stats(v).interviews,0)
 return '投递 '+logs.length+' → 回音 '+replies+' → 获邀面试 '+interviews+
  '\n回音率 '+ratio(replies,logs.length)+' · 面试率 '+ratio(interviews,logs.length)+
  '\n回音后获邀 '+ratio(interviews,replies)
}

function sensitive(text:string,r:Resume){
 const clean=(v:string)=>v.normalize('NFKC').toLowerCase().replace(/[\s\u200B-\u200D._()—-]/g,'')
 const body=clean(text)
 const identifiers=[r.name,r.phone,r.email,r.link,...r.logs.map(l=>l.company.split(/[ ·｜|]/)[0])]
 return identifiers.some(v=>clean(v)&&body.includes(clean(v)))||
  /@|https?:|www\.|\b[\w-]+\.(com|cn|net|org|io|dev|me)\b|姓名|手机|电话|邮箱|住址|地址|微信|身份证|保密|机密|未公开|内部|公司|科技|集团|大学|学院|密码|账号|密钥/i.test(text.normalize('NFKC'))||
  /\d{7,}/.test(body)
}

export default function Review({r,others}:{r:Resume,others:Resume[]}){
 const dialog=useRef<HTMLDialogElement>(null)
 const [visible,show]=useState(false)
 const [selected,select]=useState<number[]>([])
 const [excerpt,edit]=useState('')
 const [confirmed,confirm]=useState(false)
 const [note,setNote]=useState('')
 function reset(){
  select([]);edit('');setNote('');confirm(false);show(false)
 }
 function launch(){
  show(true)
  dialog.current?.showModal()
 }
 const trigger=<button className={s.secondary} onClick={launch}><FileChartColumn/>匿名复盘</button>
 if(!visible)return <>{trigger}<dialog ref={dialog}/></>

 const terms=termsFor(r)
 const safe=terms.filter(t=>publicTerms.has(t.replace(/\s/g,'').toLowerCase())&&!sensitive(t,r))
 const body=keys.map(k=>r[k]).join('\n')
 const gaps=safe.filter(t=>!has(body,t))
 const evidence=excerpt.split('\n').map(line=>{
  const linked=safe.filter(t=>has(line,t))
  const measured=/提升|减少|缩短|降低|增长|提高|节省|下降|改善|增加/.test(line)&&/\d/.test(line)
  return (linked.length?'【'+linked.join('、')+(measured?' · 含量化结果':'')+'】':'')+line
 }).join('\n')
 const options=r.projects.split('\n').map(x=>x.trim()).filter(Boolean)
 const restricted=sensitive(excerpt+'\n'+note,r)
 const report=[
  '求职匿名复盘'+(r.sample?'（示例版本，仅供演示）':''),
  '岗位要求与证据',
  '已选项目能对应的要求 · '+(safe.filter(t=>has(excerpt,t)).join('、')||'暂无'),
  '简历正文未覆盖 · '+(gaps.join('、')||(safe.length?'未发现':'暂无可公开关键词')),
  '仅核对通用关键词，省略 '+(terms.length-safe.length)+' 项。关键词命中不代表能力水平。',
  '本人选取的公开项目片段',
  evidence.trim()||'未提供',
  '当前版本',
  funnel([r]),
  '其他非示例版本合计',
  funnel(others),
  '回音含明确拒信。面试按获邀计。按投递记录统计，未去重。',
  '小样本、岗位自选择和等待时间差异都可能影响比例，不能据此归因于简历版本。',
  '希望同行反馈',
  note.trim()||'哪些项目结果能更直接地回应岗位要求？'
 ].join('\n\n')
 function save(){
  if(!confirmed||restricted)return
  const url=URL.createObjectURL(new Blob([report],{type:'text/plain;charset=utf-8'}))
  const link=document.createElement('a')
  link.href=url;link.download='求职匿名复盘.txt';link.click()
  setTimeout(()=>URL.revokeObjectURL(url),1000)
 }
 return <>{trigger}<dialog className={s.review} ref={dialog} onClose={reset} aria-label="匿名复盘">
  <div className={s.row}><strong>匿名复盘</strong><div className={s.space}/><button aria-label="关闭复盘" onClick={()=>dialog.current?.close()}><X/></button></div>
  <small>仅本机编辑，关闭即清除复盘草稿。默认不附履历、岗位原文或公司名单。</small>
  <details>
   <summary>选取已公开的项目文字（{selected.length}）</summary>
   <small>优先选择同时说明岗位要求、本人行动和可核验成果的原句。勾选变化会重建下方摘录。</small>
   {options.length===0&&<p>请先在简历中填写项目经历。</p>}
   {options.map((line,i)=><label key={i} className={s.opt}>
    <input type="checkbox" checked={selected.includes(i)} onChange={e=>{
     const next=e.target.checked?[...selected,i].sort((a,b)=>a-b):selected.filter(n=>n!==i)
     select(next);edit(next.map(n=>options[n]).join('\n'));confirm(false)
    }}/>
    <span>{line}<small>{safe.filter(t=>has(line,t)).join(' · ')}</small></span>
   </label>)}
  </details>
  {selected.length>0&&<label>公开摘录（请删去身份信息）<textarea rows={4} value={excerpt} onChange={e=>{edit(e.target.value);confirm(false)}}/></label>}
  <label>希望 HR 或技术同行反馈的问题<input placeholder="可选，留空使用默认问题" value={note} onChange={e=>{setNote(e.target.value);confirm(false)}}/></label>
  <strong>导出预览</strong>
  <pre>{report}</pre>
  {restricted&&<p role="alert" className={s.warning}>检测到疑似身份、联系方式或保密内容，请删除后再导出。</p>}
  <label className={s.opt}><input type="checkbox" disabled={restricted} checked={confirmed} onChange={e=>confirm(e.target.checked)}/>已逐项核对，所选文字均已公开，预览中没有可识别个人或单位的信息</label>
  <button className={s.primary} disabled={!confirmed||restricted} onClick={save}><Download/>导出匿名文本</button>
 </dialog></>
}
