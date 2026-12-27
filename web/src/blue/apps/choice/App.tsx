import {useState,useRef,useEffect,type ReactNode,type FormEvent} from 'react'
import {BookOpen, Plus, Download, Trash2, Save, SlidersHorizontal, Pencil, X, ChartNoAxesCombined, Table2, Info, Flag, Copy, ArrowRight, CircleCheck, TriangleAlert} from '../../icons'
import {blank,bounds,empty,example,forecast,csv,duration,when,parseBook,type Plan,type Book,type Result} from './model'
import {useHandoff} from '../../src/bridge'
import {valuationSummary} from './valuation'
import './choice.css'

const key='bol:choice:book1'
const colors=['#1462ed','#009480','#e47724','#8853ce','#ca467c','#50718f']
const num=(n:number)=>n.toLocaleString('zh-CN')
const money=(n:number)=>(n<0?'−':'')+'¥'+num(Math.abs(n))
const signed=(n:number)=>(n>0?'+':'')+money(n)
const compact=(n:number)=>Math.abs(n)>=1e8?+(n/1e8).toFixed(2)+'亿':Math.abs(n)>=10000?+(n/10000).toFixed(1)+'万':num(n)
const dot=(i:number)=><i style={{background:colors[i]}}/>
function read(){
  try{
    const raw=localStorage.getItem(key)
    if(raw!==null)return {book:parseBook(raw),saved:true,message:''}
  }catch{return {book:example,saved:false,message:'无法读取本机记录，当前显示示例。保存将替换旧记录。'}}
  return {book:example,saved:false,message:''}
}
function Modal({title,close,children}:{title:string,close:()=>void,children:ReactNode}){
  const ref=useRef<HTMLDialogElement>(null)
  useEffect(()=>{const d=ref.current!;d.showModal();return ()=>d.close()},[])
  return <dialog ref={ref} onCancel={close} aria-label={title}>
    <header><h2>{title}</h2><button aria-label="关闭" onClick={close}><X/></button></header>
    {children}
  </dialog>
}
function field(k:keyof typeof bounds,label:string,n:number|undefined){
  const [min,max]=bounds[k]
  return <label>{label}<input name={k} type="number" inputMode="numeric" min={min} max={max} step="1" defaultValue={n} required onFocus={e=>e.target.select()}/></label>
}
function Editor({plan,b,save,close}:{plan?:Plan,b:Book,save:(next:Book)=>void,close:()=>void}){
  const p=plan
  const [error,setError]=useState('')
  function submit(e:FormEvent<HTMLFormElement>){
    e.preventDefault()
    const f=new FormData(e.currentTarget)
    const values=Object.fromEntries(Object.keys(bounds).filter(k=>f.has(k)).map(k=>[k,Number(f.get(k))]))
    if(!p)return save({...b,...values})
    const name=String(f.get('name')).trim()
    if(!name || b.plans.some(o=>o.id!==p.id && o.name===name))return setError('请填写不重复的方案名称')
    const item={...p,...values,id:p.id||Math.max(0,...b.plans.map(o=>o.id))+1,name,kind:f.get('kind') as Plan['kind']}
    save({...b,plans:b.plans.some(o=>o.id===p.id)?b.plans.map(o=>o.id===p.id?item:o):[...b.plans,item]})
  }
  return <Modal title={p?p.id?'编辑方案':'新增方案':'共同条件'} close={close}>
    <form onSubmit={submit} onInput={()=>{if(error)setError('')}}>
      <section className="ch-fields">
        {p?<><label>方案名称<input name="name" maxLength={24} placeholder="例如，独立咨询" defaultValue={p.name} required/></label>
        <label>类别<select name="kind" defaultValue={p.kind}><option>就业</option><option>创业</option></select></label>
        <h3>每月到手收入 · 元</h3>
        {field('fixed','固定收入',p.fixed)}{field('variable','浮动收入起点',p.variable)}
        {field('delay','浮动空窗（月）',p.delay)}{field('increase','浮动每月增加',p.increase)}
        <small>固定收入从首月开始。空窗结束后，浮动收入从起点按月等额增长。</small>
        <h3>一次性奖金或回款</h3>
        {field('bonus','金额（元）',p.bonus)}{field('probability','兑现概率（%）',p.probability)}{field('payout','兑现月（1–12）',p.payout)}
        <h3>成本与时间</h3>
        {field('initial','期初投入（元）',p.initial)}{field('cost','每月额外支出（元）',p.cost)}{field('hours','每周总投入（小时）',p.hours)}
        <h3>退出复核</h3>
        {field('review','复核月（1–12）',p.review)}{field('target','月收入下限（元）',p.target)}
        <small>当月固定加浮动收入低于下限时预警，填 0 关闭。现金安全线另在共同条件设置。</small></>:<>
        <h3>个人现金 · 元</h3>
        {field('cash','可用储蓄',b.cash)}{field('living','每月生活费',b.living)}{field('floor','现金安全线',b.floor)}
        <small>期初或月末余额小于等于安全线，即触发退出提醒。</small>
        <h3>压力情景</h3>
        {field('cut','浮动收入下降（%）',b.cut)}{field('inflation','月支出增加（%）',b.inflation)}
        <small>奖金按零计，生活费与方案月支出同步上调。固定收入和期初投入保持不变。</small></>}
        {error&&<strong role="alert">{error}</strong>}
      </section>
      <footer><button type="button" onClick={close}>取消</button><button className="ch-primary">应用条件</button></footer>
    </form>
  </Modal>
}
function Chart({results,floor}:{results:Result[],floor:number}){
  const [month,setMonth]=useState(12)
  const values=[floor,0,...results.flatMap(r=>r.balances)]
  const max=Math.max(...values,1),min=Math.min(...values)
  const y=(v:number)=>100*(max-v)/(max-min)
  return <section className="ch-box ch-chart">
    <header><h2>现金余额走势</h2><small>单位 · 元</small></header>
    <div className="ch-plot">
      {[0,25,50,75,100].map(t=><div key={t} style={{top:t+'%'}}><span>{compact(Math.round(max-(max-min)*t/100))}</span></div>)}
      <div className="ch-floor" style={{top:y(floor)+'%'}}/>
      <div className="ch-cursor" style={{left:month/12*100+'%'}}/>
      <svg viewBox="0 0 120 100" preserveAspectRatio="none" aria-hidden="true">
        {results.map((r,i)=><polyline key={r.p.id} points={r.balances.map((v,j)=>j*10+','+y(v)).join(' ')} vectorEffect="non-scaling-stroke" strokeWidth="2.6" stroke={colors[i]} fill="none"/>)}
      </svg>
      {results.map((r,i)=><b key={r.p.id} style={{left:month/12*100+'%',top:y(r.balances[month])+'%',background:colors[i]}}/>)}
      {[0,3,6,9,12].map(m=><small key={m} style={{left:m/12*100+'%'}}>{m?m+'月':'期初'}</small>)}
      <input aria-label="查看月份" type="range" min={0} max={12} value={month} onChange={e=>setMonth(+e.target.value)}/>
    </div>
    <div className="ch-key"><strong>{when(month)}</strong>{results.map((r,i)=><span key={r.p.id}>{dot(i)}{r.p.name} {money(r.balances[month])}</span>)}<small>┄ 安全线 {money(floor)}</small></div>
  </section>
}
function Detail({results,best}:{results:Result[],best:number}){
  const rows:[string,(r:Result)=>string][]=[
    ['固定收入 / 月',r=>money(r.p.fixed)],['固定收入覆盖月支出',r=>r.cost+r.living?Math.round(100*r.p.fixed/(r.cost+r.living))+'%':'无月支出'],
    ['浮动收入 / 年',r=>money(r.rows.reduce((s,m)=>s+m.variable,0))],['奖金期望 / 年',r=>money(r.bonus)],
    ['月支出合计',r=>money(r.living+r.cost)],['期初投入',r=>money(r.p.initial)],
    ['每月保本所需浮动',r=>money(r.breakEven)],['首次月度保本（不含奖金）',r=>r.sustainable?when(r.sustainable):'全年未达'],
    ['首年保本月均还需',r=>money(r.annualGap)],['追平最高结余月均还需',r=>money(Math.ceil((best-r.net)/12))],
    ['投入时间 / 年',r=>num(r.hours)+' 小时'],
    ['比最省时方案多投入',r=>num(r.hours-Math.min(...results.map(o=>o.hours)))+' 小时 / 年'],['现金续航',r=>duration(r.deficit)],['最低余额',r=>money(r.minimum)],['未获奖金时最低余额',r=>money(r.minimumWithoutBonus)],['首次余额为负',r=>when(r.deficit)],['年末余额',r=>money(r.balance)]]
  return <section className="ch-box"><h2>收支与盈亏临界</h2><div className="ch-scroll"><table><thead><tr><th>指标</th>{results.map((r,i)=><th key={r.p.id}>{dot(i)}{r.p.name}</th>)}</tr></thead>
    <tbody>{rows.map(([name,fn])=><tr key={name}><td>{name}</td>{results.map(r=><td key={r.p.id}>{fn(r)}</td>)}</tr>)}</tbody></table></div></section>
}
function Ledger({results}:{results:Result[]}){
  const [id,setId]=useState(0)
  const r=results.find(o=>o.p.id===id)??results[0],p=r.p
  return <section className="ch-box"><header><h2>逐月收支 · 元</h2><select aria-label="查看方案" value={p.id} onChange={e=>setId(+e.target.value)}>{results.map(o=><option value={o.p.id} key={o.p.id}>{o.p.name}</option>)}</select></header>
    <div className="ch-scroll"><table><thead><tr>{['月份','余额','净变化','固定收入','浮动收入','奖金期望','生活费','方案支出'].map(h=><th key={h}>{h}</th>)}</tr></thead>
    <tbody>{[[0,r.balances[0],-p.initial,0,0,0,0,p.initial],...r.rows.map(m=>[m.month,m.balance,m.net,p.fixed,m.variable,m.bonus,r.living,r.cost])].map(([m,...values])=><tr key={m}><td>{when(m)} {r.triggers.some(t=>t.month===m)&&<Flag color="#ce5015"/>}</td>{values.map((v,i)=><td className={v<0?'ch-negative':''} key={i}>{num(v)}</td>)}</tr>)}</tbody>
    <tfoot><tr><td>全年</td>{[r.balance,r.net,p.fixed*12,r.rows.reduce((s,m)=>s+m.variable,0),r.bonus,r.living*12,r.cost*12+p.initial].map((v,i)=><td key={i}>{num(v)}</td>)}</tr></tfoot></table></div>
    <small>旗标代表退出条件触发。期初方案支出为一次性投入，余额已扣除此项。</small></section>
}
function ImportForm({summary,b,close,save}:{summary:NonNullable<ReturnType<typeof valuationSummary>>,b:Book,close:()=>void,save:(book:Book)=>void}){
  const [error,setError]=useState('')
  const loss=summary.monthly<0
  const suggested=Array.from({length:7},(_,i)=>'创业模拟 '+(i+1)).find(name=>!b.plans.some(o=>o.name===name))
  function submit(e:FormEvent<HTMLFormElement>){
    e.preventDefault()
    const data=new FormData(e.currentTarget)
    const name=String(data.get('name')).trim()
    if(!name||b.plans.some(p=>p.name===name))return setError('请填写不重复的方案名称')
    const item:Plan={...blank,id:Math.max(0,...b.plans.map(p=>p.id))+1,name,kind:'创业',
      variable:Number(data.get('variable')),cost:Number(data.get('cost')),
      initial:Number(data.get('initial')),hours:Number(data.get('hours'))}
    save({...b,plans:[...b.plans,item]})
  }
  return <Modal title="核对创业项目模拟" close={close}>
    <form onSubmit={submit}>
      <section className="ch-fields">
        <h3>已知 · 项目税前金额（元）</h3>
        <div className="ch-summary">
          {Object.entries({'首年经营利润':summary.annual,'首年月均经营利润':summary.monthly,'首年月均收入':summary.revenue,'首年月均总成本':summary.cost,'一次性启动支出':summary.startup,'满产月利润':summary.limit,'断崖后满产月利润':summary.after,'断崖资金缺口':summary.gap,'36 个月净现值':summary.npv}).map(([label,value])=>
            <div key={label}><span>{label}</span><b className={value<0?'ch-negative':''}>{num(value)}</b></div>)}
        </div>
        <h3>待确认 · 个人现金流（整数元）</h3>
        <small>{loss?'项目首年亏损，请核实自己需要承担的亏损份额。':'请扣除税款、留存与其他股东份额。'}项目收入、成本和净现值仅供核对，均不直接入账。</small>
        <label>方案名称<input name="name" maxLength={24} required defaultValue={suggested}/></label>
        {field('hours','每周投入（小时）',undefined)}
        {field('variable','月均税后分配',loss?0:undefined)}
        {field('cost','每月个人补贴项目',undefined)}
        <small>分配计为浮动收入。只填需个人另付的月支出，已从分配扣除的费用请勿重复填写。没有则填 0。</small>
        {field('initial','个人启动支出',Math.round(summary.startup))}
        <small>默认按项目启动费取整，仅期初扣一次。已从储蓄扣除或由他人承担的部分请剔除。当前可用储蓄 {money(b.cash)}，每月生活费 {money(b.living)}，可在共同条件中调整。</small>
        {error&&<strong role="alert">{error}</strong>}
      </section>
      <footer><button type="button" onClick={close}>取消</button><button className="ch-primary">确认新增创业方案</button></footer>
    </form>
  </Modal>
}
type Action='import'|'clear'|'conditions'|'info'|'save'|'sample'|{edit:Plan}|{remove:Plan}
export default function App(){
  const incoming=useHandoff()
  const [dismissed,setDismissed]=useState(false)
  const summary=incoming && !dismissed ? valuationSummary(incoming) : null
  const [initial]=useState(read)
  const [b,setBook]=useState(initial.book)
  const [snapshot,setSnapshot]=useState<Book|null>(initial.saved?initial.book:null)
  const [message,setMessage]=useState(initial.message)
  const [stress,setStress]=useState(false)
  const [ledger,setLedger]=useState(false)
  const [action,open]=useState<Action|null>(null)
  const results=b.plans.map(p=>forecast(b,p,stress))
  const best=Math.max(...results.map(r=>r.net))
  const full=results.length>=6
  function close(){open(null)}
  function update(next:Book){setBook(next);setMessage('');if(!next.plans.length)setLedger(false);close()}
  function confirm(){
    close()
    try{
      if(action==='save'){
        localStorage.setItem(key,JSON.stringify(b))
        setSnapshot(b);setMessage('已保存本机快照。之后的修改需再次保存。')
      }else if(action==='clear'){
        localStorage.removeItem(key);setSnapshot(null);update(empty);setStress(false);setLedger(false)
      }else if(action==='sample'){
        update(example);setStress(false);setLedger(false)
      }else if(action && typeof action==='object' && 'remove' in action){
        update({...b,plans:b.plans.filter(p=>p.id!==action.remove.id)})
      }
    }catch{setMessage('浏览器禁止存储或空间不足，本机记录未更改。')}
  }
  function download(){
    const a=document.createElement('a')
    a.href=URL.createObjectURL(new Blob([csv(b)],{type:'text/csv;charset=utf-8'}))
    a.download='选择账本-双情景.csv';a.click()
    setTimeout(()=>URL.revokeObjectURL(a.href),3000)
  }
  const add=<button className="ch-primary" disabled={full} onClick={()=>open({edit:{...blank,id:0}})}><Plus/>{full?'已满 6 项':'新增方案'}</button>
  return <main className="choice-local">
    <header className="ch-head">
      <div><em><BookOpen/></em><h1>选择账本</h1>{b.sample&&<span className="ch-tag">含示例</span>}<button className="ch-icon" aria-label="计算说明" onClick={()=>open('info')}><Info/></button></div>
      <div><button onClick={()=>open('clear')}><Trash2/>清空</button><button onClick={()=>open('save')} disabled={snapshot===b}><Save/>{snapshot===b?'已保存':'保存到本机'}</button>
        <button disabled={!results.length} onClick={download}><Download/>导出 CSV</button>{add}</div>
    </header>
    {incoming?.from==='valuation'&&!dismissed&&<section className="ch-incoming">
      <span>{summary?full?'收到创业项目模拟。已满 6 项，请先移除一项再导入。':'收到创业项目模拟 · 税前，待核对个人收入':'创业项目摘要格式或金额异常，未导入。请从估值工具重新转交。'}</span>
      {summary&&!full&&<button onClick={()=>open('import')}>查看并导入</button>}
      <button aria-label="忽略转交" onClick={()=>setDismissed(true)}><X/></button>
    </section>}
    {message&&<p role="status">{message}</p>}
    <section className="ch-bar">
      <div>{[['可用储蓄',b.cash],['每月生活费',b.living],['现金安全线',b.floor]].map(([k,v])=><span key={k}>{k}<strong>{money(+v)}</strong></span>)}</div>
      <button onClick={()=>open('conditions')}><SlidersHorizontal/>共同条件</button>
    </section>
    {!results.length?<section className="ch-box ch-empty"><BookOpen/><h2>添加第一份邀约或创业计划</h2><p>先设置共同条件，再填写收入、成本和每周投入。</p>
      <button onClick={()=>open('sample')}>载入示例</button> {add}</section>:<>
      <header className="ch-tabs"><div>{['方案对比','逐月账'].map((v,i)=><button key={v} aria-pressed={ledger===!!i} onClick={()=>setLedger(!!i)}>{i?<Table2/>:<ChartNoAxesCombined/>}{v}</button>)}</div>
        <div>{['常规','压力'].map((v,i)=><button key={v} aria-pressed={stress===!!i} onClick={()=>setStress(!!i)}>{v}</button>)}</div></header>
      {stress&&<p className="ch-alert">压力情景 · 浮动收入下降 {b.cut}%，奖金归零，月支出增加 {b.inflation}%。固定收入不变。</p>}
      {ledger?<Ledger results={results}/>:<>
        <div className="ch-cards">{results.map(({p,net,hourly},i)=><article className="ch-box" key={p.id}>
          <header>{dot(i)}<h2>{p.name}</h2><small>{p.kind}</small>
            <div>
              <button className="ch-icon" aria-label={'编辑'+p.name} title="编辑" onClick={()=>open({edit:p})}><Pencil/></button>
              <button className="ch-icon" disabled={full} aria-label={'复制'+p.name} title="复制" onClick={()=>open({edit:{...p,id:0,name:p.name.slice(0,20)+' 副本'}})}><Copy/></button>
              <button className="ch-icon" aria-label={'删除'+p.name} title="删除" onClick={()=>open({remove:p})}><Trash2/></button>
            </div>
          </header>
          <small>首年净结余</small><strong className={net<0?'ch-negative':''}>{signed(net)}</strong>
          <p>{results.length===1?'再添加一项可比较机会成本':net===best?<span>结余最高</span>:'比最高结余少 '+money(best-net)}</p>
          <div className="ch-stats">{[['固定月入',money(p.fixed)],['每周投入',p.hours+' 小时'],['净时薪',money(hourly)]].map(([label,v])=><div key={label}><small>{label}</small><b>{v}</b></div>)}</div>
        </article>)}</div>
        <div className="ch-analysis">
          <Chart results={results} floor={b.floor}/>
          <section className="ch-box ch-risk"><header><h2>退出信号</h2><small>首年 · {stress?'压力':'常规'}</small></header>
            {results.map(({p,triggers,minimum},i)=><button key={p.id} onClick={()=>open({edit:p})}>
              <b>{dot(i)}{p.name}<ArrowRight/></b>
              {triggers.length?triggers.map(t=><span key={t.reason} className="ch-negative"><TriangleAlert/>{when(t.month)} · {t.reason}</span>):<span><CircleCheck/>未触发 · 最低 {money(minimum)}</span>}
              {p.target>0&&<small>第 {p.review} 月收入下限 {money(p.target)}</small>}
            </button>)}
          </section>
        </div>
        <Detail results={results} best={best}/>
      </>}
    </>}
    <footer>金额为税后人民币 · {snapshot===b?'已保存到本机':snapshot?'当前修改未保存，刷新将恢复上次快照':'未保存，刷新将丢失修改'}<button onClick={()=>open('info')}>计算口径</button></footer>
    {action==='import'&&summary&&!full&&<ImportForm summary={summary} b={b} close={close} save={next=>{
      update(next);setDismissed(true);setLedger(false)
      setMessage('已新增「'+next.plans.at(-1)!.name+'」，可继续编辑。原方案未更改，尚未保存。')
    }}/>}
    {action && action!=='import' && (action==='conditions'||typeof action==='object'&&'edit' in action?<Editor plan={action==='conditions'?undefined:action.edit} b={b} save={update} close={close}/>:
      action==='info'?<Modal title="计算口径" close={close}><section className="ch-guide">
        <p>按税后到手整数元录入，金额按月四舍五入。首年净结余为全年固定与浮动收入加概率加权奖金，减生活费、方案支出和期初投入。奖金期望不保证兑现。</p>
        <p>机会成本按与当前情景最高净结余的差额计算。净时薪扣除方案支出和期初投入，保留生活费，全年按 52 周计。每周投入可包含通勤。</p>
        <p>月度保本比较固定加浮动收入与月支出。全年需补金额按差额除以 12 向上取整，不保证月中资金充足。</p>
        <p>拖动图表可看月末余额。续航按首次余额为负前的完整月数计算。触发退出条件后仍推演到年底，负余额为资金缺口。未计股权、利息、失业或额外融资。</p>
        <p>导出包含全部条件、常规与压力两套逐月账。清空会删除本机快照，刷新默认重新显示示例。</p>
      </section></Modal>:<Modal title={action==='save'?'保存到本机':action==='clear'?'清空账本':action==='sample'?'载入示例':'删除方案'} close={close}>
        <p className="ch-guide">{action==='save'?'将所有方案与财务条件明文保存在当前浏览器，并替换上次快照。同一浏览器的使用者可能看到这些信息。':action==='clear'?'清空当前条件、全部方案并删除本机快照。此操作无法撤销。':action==='sample'?'示例将替换当前条件。':`从当前账本删除「${action.remove.name}」？本机快照需另行保存。`}</p>
        <footer><button onClick={close}>取消</button><button className="ch-primary" onClick={confirm}>确认</button></footer>
      </Modal>)}
  </main>
}
