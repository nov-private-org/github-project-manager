import {useState,useRef,useEffect} from 'react';
import {ArrowDown,ArrowUp,ArrowUpDown,ChevronLeft,ChevronRight,Download,SlidersHorizontal,X,ExternalLink} from '../icons';
import projects from './rank19.json';
import {project,defaults,type Options,type Project} from './economics';
import './research.css';
const fmt=(v:number|null,dp=0)=>v===null?'—':v.toLocaleString('zh-CN',{maximumFractionDigits:dp});
const money=(v:number|null)=>v===null?'—':(v<0?'−¥':'¥')+fmt(Math.abs(v));
const sorters={rank:'顺序',title:'方向',trend:'增长证据',difficulty:'获客',hours:'全年工时',perHour:'元 / 时',net:'首年结余',ceiling:'月产能上限',decision:'建议'};
type Order=keyof typeof sorters;
const scenarios=['保守','基准','乐观'];

function Detail({item,opts,close}:{item:Project;opts:Options;close:()=>void}){
 const ref=useRef<HTMLDialogElement>(null);
 const [price,setPrice]=useState(item.price);
 const s=project({...item,price},opts);
 const [first,num,step]=item.scenarios[opts.scenario];
 useEffect(()=>{const el=ref.current!;el.showModal();return()=>el.close()},[]);
 return <dialog className="br-drawer" ref={ref} onCancel={close} aria-label={item.title} onClick={e=>{if(e.target===ref.current&&e.clientX<ref.current!.getBoundingClientRect().left)close()}}>
 <header><h2>{item.rank}. {item.title}</h2><button onClick={close} aria-label="关闭"><X size={21}/></button></header>
 <article>
 <strong>{item.decision} · {item.headline}</strong>
 <p>{item.evidence}</p><p>原成交线索　{item.original}</p>
 <p>获客难度{item.difficulty==='不可沿用'?'': ' · '}{item.difficulty}　{item.channel}</p>
 <div className="br-note">{item.condition}{item.id===8&&<>　<a href="#/practice">演示双人复盘</a></>}{item.slug&&<>　<a href={'#/app/'+item.slug}>打开相关工具</a></>}</div>
 <div className="br-sources">{item.sources.map((u,i)=><a href={u} target="_blank" key={u} rel="noreferrer">{i+1}. {new URL(u).hostname.replace(/^www[.]/,'')} <ExternalLink size={12}/></a>)}<a href={item.task} target="_blank" rel="noreferrer">原任务</a></div>
 <hr/>
 <h3>{scenarios[opts.scenario]}情景 · 单人首年</h3>
 {item.closed?<p>旧计划已结束。这里保留仍发生固定开支时的损失，实际停做不需要再投入。</p>:<>
 <div className="br-edit"><label>每{item.unit}收入（元）<input type="number" min="0" max="10000000" step="any" value={price||''} onChange={e=>setPrice(Math.min(1e7,Math.max(0,Number(e.target.value))))}/></label>
 {item.id===8&&<button onClick={()=>setPrice(699)}>试算 699 元</button>}
 <button onClick={()=>setPrice(item.price)}>还原</button></div>
 <p>第 {first} 月开始，每 {step} 个月新增 {num} {item.churn?'户':item.unit}{item.churn?'，月流失 '+item.churn+'%':''}。启动 ¥{item.startup}，每月固定 ¥{item.fixed}，贡献率 {item.margin}%。每月基础 {item.hours} 小时，每{item.unit}另用 {item.unitHours} 小时。</p></>}
 <dl className="br-results">
 <dt>收款 / 现金结余</dt><dd>{money(s.receipts)} / {money(s.net)}</dd>
 <dt>备款 / 累计回本</dt><dd>{money(Math.ceil(s.reserve))} / {s.recovery?'第 '+s.recovery+' 月':'首年未收回'}</dd>
 <dt>全年 / 单月最高工时</dt><dd>{fmt(s.hours,1)} / {fmt(s.peak,1)} h{s.over?'（超时）':''}</dd>
 <dt>计入本人时间后</dt><dd>{money(s.after)}</dd>
 <dt>计时后上 / 下半年</dt><dd>{s.halves.map(h=>money(h.after)).join(' / ')}</dd>
 {!s.media&&<><dt>两半年均为正的最低整数单价</dt><dd>{s.floor==null?'首半年无单':money(s.floor)}</dd>
 <dt>再加获客开支的余量 / 新单</dt><dd>{s.cashBuffer!==null&&s.cashBuffer>0?'¥'+fmt(s.cashBuffer,2):'无现金余量'}</dd>
 <dt>每月最多 {fmt(s.capacity)} {item.unit}</dt><dd>月结余 {money(s.ceiling)}</dd></>}
 </dl>
 {!item.closed&&<><p>月上限只按 {opts.capacity} 小时的产能倒推，未证明能卖出这么多。下面按稳定期估算，订阅需先累积付费用户。广告按百元结算额折算，不虚构获客数。</p>
 <div className="br-scroll"><table><thead><tr><th>月结余</th><th>需{item.unit}</th><th>新增或补客</th><th>工时</th></tr></thead><tbody>{s.goals.map(g=><tr key={g.goal}><td>{money(g.goal)}</td><td>{fmt(g.quantity)}</td><td>{fmt(g.newBuyers)}</td><td>{fmt(g.effort,1)}{g.feasible===false?' 超时':''}</td></tr>)}</tbody></table></div></>}
 <details><summary>12 个月逐月账</summary><div className="br-scroll"><table><thead><tr><th>月</th><th>收费量</th><th>当月结余</th><th>累计</th><th>工时</th></tr></thead>
 <tbody>{s.months.map(m=><tr key={m.month}><td>{m.month}</td><td>{fmt(m.paid,1)}</td><td>{money(m.net)}</td><td>{money(m.balance)}</td><td>{fmt(m.labor,1)}</td></tr>)}</tbody></table></div></details>
 <p>金额为人民币模拟，个人税费未计。单价变化时保持销量不变，仅用于倒推条件；首段事实与建议引用原始假设。</p>
 </article></dialog>
}

