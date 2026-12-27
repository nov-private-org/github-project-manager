import {Sources} from './SourceReport'
import {progress} from './sources'
import {useEffect,useMemo,useRef,useState,type ReactNode} from 'react'
import {ArrowDownToLine,ArrowRight,ArrowUpDown,CalendarClock,Check,ChevronRight,Cloud,Database,FileText,GitMerge,Layers,MapPin,Mountain,Pencil,Plus,Radar,Search,ShieldCheck,Sprout,SquareStack,Triangle,Undo2,Upload,UserRound,X,Zap} from '../../icons'
import {useHandoff,sendTo} from '../../src/bridge'
import {baseline,day,duplicates,empty,gap,pairKey,samples,states,type Job,type Profile} from './model'
import {exportCSV,parse,columns} from './io'
import './jobs.css'

const storage='bol:jobs:v1'
type Store={jobs:Job[];profile:Profile;ignored:string[]}
type Modal='edit'|'profile'|'import'|'privacy'|'resume'|'detail'|'delete'|'sample'|'export'|'review'|null
const tabs=['全部岗位','待跟进','疑似重复','已合并','来源统计']
const hint='岗位：Java 工程师\n公司：云舟\n城市：上海\n薪资：25-35K\n技术栈：Java, Redis, Docker\nJD：负责订单管理系统。\n---\nBackend Engineer\nLocation: Berlin\nBuild APIs with Java and AWS.'
const csvHint=Object.values(columns).join(',')+'\nJava 工程师,云舟,上海,25-35K,"Java, Redis",负责订单系统,官网,有意向,,,,'
function initial(){
 const fresh={jobs:samples(),profile:baseline,ignored:[]}
 try{
  const raw=localStorage.getItem(storage)
  if(!raw)return {data:fresh,saving:false,error:''}
  const data:Store=JSON.parse(raw)
  data.jobs=data.jobs.map(j=>({...j,agent:j.agent??'',history:j.history??''}))
  if(!Array.isArray(data.jobs)||!data.jobs.every(j=>Object.entries(empty).every(([k,v])=>typeof j[k as keyof Job]===typeof v))||typeof data.profile.skills!=='string'||![data.profile.hours,data.profile.effort].every(n=>Number.isFinite(n)&&n>0)||!Array.isArray(data.ignored))throw Error()
  return {data,saving:true,error:''}
 }catch{return {data:fresh,saving:false,error:'本机数据读取失败，当前展示样例。重新开启保存会覆盖旧数据。'}}
}
function Brand({job}:{job:Job}){
 const icons=[Cloud,Zap,Triangle,Cloud,Layers,Mountain,Sprout,Database]
 const i=job.sample?Number(job.id.slice(7))%7:(job.company||job.title).charCodeAt(0)%8
 const Icon=icons[i]||SquareStack
 return <span className={'jr-logo jr-i'+i}><Icon size={21} strokeWidth={2.3}/></span>
}
function Dialog({name,close,children}:{name:string;close:()=>void;children:ReactNode}){
 const ref=useRef<HTMLDialogElement>(null)
 useEffect(()=>{const el=ref.current!;el.showModal();return ()=>el.close()},[])
 return <dialog ref={ref} aria-label={name} onCancel={close}><header><h2>{name}</h2><button aria-label="关闭" className="jr-flat" onClick={close}><X size={19}/></button></header>{children}</dialog>
}
const active=(j:Job)=>!['已录用','已结束'].includes(j.status)
const due=(j:Job)=>active(j)&&!!j.date&&j.date<=day()
const time=(w:number|null)=>w===null?'待补技能':w===0?'已具备':w+' 周'
const redact=(s:string)=>s.replace(/https?:\/\/\S+|[\w.+-]+@[\w.-]+|(?:\+?\d[ ()-]*){7,}|(?:微信|wechat|电话|联系人|密码|token|密钥)\s*[:：]?\s*\S+/gi,'[已隐藏]')
export default function App(){
 const incoming=useHandoff()
 const [start]=useState(initial)
 const [data,set]=useState<Store>(start.data)
 const [saving,save]=useState(start.saving)
 const [error,fail]=useState(start.error)
 const {jobs,profile,ignored}=data
 const [tab,setTab]=useState(0),[query,search]=useState(''),[status,filter]=useState(''),[sort,order]=useState('默认排序')
 const [limit,expand]=useState(25)
 const [id,select]=useState(''),[modal,open]=useState<Modal>(null),[draft,edit]=useState(empty),[plan,adjust]=useState(profile)
 const [raw,type]=useState(''),[mode,format]=useState<'JD'|'CSV'>('JD'),[issue,warn]=useState(''),[preview,previewRows]=useState<Job[]>([])
 const [review,compare]=useState<[Job,Job]|null>(null),[main,keep]=useState(''),[safe,confirmSafe]=useState(false)
 const [now,refresh]=useState(day)
 useEffect(()=>{const timer=setInterval(()=>refresh(day()),60000);return ()=>clearInterval(timer)},[])
 useEffect(()=>{
  if(saving)try{localStorage.setItem(storage,JSON.stringify(data));fail('')}catch{save(false);fail('保存失败，请先导出。旧副本可能仍在本机。')}
 },[data,saving])
 const pairs=useMemo(()=>duplicates(jobs,ignored),[jobs,ignored])
 const pool=jobs.filter(j=>!j.parent),merged=jobs.filter(j=>j.parent),todo=pool.filter(due)
 const counts=[pool.length,todo.length,pairs.length,merged.length]
 const rows=(tab===1?todo:tab===3?merged:pool).filter(j=>(!status||j.status===status)&&[j.title,j.company,j.city,j.skills,j.jd,j.source,j.agent].join(' ').toLowerCase().includes(query.toLowerCase().trim()))
 const weeks=(j:Job)=>gap(j,profile).weeks??Infinity
 if(sort==='准备最短')rows.sort((a,b)=>weeks(a)-weeks(b))
 if(sort==='跟进最早'||(tab===1&&sort==='默认排序'))rows.sort((a,b)=>(a.date||'z').localeCompare(b.date||'z'))
 const current=rows.find(j=>j.id===id)||rows[0]
 const sample=jobs.some(j=>j.sample)
 function changeTab(n:number){expand(25);setTab(n);search('');filter('');select('');order('默认排序')}
 function close(){open(null);warn('');previewRows([]);type('');confirmSafe(false)}
 function update(j:Job){
  j={...j,history:progress(j)}
  const exists=jobs.find(x=>x.id===j.id)
  const changed=exists&&(['title','city','company','skills','pay'] as const).some(f=>j[f]!==exists[f])
  set({...data,jobs:exists?jobs.map(x=>x.id===j.id?j:x):[j,...jobs],ignored:changed?ignored.filter(k=>!k.split('|').includes(j.id)):ignored})
  if(!exists)changeTab(0)
  select(j.id)
  if(modal==='detail'&&(!status||status===j.status)&&(tab!==1||due(j)))return
  close()
 }
 function remove(test:(j:Job)=>boolean){
  const ids=new Set(jobs.filter(test).map(x=>x.id))
  set({jobs:jobs.filter(x=>!test(x)).map(x=>ids.has(x.parent)?{...x,parent:''}:x),ignored:ignored.filter(k=>!k.split('|').some(i=>ids.has(i))),profile})
  changeTab(0);close()
 }
 function reviewPair(a:Job,b:Job){compare([a,b]);keep(a.id);open('review')}
 function merge(){
  if(!review)return
  const other=review.find(j=>j.id!==main)!
  set({...data,jobs:jobs.map(j=>j.id===other.id||j.parent===other.id?{...j,parent:main}:j)})
  changeTab(3);select(other.id);close()
 }
 function restore(j:Job){update({...j,parent:''});close();changeTab(0);select(j.id)}
 function showImport(text=''){format('JD');type(text);open('import')}
 function check(text:string){
  try{const parsed=parse(text,mode);if(parsed.length+jobs.length>500)throw Error('本机最多管理 500 条，含已合并项');previewRows(parsed);warn('')}
  catch(e){warn((e as Error).message)}
 }
 function exportRows(){
  const url=URL.createObjectURL(new Blob([exportCSV(rows)],{type:'text/csv;charset=utf-8'}))
  const a=document.createElement('a');a.href=url;a.download='岗位雷达-'+day()+'.csv';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);close()
 }
 function toggle(){
  try{if(saving)localStorage.removeItem(storage);else localStorage.setItem(storage,JSON.stringify(data))
   save(!saving);fail('');close()
  }catch{warn('无法访问本机存储，请检查浏览器权限和可用空间')}
 }
 function detail(j:Job){
  const {all,missing,known,weeks}=gap(j,profile)
  const related=pairs.find(p=>p.a.id===j.id||p.b.id===j.id)
  const parent=jobs.find(p=>p.id===j.parent)
  return <div className="jr-details">
   <div className="jr-flex"><Brand job={j}/><div className="jr-grow"><h2>{j.title}</h2><small>{j.company||'公司未注明'}</small></div><button aria-label="编辑岗位" className="jr-flat" onClick={()=>{edit({...j,history:progress(j)});open('edit')}}><Pencil size={17}/></button></div>
   <div className="jr-meta"><MapPin size={14}/>{j.city||'地点未注明'}<i/>{j.pay||'薪资面议'}<i/>{j.source||'未注明来源'}{j.agent&&' · '+j.agent}{j.sample?' · 样例':''}</div>
   {parent?<div className="jr-alert">已并入 {parent.company} · {parent.title}<button onClick={()=>restore(j)}><Undo2/>撤销合并</button></div>:related&&<button className="jr-alert" onClick={()=>reviewPair(j,related.a.id===j.id?related.b:related.a)}><GitMerge/>疑似重复 · 相似度 {related.score}% <span>复核</span><ChevronRight/></button>}
   <section><div className="jr-flex"><h3>技能匹配</h3><b className="jr-blue">{all.length?Math.round(100*known.length/all.length)+'%':'待补充'}</b></div>
    <div className="jr-segments">{all.slice(0,50).map((x,i)=><i key={x} className={i<Math.round(Math.min(all.length,50)*known.length/all.length)?'jr-met':''}/>)}</div>
    <small>已掌握 · {known.length}</small><div className="jr-tags">{known.map(x=><span key={x}>{x}</span>)}</div>
    <small>待补齐 · {missing.length}</small><div className="jr-tags jr-missing">{missing.map(x=><span key={x}>{x}</span>)}</div>
    <div className="jr-est"><div><strong>预计准备</strong><small>每项 {profile.effort} 小时 · 每周 {profile.hours} 小时</small></div><b>{time(weeks)}</b></div>
   </section>
   <section><h3>投递跟踪</h3><div className="jr-grid"><label>当前状态<select value={j.status} onChange={e=>update({...j,history:progress(j),status:e.target.value})}>{states.map(s=><option key={s}>{s}</option>)}</select></label>
   <label>下次跟进<input type="date" value={j.date} onChange={e=>update({...j,date:e.target.value})}/></label></div>{j.note&&<p>{j.note}</p>}</section>
   <details><summary>岗位描述</summary><p>{j.jd||'暂无描述，可编辑补充。'}</p></details>
   <button className="jr-wide jr-soft" onClick={()=>{type(redact(j.title+'\n'+(j.jd||'')+'\n技能要求：'+j.skills));open('resume')}}><FileText/>转到简历工坊<ArrowRight/></button>
  </div>
 }
 return <main className="jr">
  <header className="jr-head">
   <div className="jr-title"><h1><span><Radar size={26}/></span>岗位雷达</h1>    <div className="jr-prefs"><button className="jr-flat" onClick={()=>open('privacy')}><ShieldCheck/>{saving?'本机保存已开启':'仅本页 · 开启保存'}</button>
    {sample&&<button className="jr-flat" onClick={()=>open('sample')}>清除样例</button>}</div></div>
   <div className="jr-actions">
    <button onClick={()=>{adjust(profile);open('profile')}}><UserRound/>我的技能</button>
    {tab!==4&&<button disabled={!rows.length||tab===2} onClick={()=>open('export')}><ArrowDownToLine/>导出</button>}
    <button onClick={()=>showImport()}><Upload/>批量导入</button>
    <button className="jr-primary" disabled={jobs.length>=500} onClick={()=>{edit({...empty,id:crypto.randomUUID()});open('edit')}}><Plus/>添加岗位</button>
   </div>
  </header>
  {incoming&&<button onClick={()=>showImport(incoming.text)}>预览来自其他工具的岗位</button>}
  {error&&<p role="alert">{error}</p>}
  <div className={tab===4?"jr-summary":"jr-layout"}>
   <div className="jr-results">
    <nav>{tabs.map((t,i)=><button key={t} aria-pressed={tab===i} onClick={()=>changeTab(i)}>{t}{i!==4&&<span>{counts[i]}</span>}</button>)}</nav>
    {tab===4?<Sources jobs={jobs} visit={j=>{changeTab(j.parent?3:0);select(j.id);if(matchMedia('(max-width: 1040px)').matches)open('detail')}}/>:tab!==2?<><div className="jr-tools">
     <label className="jr-search"><Search/><input aria-label="搜索" type="search" placeholder="搜索岗位、公司、城市或技能" value={query} onChange={e=>search(e.target.value)}/></label>
     <select aria-label="筛选状态" value={status} onChange={e=>filter(e.target.value)}><option value="">全部状态</option>{states.map(s=><option key={s}>{s}</option>)}</select>
     <label className="jr-sort"><ArrowUpDown/><select aria-label="排序" value={sort} onChange={e=>order(e.target.value)}>{['默认排序','准备最短','跟进最早'].map(s=><option key={s}>{s}</option>)}</select></label>
    </div>
    {rows.length>0?<><div className="jr-row jr-label"><span>岗位 / 公司</span><span>地点 / 薪资</span><span>技能缺口</span><span>预计准备</span><span>状态 / 跟进</span></div>
    {rows.map(j=>{
     const g=gap(j,profile)
     return <button key={j.id} className="jr-row" aria-pressed={j.id===current.id} onClick={()=>{select(j.id);if(matchMedia('(max-width: 1040px)').matches)open('detail')}}>
      <span className="jr-job"><Brand job={j}/><span><strong>{j.title}</strong><small>{j.company||'未知公司'}</small></span></span>
      <span className="jr-place">{j.city||'—'}<small>{j.pay||'面议'}</small></span>
      <span className={"jr-gap"+(g.missing.length?" jr-short":"")}>{g.all.length?(g.missing.length?g.missing.length+' 项':'无缺口'):'未知'}<small>{g.missing.join(' · ')}</small></span>
      <span className={"jr-week"+(g.weeks?" jr-needed":"")}>{time(g.weeks)}</span>
      <span className="jr-state"><span className={'jr-badge jr-s'+states.indexOf(j.status)}>{j.status}</span>{j.date&&<small className={due(j)?'jr-due':''}><CalendarClock size={12}/>{j.date===now?'今天':j.date.slice(5)}</small>}</span>
     </button>
    })}</>:<div className="jr-empty"><Radar/><h3>{query||status?'没有符合条件的岗位':tab===1?'今天没有待跟进岗位':tab===3?'暂无合并记录':'还没有岗位'}</h3>{query||status?<button onClick={()=>changeTab(tab)}>重置筛选</button>:tab===0?<button onClick={()=>showImport()}>导入第一批岗位</button>:<button onClick={()=>changeTab(0)}>查看全部岗位</button>}</div>}
    </>:<div className="jr-pairs">
     {pairs.slice(0,limit).map(({a,b,score,reasons})=><article key={pairKey(a,b)}>
      <div className="jr-flex"><strong>相似度 {score}%</strong><button className="jr-soft" onClick={()=>reviewPair(a,b)}>复核合并<ChevronRight/></button></div>
      {[a,b].map(j=><p key={j.id}>{j.title} · {j.company} · {j.city} · {j.pay}</p>)}<small>{reasons.join(' · ')}</small>
     </article>)}
     {pairs.length>limit&&<button onClick={()=>expand(limit+25)}>显示更多复核组</button>}
     {!pairs.length&&<div className="jr-empty">暂无疑似重复岗位</div>}
     {!!ignored.length&&<button onClick={()=>set({...data,ignored:[]})}>重新检查已忽略的 {ignored.length} 组</button>}
    </div>}

   </div>
   {tab!==4&&<aside>{current&&tab!==2?detail(current):<div className="jr-empty"><GitMerge/><h3>{tab===2?'人工复核':'岗位详情'}</h3>{tab===2?'对照来源和岗位描述，确认后再合并。原记录可在「已合并」中恢复。':'选择岗位查看技能差距和跟进记录。'}</div>}</aside>}
  </div>
  {modal==='detail'&&current&&<Dialog name="岗位详情" close={close}>{detail(current)}</Dialog>}
  {modal==='edit'&&<Dialog name={jobs.some(j=>j.id===draft.id)?'编辑岗位':'添加岗位'} close={close}>
   <form onSubmit={e=>{e.preventDefault();if(!draft.title.trim()){warn('请输入岗位名称');return}update({...draft,title:draft.title.trim()})}}>
    <div className="jr-grid">{(['title','company','city','pay','source','agent','date','skills','jd','note'] as const).map(f=><label key={f} className={['skills','jd','note'].includes(f)?'jr-full':''}>{columns[f]}{f==='title'?' *':''}
    {f==='jd'||f==='note'?<textarea rows={f==='jd'?4:2} value={draft[f]} onChange={e=>edit({...draft,[f]:e.target.value})}/>:<input type={f==='date'?'date':'text'} placeholder={f==='agent'?'可留空，无需姓名':f==='skills'?'用逗号分隔，如 Java, Spring Boot, Redis':''} value={draft[f]} required={f==='title'} onChange={e=>edit({...draft,[f]:e.target.value})}/>}</label>)}</div>
    <label>当前状态<select value={draft.status} onChange={e=>edit({...draft,status:e.target.value})}>{states.map(s=><option key={s}>{s}</option>)}</select></label>
    <label>历史进展（可修正，当前投递或面试状态也会计入）<select value={draft.history} onChange={e=>edit({...draft,history:e.target.value})}>
     <option value="">无记录</option><option>已投递</option><option value="面试中">进入过面试</option>
    </select></label>
    {draft.sample&&<small>这条记录属于样例，清除样例时会删除修改。</small>}
    <p role="alert">{issue}</p><footer>{jobs.some(j=>j.id===draft.id)&&<button type="button" className="jr-danger" onClick={()=>open('delete')}>删除岗位</button>}<button className="jr-primary">保存岗位</button></footer>
   </form>
  </Dialog>}
  {modal==='delete'&&<Dialog name="删除岗位" close={close}><p>删除「{draft.title}」？关联的合并项会恢复为独立岗位。删除无法撤销。</p><button className="jr-danger" onClick={()=>remove(j=>j.id===draft.id)}>确认删除</button></Dialog>}
  {modal==='sample'&&<Dialog name="清除样例" close={close}><p>删除全部 {jobs.filter(j=>j.sample).length} 条样例及其修改，保留自行添加的岗位和技能设置。</p><button className="jr-danger" onClick={()=>remove(j=>j.sample)}>确认清除</button></Dialog>}
  {modal==='privacy'&&<Dialog name="本机保存" close={close}><p>{saving?'关闭将移除浏览器中的副本。本页仍可继续操作，刷新或离开后会丢失修改。':'同意后，岗位、备注、跟进、复核记录和技能设置将以明文保存在此浏览器，直到关闭保存或清除站点数据。请勿在公用设备开启。'}</p><p role="alert">{issue}</p><button className="jr-primary" onClick={toggle}>{saving?'关闭并移除副本':'同意并开启'}</button></Dialog>}
  {modal==='profile'&&<Dialog name="我的技能" close={close}><form onSubmit={e=>{e.preventDefault();set({...data,profile:plan});close()}}>
   <label>已掌握技能<textarea rows={4} value={plan.skills} onChange={e=>adjust({...plan,skills:e.target.value})}/></label><small>初始值为示例。用逗号、顿号或换行分隔技能。</small>
   <div className="jr-grid">{(['hours','effort'] as const).map(k=><label key={k}>{k==='hours'?'每周可用小时':'每项缺口所需小时'}<input type="number" min={1} max={k==='hours'?168:999} required value={plan[k]||''} onChange={e=>adjust({...plan,[k]:Number(e.target.value)})}/></label>)}</div>
   <p>准备周数按缺口数 × 每项小时 ÷ 每周小时向上取整。只估算技能学习时间，未计入面试和投递周期。</p><button className="jr-primary">保存并重新计算</button>
  </form></Dialog>}
  {modal==='import'&&<Dialog name="批量导入" close={close}>
   {preview.length?<><h3>预览 {preview.length} 个岗位</h3><p>确认后追加，疑似重复需手动复核。</p><div className="jr-preview">{preview.map(j=><article key={j.id}><strong>{j.title}</strong><small>{[j.company,j.city,j.pay].filter(Boolean).join(' · ')}</small><small>{j.skills||'未识别技能，请导入后编辑'}</small></article>)}</div><footer><button onClick={()=>previewRows([])}>返回修改</button><button className="jr-primary" onClick={()=>{set({...data,jobs:[...preview,...jobs]});changeTab(0);close()}}>确认导入 {preview.length} 条</button></footer></>:<>
    <nav>{(['JD','CSV'] as const).map(x=><button key={x} aria-pressed={mode===x} onClick={()=>{format(x);warn('')}}>{x==='JD'?'粘贴 JD':'CSV'}</button>)}</nav>
    <p>{mode==='JD'?'首行写岗位名称，多条用空行或单独一行 --- 分隔。正文有空行时请使用 --- 分隔各岗位。':'首行为中文或英文表头，岗位必填。含逗号或换行的内容用英文双引号包裹。'}</p>
    {mode==='CSV'&&<input type="file" aria-label="选择 CSV" accept=".csv,text/csv" onChange={async e=>{const file=e.target.files?.[0];if(!file)return;try{if(file.size>2000000)throw Error();type(await file.text());warn('')}catch{warn('读取失败，请使用 2 MB 以内 UTF-8 文件')}}}/>}
    <textarea aria-label="岗位内容" rows={10} placeholder={mode==='JD'?hint:csvHint} value={raw} onChange={e=>type(e.target.value)}/>
    <p role="alert">{issue}</p><footer><button disabled={!!raw} onClick={()=>type(mode==='JD'?hint:csvHint)}>填入格式示例</button><button className="jr-primary" onClick={()=>check(raw)}>预览导入</button></footer>
   </>}
  </Dialog>}
  {modal==='review'&&review&&<Dialog name="复核重复岗位" close={close}>
   <p>选择要保留的主记录。另一条将收至「已合并」，不改写主记录的状态和跟进。</p>
   <small>{pairs.find(p=>pairKey(p.a,p.b)===pairKey(...review))?.reasons.join(' · ')}</small>
   {review.map(j=><button className="jr-choice" key={j.id} aria-pressed={main===j.id} onClick={()=>keep(j.id)}><strong>{main===j.id&&<Check/>}{j.title} · {j.company}</strong><small>{[j.source,j.agent,j.city,j.pay,j.status,j.date].filter(Boolean).join(' · ')}</small>{j.skills}<small>{j.jd}</small></button>)}
   <footer><button onClick={()=>{set({...data,ignored:[...ignored,pairKey(...review)]});close()}}>并非重复</button><button className="jr-primary" onClick={merge}>确认合并</button></footer>
  </Dialog>}
  {modal==='export'&&<Dialog name="导出 CSV" close={close}><p>导出「{tabs[tab]}」当前筛选的 {rows.length} 条记录，含 JD 和备注。文件为明文，请妥善保管。</p><button className="jr-primary" onClick={exportRows}>下载 CSV</button></Dialog>}
  {modal==='resume'&&<Dialog name="转到简历工坊" close={close}><p>只传递下方文本，不会代投。请移除个人信息和保密内容。{!saving&&'当前未开启保存，离开页面将丢失本页修改。'}</p><textarea rows={9} aria-label="转交内容" value={raw} onChange={e=>{type(e.target.value);confirmSafe(false)}}/>
   <label className="jr-consent"><input type="checkbox" checked={safe} onChange={e=>confirmSafe(e.target.checked)}/>已确认不含敏感信息</label><button disabled={!safe||!raw.trim()} className="jr-primary" onClick={()=>{if(!sendTo('resume','意向岗位与 JD',redact(raw)))warn('暂时无法转交')}}>确认转交</button><p role="alert">{issue}</p>
  </Dialog>}
 </main>
}
