import {useEffect,useState} from 'react'
import {Button,Empty,Input,Spin} from 'antd'
import {PlayCircleOutlined,SearchOutlined,SyncOutlined} from '@ant-design/icons'
import './Ideas.css'

type Request=<T>(action:string,params:object)=>Promise<T>
type Outcome={route:string;title:string;summary:string;next:string;ids:number[]}
type Usage={prompt_tokens:number;completion_tokens:number;total_tokens:number}
type Research={title:string;summary:string;next?:string;meter?:string;queries?:string[];usage?:Usage[];report:string}
type Transfer={stage:string;videoId?:string;result?:string;usage?:string;sources?:string[]}
type Rule={id:string;title:string;rule:string;source:string;use:string}
type Verify={state:string;due:number;overdue:boolean;at?:number;note?:string}
type Idea={id:number;key:string;at:number;title:string;lesson:string;detail:string;route?:string;tags?:string[];outcomes:Outcome[];research?:Research;
  verify?:Verify;
  videos:{transfer?:Transfer;title?:string;url:string;method?:string;summary?:string}[]}
type State={transfers?:(Transfer&{url:string})[];ideas?:Idea[];tracks?:string[];rules?:Rule[];verifyConfig?:{hours:number;cap:number;active:number};time?:string;running?:boolean;starting?:boolean;pending?:number;step?:string;offline?:boolean;failed?:boolean;errorDetail?:string;queued?:boolean;
  recent?:{at:number;kind:string;stage:string;active?:boolean;text?:string}[]}

export function Preview({url,request}:{url:string;request:Request}){
  const [src,set]=useState('')
  const [busy,wait]=useState(false)
  const [failed,fail]=useState(false)
  if(!/^https:\/\/(www\.bilibili\.com|b23\.tv|www\.douyin\.com|v\.douyin\.com)\//.test(url))return null
  async function play(){
    wait(true);fail(false)
    try{const r=await request<{id:string}>('preview',{url});set('/video-preview/'+r.id)}
    catch{fail(true)}finally{wait(false)}
  }
  return <div className="ia-watch">{src?<><video src={src} playsInline controls autoPlay preload="metadata" onError={()=>{fail(true);set('')}}/>
    <Button type="link" onClick={()=>set('')}>收起播放器</Button></>:<Button loading={busy} icon={<PlayCircleOutlined/>} onClick={play}>{failed?'重试播放':'播放原视频'}</Button>}
    {failed&&<span>暂时无法播放，<a href={url} target="_blank" rel="noreferrer">打开原作 ↗</a></span>}</div>
}
function Text({text}:{text:string}){
 return <div className="ia-text">{text.split(/(https:\/\/[^\s|）)，；。]+)/g).map((s,i)=>s.startsWith('https://')?<a key={i} href={s} target="_blank" rel="noreferrer">来源 ↗</a>:s)}</div>
}
function Steps({idea:i}:{idea:Idea}){
  const r=i.research
  const stages=[
    ['收集',new Date(i.at).toLocaleString('zh-CN')+' 蒸馏入库','已记录'],
    ['解析',i.videos.map(v=>v.method||'未取得素材').join(' · ')||'文字或图片',i.videos.some(v=>!v.method||/抽帧|首图/.test(v.method))?'材料有限':'已整理'],
    ['调研',r?.meter||r?.title||'尚无独立调研回执',r?'已有材料':'未记录'],
    ['落地',i.outcomes.map(o=>o.route).join(' / ')||i.route||'已保存蒸馏结果',i.outcomes.length?'已有草案':'已归档']
  ]
  return <div className="ia-steps">{stages.map(([name,note,state],j)=><div key={name}>
    <b>{j+1}　{name}</b><small>{state}</small><p>{note}</p>
    {j===2&&r?.usage?.map((u,k)=><p key={k}>{['发起检索','分析并归档','确认写入'][k]} · 输入 {u.prompt_tokens} / 输出 {u.completion_tokens}</p>)}
    {j===2&&r?.queries?.map(q=><p key={q}>检索 · {q}</p>)}
  </div>)}<small>无回执的节点用量未知。历史记录只展示已验证状态。</small></div>
}

