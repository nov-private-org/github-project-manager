import { useEffect, useRef, useState } from 'react';
import { Button, Empty, InputNumber, Modal, Select, Spin } from 'antd';
import { api } from '../api';
import { useBoard } from '../store';
import type { GraphNode, GraphNodeStatus, PlanData, PlanTrack } from '../types';
import { budget, closed, daily, localDay, shift, tasksFor, type Task } from './planning';
import './planner.css';
import Evening from './Evening';

const tracks = { ai: 'AI', finance: '财经', other: '其他' };
const statuses = { todo: '未开始', doing: '进行中', done: '已完成', skipped: '跳过', blocked: '阻塞' };
const options = (o: Record<string,string>) => Object.entries(o).map(([value,label]) => ({value,label}));
const id = (t: Task) => JSON.stringify([t.snapshot,t.key]);
const mins = (n: GraphNode) => n.minutes == null ? '未估时' : n.minutes + ' 分钟';
const badge = (t: Task) => <span className={'pl-tag '+t.track}>{tracks[t.track]}</span>;
type Changes = Partial<Record<'planDate'|'minutes'|'track'|'status',string|number|null>>;

function DraftLink() {
  return <Button href="http://127.0.0.1:8944/" target="_blank" rel="noreferrer">八仙备稿台 · 本机</Button>;
}

function Editor({task:t,busy,save,close}: {task:Task; busy:boolean; save:(v:Changes)=>void; close:()=>void}) {
  const [date,setDate] = useState(t.n.planDate);
  const [minutes,setMinutes] = useState<number|null>(t.n.minutes ?? null);
  const [track,setTrack] = useState(t.track);
  const [status,setStatus] = useState(t.n.status || 'todo');
  return <Modal open title={t.title} onCancel={close} confirmLoading={busy} okText="保存" cancelText="取消"
    onOk={()=>save({planDate:date ?? null, minutes, track, status})}>
    <div className="pl-edit">
      <small>{t.snapshot} · 原计划 {t.n.time || '待定'}</small>
      {t.needs.length>0 && <p>等待完成：{t.needs.join('、')}</p>}
      {track === 'finance' && <DraftLink/>}
      {t.n.sop && <p>{t.n.sop}</p>}
      {t.n.output && <p>完成标准：{t.n.output}</p>}
      {t.n.needs && <p>需要提供：{t.n.needs}</p>}
      {t.n.note && <p>备注：{t.n.note}</p>}
      <div className="pl-flex">
        <label>个人安排日期<input type="date" value={date ?? t.day} onChange={e=>setDate(e.target.value)}/></label>
        <Button onClick={()=>setDate('')}>取消排期</Button>
        <Button onClick={()=>setDate(undefined)}>跟随原计划</Button>
      </div>
      <small>{date===undefined?'跟随原计划，D 标记需有项目起始日':date?'仅调整本次个人安排':'未排期'}</small>
      <div className="pl-fields">
        <label>赛道<Select value={track} options={options(tracks)} onChange={v=>setTrack(v as PlanTrack)}/></label>
        <label>个人用时（分钟）<InputNumber min={0} max={1440} precision={0} value={minutes} onChange={setMinutes}/></label>
        <label>状态<Select value={status} options={options(statuses)} onChange={v=>setStatus(v as GraphNodeStatus)}/></label>
      </div>
    </div>
  </Modal>
}

export default function Planner() {
  const [full,setFull]=useState(false);
  return full ? <FullPlanner back={()=>setFull(false)}/> : <Evening all={()=>setFull(true)}/>;
}

