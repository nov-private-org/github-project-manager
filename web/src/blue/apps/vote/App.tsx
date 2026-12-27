import {useState} from 'react'
import {ArrowRight,ChartNoAxesColumn,ChevronDown,ClipboardPenLine,Download,FileDown,FileUp,Heart,History,MessageSquareText,Plus,Send,ShoppingBag,Trash2,Users,Wallet,Settings2,X} from '../../icons'
import {sendTo} from '../../src/bridge'
import {Create,Fill,Modal,RecordForm} from './Forms'
import {type Poll,type Receipt,summary,sample,verify,download,csv,intents} from './model'
import ballot from './ballot.html?raw'
import './vote.css'
const key='bol:vote:v1'
function read():Poll[]{
 const data=localStorage.getItem(key)
 if(data===null){
   const initial=[sample()]
   localStorage.setItem(key,JSON.stringify(initial))
   return initial
 }
 const list=JSON.parse(data)
 if(!Array.isArray(list)||!list.every(p=>typeof p.title==='string'&&Array.isArray(p.options)&&Array.isArray(p.answers)&&Array.isArray(p.records)))throw Error()
 return list
}
function load(){
 try{return read()}catch{return null}
}
const storageFailure='未保存，请检查本机存储权限或剩余空间。'
const conflict='未保存，其他页面已更新投票，请刷新后再操作。'
const date=(s:string)=>new Date(s).toLocaleString('zh-CN',{month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit'})
const yuan=(n:number)=>'¥'+n.toLocaleString('zh-CN',{maximumFractionDigits:3})
const tabs=['投票结果','原始反馈','改品与成交']
const icons=[ChartNoAxesColumn,MessageSquareText,History]
export default function App(){
 const [list,set]=useState(load)
 const [tab,show]=useState(0)
 const [modal,open]=useState('')
 const [notice,tell]=useState('')
 const [selected,select]=useState<Receipt>()
 const [search,query]=useState('')
 const [report,setReport]=useState<{file:string;result:string}[]>([])
 const [busy,wait]=useState(false)
 const [remove,mark]=useState('')
 const p=list?.[0]
 function close(){open('');select(undefined)}
 function persist(next:Poll[],reset=false){
 try{
 if(localStorage.getItem(key)!==JSON.stringify(list)){tell(conflict);return false}
 localStorage.setItem(key,JSON.stringify(next))
 set(next);tell('');setReport([])
 if(reset){show(0);query('')}
 return true
 }catch{tell(storageFailure);return false}
 }
 function update(patch:Partial<Poll>){return !!p&&!!list&&persist([{...p,...patch},...list.slice(1)])}
 function record(a?:Receipt){select(a);open('新增记录')}
 if(!list)return <div className="bol-vote"><main><section><h2>无法读取本机投票</h2><p>未覆盖已有数据。请检查浏览器存储后刷新。</p></section></main></div>
 const create=<button className="v-primary" onClick={()=>open('新建投票')}><Plus/>新建投票</button>
 const common=<>{notice&&<div role="status" className="v-banner">{notice}<button aria-label="关闭通知" onClick={()=>tell('')}><X/></button></div>}
 {modal==='新建投票'&&<Modal title={modal} close={close}><Create save={newPoll=>{if(persist([newPoll,...list],true))close()}}/>{notice.startsWith("未保存")&&<p role="alert">{notice}</p>}</Modal>}</>
 if(!p)return <div className="bol-vote">{common}<section className="v-empty"><ChartNoAxesColumn/><h2>还没有投票</h2><p>准备 2–8 个候选产品，收集观众排序和购买意向。</p>{create}</section></div>
 const {rows,count,willing,buys,sales,deals}=summary(p)
 const matching=p.answers.filter(a=>[a.note,a.id,p.options[a.rank[0]],intents[a.intent]].join(' ').includes(search.trim()))
 const feedback=(a:Receipt,full:boolean)=><article key={a.id}>
 <div className="v-meta"><span className={'v-tag i'+a.intent}>{intents[a.intent]}</span><b>{p.options[a.rank[0]]}</b><span>{yuan(a.price)}</span></div>
 <div className="v-quote">{a.note||'未填写建议'}</div>
 {full&&<><p>排序　{a.rank.map(i=>p.options[i]).join(' › ')}</p><code>{a.id}</code></>}
 {full&&a.signature!=='示例'&&<div><button className="v-link" onClick={()=>download('反馈-'+a.id+'.json',JSON.stringify(a),'application/json')}><Download/>下载单份回执 JSON</button></div>}
 <footer>{full?new Date(a.at).toLocaleString('zh-CN'):date(a.at)}<button className="v-link" onClick={()=>record(a)}>关联记录<ArrowRight/></button></footer></article>
 async function collect(files:File[]){
 if(!p||busy||p.closed||!files.length)return
 wait(true)
 const ids=new Set(p.answers.map(a=>a.id)),accepted:Receipt[]=[]
 const details:typeof report=[]
 const failures=new Map<string,number>()
 for(const file of files){
 try{
 if(file.size>32000)throw Error('文件过大')
 const a=await verify(JSON.parse(await file.text()),p)
 if(ids.has(a.id))throw Error('重复编号')
 ids.add(a.id);accepted.push(a)
 details.push({file:file.name,result:'已导入 · '+a.id.slice(0,8)})
 }catch(e){const reason=e instanceof SyntaxError?'非 JSON':e instanceof Error?e.message:'无法读取';details.push({file:file.name,result:reason});failures.set(reason,(failures.get(reason)??0)+1)}
 }
 if(!accepted.length||update({answers:[...accepted,...p.answers]})){
 tell(['已导入 '+accepted.length+' 份',...Array.from(failures,([k,v])=>k+' '+v+' 份')].join(' · '))
 setReport(details);close();show(1);query('')
 }
 wait(false)
 }
 const canDelete=modal==='删除投票'||modal==='删除记录'
 const metrics=[
 {icon:Users,name:'收到反馈',value:count,unit:'份'},
 {icon:Heart,name:'愿意购买',value:willing,unit:count?Math.round(willing/count*100)+'%':'份'},
 {icon:ShoppingBag,name:'实际购买',value:buys,unit:'笔'},
 {icon:Wallet,name:'购买实收',value:yuan(sales),unit:''}]
 return <div className="bol-vote"><main>
 <div className="v-head"><div className="v-heading"><div className="v-meta"><span className={'v-state '+(p.closed?'closed':'')}>{p.closed?'已截止':'收集中'}</span><span className="v-tag">{p.demo?"示例数据":count?"自主收集":"空白投票"}</span><span>{p.options.length} 个候选</span></div>
 <h1>{p.title}</h1></div>
 <div className="v-actions"><div className="v-switch">切换投票 <ChevronDown/><select aria-label="切换投票" value={p.id} onChange={e=>{const id=e.target.value;persist([...list.filter(v=>v.id===id),...list.filter(v=>v.id!==id)],true)}}>{list.map(v=><option key={v.id} value={v.id}>{v.demo?'[示例] ':''}{v.title} · {v.id.slice(0,6)}</option>)}</select></div>
 <button title="管理投票" aria-label="管理投票" onClick={()=>open('管理投票')}><Settings2/></button>{create}</div></div>
 <div className="v-bar"><nav>{tabs.map((s,i)=>{const Icon=icons[i];return <button key={i} aria-current={tab===i} onClick={()=>show(i)}><Icon/>{s}</button>})}</nav>
 <div className="v-actions">
 <button disabled={p.closed} onClick={()=>open('独立填写')}><ClipboardPenLine/>独立填写</button>
 <button onClick={()=>open('导出数据')}><Download/>导出</button>
 <button className="v-primary" onClick={()=>open('分享与回收')} disabled={p.closed}><Send/>分享与回收</button></div></div>
 {common}
 {notice&&report.length>0&&<details open className="v-report">
 <summary>回收明细 · {report.length} 个文件</summary>
 {report.map(({file,result},i)=><div key={i}><span>{i+1}. {file}</span><b>{result}</b></div>)}
 </details>}
 {tab===0&&<>
 {!p.demo&&!p.closed&&<div className="v-host"><div><b>现场主持</b><p>同一台设备轮流填，或通过「分享与回收」异步收集。</p></div>
 <button onClick={()=>open('现场轮填')}><ClipboardPenLine/>现场轮填</button></div>}
 <div className="v-metrics">{metrics.map(({name,value,unit,icon:Icon},i)=><div key={name}><span className={'v-icon c'+i}><Icon/></span><div><small>{name}</small><strong>{value}<small>{unit}</small></strong></div></div>)}</div>
 <div className="v-grid">
 <section><header><h2>选品排名</h2><span>按综合得分</span></header>
 <div className="v-row v-legend"><span>候选产品 / 得分</span><span>首选</span><span>愿买</span><span>预算中位</span><span>实购</span></div>
 {rows.map(r=><div className={count&&r.scores===rows[0].scores?"v-row v-first":"v-row"} key={r.item}><div><div className="v-product"><i>{count?rows.findIndex(x=>x.scores===r.scores)+1:'–'}</i><b>{r.name}</b><strong>{r.scores} 分</strong></div>
 <div className="v-track"><div style={{width:(count?100*r.scores/count/rows.length:0)+'%'}}/></div></div>
 <span>{r.first}</span><span>{r.willing}</span><span>{r.median===null?'—':yuan(r.median)}</span><span>{r.paid}</span></div>)}
 <p>每份从 {rows.length} 分递减至 1 分，同分并列。愿买和预算仅为首选自报意向。实购与实收只统计人工登记的已付款交易。</p>
 <footer>商单实收　<b>{yuan(deals)}</b><button className="v-link" onClick={()=>record()}><Plus/>记录改品或成交</button></footer>
 </section>
 <section><header><h2>观众建议</h2><button className="v-link" onClick={()=>{show(1);query('')}}>全部反馈<ArrowRight/></button></header>
 {p.answers.some(a=>a.note.trim())?p.answers.filter(a=>a.note.trim()).slice(0,3).map(a=>feedback(a,false)):<div className="v-empty"><MessageSquareText/><p>还没有文字建议</p></div>}</section>
 </div></>}
 {tab===1&&<section><header><h2>原始反馈 · {matching.length}</h2><input type="search" aria-label="搜索反馈" placeholder="搜索建议、首选、意向或编号" value={search} onChange={e=>query(e.target.value)}/></header>
 {matching.length?matching.map(a=>feedback(a,true)):<p>{search?'没有匹配项':'尚未收到反馈，可独立填写或导入离线反馈。'}</p>}</section>}
 {tab===2&&<section><header><h2>改品与成交</h2><button className="v-primary" onClick={()=>record()}><Plus/>新增记录</button></header>
 <p>购买 {buys} 笔 · 实收 {yuan(sales)}　商单 {p.records.filter(r=>r.kind==='商单').length} 笔 · 实收 {yuan(deals)}　均为手动核实录入</p>
 {p.records.map(r=>{const a=p.answers.find(a=>a.id===r.ref);return <article key={r.id}>
 <div className="v-meta"><span className="v-tag">{r.kind}</span><b>{p.options[r.item]}</b>{r.amount>0&&yuan(r.amount)}</div>
 <div className="v-quote">{r.note}</div>{a&&<p>关联 {a.id.slice(0,8)} · 首选 {p.options[a.rank[0]]} · {intents[a.intent]} · {a.note}</p>}
 <footer>{new Date(r.at).toLocaleString('zh-CN')}<button aria-label="删除记录" onClick={()=>{mark(r.id);open('删除记录')}}><Trash2/></button></footer>
 </article>})}{!p.records.length&&<p>暂无记录。可从原始反馈关联建议或成交。</p>}</section>}
 {modal&&modal!=='新建投票'&&<Modal title={modal} close={()=>{if(!busy)close()}}>
 {modal==='现场轮填'&&<><p>现场模式 · 已收 {count} 份。提交后点「下一位填写」，主持人结束时关闭窗口。</p></>}
 {(modal==='独立填写'||modal==='现场轮填')&&<Fill p={p} save={r=>update({answers:[r,...p.answers]})}/>}
 {modal==='新增记录'&&<RecordForm p={p} initial={selected} save={r=>{if(update({records:[r,...p.records]})){close();show(2)}}}/>}
 {modal==='管理投票'&&<><p>{p.title} · {p.id.slice(0,6)}</p>
 <button onClick={()=>{if(update({closed:!p.closed}))close()}}>{p.closed?'恢复收集':'截止投票'}</button>
 <p>截止后停止本机填写和回收，已下载的问卷仍可离线打开。</p>
 <button className="v-danger" onClick={()=>open('删除投票')}><Trash2/>{p.demo?'清除示例':'删除投票'}</button></>}
 {canDelete&&<><p>{modal==='删除投票'?'将删除本投票及其所有反馈和成交记录。':'将删除这条记录。'}删除后不可恢复。</p><button className="v-danger" onClick={()=>{if(modal==='删除投票'?persist(list.slice(1),true):update({records:p.records.filter(r=>r.id!==remove)}))close()}}>确认删除</button></>}
 {modal==='分享与回收'&&<>
 {p.demo&&<p role="alert">这是示例投票。正式收集请先新建空白投票。</p>}
 <h3>现场 · 共用一台设备</h3>
 <p>隐藏结果，逐人填写。每次提交后手动切换到空白问卷。</p>
 <button disabled={busy} className="v-primary" onClick={()=>open('现场轮填')}><ClipboardPenLine/>开始现场轮填</button>
 <h3>异步 · 分发离线问卷</h3>
 <p>将同一份 HTML 作为附件发给每位观众。请对方保存到电脑，用 Chrome 打开填写，下载反馈 JSON 后将该文件发回给你。</p>
 <button disabled={busy} onClick={()=>download('选品投票-'+p.id.slice(0,6)+'.html',ballot.replace('__POLL_DATA__',encodeURIComponent(JSON.stringify({id:p.id,title:(p.demo?"【示例】":"")+p.title,options:p.options}))),'text/html')}><FileDown/>下载离线 HTML</button>
 <h3>批量回收</h3><p>回到此投票，一次选择多份回执 JSON。请勿选择完整投票导出。回答和编号将保存到本机。按编号去重并校验摘要，不能验证身份或防刷票。</p>
 <label className="v-upload"><FileUp/>{busy?'校验中…':'选择反馈 JSON'}<input aria-label="选择反馈 JSON" type="file" accept=".json" multiple disabled={busy} onChange={e=>{void collect(Array.from(e.target.files??[]));e.target.value=''}}/></label>
 </>}
 {modal==='导出数据'&&<><p>完整导出含原文和编号，请妥善保管。</p>
 <div className="v-actions"><button onClick={()=>download('选品明细.csv',csv(p),'text/csv')}><Download/>明细 CSV</button>
 <button onClick={()=>download('选品投票.json',JSON.stringify(p,null,2),'application/json')}><Download/>完整 JSON</button></div>
 <p>仅转交汇总数字，不含问题、产品名或反馈原文。</p>
 <button onClick={()=>sendTo('campaign','选品投票汇总',(p.demo?'【示例】':'')+'反馈 '+count+' 份，愿买 '+willing+' 份，购买 '+buys+' 笔，购买实收 '+yuan(sales)+'，商单实收 '+yuan(deals)+'。成交为手动录入。')}>转交推广归因台账<ArrowRight/></button></>}
 {notice&&notice.startsWith('未保存')&&<p role="alert">{notice}</p>}
 </Modal>}
 </main></div>
}