/* 自动整理状态卡：常驻灵感中心顶部，不属于某个页签 */
export function FlowStatus({request}:{request:Request}){
  const [data,set]=useState<State>()
  const [checking,setChecking]=useState(false)
  async function checkNow(){
    if(checking)return
    setChecking(true)
    try{const d=await request<State>('inboxCheck',{});set(d)}catch{}finally{setChecking(false)}
  }
  useEffect(()=>{
    let live=true,timer:number
    async function refresh(){
      try{const d=await request<State>('inboxStatus',{});if(live)set(d)}
      catch{}finally{if(live)timer=window.setTimeout(refresh,5000)}
    }
    void refresh()
    return ()=>{live=false;clearTimeout(timer)}
  },[request])
  if(!data)return null
  const waiting=Math.max(0,data.pending??0)
  const busy=data.running||checking||data.starting||data.queued
  const title=data.running?'正在自动整理新素材':busy?'已触发自动整理，后台启动中':data.failed?'上次整理未跑完，已安排自动重试':waiting>0?'新素材已排队，后台自动整理':'新素材已自动整理'
  const note=data.running?(data.step||'正在分析素材'):busy?'后台收件箱正在启动，无需手动操作':data.failed?'后台每 5 分钟自动重试；偶发失败会自动拆开逐条处理，不影响其它素材。':waiting>0?'后台每 5 分钟自动执行，无需手动操作':`最近检查完成于 ${data.time?.replace('T',' ')||'—'}`
  return <div className="ia-live ia-flow-status">
    <div className="ia-live-head">
      <div className="ia-live-status">
        <span className={'ia-live-dot'+(busy?' is-busy':data.failed?' is-warn':'')} aria-hidden="true"/>
        <div><b>灵感自动整理 · {title}</b><p>{note}</p></div>
      </div>
      <Button size="small" icon={<SyncOutlined spin={busy}/>} loading={checking} disabled={data.running} onClick={checkNow}>{busy?'处理中':'立即检查'}</Button>
    </div>
    {data.offline&&<p className="ia-live-note">Mac 暂未连接，当前显示上次同步结果；新增群消息待 Mac 上线后继续自动处理。</p>}
    {data.failed&&data.errorDetail&&<p className="ia-live-note">上次中断信息：{data.errorDetail}</p>}
    {!!data.transfers?.length&&<details className="ia-queue-details"><summary>云端视频接力进度（{data.transfers.length}）</summary>
      {data.transfers.map(t=><p key={t.url}>{t.stage}　<a href={t.url} target="_blank" rel="noreferrer">原作</a>
        {t.videoId&&<a href={'/video#archive/note/'+encodeURIComponent(t.videoId)}> 查看转写</a>}{t.result&&<Text text={t.result}/>}</p>)}</details>}
  </div>
}

