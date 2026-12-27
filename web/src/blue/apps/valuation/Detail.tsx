import {useState} from 'react'
import {AlertTriangle,ArrowUpRight,ChartSpline} from '../../icons'
import {nameOf,compact,fmt,sensitivity,fields,type Project,type Result} from './model'
import Curve from './Curve'
import s from './valuation.module.css'

const tabs=['趋势预测','逐月现金流','敏感性','估值依据']
export default function Detail({p,a,b,handoff}:{p:Project;a:Result;b:Result;handoff:()=>void}){
  const [tab,setTab]=useState(0)
  const [stress,setStress]=useState(false)
  const r=stress?b:a
  const change=b.rows[p.month-1].profit-a.rows[p.month-1].profit
  const first=b.rows.find(row=>row.balance<-.005)?.m
  const gap=p.cost>p.cash?'启动时':first?'第 '+first+' 月':''
  const unit=(p.margin-p.variable)/100
  const risks=[
    !p.cap&&'月收入上限尚未填写',
    p.start===0&&p.cap>0&&'首月收入为零，复合增长无法启动',
    unit<=0&&'毛利无法覆盖变动销售费',
    a.limit<0&&'基准满产仍亏损',
    a.limit>=0&&b.limit<0&&'冲击后满产仍亏损',
    gap&&gap+'首次出现资金缺口',
  ].filter(Boolean)
  return <section className={s.panel}>
    <div className={s.sectionTitle}><h2><ChartSpline/>{nameOf(p)}</h2><button onClick={handoff} className={s.link}>转交机会成本 <ArrowUpRight/></button></div>
    <div className={s.tabs}>{tabs.map((t,i)=><button key={t} onClick={()=>setTab(i)} aria-pressed={i===tab}>{t}</button>)}</div>
    {tab===0&&<>
      <div className={s.stats}>{[
        ['满产月毛利',p.cap*p.margin/100],['月利润上限',a.ceiling],['断崖后月利润上限',b.ceiling],['断崖资金缺口',b.gap]
      ].map(([label,v])=><div key={label}><small>{label}</small><strong className={Number(v)<0||label==='断崖资金缺口'&&v?s.warn:''}>¥{compact(Number(v))}</strong></div>)}</div>
      <Curve a={a} b={b} month={p.month}/>
      <div className={s.alert}><AlertTriangle/><div><b>渠道压力测试</b>　最大渠道流失 {fmt(p.loss)}%，从第 {p.month} 月起总收入减少 {fmt(b.hit*100)}%，当月利润较基准{change>0?'增加':'减少'} ¥{fmt(Math.abs(change))}。
      {risks.length>0&&<div>{risks.join('，')}。</div>}</div></div>
    </>}
    {tab===1&&<>
      <div className={s.chartHead}><div className={s.segment}>{['基准','渠道断崖'].map((t,i)=><button key={t} aria-pressed={stress===!!i} onClick={()=>setStress(!!i)}>{t}</button>)}</div><small>最大资金缺口 ¥{fmt(r.gap)}</small></div>
      <p>单位为元。第 0 月扣除启动支出，后续税前经营利润按当月净现金流计。</p>
      <div className={s.scroll}><table><thead><tr>{['月份','收入','毛利','费用','净现金流','期末余额','折现净流量'].map(t=><th key={t}>{t}</th>)}</tr></thead>
      <tbody>{[{m:0,income:0,gross:0,fees:0,profit:-p.cost,balance:p.cash-p.cost,pv:-p.cost},...r.rows].map(row=><tr key={row.m} className={stress&&row.m===p.month?s.highlight:''}>
        <td>{row.m}</td>{[row.income,row.gross,row.fees,row.profit,row.balance,row.pv].map((v,i)=><td key={i} className={v<0?s.warn:''}>{fmt(v)}</td>)}
      </tr>)}</tbody></table></div>
    </>}
    {tab===2&&<>
      <p>以断崖净现值 <b>¥{fmt(b.value)}</b> 为基准，每次只调整一项。下表显示调整后的参数与净现值变化额（元）。</p>
      <div className={s.scroll}><table><thead><tr>{['调整项','下调 20%','价值变化','上调 20%','价值变化'].map((t,i)=><th key={i}>{t}</th>)}</tr></thead>
      <tbody>{sensitivity(p).map(({k,low,high})=><tr key={k}><td>{fields[k][0]}</td>{[low,high].flatMap(({x,value},i)=>[
        <td key={'x'+i}>{fmt(x)}{fields[k][1]}</td>,<td key={i} className={value<b.value?s.warn:s.blue}>{value>b.value?'+':''}{fmt(value-b.value)}</td>])}</tr>)}</tbody></table></div>
      <p>相对变动限制在输入范围内，上限不低于首月收入。零值上下浮动均为零。</p>
    </>}
    {tab===3&&<div className={s.notes}>
      <h3>收入与到顶时间</h3><p>首月 ¥{fmt(p.start)}，此后每月增长 {p.growth}%，最高 ¥{fmt(p.cap)}。首次达到上限为第几月，超过 36 月不外推。冲击从第 {p.month} 月起永久扣除基准收入的 {p.share}% × {p.loss}%。</p>
      <h3>从毛利到税前经营利润</h3><p>毛利 = 收入 × {p.margin}%。再减收入 × {p.variable}% 和固定费用 ¥{fmt(p.fixed)}。满产利润按收入上限计算。{unit<0?'单位贡献为负，利润上限按零收入、仅扣固定费用计算，满产时利润更低。':unit>0?'月盈亏平衡收入为 ¥'+fmt(p.fixed/unit)+'。':'单位贡献为零。'}</p>
      <h3>36 个月项目净现值</h3><p>基准 ¥{fmt(a.value)}，断崖 ¥{fmt(b.value)}。逐月净流量 ÷ (1 + {p.rate}%)^(月份 / 12)，累加后减启动支出 ¥{fmt(p.cost)}。初始资金只影响余额。负值代表期间折现流入不足以收回投入。</p>
      <p>假设当月收付，缺口可补足，不计税、融资、追加资本支出、营运资本变化和终值。仅用于比较创业项目的价值量级，无法推断市场交易价格或股权价值。</p>
      <h3>假设来源</h3><p>{p.note||'未记录，全部参数待验证。'}</p>
    </div>}
  </section>
}