function FullPlanner({back}:{back:()=>void}) {
  const [data,setData] = useState<PlanData>();
  const [today,setToday] = useState(localDay);
  const [week,setWeek] = useState(false);
  const [offset,setOffset] = useState(0);
  const [scope,setScope] = useState<string>();
  const [editing,setEditing] = useState<Task>();
  const [undo,setUndo] = useState<{task:Task;changes:Changes}>();
  const [busy,setBusy] = useState(false);
  const [error,setError] = useState('');
  const [refresh,setRefresh] = useState(0);
  const revision = useRef(0);
  useEffect(()=>{
    const clock = setInterval(()=>setToday(localDay()),30000);
    return ()=>clearInterval(clock);
  },[]);
  useEffect(()=>{
    const version=++revision.current;
    let timer: ReturnType<typeof setTimeout>;
    async function read(attempt=0) {
      try {
        const d=await api.plan();
        if(version!==revision.current) return;
        setData(d);setError('');
        setScope(s=>s && Object.hasOwn(d.snapshots,s)?s:undefined);
        if((d.stale || d.pending) && attempt<4) timer=setTimeout(()=>read(attempt+1),3000);
      } catch(e) { if(version===revision.current) setError((e as Error).message); }
    }
    read();
    return ()=>{clearTimeout(timer);revision.current++};
  },[refresh]);

  async function change(t:Task, changes:Changes, restoring=false) {
    if(busy) return;
    const before:Changes={};
    for(const k of Object.keys(changes) as (keyof Changes)[]) before[k]=t.n[k] ?? null;
    revision.current++;
    setBusy(true);
    try {
      const result=await api.updatePlan(t.snapshot,t.key,changes);
      setData(result);setEditing(undefined);setError('');
      setUndo(restoring?undefined:{task:t,changes:before});
      if(result.pending) setRefresh(x=>x+1);
    } catch(e){setError((e as Error).message);setEditing(undefined)}
    finally{setBusy(false)}
  }
  const retry=<Button disabled={busy} onClick={()=>setRefresh(x=>x+1)}>刷新</Button>;
  if(!data) return <div className="pl-center"><Button onClick={back}>返回今晚</Button>{error?<>{error} {retry}</>:<Spin/>}</div>;
  const all=tasksFor(data);
  const tasks=all.filter(t=>!scope||t.snapshot===scope);
  const days=Array.from({length:7},(_,j)=>shift(today,offset+j));
  const ready=daily(tasks,today), lead=ready[0];
  const waiting=tasks.filter(t=>!closed(t.n)&&t.blocked);
  const backlog=tasks.filter(t=>!t.day&&!closed(t.n)&&!t.blocked&&t.n.status!=='doing');
  const totals=budget(tasks,days[0],days[6]), combined=totals.ai+totals.finance;
  const ai=combined?Math.round(totals.ai/combined*100):0;
  const visible=tasks.filter(t=>t.day && t.day<=days[6] && t.end>=days[0]);
  const status=(t:Task)=>closed(t.n)?statuses[t.n.status!]:t.blocked?'待解锁':t.end && t.end<today?'已逾期':statuses[t.n.status||'todo'];
  const line=(t:Task)=><button type="button" key={id(t)} className="pl-line" onClick={()=>setEditing(t)}>
    {badge(t)}<span>{t.title}<small>{t.snapshot}{t.needs.length?' · 等待 '+t.needs.join('、'):''}</small></span>
    <small>{status(t)} · {mins(t.n)}</small></button>;
  const list=(label:string,rows:Task[])=>rows.length>0 && <details><summary>{label} · {rows.length}</summary>{rows.map(line)}</details>;
  const showWeek=()=>{setOffset(0);setWeek(true)};
  return <div className="pl-root"><main>
    <div className="pl-flex">
      <Button onClick={back}>返回今晚</Button>
      <div className="pl-tabs"><button aria-pressed={!week} onClick={()=>setWeek(false)}>今天</button>
        <button aria-pressed={week} onClick={showWeek}>本周甘特</button></div>
      <DraftLink/>
      <Select allowClear placeholder="全部流程" value={scope} onChange={setScope} style={{width:190}}
        options={[...new Set(all.map(t=>t.snapshot))].map(value=>({value,label:value}))}/>
      <small>{data.pending?'已存服务端，待同步 GitHub':data.stale?'正在核对远端快照':'图库数据'}</small>{retry}
    </div>
    {error&&<p role="alert">保存或读取失败 · {error}，请刷新后重试。</p>}
    {undo&&<div className="pl-undo" role="status">已更新 · {undo.task.title} <Button size="small" disabled={busy} onClick={()=>change(undo.task,undo.changes,true)}>撤销</Button></div>}
    {!week?<section key="today">
      <h1>今天 <small>{today}</small></h1>
      <small>可推进 {ready.length} 项 · 已估时 {ready.reduce((m,t)=>m+(t.n.minutes||0),0)} 分钟 · {ready.filter(t=>t.n.minutes==null).length} 项未估时</small>
      {lead?<div className="pl-card">
        <div className="pl-flex">{badge(lead)}<small>{lead.snapshot} · {status(lead)} · {mins(lead.n)}</small></div>
        <h2>{lead.title}</h2>
        <p>{lead.n.sop || lead.n.note || lead.n.phase}</p>
        {lead.n.needs&&<p>需要提供：{lead.n.needs}</p>}
        {lead.n.output&&<><b>完成标准</b><p>{lead.n.output}</p></>}
        <div className="pl-flex">
          <Button type="primary" disabled={busy} onClick={()=>change(lead,{status:'done'})}>完成这项 ✓</Button>
          <Button disabled={busy} onClick={()=>change(lead,{planDate:shift(today,1)})}>移到明天</Button>
          <Button onClick={()=>setEditing(lead)}>调整</Button>
        </div>
      </div>:<Empty description="今天暂无可直接推进的任务"><Button onClick={showWeek}>安排本周</Button></Empty>}
      {ready.length>1&&<><h3>接下来</h3>{ready.slice(1,4).map(line)}</>}
      {list('其余可推进任务',ready.slice(4))}
      {list('等待前序或解除阻塞',waiting)}
      {list('未排期',backlog)}
    </section>:<section key="week">
      <div className="pl-flex"><h1>{offset===0?'未来七天':days[0]+' 起'}</h1>
        <Button onClick={()=>setOffset(offset-7)}>前七天</Button><Button onClick={showWeek}>回今天</Button>
        <Button onClick={()=>setOffset(offset+7)}>后七天</Button></div>
      <div className="pl-flex"><b>AI {totals.ai} 分钟　财经 {totals.finance} 分钟</b>
        <small>{combined?ai+'% / '+(100-ai)+'%':'暂无可计算用时'}　目标 70% / 30%</small></div>
      <div className={combined?"pl-meter":"pl-meter empty"}><div style={{width:ai+'%'}}/></div>
      <small>按开始日计入一次，跳过项不计。其他 {totals.other} 分钟、未估时 {totals.missing} 项不计入比例。点任务名编辑，点空格改期。</small>
      <div className="pl-scroll"><div className="pl-grid">
        <div className="pl-name">任务 · {visible.length}</div>
        {days.map(d=><div key={d} className="pl-day">{d===today?'今天':'周'+'日一二三四五六'[new Date(d+'T12:00:00').getDay()]}<small>{d.slice(5)}</small></div>)}
        {visible.map(t=><div key={id(t)} className="pl-row">
          <button className="pl-name" onClick={()=>setEditing(t)}>{badge(t)}<span>{t.title}<small>{t.snapshot} · {status(t)}</small></span></button>
          {days.map(d=>{
            const here=d>=t.day&&d<=t.end;
            return <button key={d} className={'pl-day '+(d===today?'pl-now':'')} disabled={busy}
              aria-label={t.title+' '+(here?'查看 ':'移到 ')+d}
              onClick={()=>here?setEditing(t):change(t,{planDate:d})}>
              {here&&<span className={'pl-tag '+t.track}>{closed(t.n)?status(t):d===t.day?mins(t.n):'持续'}</span>}
            </button>
          })}
        </div>)}
      </div></div>
      {!visible.length&&<p>这七天还没有排期。展开下方任务，选择个人安排日期。</p>}
      {list('未排期',tasks.filter(t=>!t.day&&!closed(t.n)))}
      {list('已完成或跳过的未排期任务',tasks.filter(t=>!t.day&&closed(t.n)))}
      {list('其他日期的未完成任务',tasks.filter(t=>t.day&&!visible.includes(t)&&!closed(t.n)))}
    </section>}
    <Button type="link" onClick={()=>useBoard.getState().setView('graph')}>到图库添加任务或编辑 SOP →</Button>
    {editing&&<Editor task={editing} busy={busy} close={()=>setEditing(undefined)} save={changes=>change(editing,changes)}/>}
  </main></div>
}
