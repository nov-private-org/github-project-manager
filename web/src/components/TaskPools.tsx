import {useCallback,useEffect,useState} from 'react'
import {Alert,Button,Checkbox,Drawer,Empty,Popconfirm,Tag} from 'antd'
import {SyncOutlined,SendOutlined} from '@ant-design/icons'
import GlobalHeader from './GlobalHeader'
import CaseRadar from './CaseRadar'
import './TaskPools.css'

type Job={id:string;title:string;kind:string;route:string;status:string;created:string;question:string
  note?:string;archive?:string;result?:string;tokens?:number;usage?:string;remaining?:number;seat?:number
  sources?:string[];evidence:{url:string;title:string}[]}
type Meter={left:number;limit:number;unit:string;balance:number;credits?:number;at:number;window:string;missing?:number}
type Board={alerts:{id:string;message:string}[];pools:Record<string,{name:string;question:string}>;jobs:Job[];error:string;busy:boolean
  channels:{id:string;name:string;enabled:boolean;note:string;used:number;meter?:Meter;state:string}[]
  plan:null|{kinds:string[];routes:string[]};link:string}
const boot='请将 nov-private-org/competitor-flow 主分支 docs/dot-research.md 中的任务池规则加入你已有的空闲检查。读取 codex/dot-pool 分支的 pool.json，有空闲时只派给六代理中的一个，不新增收费或并发。先确认能持久接入并完成首单，无法持续执行时明确说明。'
function change(items:string[],id:string){return items.includes(id)?items.filter(x=>x!==id):[...items,id]}
export default function TaskPools({ embedded = false, active = true }: { embedded?: boolean; active?: boolean }) {
  const [board,setBoard]=useState<Board>()
  const [kinds,setKinds]=useState<string[]>([])
  const [routes,setRoutes]=useState<string[]>([])
  const [job,setJob]=useState<Job>()
  const [loading,setLoading]=useState('')
  const [notice,setNotice]=useState('')
  const [error,setError]=useState('')
  const refresh=useCallback(async(action:string,values:object={})=>{
    setLoading(action);setError('');setNotice('')
    try{
      const response=await fetch('/api/task-pools',{method:'POST',headers:{'x-repo-board':'1','Content-Type':'application/json'},body:JSON.stringify({action,...values})})
      const data=await response.json()
      if(!response.ok)throw Error(data.error||'请求失败')
      setBoard(data)
      if(action==='daily')setNotice('持续生产已开启。每小时检查新材料，未完成的池会跳过。')
      if(action==='send')setNotice('已检查选中的任务池。相同材料或在途任务会跳过，请查看下方记录。')
      if(action==='pause')setNotice('已停止持续生产。已发布给 Dot 的任务仍可回收。')
    }catch(e){setError(e instanceof Error?e.message:'加载失败')}
    finally{setLoading('')}
  },[])
  useEffect(()=>{document.title=embedded?'创业雷达 · GitHub Project Manager':'任务池 · GitHub Project Manager';if(active&&!board)void refresh('list')},[refresh,embedded,active,board])
  useEffect(()=>{
    if(!board||loading||!active)return
    const timer=setTimeout(()=>{
      if(document.visibilityState==='visible')void refresh('list')
    },board.busy?4000:120000)
    return ()=>clearTimeout(timer)
  },[board,loading,refresh,active])
  const label=(id:string)=>board?.channels.find(c=>c.id===id)?.name||id
  const names=(ids:string[])=>ids.map(id=>board?.pools[id]?.name||label(id)).join('、')
  const disabled=!routes.length||!kinds.length||!!loading||board?.busy||routes.some(r=>!board?.channels.some(c=>c.enabled&&c.id===r))
  return <>{!embedded&&<GlobalHeader current="radar"/>}<main className="tp">
    {!embedded&&<div className="tp-topline"><h1>任务池</h1><Button onClick={()=>refresh('sync')} disabled={!!loading} icon={<SyncOutlined spin={loading==='sync'}/>}>同步 GitHub</Button></div>}
    <p>选择调研方向和执行渠道。模型按勾选顺序优先使用，达到保留线后切换。混合派发时，Dot 最多保留一条在途任务。</p>
    <CaseRadar/>
    {board?.busy&&<Alert type="info" message="正在处理任务，完成后将自动更新"/>}
    {error&&<Alert type="error" showIcon message={error} action={<Button onClick={()=>refresh('list')}>刷新</Button>}/>}
    {notice&&<Alert type="success" message={notice}/>}
    {board?.error&&<Alert type="warning" message={board.error}/>}
    {board&&<>
      {board.alerts.length>0&&board.channels.filter(c=>c.enabled&&c.id!=='dot').every(c=>c.state==='保留一半')&&<Alert type="warning" showIcon message="所有已启用模型都到达半额保留线。请逐个选择是否继续。"/>}
      {board.alerts.map(a=><Alert key={a.id} type="warning" showIcon message={a.message}/>)}
      {board.jobs.some(j=>j.status==='等待额度')&&<Alert type="warning" message="部分任务没有可用额度，已保留。可放行下半程或在执行记录中改派。"/>}
      <section><h2>免费额度 <small>用到一半自动切换 · 仅限已选渠道</small><Button style={{marginLeft:'auto'}} size="small" disabled={!!loading} onClick={()=>refresh('sync')}>核对余量</Button></h2>
        <div className="tp-grid">{board.channels.filter(c=>c.id!=='dot').map(c=>{
          const m=c.meter
          return <div className="tp-meter" key={c.id}><b>{c.name}</b>　<Tag color={c.state==='保留一半'?'orange':'default'}>{c.state|| (c.enabled?'待核对':'未开放')}</Tag>
            {m?<><p>估余 {m.left.toLocaleString()} / {m.limit.toLocaleString()} {m.unit}</p>
            <progress max={m.limit} value={m.left}/>
            <small>{m.credits?'积分 '+m.balance+'/'+m.credits+' · 24 小时估算，缺测 '+(m.missing||0)+' 笔':'账户共 '+m.balance+' 魔粒 · 按奖励日保守估算'}<br/>{new Date(m.at).toLocaleString()}</small>
            {c.state==='保留一半'&&c.enabled&&<Popconfirm title="允许本渠道使用剩余一半并继续待办？" description="魔搭到奖励过期，WorkBuddy 到北京时间午夜。仍只用免费模型。" onConfirm={()=>refresh('permit',{route:c.id,window:m.window})}><Button disabled={!!loading} size="small">本周期继续使用</Button></Popconfirm>}
            {c.state==='已放行'&&<Button disabled={!!loading} size="small" onClick={()=>refresh('reserve',{route:c.id})}>恢复一半保留线</Button>}</>:<small>{c.note}</small>}
          </div>})}</div></section>
      {board.plan&&<div className="tp-plan"><div><b>持续生产中</b>　{names(board.plan.kinds)} → {names(board.plan.routes)}</div><Button disabled={!!loading} onClick={()=>refresh('pause')}>暂停持续生产</Button></div>}
      <section><h2>生产任务 <small>已选 {kinds.length} 个池</small></h2>
        <div className="tp-grid">{Object.entries(board.pools).map(([id,p])=><label className={kinds.includes(id)?'chosen':''} key={id}>
          <Checkbox checked={kinds.includes(id)} onChange={()=>setKinds(change(kinds,id))}/><span><b>{p.name}</b><small>{p.question}</small></span></label>)}</div>
        <h2>派发渠道 <small>按勾选顺序 · 不自动转付费</small></h2>
        <div className="tp-grid">{board.channels.map(c=><label key={c.id} className={!c.enabled?'locked':routes.includes(c.id)?'chosen':''}>
          <Checkbox checked={routes.includes(c.id)} disabled={!c.enabled} onChange={()=>setRoutes(change(routes,c.id))}/>
          <span><b>{routes.includes(c.id)?(routes.indexOf(c.id)+1)+' · ':''}{c.name}</b><small>{c.note}{c.used?' · 今日 '+c.used+' 次':''}</small></span></label>)}</div>
        {routes.includes('dot')&&<details open><summary>贾维斯首次接入 · 复制给云端 Dot</summary><p>{boot}</p><Button size="small" onClick={async()=>{try{await navigator.clipboard.writeText(boot);setNotice('已复制接入指令')}catch{setError('请选中上方接入指令复制')}}}>复制接入指令</Button></details>}
        <div className="tp-actions"><small>公开 GitHub 发布记录与问题帖 · 每池一条 · 持续计划立即运行，每小时检查新材料，替换原计划</small>
          <Button disabled={disabled} loading={loading==='daily'} onClick={()=>refresh('daily',{kinds,routes})}>持续生产并派发</Button>
          <Button type="primary" disabled={disabled} loading={loading==='send'} onClick={()=>refresh('send',{kinds,routes})} icon={<SendOutlined/>}>派发一次</Button></div>
      </section>
      <section><h2>执行记录 <small>{board.jobs.length} 条</small><a href={board.link} target="_blank" rel="noreferrer">GitHub 共享队列 ↗</a></h2>
        {!board.jobs.length&&<Empty description="尚未派发任务"/>}
        {board.jobs.map(j=><button key={j.id} className="tp-row" onClick={()=>setJob(j)}><span><b>{board.pools[j.kind]?.name} · {j.title}</b>
          <small>{new Date(j.created).toLocaleString()}　{label(j.route)} {j.seat?'· 代理 '+j.seat:''}　{j.usage||j.note} {j.tokens?'· '+j.tokens+' tokens':''}</small></span>
          <Tag color={j.result?'green':j.status==='已停止'?'red':'blue'}>{j.status}</Tag></button>)}
      </section>
    </>}
    <Drawer open={!!job} onClose={()=>setJob(undefined)} title={job?.title} width="min(560px,100vw)">
      {job&&<><Tag>{label(job.route)}</Tag>{job.status} · {job.usage||'暂无计量'}{job.remaining!=null?' · 估余 '+job.remaining+(job.route==='modelscope'?' 魔粒':' tokens'):''}
        <p>{job.question}</p><p style={{whiteSpace:'pre-wrap',overflowWrap:'anywhere'}}>{job.result||job.note||'等待结果'}</p>
        {['待领取','待同步','排队中','等待额度','已停止'].includes(job.status)&&<Button disabled={!!loading} onClick={()=>{setJob(undefined);void refresh('cancel',{id:job.id})}}>撤回任务</Button>}
        {['等待额度','已停止','已取消'].includes(job.status)&&<div><h3>重新派发</h3>{board?.channels.filter(c=>c.enabled).map(c=><Button key={c.id} disabled={!!loading} onClick={()=>{setJob(undefined);void refresh('reassign',{id:job.id,route:c.id})}}>{c.name}</Button>)}</div>}
        <h3>调研来源</h3>{[...new Set([...job.evidence.map(e=>e.url),...job.sources||[]])].filter(u=>/^https:\/\//.test(u)).map(url=><p key={url}><a href={url} rel="noreferrer" target="_blank">{job.evidence.find(e=>e.url===url)?.title||url}</a></p>)}
        {job.archive&&<a href={job.archive} target="_blank" rel="noreferrer">查看 GitHub 归档 ↗</a>}</>}
    </Drawer>
  </main></>
}
