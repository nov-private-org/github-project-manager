import {useMemo,useState,useRef,useEffect,type ReactNode} from 'react'
import {Upload,Download,Link2,Save,History,Trash2,X,SlidersHorizontal,Search,ArrowUpRight,Copy,CalendarDays,ChevronRight,Info,MessageCircle,Coins,MousePointerClick,Sprout,FileSpreadsheet} from '../../icons'
import {useHandoff,sendTo} from '../../src/bridge'
import {analyze,build,example,groups,parse,shift,dateOK,csv,header,rule,evidence,type Reference,type Plan,type Row,type Group} from './model'
import {CashPanel} from './CashPanel'
import {orders,reconcile,cashRows,demoLedger} from './ledger'
import './campaign.css'

const sample=()=>({...example(),ledger:demoLedger})

const sources=new Map([['compare','作品对比'],['vote','选品投票'],['live','直播互动复盘表']])
const key='bol:campaign:saved'
const dismissed='bol:campaign:noDemo'
type SaveEntry={name:string;plan:Plan}
const money=(n:number)=>'¥'+n.toLocaleString('zh-CN',{minimumFractionDigits:2,maximumFractionDigits:2})
const signed=(n:number)=>n>0?'+'+n:String(n)
const short=(v:string)=>v.slice(5).replace('-','/')
const today=()=>new Date().toLocaleDateString('sv-SE')
const blank=():Plan=>({rows:[],days:7,cost:'',demo:false,rule,start:shift(today(),-7)})
function download(name:string,data:string){
  const a=document.createElement('a')
  a.href=URL.createObjectURL(new Blob([data],{type:'text/csv;charset=utf-8'}))
  a.download=name+'.csv';a.click();setTimeout(()=>URL.revokeObjectURL(a.href),1000)
}
function Dialog({title,close,children}:{title:string;close:()=>void;children:ReactNode}){
  const ref=useRef<HTMLDialogElement>(null)
  useEffect(()=>{const d=ref.current!;d.showModal();return ()=>d.close()},[])
  return <dialog ref={ref} aria-label={title} onCancel={close}><header><h2>{title}</h2><button aria-label="关闭" onClick={close}><X/></button></header>{children}</dialog>
}
function read():SaveEntry[]{
  const values=JSON.parse(localStorage.getItem(key)||'[]')
  if(!Array.isArray(values)||values.some(x=>typeof x.name!=='string'||!Array.isArray(x.plan.rows)||!dateOK(x.plan.start)||![7,14,28].includes(x.plan.days)))throw Error()
  for(const {plan} of values as SaveEntry[]){
    if(typeof plan.rule!=='string'||typeof plan.cost!=='string'||typeof plan.demo!=='boolean'||plan.rows.length>10000)throw Error()
    if(plan.ledger!==undefined){
      if(typeof plan.ledger!=='string')throw Error()
      orders(plan.ledger)
    }
    if(plan.notes!==undefined&&(!Array.isArray(plan.notes)||plan.notes.some(n=>
      !sources.has(n.source)||typeof n.title!=='string'||typeof n.text!=='string')))throw Error()
    for(const row of plan.rows){
      if(!dateOK(row.date)||typeof row.id!=='string'||typeof row.url!=='string'||!groups.includes(row.source)||typeof row.valid!=='boolean')throw Error()
      if(row.url)evidence(row)
    }
    if(Object.values(plan.reviews??{}).some(v=>!groups.includes(v)))throw Error()
  }
  return values
}
export default function App(){
  const incoming=useHandoff()
  const [ignored,ignore]=useState(false)
  const [problem,setProblem]=useState('')
  const [saved,setSaved]=useState<SaveEntry[]>(()=>{try{return read()}catch{return []}})
  const [p,set]=useState<Plan>(()=>{try{return read()[0]?.plan??(localStorage.getItem(dismissed)?blank():sample())}catch{return sample()}})
  const [modal,open]=useState('')
  const [raw,fill]=useState('')
  const [draft,edit]=useState<Plan>(p)
  const [filter,choose]=useState('全部')
  const [query,search]=useState('')
  const [page,flip]=useState(0)
  const [detail,show]=useState<Row[]>([])
  const [reviewKey,selectLead]=useState('')
  const [name,rename]=useState('')
  const [consent,agree]=useState(false)
  const [url,change]=useState(['','douyin','',''])
  const [notice,tell]=useState('')
  const [focus,point]=useState(-1)
  const [dirty,mark]=useState(false)
  const [loaded,label]=useState(saved[0]?.name||'')
  const file=useRef<HTMLInputElement>(null)
  const seq=useRef(0)
  const a=useMemo(()=>analyze(p),[p])
  const data=useMemo(()=>{try{return {rows:parse(raw),error:''}}catch(e){return {rows:[],error:(e as Error).message}}},[raw])
  const cash=useMemo(()=>p.ledger?reconcile(p,a,p.ledger):null,[p,a])
  const notes=p.notes??[]
  const linked=incoming&&sources.has(incoming.from)&&!incoming.text.trimStart().startsWith(header)
  const pending=linked&&!ignored&&!notes.some(n=>n.source===incoming.from&&n.text===incoming.text)
  function updateNotes(notes:Reference[]){
    set({...p,notes})
    mark(true)
  }
  const has=p.rows.length>0
  const [natural,paid,unknown]=a.stats
  const cost=p.cost!==''&&paid.post?Number(p.cost)/paid.post:null
  const delta=a.delta
  const maximum=Math.max(4,...a.daily.map(d=>d.counts.reduce((x,y)=>x+y,0)))
  const ceiling=Math.ceil(maximum/4)*4
  const visible=a.leads.filter(l=>(filter==='全部'||l.group===filter||filter==='重复'&&l.rows.length>1)&&l.id.toLowerCase().includes(query.trim().toLowerCase()))
  const range=a.first+' 至 '+a.last
  const report=(p.demo?'【模拟样例】':'')+range+'，投放日 '+p.start+'，各 '+p.days+' 天。去重有效咨询投前 '+a.pre+'，投后 '+a.post+'（自然 '+natural.post+'、付费 '+paid.post+'、待确定 '+unknown.post+'），前后差 '+signed(delta)+'，不代表因果。'
  function dialog(m=''){
    seq.current++
    setProblem('');tell('');open(m);agree(false)
    if(m==='导入 CSV'){fill('');edit({...blank(),notes:p.notes,start:p.demo?blank().start:p.start,days:p.days,rule:p.demo?rule:p.rule})}
    else edit(p)
    if(m==='保存对比')rename('推广对照 '+p.start+' · '+(saved.length+1))
  }
  function replace(next:Plan,title='',changed=true){
    set(next);label(title);mark(changed);search('');choose('全部');flip(0);point(-1);dialog()
  }
  function review(next?:Group){
    const reviews={...p.reviews}
    if(next)reviews[reviewKey]=next
    else delete reviews[reviewKey]
    set({...p,reviews});mark(true);flip(0);dialog()
  }
  function persist(list:SaveEntry[]){
    try{
      if(JSON.stringify(read())!==JSON.stringify(saved)){
        setProblem('其他标签页已更改历史，请先导出当前结果，刷新后重试。')
        return false
      }
      localStorage.setItem(key,JSON.stringify(list))
      setSaved(list)
      return true
    }
    catch{setProblem('本机存储不可用、已满或记录损坏，请先导出。');return false}
  }
  function confirmDraft(){
    if(!dateOK(draft.start)||!dateOK(shift(draft.start,-draft.days))||!dateOK(shift(draft.start,draft.days-1)))return setProblem('请选择 2000–2099 年内的完整窗口')
    if(draft.cost&&!/^\d{1,9}(\.\d{1,2})?$/.test(draft.cost))return setProblem('花费需为非负金额，最多 9 位整数和 2 位小数')
    if(!draft.rule.trim())return setProblem('请填写有效咨询定义')
    const next=modal==='导入 CSV'?{...draft,rows:data.rows}:draft
    if(!analyze(next).leads.length&&next.rows.length)return setProblem('所有记录都在窗口外，请修改投放日期')
    replace(next)
  }
  function exportData(){
    download('推广归因-'+p.start,csv([
      ['数据',p.demo?'模拟样例':'本机导入'],['投放日',p.start],['每期天数',p.days],['窗口',range],['有效咨询定义',p.rule],
      ['归因','窗口内首次有效咨询，同日冲突待确定'],['窗口内人工核定',a.leads.filter(l=>l.reason==='人工核定').length],['投后花费',p.cost?Number(p.cost):'未知'],['付费有效成本',cost===null?'—':cost.toFixed(2)],
      ['估计增量',delta,'未校正自然波动、其他活动和漏标，不代表因果'],['窗口外',a.outside],['合并重复',a.duplicates],
      ['来源','投前有效','投后有效','投后线索'],...a.stats.map(s=>[s.group,s.pre,s.post,s.total]),['合计',a.pre,a.post,a.stats.reduce((n,s)=>n+s.total,0)],
      ...(cash?cashRows(cash):[]),
      ...notes.map(n=>['参考备注（不计入咨询）',sources.get(n.source),n.title,n.text]),
      [],['日期',...groups],...a.daily.map(d=>[d.date,...d.counts])
    ]))
  }
  const settings=<>
    <div className="fields"><label>投放首日<input type="date" value={draft.start} onChange={e=>edit({...draft,start:e.target.value})}/></label>
    <label>每期天数<select value={draft.days} onChange={e=>edit({...draft,days:+e.target.value})}>{[7,14,28].map(n=><option key={n} value={n}>{n} 天</option>)}</select></label></div>
    {dateOK(draft.start)&&<small>投前 {shift(draft.start,-draft.days)} 至 {shift(draft.start,-1)}<br/>投后 {draft.start} 至 {shift(draft.start,draft.days-1)}</small>}
    <label>投后付费总花费（元）<input inputMode="decimal" placeholder="未知留空" value={draft.cost} onChange={e=>edit({...draft,cost:e.target.value})}/></label>
    <label>有效咨询定义<textarea maxLength={240} value={draft.rule} onChange={e=>edit({...draft,rule:e.target.value})}/></label>
    <small>两期按同一标准在 CSV 标记是或否。修改定义后需自行重新核对标记。</small>
  </>
  const bounds=useMemo(()=>data.rows.reduce((b,r)=>({
    first:r.date<b.first?r.date:b.first,last:r.date>b.last?r.date:b.last
  }),{first:'9999-12-31',last:''}),[data])
  const preview=useMemo(()=>modal==='导入 CSV'&&data.rows.length&&dateOK(draft.start)?analyze({...draft,rows:data.rows}):null,[modal,data,draft.start,draft.days])
  const links=['organic','cpc'].map(m=>{try{return build(url[0],url[1],url[2],m,url[3])}catch{return ''}})
  return <main className="bol-campaign">
    <div className="toolbar"><div className="line"><h1>推广归因</h1>{p.demo&&<em>模拟样例</em>}{dirty&&<small>未保存</small>}</div>
      <div className="actions"><button onClick={()=>dialog('历史对比')}><History/>历史{saved.length?' · '+saved.length:''}</button>
      <button onClick={()=>dialog('来源链接')}><Link2/>来源链接</button>
      <button className="primary" onClick={()=>dialog('导入 CSV')}><Upload/>导入 CSV</button></div>
    </div>
    {pending&&<details className="reference">
      <summary>参考摘要 · {sources.get(incoming.from)} · {incoming.title}</summary>
      <p>{incoming.text}</p>
      <small>仅作为对照备注，不参与咨询归因、花费或增量计算。采用后会随报告导出。</small>
      <div className="line">
        <button className="primary" onClick={()=>{
          updateNotes([...notes,{source:incoming.from,title:incoming.title,text:incoming.text}])
          ignore(true)
        }}>采用为对照备注</button>
        <button onClick={()=>ignore(true)}>忽略</button>
      </div>
    </details>}
    {notes.map((n,i)=><details className="reference" key={n.source+i} open>
      <summary>对照备注 · {sources.get(n.source)} · {n.title}</summary>
      <p>{n.text}</p>
      <div className="line"><small>随报告导出，不计入咨询。</small>
        <button onClick={()=>{updateNotes(notes.filter((_,j)=>j!==i));if(incoming?.from===n.source&&incoming.text===n.text)ignore(true)}}><Trash2/>删除备注</button>
      </div>
    </details>)}
    {incoming&&!linked&&<button onClick={()=>{dialog('导入 CSV');fill(incoming.text)}}>导入转交内容 · {incoming.title}</button>}
    {has?<><div className="strip"><button className="date" onClick={()=>dialog('对比设置')}><CalendarDays/>{range}<SlidersHorizontal/></button>
      <span>投放日 {short(p.start)} · 前后各 {p.days} 天</span>
      <button className="cash-open" onClick={()=>dialog('回款核对')}><Coins/>回款核对</button>
      <div className="actions"><button onClick={()=>dialog('保存对比')}><Save/>保存对比</button><button onClick={exportData}><Download/>导出</button>
      <button onClick={()=>dialog('转交摘要')}><ArrowUpRight/>转交</button><button aria-label="清空当前数据" title="清空当前数据" onClick={()=>dialog('清空当前数据')}><Trash2/></button></div>
    </div>
    {loaded&&<p>已载入 · {loaded}</p>}
    <section className="metrics">{[
      [MessageCircle,'投后有效咨询',a.post,'投前 '+a.pre+' · 变化 '+signed(delta)],
      [Sprout,'自然推荐',natural.post,'投前 '+natural.pre+' · 变化 '+signed(natural.post-natural.pre)],
      [MousePointerClick,'付费投放',paid.post,'有效占比 '+(a.post?(paid.post/a.post*100).toFixed(1)+'%':'—')],
      [Coins,'付费单条成本',cost===null?'—':money(cost),'总花费 '+(p.cost?money(+p.cost):'未知')]
    ].map(([Icon,title,value,desc])=>{const I=Icon as typeof Coins;return <div key={String(title)}><span><I/>{String(title)}</span><strong>{String(value)}</strong><small>{String(desc)}</small></div>})}</section>
    <div className="panels"><section><header><h2>有效咨询趋势</h2><div className="legend">{groups.map((g,i)=><span key={g}><i className={'g'+i}/>{g}</span>)}</div></header>
    <div className="chart" data-days={p.days}><div className="period"><span>投前</span><span>投后</span></div>
      {[0,1,2,3,4].map(n=><div key={n} className="gridline" style={{bottom:n*25+'%'}}><small>{ceiling*n/4}</small></div>)}
      {a.daily.map((d,i)=><button key={d.date} className="bar" aria-label={d.date+' '+d.counts.join('/')} onFocus={()=>point(i)} onBlur={()=>point(-1)} onMouseEnter={()=>point(i)} onMouseLeave={()=>point(-1)} onClick={()=>point(i)}>
        {d.counts.map((v,k)=><b key={k} className={'g'+k} style={{height:v/ceiling*100+'%'}}/>)}
        {i%(p.days/7)===0&&<small>{short(d.date)}</small>}
      </button>)}
      {focus>=0&&<div className="tip" style={{left:focus<p.days?'52%':'1%'}}>{a.daily[focus].date}{a.daily[focus].counts.map((n,i)=><div key={i}>{groups[i]}　{n}</div>)}</div>}
    </div></section>
    <section><header><h2>来源对照</h2><small>单位 · 条</small></header>
    <table><thead><tr><th>归因来源</th><th>投前有效</th><th>投后有效</th><th>变化</th></tr></thead>
    <tbody>{a.stats.map((s,i)=><tr key={s.group}><td><i className={'g'+i}/>{s.group}</td><td>{s.pre}</td><td>{s.post}</td><td>{signed(s.post-s.pre)}</td></tr>)}</tbody></table>
    <div className="estimate"><span>估计增量 <b>{signed(delta)} 条</b></span><button onClick={()=>dialog('估算与偏差')}><Info/>计算依据</button></div>
    <small>含待确定。前后差受自然波动影响，不能证明投放效果。</small>
    {(!a.pre||!a.post||paid.pre>0||a.outside>0||a.last>=today())&&<p className="warn">{a.last>=today()?'投后窗口尚未结束。':''}{paid.pre>0?'投前已有付费。':''}{!a.pre||!a.post?'存在零有效期，请核对数据完整性。':''}{a.outside?'窗口外 '+a.outside+' 条。':''}</p>}</section></div>
    <section><header><h2>线索明细 <small>{a.leads.length}</small></h2><small>已合并 {a.duplicates} 条重复记录 · 窗口外 {a.outside} 条</small></header>
    <div className="filters"><div className="tabs">{['全部',...groups,'重复'].map(g=><button key={g} aria-pressed={filter===g} onClick={()=>{choose(g);flip(0)}}>{g}</button>)}</div>
    <label className="search"><Search/><input placeholder="搜索线索 ID" value={query} onChange={e=>{search(e.target.value);flip(0)}}/></label></div>
    <small>有效标准 · {p.rule}</small>
    <div className="records">{visible.slice(page*10,page*10+10).map(l=><button key={l.id} onClick={()=>{show(l.rows);selectLead(l.reviewKey);dialog('线索依据')}}>
      <b>{l.id}</b><span>{short(l.date)} · {l.after?'投后':'投前'}</span><span><i className={'g'+groups.indexOf(l.group)}/>{l.group}</span>
      <span>{l.valid?'有效':'无效'}</span><small>{l.reason}</small><small>{l.rows.length} 条记录</small><ChevronRight/></button>)}</div>
    {!visible.length&&<p>没有匹配的线索</p>}
    <footer>共 {visible.length} 条<button disabled={!page} onClick={()=>flip(page-1)}>上一页</button>{page+1}<button disabled={(page+1)*10>=visible.length} onClick={()=>flip(page+1)}>下一页</button></footer>
    </section></>:<section className="empty"><FileSpreadsheet size={44}/><h2>导入线索，开始对照</h2><p>准备同一作品投放前后的匿名记录，使用一致的有效咨询标准。</p><button className="primary" onClick={()=>dialog('导入 CSV')}>导入 CSV</button> <button onClick={()=>replace({...sample(),notes:p.notes},'',!!notes.length)}>载入样例</button></section>}
    {modal&&<Dialog title={modal} close={()=>dialog()}>
    {modal==='回款核对'&&<CashPanel plan={p} analysis={a} cash={cash} download={download} apply={ledger=>{
      set({...p,ledger:ledger||undefined});mark(true);dialog()
    }}/>}
    {modal==='导入 CSV'&&<>
      {cash&&<p className="warn">替换线索会同时移除当前回款，请先保存所需对比。</p>}
      {!!notes.length&&<label><input type="checkbox" checked={!!draft.notes?.length} onChange={e=>edit({...draft,notes:e.target.checked?notes:[]})}/> 保留当前 {notes.length} 条对照备注到新报告</label>}
      <p>仅导入匿名 ID 和去敏链接。使用 UTF-8，每条咨询一行，来源和链接可留空。确认后替换当前数据。</p>
      <div className="line"><input ref={file} type="file" accept=".csv,text/csv" hidden onChange={async e=>{
        const f=e.target.files?.[0];if(!f)return
        const id=++seq.current;e.target.value='';fill('');setProblem('')
        if(f.size>2000000)return setProblem('文件超过 2 MB')
        try{const t=await f.text();if(id===seq.current)fill(t)}catch{if(id===seq.current)setProblem('文件无法读取')}
      }}/><button onClick={()=>file.current?.click()}><Upload/>选择文件</button>
      <button onClick={()=>download('线索模板','\uFEFF'+header+'\r\n'+shift(dateOK(draft.start)?draft.start:blank().start,-1)+',A01,自然推荐,是,\r\n'+(dateOK(draft.start)?draft.start:blank().start)+',A02,付费投放,否,')}>下载模板</button></div>
      <textarea aria-label="CSV 内容" rows={4} placeholder={header} value={raw} onChange={e=>{seq.current++;fill(e.target.value);setProblem('')}}/>
      {raw&&(data.error?<p role="alert">{data.error}</p>:<p>校验通过 · {data.rows.length} 条，{bounds.first} 至 {bounds.last}</p>)}
      {!!data.rows.length&&<button onClick={()=>{edit({...draft,start:shift(bounds.last,1-draft.days)});setProblem('')}}>用最后一天作为投后结束日</button>}
    </>}
    {['导入 CSV','对比设置'].includes(modal)&&<>{settings}{preview&&<p>预览 · 窗口外 {preview.outside} 条，合并 {preview.duplicates} 条，投前有效 {preview.pre} 条，投后有效 {preview.post} 条。</p>}<footer><button className="primary" disabled={modal==='导入 CSV'&&!data.rows.length} onClick={confirmDraft}>{modal==='导入 CSV'?'确认替换并分析':'应用设置'}</button></footer></>}
    {modal==='来源链接'&&<>
      <p>为同一作品生成两条链接。原有同名参数将替换，其他参数保留。请勿输入令牌或个人信息。</p>
      {['落地页 URL','来源平台 · utm_source','活动 · utm_campaign','作品 · utm_content（选填）'].map((t,i)=><label key={t}>{t}<input placeholder={['https://example.org','douyin','winter','video01'][i]} value={url[i]} onChange={e=>{change(url.map((x,j)=>i===j?e.target.value:x));tell('')}}/></label>)}
      {links[0]?links.map((v,i)=><label key={v}>{groups[i]}<textarea readOnly value={v} onFocus={e=>e.target.select()}/><button onClick={async()=>{try{await navigator.clipboard.writeText(v);tell(groups[i]+'已复制')}catch{tell('请选中链接手动复制')}}}><Copy/>复制链接</button></label>):<small>请填写有效 HTTP(S) 地址、来源平台及活动。</small>}
      <p>将实际访问链接随线索写入 CSV 的链接列。本工具不会自动采集。</p></>}
    {modal==='估算与偏差'&&<>
      <p>两个相邻完整周窗口按线索 ID 合并，取首次有效咨询，均无效则取首次记录。同日候选来源不同、字段与媒介冲突、媒介未知或重复均待确定。无媒介时采用来源字段。</p>
      <p>organic 归自然，cpc、paid、paid_social、ppc、cpm 归付费。有效占比按投后全部有效咨询计算。</p>
      <p>假设无投放时维持投前水平，投后 {a.post} − 投前 {a.pre} = {delta} 条。剔除待确定后的前后差为 {signed(delta-unknown.post+unknown.pre)} 条。缺行日按 0，需核对完整性。</p>
      <p>付费单条成本 = 投后花费 ÷ 投后付费有效咨询。花费未知或分母为 0 时不计算。跨期重复、季节、内容改动、同期活动和链接丢失可能影响估计。请用同期随机留出组验证因果。</p></>}
    {modal==='线索依据'&&<><h3>{detail[0].id}</h3><small>窗口内按首次有效咨询归因，无有效时取首次。同日候选冲突归待确定。人工核定仅覆盖该 ID 在归因当日的分组，保留原始证据。</small>
      <p>当前核定 · {p.reviews?.[reviewKey]??'自动判断'}</p><div className="line">{groups.map(g=><button key={g} onClick={()=>review(g)}>{g}</button>)}<button disabled={!p.reviews?.[reviewKey]} onClick={()=>review()}>恢复自动</button></div>{detail.map((r,i)=><p key={i}>{r.date} · {r.valid?'有效':'无效'} · 原来源 {r.source}<br/>{evidence(r).group} · {evidence(r).reason}<br/><small>{r.url}</small></p>)}</>}
    {modal==='清空当前数据'&&<><p>清除当前工作区，未保存修改会丢失。历史对比保留，可在历史中删除。</p><button onClick={()=>{try{localStorage.setItem(dismissed,'1')}catch{/* 清空内存仍然可用 */}fill('');show([]);change(['','douyin','','']);replace(blank(),'',false)}}>确认清空</button></>}
    {modal==='保存对比'&&<>
      <label>对比名称<input maxLength={70} value={name} onChange={e=>rename(e.target.value)}/></label>
      <label className="check"><input type="checkbox" checked={consent} onChange={e=>agree(e.target.checked)}/>同意将线索 ID、链接、花费、订单与退款、对照备注和设置以明文保存在本机浏览器，刷新时恢复最近保存的对比。</label>
      <footer><button className="primary" disabled={!consent||!name.trim()} onClick={()=>{
        if(saved.some(x=>x.name===name.trim()))return setProblem('名称已存在，请更名')
        if(persist([{name:name.trim(),plan:p},...saved]))replace(p,name.trim(),false)
      }}>保存到本机</button></footer></>}
    {modal==='历史对比'&&<>{!saved.length&&<p>暂无保存的对比</p>}{saved.map((s,i)=><div className="history" key={s.name}><b>{s.name}</b><small>{s.plan.start} · {s.plan.rows.length} 条{s.plan.demo?' · 样例':''}</small>
      <button onClick={()=>{if(!dirty||confirm('替换未保存的工作区？'))replace(s.plan,s.name,false)}}>载入</button><button onClick={()=>{if(confirm('删除这份本机记录？')&&persist(saved.filter((_,j)=>j!==i))&&loaded===s.name){label('');mark(true)}}}>删除</button></div>)}</>}
    {modal==='转交摘要'&&<><p>{report}</p><small>仅转交以上汇总。离开页面会丢失未保存的工作区。</small><footer><button onClick={()=>sendTo('compare','推广归因',report)}>作品对比</button><button onClick={()=>sendTo('live','推广归因',report)}>直播复盘</button></footer></>}
    {problem&&<p role="alert">{problem}</p>}{notice&&<p role="status">{notice}</p>}
    </Dialog>}
  </main>
}