/* 灵感归档：Mac 蒸馏后的笔记，详情同时给出整理流程与落地去向 */
export default function Ideas({request,open,hash,path}:{request:Request;open:(url:string)=>void;hash:string;path:string}){
  const [data,set]=useState<State>(),[error,fail]=useState(false),[q,search]=useState(''),[filter,pick]=useState('全部'),[track,setTrack]=useState('全部')
  useEffect(()=>{
    search('');pick('全部');setTrack('全部')
    let live=true,timer:number
    async function refresh(){
      try{const d=await request<State>('inboxStatus',{});if(live){set(d);fail(!d.ideas)}}
      catch{if(live)fail(true)}
      finally{if(live)timer=window.setTimeout(refresh,30000)}
    }
    void refresh()
    return ()=>{live=false;clearTimeout(timer)}
  },[request])
  const [saving,setSaving]=useState('')
  async function markVerify(key:string,st:string){
    if(saving)return
    setSaving(key)
    try{const d=await request<State>('ideaVerify',{key,state:st});set(d)}catch{}finally{setSaving('')}
  }
  const list=data?.ideas||[],tracks=data?.tracks||[]
  const selected=list.find(i=>i.id===Number(hash.split('/')[1]))
  const shown=list.filter(i=>(filter==='全部'||i.outcomes.some(o=>o.route===filter)||!i.outcomes.length&&i.route===filter)
    &&(track==='全部'||!!i.tags?.includes(track))
    &&[i.id,i.title,i.lesson,i.research?.summary,...(i.tags||[]),...i.outcomes.flatMap(o=>[o.title,o.summary,o.next])].join(' ').toLowerCase().includes(q.trim().toLowerCase()))
  function card(i:Idea){
    const r=i.research
    return <section className="ia-sheet" key={i.key}>
      <div className="ia-row"><a href={path}>← 全部笔记</a></div>
      <h2>#{i.id}　{i.title}</h2>
      {!!i.tags?.length&&<div className="ia-tags">{i.tags.map(t=><span key={t} className="ia-tag">{t}</span>)}</div>}
      <details className="ia-flow-details" open={!i.outcomes.length}><summary>整理流程（收集 → 解析 → 调研 → 落地）</summary><Steps idea={i}/></details>
      {i.outcomes.map(o=><div key={o.title} className="ia-out"><small>{o.route}</small><h3>{o.title}</h3><p>{o.summary}</p><p><b>下一步　</b>{o.next}</p>
        {o.ids.length>1&&<span>相关笔记 {o.ids.map(id=><a key={id} href={path+'/'+id}> #{id} </a>)}</span>}</div>)}
      {!i.outcomes.length&&<p>{i.lesson}</p>}
      {r&&<div className="ia-out"><h3>{r.title}</h3><p>{r.summary}</p>{r.next&&<p>{r.next}</p>}<small>{r.meter}</small>
        <details><summary>调研记录与来源</summary><Text text={r.report}/></details></div>}
      {i.videos.map(v=><div className="ia-out" key={v.url}><b>{v.title||'关联视频'}</b>　<small>{v.method}</small>
        {v.transfer&&<div><b>{v.transfer.stage}</b>　{v.transfer.videoId&&<a href={'/video#archive/note/'+encodeURIComponent(v.transfer.videoId)}>查看转写</a>}
          {v.transfer.result&&<><Text text={v.transfer.result}/><small>{v.transfer.usage}</small>
          {v.transfer.sources?.map((u,j)=><a key={j} href={u} target="_blank" rel="noreferrer"> 来源 {j+1}</a>)}</>}</div>}
        {v.summary&&<p>{v.summary}</p>}<div className="ia-row">{v.method!=='图文首图'&&<><Preview key={v.url} url={v.url} request={request}/><Button onClick={()=>open(v.url)}>去视频提取</Button></>}
        <a href={v.url} target="_blank" rel="noreferrer">打开原作 ↗</a></div></div>)}
      {i.verify&&<div className="ia-verify-row">
        <span className={'ia-verify'+(i.verify.state==='已验证'?' is-ok':i.verify.overdue?' is-overdue':'')}>{i.verify.state}{i.verify.overdue?' · 超过 24 小时':''}</span>
        {['已验证','已归档','待验证'].map(st=><Button key={st} size="small" loading={saving===i.key&&i.verify?.state!==st} type={i.verify?.state===st?'primary':'default'} onClick={()=>markVerify(i.key,st)}>{st}</Button>)}
        <small>期限 {new Date(i.verify.due).toLocaleString('zh-CN')}</small>
      </div>}
      <details open={!i.outcomes.length}><summary>原始蒸馏笔记</summary><Text text={i.detail}/></details>
    </section>
  }
  return <div className="ia">
    <p className="ia-caption">{list.length} 篇笔记　·　{data?.time?.replace('T',' ')||'读取中'} {data?.offline?' · Mac 离线，显示上次同步结果':''}</p>
    {!!data?.rules?.length&&<details className="ia-rules"><summary>判断规则库 · {data.rules.length} 条　·　待验证 {data.verifyConfig?.active??0} / 上限 {data.verifyConfig?.cap??3}</summary>
      {data.rules.map(r=><p key={r.id}><b>{r.id}　{r.title}</b>　{r.rule}　<small>{r.source} · 用于 {r.use}</small></p>)}
      <p><small>每条没落地的灵感 24 小时内只做一件事：写下一个可验证动作并标明已验证或归档。</small></p>
    </details>}
    {error&&<p role="alert">同步暂时不可用，正在重试。</p>}
    {!data&&!error&&<Spin/>}
    {selected?card(selected):hash.includes('/')&&data?<a href={path}>这条笔记尚未同步，返回列表</a>:<>
      <Input allowClear prefix={<SearchOutlined/>} value={q} onChange={e=>search(e.target.value)} placeholder="搜索标题、结论或编号"/>
      <div className="ia-row ia-filters">{['全部','已有项目','新产品','自媒体','先验证'].map(f=><button key={f} aria-pressed={f===filter} onClick={()=>pick(f)}>{f}</button>)}</div>
      {!!tracks.length&&<div className="ia-row ia-filters ia-tracks"><span className="ia-tracks-label">赛道</span>{['全部',...tracks].map(f=><button key={f} aria-pressed={f===track} onClick={()=>setTrack(f)}>{f}</button>)}</div>}
      <div className="ia-list">{shown.map(i=><a href={path+'/'+i.id} key={i.key} className="ia-item">
        <span className="ia-id">#{i.id}</span>
        <span className="ia-body">
          <strong className="ia-title">{i.title}</strong>
          <span className="ia-sub">{i.research?.summary||i.outcomes[0]?.summary||i.lesson}</span>
          {!!i.tags?.length&&<span className="ia-tags">{i.tags.map(t=><span key={t} className="ia-tag">{t}</span>)}</span>}
        </span>
        <span className="ia-meta">
          <small>{i.outcomes.map(o=>o.route).filter((v,k,a)=>a.indexOf(v)===k).join(' / ')||i.route||'已归档'}</small>
          <span>{i.verify?i.verify.state+(i.verify.overdue?'（超时）':'')+' · ':''}{i.videos.length?'▷ '+i.videos.length+' · ':''}{i.research?'有调研 · ':''}{new Date(i.at).toLocaleDateString('zh-CN')}</span>
        </span>
      </a>)}</div>{!shown.length&&data&&!error&&<Empty description="没有匹配的灵感"/>}</>}
  </div>
}
