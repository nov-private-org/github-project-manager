import {useMemo,useEffect,useRef,useState,type FormEvent,type ReactNode} from 'react'
import {ArrowDownToLine, ArrowUpFromLine, CheckCircle2, CirclePlus, Clock3, Database, FlaskConical, Gauge, History, Pencil, Plus, Save, ShieldCheck, SlidersHorizontal, Trash2, X, OctagonPause, Terminal, ChevronLeft, ChevronRight, RotateCcw} from '../../icons'
import {useHandoff} from '../../src/bridge'
import {draftTitle,privateField,sensitive} from './handoff'
import sample from './sample.json'
import {evaluate,normalize,type Plan,type Pool,type Entry} from './engine.ts'
import './budget.css'

const key='bol:budget:v1'
const empty:Plan={title:'新任务',batch:1,seconds:30,limit:10,minGain:3,patience:2,pools:[],logs:[]}
function load(){
  try{
    const s=localStorage.getItem(key)
    if(s){
      const data=JSON.parse(s)
      evaluate(data)
      return {plan:normalize(data),demo:false,msg:'已载入本机快照'}
    }
  } catch {return {plan:sample,demo:true,msg:'本机快照不可用，已打开示例'}}
  return {plan:sample,demo:true,msg:''}
}
function duration(s:number){
  if(!s)return '0 秒'
  return [Math.floor(s/3600)+' 小时',Math.floor(s/60)%60+' 分',s%60+' 秒'].filter(t=>!t.startsWith('0 ')).join(' ')
}
const fmt=(n:number)=>n.toLocaleString('zh-CN',{maximumFractionDigits:4})
function download(name:string,value:unknown){
  const url=URL.createObjectURL(new Blob([JSON.stringify(value,null,2)],{type:'application/json'}))
  const a=document.createElement('a')
  a.href=url;a.download=name+'.json';a.click()
  setTimeout(()=>URL.revokeObjectURL(url),1000)
}
function Field({name,label,value,type='number',required=true}:{name:string;label:string;value?:string|number;type?:string;required?:boolean}){
  return <label>{label}<input name={name} type={type} step="any" required={required} defaultValue={value} maxLength={80}/></label>
}
function Modal({title,close,children}:{title:string;close:()=>void;children:ReactNode}){
  const ref=useRef<HTMLDialogElement>(null)
  useEffect(()=>{const d=ref.current!;d.showModal();return ()=>d.close()},[])
  return <dialog ref={ref} onCancel={close}><header><h2>{title}</h2><button aria-label="关闭" onClick={close}><X/></button></header>{children}</dialog>
}
type Mode='draft'|'pool'|'log'|'import'|'export'|'rules'|'clear'|'sample'|'save'|'removePool'|'removeLog'|'forget'
const titles={draft:"预览灵感任务草稿",pool:'额度池',log:'调用记录',import:'导入 JSON',export:'导出与本地检查',rules:'任务与停止规则',clear:'新建空白任务',sample:'载入示例',save:'保存本机快照',removePool:'删除额度池',removeLog:'删除调用记录',forget:'删除本机快照'}
export default function App(){
  const incoming=useHandoff()
  const [dismissed,dismiss]=useState(false)
  const [other,keep]=useState<{plan:Plan;demo:boolean}|null>(null)
  const [approved,approve]=useState(false)
  const draft=incoming?.from==='inbox'&&!dismissed?incoming.text:''
  const suggestion=useMemo(()=>draftTitle(draft),[draft])
  const [init]=useState(load)
  const [p,set]=useState<Plan>(init.plan)
  const [demo,setDemo]=useState(init.demo)
  const [msg,notice]=useState(init.msg)
  const [mode,show]=useState<Mode|null>(null)
  const [idx,index]=useState(-1)
  const [error,fail]=useState('')
  const [page,go]=useState(0)
  const [raw,fill]=useState('')
  const [stored,mark]=useState(!init.demo)
  const [review,toggle]=useState(false)
  const r=useMemo(()=>evaluate(p),[p]),stop=r.decision==='STOP'
  const blocked=mode==='export'?privateField(p):''
  const config=mode==='draft'?empty:p
  const pool=p.pools[idx],log=p.logs[idx]
  const logs=useMemo(()=>p.logs.map((e,i)=>({...e,i})).sort((a,b)=>b.round-a.round||b.i-a.i),[p])
  const pages=Math.max(1,Math.ceil((review?r.history.length:logs.length)/6))
  function open(m:Mode,i=-1){approve(false);show(m);index(i);fail('');fill('');notice('')}
  function commit(next:Plan,isDemo=demo,message='已更新，尚未保存'){
    const result=evaluate(next)
    set(normalize(next));setDemo(isDemo);go(0)
    notice(message+(result.duplicates?'，跳过重复 '+result.duplicates+' 条':''));show(null)
  }
  function submit(ev:FormEvent<HTMLFormElement>){
    ev.preventDefault()
    const fd=new FormData(ev.currentTarget)
    const str=(k:string)=>String(fd.get(k)??'').trim()
    const num=(k:string)=>Number(str(k))
    try{
      if(mode==='rules'||mode==='draft'){
        const next={...config,title:str('title'),batch:num('batch'),limit:num('limit'),seconds:num('seconds'),minGain:num('minGain'),patience:num('patience')}
        if(mode==='draft'){
          if(!suggestion||sensitive(draft)||sensitive(next.title))throw Error('请检查草稿格式并脱敏')
          commit(next,false,'已创建独立预算，请添加额度池')
          keep({plan:p,demo});dismiss(true)
        }else commit(next)
      }
      if(mode==='pool'){
        const a:Pool={name:str('name'),unit:str('unit'),total:num('total'),balance:num('balance'),calls:num('calls'),cost:num('cost'),reserve:num('reserve'),verified:fd.has('verified'),...(str('observed')?{observed:num('observed')}:{})}
        if(pool && pool.unit!==a.unit && p.logs.some(e=>e.pool===pool.name))throw Error('已有日志时不能改计费单位')
        commit({...p,pools:pool?p.pools.map((v,i)=>i===idx?a:v):[...p.pools,a],logs:p.logs.map(e=>e.pool===pool?.name?{...e,pool:a.name}:e)})
      }
      if(mode==='log'){
        const e:Entry={id:str('id'),pool:str('pool'),round:num('round'),cost:num('cost'),seconds:num('seconds'),...(str('gain')?{gain:num('gain')}:{})}
        const entries=p.logs.filter((_,i)=>i!==idx)
        if(log && entries.some(v=>v.id===e.id))throw Error('请求 ID 已存在')
        commit({...p,logs:log?p.logs.map((v,i)=>i===idx?e:v):[...entries,e]},demo,'记录已处理，尚未保存')
      }
      if(mode==='import'){
        const data=JSON.parse(raw)
        if(Array.isArray(data)){
          if(demo)throw Error('请先新建空白任务并设置额度池，避免与示例混合')
          commit({...p,logs:[...p.logs,...data]},false,'新增 '+(normalize({...p,logs:[...p.logs,...data]}).logs.length-p.logs.length)+' 条，尚未保存')
        }else{
          if(!fd.has('replace'))throw Error('导入完整任务需勾选替换确认')
          commit(data,false,'已导入完整任务，尚未保存')
        }
      }
      if(mode==='removePool')commit({...p,pools:p.pools.filter((_,i)=>i!==idx)})
      if(mode==='removeLog')commit({...p,logs:p.logs.filter((_,i)=>i!==idx)})
      if(mode==='clear')commit(empty,false,'已新建，请设置额度池')
      if(mode==='sample')commit(sample,true,'已载入示例')
      if(mode==='save'){if(other&&stored&&!fd.has('overwrite'))throw Error('请确认覆盖或改用导出');localStorage.setItem(key,JSON.stringify(p));mark(true);notice('已保存本机快照');show(null)}
      if(mode==='forget'){localStorage.removeItem(key);mark(false);notice('已删除快照，当前页面保留');show(null)}
    }catch(e){fail(e instanceof SyntaxError?'JSON 格式错误，请检查引号与逗号':e instanceof DOMException?'浏览器存储不可用，请导出备份':(e as Error).message)}
  }
  const edit=(m:Mode,i=-1)=> <button aria-label={'编辑'+titles[m]+(m==='pool'?p.pools[i].name:m==='log'?p.logs[i].id:'')} onClick={()=>open(m,i)}><Pencil/></button>
  const remove=(m:Mode,i:number)=> <button aria-label={titles[m]+(m==='removePool'?p.pools[i].name:p.logs[i].id)} onClick={()=>open(m,i)}><Trash2/></button>
  return <div className="bo-budget"><main>
    <header className="bb-tools"><h1>迭代预算</h1>{demo&&<span className="bb-demo"><FlaskConical/>示例</span>}
      <div><button onClick={()=>open(demo?'clear':'sample')}><RotateCcw/>{demo?'清空示例':'载入示例'}</button>
      {!demo&&<button onClick={()=>open('clear')}><Plus/>新建</button>}
      <button className="bb-outline" onClick={()=>open('import')}><ArrowUpFromLine/>导入</button>
      <button className="bb-outline" onClick={()=>open('export')}><ArrowDownToLine/>导出</button>
      {!demo&&<button className="bb-primary" onClick={()=>open('save')}><Save/>保存</button>}</div>
    </header>
    <div className="bb-note" role="status">{msg|| (demo?'示例仅用于试算。录入真实数据前请清空示例。':'仅在本页处理，手动保存后刷新可恢复快照。')}{stored&&<button onClick={()=>open('forget')}>删除快照</button>}</div>
    {draft&&<section className="bb-incoming">
      <b>来自灵感收件箱的任务草稿</b>
      <button className="bb-primary" onClick={()=>open('draft')}>预览草稿</button>
      <button onClick={()=>dismiss(true)}>忽略</button>
    </section>}
    {other&&<section className="bb-incoming">
      <b>本页另一个预算 · {other.plan.title}</b>
      <button className="bb-link" onClick={()=>{keep({plan:p,demo});commit(other.plan,other.demo,'已切换，两个预算仅在本页同时保留')}}>切换预算</button>
    </section>}
    <div className="bb-layout">
    <div className="bb-left">
    <section className="bb-result">
      <header><h2><Gauge/>{p.title}</h2><strong className={stop?'bb-stop':'bb-pass'}>{stop?<OctagonPause/>:<CheckCircle2/>}{stop?'停止迭代':'允许继续'}</strong></header>
      <div className="bb-metrics">
        <div>还能执行<b>{fmt(r.allowed)} <small>轮</small></b></div>
        <div>预计单轮<b>{duration(r.seconds)}</b></div>
        <div>余下计划耗时<b>{duration(r.remaining*r.seconds)}</b></div>
      </div>
      <div className={'bb-why '+(stop?'bb-alert':'')} role="status">{stop?r.reasons.map(x=><div key={x}>{x}</div>):'剩余预算 '+r.remaining+' 轮，'+(r.pools.filter(a=>a.capacity===r.allowed).map(a=>a.name).join('、')||'迭代上限')+' 限制了可执行轮数。'}</div>
    </section>
    <section>
      <header><h2><Database/>渠道额度</h2><button className="bb-link" onClick={()=>open('pool')}><CirclePlus/>添加额度池</button></header>
      {!p.pools.length?<p>暂无额度。共享余额的渠道请合为一个池。</p>:<>
      <div className="bb-legend"><span>已用</span><span>可用余量</span><span>保留线内</span></div>
      {r.pools.map((a,i)=>{
        const used=Math.min(100,100-a.current/a.total*100)
        return <article key={a.name}>
          <header><b>{a.name}</b><small>{a.verified?'':'待对账 · '}{a.per?a.capacity+' 轮':'未知'}</small>{edit('pool',i)}{remove('removePool',i)}</header>
          <div className="bb-track"><i style={{width:used+'%'}}/><i style={{width:Math.max(0,a.margin/a.total*100)+'%'}}/></div>
          <div className="bb-stats"><span>余额 <b>{fmt(a.current)} {a.unit}</b></span><span>余量 <b>{fmt(a.margin)}</b></span><span>保留 <b>{fmt(a.floor)}</b></span><span>每轮 <b>{fmt(a.per)}</b></span></div>
          <details><summary>核对扣量</summary>{a.observed===undefined?'手动确认模式。':'实查余额 '+fmt(a.observed)+' '+a.unit+'。'}起始 {fmt(a.balance)} − 实扣 {fmt(a.spent)} = {fmt(a.current)} {a.unit}。本期 {fmt(a.total)} × {a.reserve}% 保留。每轮 {p.batch} 项 × {a.calls} 请求 × {fmt(a.cost)} {a.unit}，余量除以单轮扣量向下取整。</details>
        </article>
      })}</>}
    </section>
    </div>
    <aside>
      <section><header><h2><SlidersHorizontal/>停止规则</h2><button className="bb-link" onClick={()=>open('rules')}><Pencil/>编辑</button></header>
        <div className="bb-progress">已完成 <b>{r.completed} / {p.limit} 轮</b></div>
        <div className="bb-rounds">{Array.from({length:Math.min(40,p.limit)},(_,i)=><i key={i} style={{background:i<r.completed/p.limit*Math.min(40,p.limit)?'#1666fa':undefined}}/>)}</div>
        <dl><dt>每轮批量</dt><dd>{p.batch} 项</dd><dt>单次耗时</dt><dd>{p.seconds} 秒</dd><dt>最低提升</dt><dd>{p.minGain} 分</dd><dt>连续低于阈值</dt><dd>{r.low} / {p.patience} 轮</dd></dl>
        <div className="bb-tip"><ShieldCheck/>任一必要渠道触及保留线、迭代用尽或连续提升不足时停止。</div>
      </section>
      <section><header><h2><Clock3/>时间核算</h2></header>
        <dl><dt>实际调用</dt><dd>{p.logs.length} 次</dd><dt>累计耗时</dt><dd>{duration(r.elapsed)}</dd><dt>每轮请求</dt><dd>{r.requests} 次</dd><dt>规则预计节省</dt><dd>{duration(r.projectedSavedSeconds)}</dd></dl>
        <small>按串行耗时估算。仅当连续提升不足或已核实额度不足时，按剩余轮数 × 单轮耗时估算节时。</small>
      </section>
    </aside>
    <section className="bb-logs">
      <header><h2><History/>{review?'按轮复盘':'调用日志'}</h2><button className="bb-link" onClick={()=>{toggle(!review);go(0)}}>{review?'逐条查看':'按轮复盘'}</button><button disabled={!p.pools.length} className="bb-primary" onClick={()=>open('log')}><Plus/>录入调用</button></header>
      {!logs.length?<p>暂无记录。每次请求记一条，每轮至少填一次提升分数。</p>:<>
      {review?<div className="bb-table">{r.history.slice(page*6,page*6+6).map(row=><article className="bb-review" key={row.round}>
        <b>第 {row.round} 轮</b>
        <span className={row.gain===null||row.gain<p.minGain?'bb-stop':'bb-pass'}>{row.gain===null?'缺少评分':'提升 '+row.gain+' 分'}</span>
        <span>{row.requests} 次 · {duration(row.seconds)}</span>
        <span>{row.costs.map(c=>c.name+' '+fmt(c.cost)+' '+c.unit).join(' / ')}</span>
      </article>)}</div>:<div className="bb-table"><div className="bb-row"><span>轮次</span><span>请求 ID</span><span>额度池</span><span>实际扣量</span><span>耗时</span><span>本轮提升</span></div>
      {logs.slice(page*6,page*6+6).map(e=><div className="bb-row" key={e.id}><span>第 {e.round} 轮</span><b>{e.id}</b><span>{e.pool}</span><span>{fmt(e.cost)} {p.pools.find(a=>a.name===e.pool)?.unit}</span><span>{e.seconds} 秒</span><span>{e.gain===undefined?'—':(e.gain>0?'+':'')+e.gain+' 分'}</span><div>{edit('log',e.i)}{remove('removeLog',e.i)}</div></div>)}</div>}
      <footer>共 {review?r.history.length+' 轮':logs.length+' 条'}<button disabled={!page} aria-label="上一页" onClick={()=>go(page-1)}><ChevronLeft/></button>{page+1} / {pages}<button disabled={page+1>=pages} aria-label="下一页" onClick={()=>go(page+1)}><ChevronRight/></button></footer></>}
    </section></div>
    {mode&&<Modal title={titles[mode]} close={()=>show(null)}><form onSubmit={submit}>
      {mode==='draft'&&<><div className="bb-preview">{sensitive(draft)?'疑似包含敏感信息，请返回收件箱脱敏。':draft}</div>
        {!suggestion&&<p role="alert">草稿字段不完整，请返回收件箱补齐。</p>}
        <small>仅提取指令首行作为可编辑任务名。不会执行指令或保存草稿正文。原预算可在本页切换，刷新后仅保留手动保存的快照。</small></>}
      {(mode==='rules'||mode==='draft')&&<>
        <Field name="title" label="任务名" type="text" value={mode==='draft'?suggestion:p.title}/>
        <div className="bb-fields"><Field name="limit" label="迭代上限（轮）" value={config.limit}/><Field name="batch" label="每轮批量（项）" value={config.batch}/><Field name="seconds" label="单次耗时（秒）" value={config.seconds}/><Field name="minGain" label="最低提升（分）" value={config.minGain}/><Field name="patience" label="连续几轮低于阈值停止" value={config.patience}/></div>
        <small>每轮提升按同一百分制评分减去上一版评分，等于最低提升时重新计数。</small></>}
      {mode==='pool'&&<>
        <div className="bb-fields"><Field name="name" label="额度池名称" type="text" value={pool?.name}/><Field name="unit" label="计费单位" type="text" value={pool?.unit??'次'}/>
        <Field name="total" label="本期免费额度" value={pool?.total}/><Field name="balance" label="首条日志前余额" value={pool?.balance}/>
        <Field name="reserve" label="保留比例（%）" value={pool?.reserve??50}/><Field name="calls" label="每项请求数" value={pool?.calls??1}/><Field name="cost" label="预计每请求扣量" value={pool?.cost??1}/><Field name="observed" label="实查余额（可选）" required={false} value={pool?.observed}/></div>
        <small>仅添加必要渠道，共享额度合并填写。请求数应包括分段、复核与重试。实查余额须与起始余额减日志扣量一致，新增调用后请更新。</small>
        <label className="bb-check"><input name="verified" type="checkbox" defaultChecked={pool?.verified}/>已确认免费、无付费回退且余额与日志一致</label></>}
      {mode==='log'&&<>
        <div className="bb-fields"><Field name="id" label="全局唯一请求 ID" type="text" value={log?.id}/><label>额度池<select name="pool" defaultValue={log?.pool}>{p.pools.map(a=><option key={a.name} value={a.name}>{a.name}（{a.unit}）</option>)}</select></label>
        <Field name="round" label="轮次" value={log?.round??r.completed+1}/><Field name="cost" label="实际扣量" value={log?.cost}/><Field name="seconds" label="实际秒数" value={log?.seconds}/><Field name="gain" label="本轮提升（可选）" required={false} value={log?.gain}/></div>
        <small>同一轮使用相同轮次。最后一条填写相对上一版提升的分数（−100 至 100）。</small></>}
      {mode==='import'&&<>
        <small>完整任务会替换当前内容。仅追加调用时请使用数组，按请求 ID 去重。请勿输入密钥或原始提示词。</small>
        <input type="file" aria-label="选择 JSON" accept=".json,application/json" onChange={async e=>{const f=e.target.files?.[0];if(f)try{fill(await f.text())}catch{fail('文件读取失败')}}}/>
        <textarea required aria-label="粘贴 JSON" value={raw} onChange={e=>fill(e.target.value)} placeholder={'[{"id":"req-1","pool":"生成渠道","round":1,"cost":15,"seconds":40,"gain":5}]'}/>
        <label className="bb-check"><input name="replace" type="checkbox"/>导入完整任务时，允许替换当前页</label></>}
      {mode==='export'&&<>
        <p>任务 JSON 可重新导入，包含任务名与全部请求记录。判定报告仅用于复核。</p>
        {blocked?<p role="alert">检测到{blocked}可能含联系方式或凭据，请脱敏后再导出。</p>:<label className="bb-check"><input type="checkbox" checked={approved} onChange={e=>approve(e.target.checked)}/>已核对任务名、额度池与请求 ID，无敏感信息</label>}
        <button type="button" disabled={!!blocked||!approved} className="bb-primary" onClick={()=>download('budget',p)}><ArrowDownToLine/>任务 JSON</button>
        <button type="button" disabled={!!blocked||!approved} className="bb-outline" onClick={()=>download('budget-report',{demo,at:new Date().toISOString(),input:p,result:r})}><ArrowDownToLine/>判定报告</button>
        <h3><Terminal/>本地 CLI · Node 24+</h3><code>node cli.mjs &lt; budget.json</code><small>在应用目录运行。退出码 0 允许，2 停止，1 输入无效。仅做检查。</small></>}
      {mode==='removePool'&&<p>删除「{pool.name}」？有日志的额度池请先移除关联记录。</p>}
      {mode==='removeLog'&&<p>删除「{log.id}」并重新计算余额及轮次？</p>}
      {(mode==='clear'||mode==='sample')&&<p>将替换当前页面的任务与日志，未保存的修改会丢失。本机快照不变。</p>}
      {mode==='save'&&other&&stored&&<label className="bb-check"><input type="checkbox" name="overwrite"/>确认用当前预算覆盖已保存的快照</label>}
      {mode==='save'&&<p>将任务名、额度及请求日志明文保存在此浏览器，并覆盖此前快照。请确保不含敏感信息。</p>}
      {mode==='forget'&&<p>永久移除此浏览器中保存的任务与日志？</p>}
      {error&&<div className="bb-alert" role="alert">{error}</div>}
      {mode!=='export'&&<footer><button type="button" onClick={()=>show(null)}>取消</button><button className="bb-primary" type="submit" disabled={mode==='draft'&&(!suggestion||sensitive(draft))}>{mode==='draft'?'确认创建预算':mode==='import'?'确认导入':mode==='save'?'保存到本机':'确定'}</button></footer>}
    </form></Modal>}
  </main></div>
}
