import {useMemo,useRef,useState} from 'react'
import {analyze,csv,type Plan} from './model'
import {fields,reconcile,yuan,type Cash} from './ledger'

type Props={
  plan:Plan
  analysis:ReturnType<typeof analyze>
  cash:Cash|null
  apply:(text:string)=>void
  download:(name:string,text:string)=>void
}
function Summary({rows,title}:{rows:Cash['buckets'];title:string}){
  return <><h3>{title}</h3><div className="cash-scroll"><table>
    <thead><tr><th>分组 / 单数</th><th>实收</th><th>退款</th><th>净回款</th></tr></thead>
    <tbody>{rows.map(b=><tr key={b.label}><td>{b.label}<br/><small>{b.count} 单</small></td>
      <td>{yuan(b.paid)}</td><td>{yuan(b.refund)}</td><td><b>{yuan(b.net)}</b></td></tr>)}</tbody>
  </table></div></>
}
export function CashPanel({plan,analysis,cash,apply,download}:Props){
  const [editing,toggle]=useState(!cash)
  const [raw,setRaw]=useState(plan.ledger??'')
  const [failure,warn]=useState('')
  const file=useRef<HTMLInputElement>(null)
  const version=useRef(0)
  const preview=useMemo(()=>{
    if(!editing||!raw.trim())return {}
    try{return {value:reconcile(plan,analysis,raw)}}catch(e){return {error:(e as Error).message}}
  },[editing,raw,plan,analysis])
  const data=editing?preview.value:cash
  const [query,search]=useState('')
  const filtered=data?.lines.filter(x=>[x.session,x.order,x.id,x.label].some(s=>s.includes(query.trim())))??[]
  return <div className="cash">
    {plan.demo&&<p><em>模拟样例</em> 当前线索为模拟数据，使用自有台账前请先导入真实线索。</p>}
    {editing&&<>
      <p>每单一行，金额为元。填原始实收和截至核对时的累计退款。两者均已核对才填「是」。用匿名编号，无法关联可留空线索 ID。</p>
      <div className="line">
        <button onClick={()=>file.current?.click()}>选择回款 CSV</button>
        <button onClick={()=>download('回款模板','\uFEFF'+fields+'\r\n')}>下载表头</button>
        <input ref={file} hidden type="file" accept=".csv,text/csv" onChange={async e=>{
          const f=e.target.files?.[0];if(!f)return
          const id=++version.current
          e.target.value='';setRaw('');warn('')
          if(f.size>2000000)return warn('文件超过 2 MB')
          try{
            const text=await f.text()
            if(id===version.current){setRaw(text);if(!text.trim())warn('文件为空')}
          }catch{if(id===version.current)warn('读取失败')}
        }}/>
      </div>
      <textarea rows={6} aria-label="回款 CSV" placeholder={fields} value={raw} onChange={e=>{version.current++;warn('');setRaw(e.target.value)}}/>
      <small>{fields}</small>
      {(failure||preview.error)&&<p role="alert">{failure||preview.error}</p>}
      <footer>{cash&&<button onClick={()=>{version.current++;toggle(false);warn('');setRaw(plan.ledger??'')}}>取消编辑</button>}
        <button disabled={!data} className="primary" onClick={()=>apply(raw)}>确认替换回款</button></footer>
    </>}
    {data&&<>
      <div className="cash-total">
        <small>{editing?'预览 · ':''}已核实 {data.total.count} 单 · 待核实 {data.pending} 单不计金额</small>
        <strong>净回款 ¥{yuan(data.total.net)}</strong>
        实收 {yuan(data.total.paid)} − 退款 {yuan(data.total.refund)}
      </div>
      <p>投后付费净回款 <b>¥{yuan(data.buckets[1].net)}</b> ÷ 投放成本 {plan.cost?'¥'+plan.cost:'未知'} = <b>{data.ratio}</b></p>
      <small>按窗口内首次有效咨询分组，允许后续收款。无有效匹配或收款早于咨询单列。净回款比不代表利润或因果增量。</small>
      <Summary title="按场次 · 元" rows={data.sessions}/>
      <Summary title="按咨询归因 · 元" rows={data.buckets}/>
      <details><summary>核对订单 · {data.lines.length} 单</summary>
        <input type="search" placeholder="查订单号、线索、场次或归因" value={query} onChange={e=>search(e.target.value)}/>
        <small>匹配 {filtered.length} 单，最多显示前 50 单</small>
        {filtered.slice(0,50).map(x=><p key={x.order}>{x.session} · {x.order} · {x.id||'无线索'} · {x.label}<br/>
          <small>{x.date}　实收 {yuan(x.paid)}　退款 {yuan(x.refund)}</small></p>)}
      </details>
      {!editing&&<footer>
        <button onClick={()=>{if(confirm('移除当前全部回款？历史快照保留。'))apply('')}}>清除回款</button>
        <button onClick={()=>download((plan.demo?'模拟样例-':'')+'匿名订单台账',csv([fields.split(','),...data.lines.map(x=>[x.session,x.order,x.id,x.date,yuan(x.paid),yuan(x.refund),x.confirmed?'是':'否'])]))}>导出匿名台账</button>
        <button className="primary" onClick={()=>toggle(true)}>编辑或导入</button>
      </footer>}
    </>}
  </div>
}
