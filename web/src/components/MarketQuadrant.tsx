import {Modal,Popover} from 'antd';
import {useEffect,useMemo,useState,useRef} from 'react';
import type {FormEvent} from 'react';
import {allModules,buildOpportunities,bucket,emptyCorrections,quadrant,type Opportunity,type Corrections,type Axis,type Status,type Kind,type Confidence} from '../marketQuadrant';
import {allQuests} from '../questRanking';
import {v2Req,type ModuleItem,type Quest} from '../v2';
import './MarketQuadrant.css';

const endpoint='/api/v2/owner/market-quadrant';
const band=['AI估算','已定位','缺饱和度','缺年营收','缺两轴','不适用'];
const names={I:'红海 · 高营收',II:'蓝海 · 高营收',III:'蓝海 · 低营收',IV:'红海 · 低营收'};
const confidenceText={low:'低',medium:'中',high:'高'};
const money=(n:number)=>'¥'+(n>=10000?Number((n/10000).toFixed(3)).toLocaleString('zh-CN')+'万':n.toLocaleString('zh-CN'));
const emptyMods:ModuleItem[]=[],emptyQuests:Quest[]=[];
export function MapMode({map,onChange}:{map:boolean;onChange:(map:boolean)=>void}){
 return <div className="mq-switch" role="group" aria-label="展示方式"><button aria-pressed={map} onClick={()=>onChange(true)}>象限图</button><button aria-pressed={!map} onClick={()=>onChange(false)}>原列表</button></div>;
}
function PointInfo({item}:{item:Opportunity}){
 return <div><strong>{item.title}</strong><div>{bucket(item)} · 饱和度 {item.x?.value} / 100</div>
   <div>年营收上限 {item.y?money(item.y.value):'待核对'}</div></div>;
}
function Evidence({axis,label,annual=false}:{axis?:Axis;label:string;annual?:boolean}){
 return <div className="mq-evidence"><b>{label}　{axis?(annual?money(axis.value)+' / 年':axis.value+' / 100'):'缺证'}</b>{axis&&<><p>{axis.basis}</p>{axis.low!=null&&axis.high!=null&&<p>条件区间 {annual?money(axis.low)+'–'+money(axis.high):axis.low+'–'+axis.high}</p>}<small>{axis.source} · 置信度{confidenceText[axis.confidence]}</small>{axis.urls.map((u,i)=><a href={u} key={u} target="_blank" rel="noreferrer">来源 {i+1} ↗</a>)}</>}</div>;
}
type Props={kind:Kind;rows:ModuleItem[]|Quest[];allRows?:ModuleItem[]|Quest[];onOpen:(id:string)=>void;title:string;loading?:boolean};
export default function MarketQuadrant({kind,rows,allRows=rows,onOpen,title,loading=false}:Props){
 const [mods,setMods]=useState<ModuleItem[]>(emptyMods),[quests,setQuests]=useState<Quest[]>(emptyQuests);
 const [cfg,setCfg]=useState<Corrections>(emptyCorrections),[access,setAccess]=useState(false),[readErr,setReadErr]=useState(''),[joinErr,setJoinErr]=useState(''),[retry,setRetry]=useState(0),[reading,setReading]=useState(true);
 const [query,setQuery]=useState(''),[filter,setFilter]=useState('全部'),[page,setPage]=useState(1),[chosen,setChosen]=useState(''),[cluster,setCluster]=useState<string[]>([]),[zoom,setZoom]=useState(1),[settings,setSettings]=useState(false),[edit,setEdit]=useState(false),[issue,setIssue]=useState(''),[saving,setSaving]=useState(false);
 useEffect(()=>{let live=true;setReading(true);setAccess(false);setReadErr('');setJoinErr('');
 const owner=v2Req<Corrections>(endpoint).then(r=>{if(!Array.isArray(r.assessments)||!(r.thresholds?.annual>0)||!(r.thresholds.saturation>0&&r.thresholds.saturation<100))throw new Error('响应缺评估字段');if(live){setCfg(r);setAccess(true)}}).catch(()=>{if(live){setCfg(emptyCorrections);setReadErr('未读到主人修订；目前只显示基础记录，不能保存修改。')}});
 const timer=window.setInterval(()=>{if(document.visibilityState==='visible')void v2Req<Corrections>(endpoint).then(r=>{if(live&&Array.isArray(r.assessments)&&r.thresholds)setCfg(r)}).catch(()=>{})},30000);
 const joins=(kind==='module'?allQuests(v2Req).then(q=>{if(live)setQuests(q)}):allModules(v2Req).then(m=>{if(live)setMods(m)})).catch(()=>{if(live)setJoinErr('关联记录读取失败，未使用跨条目估值。')});
 void Promise.all([owner,joins]).finally(()=>{if(live)setReading(false)});return()=>{live=false;clearInterval(timer)};
 },[kind,retry]);
 const values=useMemo(()=>{const {M,Q}=buildOpportunities(kind==='module'?allRows as ModuleItem[]:mods,kind==='quest'?allRows as Quest[]:quests,cfg.assessments,cfg.estimates);const map=kind==='module'?M:Q;return rows.map(r=>map.get(r.id)).filter((r):r is Opportunity=>!!r)},[kind,allRows,mods,quests,cfg.assessments,cfg.estimates,rows]);
 const term=query.trim().toLocaleLowerCase(),matched=values.filter(r=>!term||(r.title+' '+r.id+' '+r.type).toLocaleLowerCase().includes(term));
 const counts=Object.fromEntries(band.map(b=>[b,matched.filter(r=>bucket(r)===b).length]));
 const visible=matched.filter(r=>filter==='全部'||bucket(r)===filter), sel=visible.find(r=>r.id===chosen);
 const t=cfg.thresholds,points=visible.filter(r=>quadrant(r,t)),maxY=Math.max(2*t.annual,...points.map(p=>p.y!.value));
 const groups=new Map<string,{x:number;y:number;items:Opportunity[]}>();
 for(const p of points){const rawX=p.x!.value,rawY=p.y!.value,x=rawX<t.saturation?rawX/t.saturation*50:50+(rawX-t.saturation)/(100-t.saturation)*50,y=rawY<t.annual?rawY/t.annual*50:50+(rawY-t.annual)/(maxY-t.annual)*50;
 const id=p.status+':'+quadrant(p,t)+':'+Math.round(x*zoom/9)+':'+Math.round(y*zoom/9);const g=groups.get(id)||{x:0,y:0,items:[]};g.x+=x;g.y+=y;g.items.push(p);groups.set(id,g)}
 const pages=Math.max(1,Math.ceil(visible.length/8)),pos=Math.min(page,pages),close=()=>{setCluster([]);setChosen('');setEdit(false);setIssue('')};
 const inspector=useRef<HTMLElement>(null);
 useEffect(()=>{if(chosen)inspector.current?.scrollIntoView({block:'nearest',behavior:'instant'})},[chosen]);
 const choose=(p:Opportunity)=>{setChosen(p.id);setCluster([]);setEdit(false);setSettings(false);setIssue('')};
 const persist=async(body:unknown)=>{setIssue('');setSaving(true);try{const reply=await v2Req<Corrections>(endpoint,{method:'PUT',body});setCfg(reply);setSettings(false);setEdit(false)}catch(e){setIssue(e instanceof Error?e.message:'未保存，请重试')}finally{setSaving(false)}};
 const fix=cfg.assessments.find(c=>c.kind===kind&&c.id===sel?.id);
 const submit=(e:FormEvent<HTMLFormElement>)=>{e.preventDefault();const fd=new FormData(e.currentTarget),n=(f:string)=>String(fd.get(f)||'').trim()===''?null:Number(fd.get(f));if(!sel)return;
 const status=String(fd.get('status')) as Status, saturation=n('saturation'), annual=n('annual'),sources=String(fd.get('sources')||'').split(/\r?\n/).map(s=>s.trim()).filter(Boolean);
 if(sources.length>10||sources.some(s=>{try{const u=new URL(s);return u.protocol!=='https:'||!!u.username||!!u.password}catch{return true}})||new Set(sources).size!==sources.length){setIssue('请使用最多十条不重复、无登录信息的 HTTPS 来源网址。');return}
 if(status!=='not_applicable'&&(saturation!=null||annual!=null)&&!sources.length){setIssue('请给坐标附至少一条 HTTPS 依据，或留空待补。');return}
 void persist({assessment:{kind,id:sel.id,status,saturation,annual,basis:String(fd.get('basis')).trim(),sources,confidence:String(fd.get('confidence')) as Confidence,expectedRevision:fix?.revision||0}})};
 const suggest=(axis:Axis|undefined)=>axis?.value??'';
 return <section className="mq" aria-label={title+'红蓝海象限'} data-testid="market-quadrant">
 <header className="mq-head"><div><span className="mq-kicker">OPPORTUNITY MAP</span><h2>{title} · 红蓝海象限</h2><p>{cfg.estimation_summary?.find(v=>v.kind===kind)&&<>全库：待估 {cfg.estimation_summary.find(v=>v.kind===kind)!.pending} · AI已估 {cfg.estimation_summary.find(v=>v.kind===kind)!.estimated} · AI不适用 {cfg.estimation_summary.find(v=>v.kind===kind)!.not_applicable}<br/></>}空心点＝AI估算（未人工审核）；实心点＝人工或原依据定位。纵轴为条件年营收，不是净利。</p></div><div className="mq-tools"><button aria-expanded={settings} disabled={!access} onClick={()=>{setSettings(v=>!v);setEdit(false);setIssue('')}}>分界设置</button><button aria-label="重新读取评估" onClick={()=>setRetry(v=>v+1)}>刷新</button></div></header>
 {(readErr||joinErr)&&<p role="status" className="mq-warn">{[readErr,joinErr].filter(Boolean).join(' ')}</p>}
 {settings&&<form className="mq-form" onSubmit={e=>{e.preventDefault();const d=new FormData(e.currentTarget);void persist({thresholds:{saturation:Number(d.get('saturation')),annual:Number(d.get('annual')),expectedRevision:t.revision||0}})}}><b>全局分界（人工选择，不是市场事实）</b><label>饱和度 1–99<input name="saturation" type="number" required min={1} max={99} step="any" defaultValue={t.saturation}/></label><label>年营收分界，人民币元<input name="annual" type="number" required min={1} max={1e12} step="any" defaultValue={t.annual}/></label><button disabled={saving}>保存分界</button></form>}
 {issue&&<p role="alert" className="mq-warn">{issue}</p>}
 <div className="mq-filter"><input type="search" aria-label="搜索象限条目" value={query} placeholder="搜名称或编号" onChange={e=>{setQuery(e.target.value);setPage(1);close()}}/>{['全部',...band].map(k=><button key={k} aria-pressed={filter===k} onClick={()=>{setFilter(k);setPage(1);close()}}>{k} <b>{k==='全部'?matched.length:counts[k]}</b></button>)}</div>
 <div className="mq-chartwrap"><div className="mq-charthead"><b>年营收天花板 ↑ <small>人民币 / 年</small></b><div className="mq-tools"><button disabled={zoom===1} onClick={()=>setZoom(z=>Math.max(1,z-0.5))} aria-label="缩小">−</button><span>{zoom}×</span><button disabled={zoom===3} onClick={()=>setZoom(z=>Math.min(3,z+0.5))} aria-label="放大">＋</button></div></div>
 <div className="mq-scroll" tabIndex={0} aria-label="象限绘图区，放大后可滚动平移"><div className="mq-scaled" style={{width:(zoom*100)+'%',height:(zoom*100)+'%'}}><div className="mq-plane">
 {(['II','I','III','IV'] as const).map(k=><div className={'mq-zone mq-zone-'+k} key={k}><strong>{k}</strong> <span>{names[k]}</span></div>)}
 <span className="mq-mark-y top">{money(maxY)}</span><span className="mq-mark-y mid">{money(t.annual)}</span><span className="mq-mark-y low">0</span><span className="mq-mark-x left">0</span><span className="mq-mark-x mid">{t.saturation}</span><span className="mq-mark-x right">100</span>
 {[...groups].map(([id,g])=>{
   const n=g.items.length;
   return <Popover key={id} trigger={['hover','focus']} placement="top" destroyOnHidden
     content={<div className="mq-preview">{g.items.slice(0,4).map(item=><PointInfo key={item.id} item={item}/>)}
       <small>点击查看{n>4?'全部 '+n+' 项':'详情'}</small></div>}>
     <button className={'mq-dot '+(n>1?'mq-group ':'')+(g.items[0].status==='estimated'?'mq-estimated':'')}
       style={{left:(g.x/n)+'%',bottom:(g.y/n)+'%'}} aria-label={n===1?g.items[0].title:'查看聚类 '+n+' 项'}
       onClick={()=>{close();setCluster(g.items.map(i=>i.id))}}>{n>1?n:<span/>}</button>
   </Popover>
 })}
 </div></div></div><div className="mq-caption"><span>{loading||reading?'正在读取评估…':points.length?points.length+' 条：AI估算 '+points.filter(i=>i.status==='estimated').length+' / 人工或已有依据 '+points.filter(i=>i.status==='assessed').length:'待AI估算的项目在下方队列，非商业另列；没有估算不放零点。'}</span><b>相对竞争压力 →</b></div></div>
 {!points.length&&visible.some(r=>r.y&&!r.x)&&<div className="mq-audit"><div className="mq-line"><h3>有年营收假设，待核市场饱和度</h3><small>{visible.filter(r=>r.y&&!r.x).length} 条</small></div>{visible.filter(r=>r.y&&!r.x).slice(0,3).map(r=><button key={r.id} onClick={()=>choose(r)}>{r.title}　<b>{money(r.y!.value)} / 年</b></button>)}<button onClick={()=>{setFilter('缺饱和度');setPage(1);close()}}>查看全部待核 →</button></div>}
 <details className="mq-method"><summary>坐标怎么算？</summary><p>饱和度是 0–100 的比较指标，不是市场占有率。人工评估须说明同一行业/地区/时间的竞品供给、付费需求与获客拥挤程度；没有依据就留空。AI以直接竞品、头部覆盖、替代品、获客拥挤四维各0–25估算。未知维度12.5是中性先验、区间0–25，不当实测；历史定性竞争仅作线索。</p><p>纵轴是人民币年营收天花板：例如月订单数 × 客单价 × 12，或原记录中可复核的成熟年流水假设，不使用净利、时薪或总分。分界设置只改变展示；两轴各半屏线性缩放，右端/顶端代表当前范围。</p></details>
 <Modal centered open={cluster.length>0} footer={null} onCancel={close}
   title={cluster.length>1?'相近坐标 · '+cluster.length+' 项':'项目概览'}>
   <div className="mq-members" aria-label="聚类成员">
     {visible.filter(r=>cluster.includes(r.id)).map(r=><button key={r.id} onClick={()=>choose(r)}>
       <PointInfo item={r}/>查看评估依据 →
     </button>)}
   </div>
 </Modal>
 {sel&&<aside ref={inspector} className="mq-inspect" aria-label="评估详情"><div className="mq-line"><small>{sel.type} / {bucket(sel)}{quadrant(sel,t)?' / '+quadrant(sel,t):''}</small><button onClick={close} aria-label="关闭评估详情">×</button></div><h3>{sel.title}</h3>{sel.status!=='assessed'&&<p>{sel.reason}</p>}{sel.status!=='not_applicable'&&<div className="mq-axes"><Evidence axis={sel.x} label="市场饱和度"/><Evidence axis={sel.y} label="年营收天花板" annual/></div>}
 {sel.estimate&&<div className="mq-evidence"><b>AI估算记录（非主人审核）</b><p>来源记录：{sel.estimate.kind}:{sel.estimate.id} · 版本 {sel.estimate.input_version.slice(0,8)}</p>{sel.estimate.dimensions&&<p>{Object.entries(sel.estimate.dimensions).map(([k,v])=>({direct_competitors:'直接竞品',leader_coverage:'头部覆盖',substitutes:'替代品',acquisition_crowding:'获客拥挤'}[k]||k)+' '+v+(sel.estimate!.missing_dimensions.includes(k)?'（未知先验）':'')).join(' · ')}</p>}</div>}
 {sel.competitionHint&&sel.status!=='not_applicable'&&<div className="mq-evidence"><b>历史竞争线索：{sel.competitionHint.label}（不是坐标）</b><p>{sel.competitionHint.basis}</p><small>{sel.competitionHint.source}</small>{sel.competitionHint.urls.map((u,i)=><a key={u} href={u} target="_blank" rel="noreferrer">依据 {i+1} ↗</a>)}</div>}
 <div className="mq-tools"><button className="mq-primary" onClick={()=>onOpen(sel.id)}>打开原详情 →</button>{access&&<button onClick={()=>{setEdit(v=>!v);setSettings(false);setIssue('')}}>人工修订</button>}</div>
 {edit&&<form key={sel.id+':'+(fix?.revision||0)} className="mq-form" onSubmit={submit}><label>状态<select name="status" defaultValue={fix?.status||(sel.status==='estimated'?'assessed':sel.status)}><option value="pending">待补证</option><option value="assessed">已评估</option><option value="not_applicable">不适用</option></select></label><label>饱和度 0–100<input type="number" name="saturation" min={0} max={100} step="any" defaultValue={suggest(sel.x)} placeholder="未知请留空"/></label><label>年营收天花板，人民币元<input type="number" name="annual" min={0} max={1e12} step="any" defaultValue={suggest(sel.y)} placeholder="未知请留空"/></label><label>置信度<select name="confidence" defaultValue={fix?.confidence||'low'}><option value="low">低</option><option value="medium">中</option><option value="high">高</option></select></label><label>证据网址，每行一个 HTTPS 地址<textarea name="sources" defaultValue={fix?.sources.join('\n')||sel.estimate?.sources.filter(s=>s.startsWith('https://')).join('\n')||''}/></label><label>评估依据或不适用原因<textarea name="basis" required maxLength={1200} defaultValue={fix?.basis||sel.estimate?.basis||''} placeholder="记录可核来源、市场范围或收入测算公式"/></label><button disabled={saving}>保存人工评估</button></form>}</aside>}
 <div className="mq-index"><div className="mq-line"><h3>条目与证据</h3><small>点条目查看原值、依据和详情</small></div>{visible.slice((pos-1)*8,pos*8).map(r=><button key={r.id} className="mq-row" aria-pressed={r.id===chosen} onClick={()=>choose(r)}><span><b>{r.title}</b><small>{r.type} · {bucket(r)}{r.reviewed?' · 人工修订':r.estimate?' · AI待复核':r.status==='pending'?' · 待AI估算':''}</small></span><span>{r.y?money(r.y.value)+'/年':r.x?'饱和度 '+r.x.value:'查看' } ›</span></button>)}{!visible.length&&<p role="status">{reading||loading?'正在读取…':'没有符合条件的条目'}</p>}<div className="mq-tools"><button aria-label="上一页条目" disabled={pos===1} onClick={()=>setPage(pos-1)}>上一页</button><span>{pos} / {pages}</span><button aria-label="下一页条目" disabled={pos===pages} onClick={()=>setPage(pos+1)}>下一页</button></div></div>
 </section>;
}