export default function Ranking(){
 const [o,set]=useState<Options>(defaults);
 const [controls,toggle]=useState(false);
 const [filter,choose]=useState('全部');
 const [selected,pick]=useState<Project|null>(null);
 const [page,turn]=useState(0);
 const [order,sort]=useState<Order>('rank');
 const [desc,flip]=useState(false);
 const rows=projects.map(p=>({...p,...project(p,o)})).filter(r=>filter==='全部'||(filter==='增长线索'?['阶段增长','估算高增','小样本增长','订单线索'].includes(r.trend):filter==='现金为正'?r.net>0:filter==='可先演示'?r.rank<=6:r.over)).sort((a,b)=>{
   const x=a[order],y=b[order];
   if(x===null||y===null)return Number(x===null)-Number(y===null);
   return (desc?-1:1)*(typeof x==='string'?x.localeCompare(String(y),'zh-CN'):x-Number(y));
 });
 const pages=Math.ceil(rows.length/10),current=Math.max(0,Math.min(page,pages-1));
 function download(){
   const list=[['建议次序','项目','市场信号','获客难度','情景','收入','现金结余','总工时','元/时','扣本人时间后','月产能结余上限','模型上限小时','增量获客元','增量获客分钟','时薪','获客路径','条件','原文'],...rows.map(r=>[r.rank,r.title,r.headline,r.difficulty,scenarios[o.scenario],r.receipts.toFixed(2),r.net.toFixed(2),r.hours.toFixed(2),r.perHour.toFixed(2),r.after.toFixed(2),r.ceiling?.toFixed(2)??'',o.capacity,o.extraCash,o.extraMinutes,o.hourly,r.channel,r.condition,r.sources.join(' ')])];
   const a=document.createElement('a');a.download='蓝海成交排行-'+scenarios[o.scenario]+'.csv';a.href=URL.createObjectURL(new Blob(['\uFEFF'+list.map(row=>row.map(v=>'"'+String(v).replaceAll('"','""')+'"').join(',')).join('\r\n')],{type:'text/csv;charset=utf-8'}));a.click();setTimeout(()=>URL.revokeObjectURL(a.href),2000);
 }
 return <div className="br-page">
 <div className="bl-title"><h1>成交排行 <span>19</span></h1>
 <div className="br-buttons"><button onClick={()=>toggle(!controls)} aria-expanded={controls}><SlidersHorizontal size={16}/>调整试算</button><button onClick={download} aria-label="导出排行"><Download size={16}/>CSV</button></div></div>
 <p className="br-intro">先试定价明确的面试复盘。简历、录音校对与练习可配套交付。19 项都没有同时达到持续高增、可复制获客和两期盈利。</p>
 <div className="br-options">
 <select aria-label="筛选成交方向" value={filter} onChange={e=>{choose(e.target.value);turn(0)}}>
 {['全部','可先演示','增长线索','现金为正','工时超限'].map(t=><option key={t}>{t}</option>)}</select>
 {scenarios.map((t,i)=><button key={t} aria-pressed={o.scenario===i} onClick={()=>{set({...o,scenario:i});turn(0)}}>{t}</button>)}
 <button onClick={()=>{sort('rank');flip(false);turn(0)}}>恢复顺序</button>
 </div>
 {controls&&<div className="br-options br-edit">{([['capacity','每月可用小时'],['hourly','本人时薪 ¥'],['extraCash','每新增单另花 ¥'],['extraMinutes','每新增单另用分钟']] as const).map(([k,t])=>
 <label key={k}>{t}<input type="number" value={o[k]||''} min="0" max={k==='capacity'?744:100000} onChange={e=>set({...o,[k]:Math.min(k==='capacity'?744:100000,Math.max(0,Number(e.target.value)))})}/></label>)}<button onClick={()=>set(defaults)}>重置</button>
 <small>基础工时含开发、内容和日常获客，新增费用只填原预算之外的部分。时薪用于详情和 CSV 的扣时结果；建议次序固定，可点表头按本次结果重排。</small></div>}
 <details className="br-rules"><summary>排序与数据口径 · 2026-12-27</summary>
 <p>查近一年同一产品或市场的收入、销量、付费数。同比或跨半年增长至少 30%，至少两个可比区间且下半年延续。Hevy 有第三方估算增长，未核销售后台。平台总额、单款估算、作者自述单列。</p>
 <p>默认先看基准情景每新增单多花 20 元后仍为正、每月 120 小时产能能否覆盖 5,000 元结余，再看其他现金为正、现金为负、排除项。组内按基准现金结余除以全部工时降序。20 元与 5,000 元为压力假设。表内默认额外获客支出为零，原月费已含推广。月上限只看人力，收入均为情景，未扣工资和个人税费。各方向不能直接相加。</p></details>
 <div className="br-scroll br-ranking"><table><thead><tr>{(Object.keys(sorters) as Order[]).map(key=>{
 const I=key===order?(desc?ArrowDown:ArrowUp):ArrowUpDown;
 return <th key={key} aria-sort={key!==order?'none':desc?'descending':'ascending'}><button onClick={()=>{sort(key);flip(key===order?!desc:['net','perHour','ceiling'].includes(key));turn(0)}}>{sorters[key]}<I size={12}/></button></th>
 })}</tr></thead>
 <tbody>{rows.slice(current*10,current*10+10).map(r=><tr key={r.id} onClick={()=>pick(r)}>
 <td>{r.rank}</td><td><button>{r.title}</button></td><td title={r.evidence}>{r.headline}</td><td>{r.difficulty}</td><td>{fmt(r.hours)}{r.over?' 超时':''}</td>
 <td className={r.net<0?'br-neg':'br-pos'}>{r.perHour.toFixed(2)}</td><td>{money(r.net)}</td><td>{money(r.ceiling)}</td><td>{r.decision}</td>
 </tr>)}</tbody></table></div>
 {!rows.length&&<p className="bl-blank">没有符合该条件的方向</p>}
 <div className="bl-pages"><span>共 {rows.length} 项 · 点击行看证据、保本价和逐月账</span>
 {pages>1&&<><button aria-label="上一页" disabled={!current} onClick={()=>turn(0)}><ChevronLeft size={18}/></button>{current+1} / {pages}<button aria-label="下一页" disabled={current===pages-1} onClick={()=>turn(1)}><ChevronRight size={18}/></button></>}</div>
 {selected&&<Detail item={selected} opts={o} close={()=>pick(null)}/>}
 </div>
}
