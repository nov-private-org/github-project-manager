import {createContext, useContext, useEffect, useRef, useState} from 'react'
import {Alert, Button, Checkbox, Drawer, Empty, Input, Pagination, Spin, Typography} from 'antd'
import {ArrowLeftOutlined, ArrowRightOutlined, AudioOutlined, BookOutlined, CalendarOutlined, InfoCircleOutlined, RightOutlined, CheckOutlined, CheckCircleFilled, CloseCircleFilled, ClockCircleOutlined, ExportOutlined, FileTextOutlined, InboxOutlined, LikeOutlined, LinkOutlined, PlayCircleOutlined, PlaySquareOutlined, SearchOutlined, ThunderboltOutlined} from '@ant-design/icons'
import {budgets,percent,remaining,usageMeter} from './video-budget'
import {parseNote} from './video-note'
import {Preview} from './Ideas'
import GlobalHeader from './GlobalHeader'
import './Video.css'

type Item={fromInbox?:boolean;origin?:'panel'|'feishu';id:string;url:string;title:string;author?:string;duration?:number;likes?:number;views?:number}
type CallUsage={device?:"desktop"|"cloud";tokenLimit?:number;creditLimit?:number;at?:number;ok?:boolean;reason?:string;before?:number;after?:number;delta?:number;unit?:string;basis?:string;tokensLeft?:number;stage:string;model:string;input?:number;output?:number;total?:number;cached?:number;credits?:number;ms?:number}
type RecordData={
  previewPart?:{part:number;overview:string;points:{detail:string;quote:string}[]}
  status?:string;progress?:{done:number;total:number;stage:string;model?:string;calls?:number}
  summaryInfo?:{models:string[];sections:number;quotes:number;calls?:number;usage?:CallUsage[];
    origin?:string;selectedChars?:number;sourceChars?:number;extracts?:number;perf?:{ms:number}}
  item:Item;at:number;text?:string;summary?:string;method?:string;saved?:string}
type Mode='text'|'summary'
type Job=RecordData & {status:string;mode:Mode}
type Tab='season'|'parts'|'works'
type Data={id:string;url:string;loading:boolean;complete?:boolean;error?:string;main?:Item;profile?:string;author?:string;collection?:string;rows:Item[];list:Tab;counts:Record<Tab,number>;known:number;page:number;matchCount:number;total?:number;jobs:Job[]}
type Receipt={linked?:number;inspirationId?:string;origin?:string;url:string;receivedAt:number;stage:string;method?:string;title?:string;videoId?:string;done?:boolean;failed?:boolean;blocked?:boolean;retryAt?:number}
type Library={days:{date:string;count:number}[];day:string;archiveTotal:number;today:string;total:number;page:number;rows:(RecordData&{desktop?:boolean;day:string;hasText:boolean;hasSummary:boolean;preview:string;tags?:string[]})[];tracks?:string[];warning?:string;syncing?:boolean;feishu?:Receipt[]}
type Query={page:number;filter:string;sort:'likes'|'views';list?:Tab}
const initial:Query={page:1,filter:'',sort:'likes'}
const running=(j:RecordData)=>['正在转写','正在总结','排队中','正在归档'].includes(j.status||'')
const number=(n?:number)=>n==null?'—':n.toLocaleString('zh-CN')
const origin=(item:Item)=>item.origin==='feishu'?'飞书群聊 · 灵感收件箱':item.fromInbox?'项目面板 · 飞书收录':'项目面板'
const externalSites:Record<string,string>={yt:'YouTube',tt:'TikTok',vm:'Vimeo',dm:'Dailymotion',ig:'Instagram',x:'X',wb:'微博',xhs:'小红书'}
const platform=(item:Item)=>item.id.startsWith('BV')?'B 站':/^\d+$/.test(item.id)?'抖音':externalSites[item.id.split('-')[0]]||'附件'
function duration(n?:number){return n?Math.floor(n/60)+':'+String(n%60).padStart(2,'0'):'—'}
async function request<T>(action:string,params:object):Promise<T>{
  const res=await fetch('/api/video',{method:'POST',headers:{'Content-Type':'application/json','x-repo-board':'1'},body:JSON.stringify({action,...params})})
  if(res.status===401)throw Error('请先回到工作台登录，再打开视频提取。')
  const d=await res.json()
  if(!res.ok)throw Error(d.error||'暂时无法处理')
  return d
}
function Pager({page,count,change}:{page:number;count:number;change:(v:number)=>void}){
  return <div className="vp-pager"><span>共 {count} 条 · 每页 10 条</span>
    <Pagination current={page} total={count} pageSize={10} showSizeChanger={false} showLessItems size="small" onChange={change}/>
  </div>
}
const gateway=location.hostname==='gpm.quads.ltd'?'腾讯云':['127.0.0.1','localhost'].includes(location.hostname)?'本机':'服务端'
type Balance={remaining:number;limit:number}
type Unmetered={at:number;device:'desktop'|'cloud';failed:boolean;cause?:'canceled'|'reasoning-limit';ms?:number}
type SharedLedger={unmetered?:Unmetered[];failedUnmetered?:number;synced:boolean;partial:boolean;syncedAt?:number;spent:number;requests:number;failed:number;missing:number}
type Forecast={minimum:number;buckets:{label:string;samples:number;failed:number;missing:number;unfinished:number;low?:number;high?:number}[]}
type Quota={enabled:boolean;ledger?:SharedLedger;forecast?:Forecast;tracked?:{videos:number;total:number;attempts:number;measured:number};used:number;needed:number;estimated:boolean;asOf?:number;credits?:Balance;tokens?:Balance}
function useBudgetState(){
  const [state,setState]=useState<Quota>()
  const [rows,setRows]=useState<Channel[]>()
  return {state,setState,rows,setRows}
}
const QuotaContext=createContext<ReturnType<typeof useBudgetState>>(null!)
function Spend({rows,video=false}:{rows:CallUsage[];video?:boolean}){
  const {state,rows:channels}=useContext(QuotaContext)
  const wallet=channels?.find(c=>rows[0]?.model.startsWith(c.id+'/'))?.balance
  const values=budgets(rows,state,wallet)
  if(!values.length)return <span className="vp-budget-missing">{video?'整条用量不完整或包含多个模型，见逐次明细':'额度或扣费数据不足，无法估算'}</span>
  return <span className="vp-spend">{values.map(v=><span key={v.label}>
    {v.share&&<>占{v.label} <b>{v.share}</b></>}
    {v.times!=null?<>{v.share?' · ':''}{v.current?'当前':'当时'}约还可{video?'总结':'调用'} <b>{number(v.times)} {video?'条':'次'}</b></>
      :v.share==='0%'?' · 未观测到扣费，次数未知':''}
  </span>)}</span>
}
type CheckResult={model:string;at:number;ok:boolean;before:number;after:number|null;ms:number;tokens?:number;delta?:number;estimate?:number;status?:number;basis?:string}
type Channel={hasKey:boolean;enabled:boolean;connection?:'connected'|'failed';httpStatus?:number;modelCount?:number;today?:{count:number;spent:number};id:string;name:string;unit?:string;models:string[];balance?:number|null;last?:CheckResult;note?:string;link?:string}
function TestResult({result:d,unit,balance}:{result:CheckResult;unit?:string;balance?:number|null}){
  const share=percent(d.delta,d.before)
  const times=d.ok?remaining(balance,d.delta):undefined
  const reason=!d.status?'连接失败':d.status===200?'答案不符':'HTTP '+d.status
  return <>
    <div className="vp-metrics">
      <span className={d.ok?'vp-pass':'vp-fail'}>{d.ok?<CheckCircleFilled/>:<CloseCircleFilled/>}
        {d.ok?'通过':'未通过 · '+reason}</span>
      <span className="vp-time"><ClockCircleOutlined/>耗时 {number(d.ms)} ms</span>
      {d.tokens!=null?<span className="vp-tokens">消耗 {number(d.tokens)} tokens</span>:<span className="vp-unknown">未返回 token 用量</span>}
      <time>{new Date(d.at).toLocaleString('zh-CN',{hour12:false})}</time>
    </div>
    <div>{d.before} → {d.after??'未知'} {unit} · {d.delta==null?'扣费未知':d.delta===0?'未观察到扣费':(d.basis==='流水'?'流水扣除 ':'余额减少 ')+d.delta+' '+unit}
      {share&&<span className="vp-spend"> · 占测试前余额 <b>{share}</b></span>}
      {times!=null?<span className="vp-spend"> · 当前约还能测 <b>{number(times)} 次</b></span>:d.ok?' · 无法估算次数':''}</div>
  </>
}
function ProviderMeter({automatic=false,activity=''}:{automatic?:boolean;activity?:string}){

  const {rows,setRows}=useContext(QuotaContext)
  const [busy,setBusy]=useState('')
  const [error,setError]=useState<{message:string;provider?:string;model?:string}>()
  const [choice,setChoice]=useState<Record<string,string>>({})
  function selected(row:Channel){
    return [choice[row.id],row.last?.model].find(m=>m&&row.models.includes(m))||row.models[0]
  }
  async function check(row?:Channel){
    if(busy)return
    setBusy(row?.id||'balances');setError(undefined)
    try{
      if(!row)setRows(await request<Channel[]>('balances',{}))
      else {
        const last=await request<CheckResult>('probe',{provider:row.id,model:selected(row)})
        setRows(old=>old?.map(c=>c.id===row.id?{...c,balance:last.after,last}:c))
      }
    }catch(e){
      if(!row)setRows(undefined)
      setError({message:(e as Error).message,provider:row?.id,model:row&&selected(row)})
    }finally{setBusy('')}
  }
  useEffect(()=>{
    if(!automatic&&!rows)return
    const timer=setTimeout(()=>check(),250)
    return ()=>clearTimeout(timer)
  },[automatic,activity])
  return <div className="vp-meter">
    <div className="vp-meter-line">
      <Button size="small" disabled={!!busy} loading={busy==='balances'} onClick={()=>check()}>{rows?'刷新余额':'查询其他平台余额'}</Button>
      {rows&&<span>“测一次”只问 2+2，可能消耗魔粒。余额差受延迟和并发影响，次数仅适用于同类小题。</span>}
    </div>
    {error&&!error.provider&&<div role="alert" className="vp-fail"><CloseCircleFilled/> {error.message}</div>}
    {rows?.map(row=>{
      const model=selected(row)
      const d=row.last?.model===model?row.last:undefined
      const testing=busy===row.id
      const failed=error?.provider===row.id&&error.model===model
      return <section key={row.id} aria-label={row.name}>
        <div className="vp-meter-line">
          <strong>{row.name}{row.balance!=null?' · '+row.balance+' '+row.unit:''}</strong>
          <span className="vp-key">{row.hasKey?'API Key 已配置':'未配置 API Key'}</span>
          {!row.enabled&&<span>渠道未启用</span>}
          {row.connection==='connected'&&<span className="vp-pass"><CheckCircleFilled/> 已连接 · 返回 {row.modelCount} 个模型</span>}
          {row.connection==='failed'&&<span className="vp-fail"><CloseCircleFilled/> {row.httpStatus===401||row.httpStatus===403?'访问被拒绝':'模型列表查询失败'}{row.httpStatus?' · HTTP '+row.httpStatus:''}</span>}
          {row.note&&<span>{row.note}</span>}{row.link&&<a href={row.link} target="_blank" rel="noreferrer">去控制台 <ExportOutlined/></a>}
          {model&&<div className="vp-test-controls">
            <select aria-label={row.name+'测试模型'} disabled={!!busy} value={model} onChange={e=>setChoice({...choice,[row.id]:e.target.value})}>
              {row.models.map(m=><option key={m}>{m}</option>)}
            </select>
            <Button size="small" disabled={!!busy||row.balance==null} loading={testing} onClick={()=>check(row)}>{testing?'测试中':'测一次'}</Button>
          </div>}
        </div>
        {model&&<div className="vp-measure" role="status">
          {testing?<span className="vp-time">正在测试 {model} 并核对余额…</span>
            :failed?<span className="vp-fail"><CloseCircleFilled/> 测试未完成 · {error.message}</span>
            :d?<TestResult result={d} unit={row.unit} balance={row.balance}/>:<span>当前模型暂无测试结果</span>}
        </div>}
        {row.today&&<div>今日 API 流水 · {row.today.count} 次，共 {row.today.spent} 魔粒
          {row.balance!=null&&row.today.spent>0&&<span className="vp-spend"> · 平均每次占当前余额 <b>{percent(row.today.spent/row.today.count,row.balance)??'—'}</b> · 约还可推理 <b>{number(remaining(row.balance,row.today.spent/row.today.count))} 次</b></span>}</div>}
      </section>
    })}
  </div>
}
function QuotaBar({ids,refine=false,activity,showMeter=true}:{ids:string[];refine?:boolean;activity:string;showMeter?:boolean}){
  const {state,setState}=useContext(QuotaContext)
  const [failed,setFailed]=useState(false)
  const [tick,setTick]=useState(0)
  const key=ids.join(',')
  useEffect(()=>{
    let live=true
    const load=()=>{
      if(document.hidden)return
      request<Quota>('quota',{ids:key?key.split(','):[],refine}).then(d=>{
        if(live){setState(d);setFailed(false)}
      }).catch(()=>{if(live){setState(undefined);setFailed(true)}})
    }
    load()
    const interval=setInterval(load,30000)
    document.addEventListener('visibilitychange',load)
    return ()=>{live=false;clearInterval(interval);document.removeEventListener('visibilitychange',load)}
  },[key,refine,activity,tick,setState])
  if(failed)return <Button type="link" onClick={()=>setTick(n=>n+1)}>额度暂不可用，点击重新查询</Button>
  if(!state)return <div className="vp-meta">正在读取可用额度…</div>
  const {enabled,needed,estimated,tokens,credits,asOf,tracked,ledger,forecast}=state
  const need=key?needed===0?'复用已有总结':(estimated?'预计至少 ':'本次预计 ')+needed+' 次模型调用':''
  return <details className={'vp-quota'+(!enabled?' warn':'')}>
    <summary className="vp-budget-head">
      <strong>WorkBuddy AI · {ledger?.synced?'共享账本':ledger?'账本待同步':'账本未连接'}</strong>
      {credits?<>　平台积分 <b>{number(credits.remaining)} / {number(credits.limit)}（{percent(credits.remaining,credits.limit)}）</b></>:'　积分暂不可用'}
      <span className="vp-estimate">DeepSeek 免费余量未知</span>
      {forecast?.buckets.length&&!forecast.buckets.some(b=>b.low!=null)?'　暂不估算条数':''}
      {enabled?need&&'　'+need:'　未配置可用的免费模型'}<span>额度明细</span>
    </summary>
    <div className="vp-budget-pools">
      <div><strong>平台积分</strong> · {asOf?clock(asOf)+' 读取':'暂无近期读数'}
        {credits&&<><progress aria-label="积分剩余比例" value={credits.remaining} max={credits.limit}/>
          剩 {number(credits.remaining)} 积分 · 已用 {percent(credits.limit-credits.remaining,credits.limit)}</>}
        <div>由 Magpie 读取 · <a href="https://www.workbuddy.ai/docs/workbuddy/usage" target="_blank" rel="noreferrer">官方查询说明 <ExportOutlined/></a></div>
      </div>
      <div><strong>DeepSeek · 近 24 小时</strong>
        {ledger?<><div>已记录 <b>{number(ledger.spent)} tokens</b></div>
          {ledger.requests} 次请求 · {ledger.failed} 次失败 · 已计量 {ledger.requests-ledger.missing} 次</>:' · 暂无共享数据'}
      </div>
    </div>
    <div className={ledger?.synced&&!ledger.partial?'vp-pass':'vp-fail'}>
      {ledger?.syncedAt?'Mac ⇄ 腾讯云 · '+new Date(ledger.syncedAt).toLocaleString('zh-CN',{hour12:false})+(ledger.synced?' 同步':' 后未更新，显示上次同步数据'):'两端尚未同步，无法确认合计用量'}
      {ledger?.partial?' · 网关日志不完整':''}
    </div>
    <div>只统计本机和腾讯云的请求。{tokens?'按 '+number(tokens.limit)+' tokens 估算可用次数，平台未公布实际限额。':'平台未返回免费模型余额。'}</div>
    {forecast&&<div className="vp-samples">
      <strong>DeepSeek 视频成本</strong> · 同一视频重复总结只算 1 个样本
      {forecast.buckets.map(b=><div key={b.label}>
        <b>{b.label}</b><span>{b.samples} 条完整样本 · {b.failed} 次失败 · {b.missing} 次用量缺失</span>
        <strong>{b.low!=null?'粗估还可总结 '+number(b.low)+'–'+number(b.high)+' 条':b.samples<forecast.minimum?'样本不足':'数据不完整'}</strong>
      </div>)}
      <small>每组至少 {forecast.minimum} 条不同视频，计入失败和重试。用量缺失或同步中断时暂停推算。区间按历史高低消耗折算，不保证可用次数。</small>
    </div>}
    {!!tracked?.videos&&<div>{ledger?'WorkBuddy 两端视频':'本端视频'} · {tracked.videos} 条 · {tracked.measured} / {tracked.attempts} 次有用量 · 累计 {number(tracked.total)} tokens。视频用量与网关流水不相加。</div>}
    <div>总结仅使用已选免费模型。每段提取和复查各 1 次，多段再合并 1 次。混元 Flash 日限额未知。</div>
    {showMeter&&<ProviderMeter activity={activity}/>}
  </details>
}
function activityOf(row:RecordData){
  return [row.status,row.progress?.stage,row.progress?.calls,row.progress?.model].join('/')
}
function UsageDetails({rows}:{rows?:CallUsage[]}){
  if(!rows?.length)return null
  const metered=rows.filter(c=>c.total!=null)
  const total=metered.reduce((n,c)=>n+(c.total||0),0)
  const credits=rows.every(c=>c.credits!=null)?rows.reduce((n,c)=>n+(c.credits||0),0):null
  return <details className="vp-usage">
    <summary>本次用量 · {metered.length?(metered.length===rows.length?'':'已知 ')+number(total)+' tokens':'token 用量未知'}{credits?' · '+number(credits)+' 积分':''}</summary>
    {rows.map((c,i)=><div key={i}>
      <strong>{c.stage}</strong>　{c.model.split('/').pop()}　{c.ms!=null?(c.ms/1000).toFixed(1)+' 秒':''}
      {!c.model.startsWith('workbuddy-ai/')&&<div><Spend rows={[c]}/></div>}
      <div>输入 {number(c.input)}{c.cached?'（含缓存 '+number(c.cached)+'）':''} · 输出 {number(c.output)}{c.credits?' · '+number(c.credits)+' 积分':''}</div>
    </div>)}
    <small>网关记录仅作核算参考，实际结算以平台账单为准。</small>
  </details>
}
function SummaryState({entry}:{entry:RecordData}){
  const p=entry.progress,info=entry.summaryInfo
  if(!p&&!info)return null
  if(info?.origin)return <div className="vp-proof">
    <span>{info.origin==='local-cpu'?'服务器离线总结 · ':''}{info.models.join('、')} · {info.quotes} 处原文引用</span>
    {info.origin==='local-cpu'&&<span>处理 {info.sections} 段{info.sourceChars&&info.selectedChars!==info.sourceChars?' · 节选 '+info.selectedChars+'/'+info.sourceChars+' 字':''}
      {!!info.extracts&&' · '+info.extracts+' 条保留原文'}{info.perf?.ms?' · 用时 '+Math.round(info.perf.ms/1000)+' 秒':''}</span>}
  </div>
  if(info)return <div className="vp-proof">
    <span>已复查 {info.sections} 段 · {info.quotes} 处原文引用{info.calls?' · 使用 '+info.calls+' 次':''}</span>
    <span>{gateway} · {info.models.join('、')}</span>
    <UsageDetails rows={info.usage}/>
  </div>
  if(!p)return null
  const active=entry.status==='正在总结'
  const steps=p.total*2+(p.total>1?1:0)
  const done=p.done*2+(p.stage==='对照原文复查'?1:0)
  return <div className="vp-proof" role="status">
    <strong>{active?(p.model?'正在用 '+p.model+' 总结':'正在准备总结'):'总结暂停，已保存进度'}</strong>
    <span>{gateway} · {p.done<p.total?'第 '+(p.done+1)+' / '+p.total+' 段 · ':''}{p.stage}</span>
    <progress max={steps} value={done} aria-label="已完成的总结步骤"/>
    {!active&&<span>本轮未完成，可从已保存的进度继续。</span>}
  </div>
}
function SummaryNote({summary}:{summary:string}){
  const {guide,blocks}=parseNote(summary)
  const count=blocks.filter(b=>b.quote).length
  const points=blocks.map(({detail,quote},i)=><div key={i} className="vn-point">
    <p>{detail}</p>
    {quote&&<details><summary>查看原文</summary><blockquote>{quote}</blockquote></details>}
  </div>)
  return <div className="vn-note">
    <div className="vn-heading"><strong>{guide?'一句话结论':'内容提要'}</strong>
      <Typography.Text copyable={{text:guide?.lead||summary,tooltips:['复制总结','已复制']}}>复制总结</Typography.Text>
    </div>
    {guide&&<>
      <p className="vn-lead">{guide.overview}</p>
      {([['S','背景',guide.s],['T','目标',guide.t],
        ['A','做法',<ol>{guide.actions.map((action,i)=><li key={i}>{action}</li>)}</ol>],
        ['R','结果',guide.r]] as const).map(([letter,title,content])=>
        <div key={letter} className="vn-section">
          <strong><span>{letter}</span>{title}</strong><div>{content}</div>
        </div>)}
    </>}
    {guide&&blocks.length?<details className="vn-evidence">
      <summary>要点与原文{count?' · '+count+' 条':''}</summary>{points}
    </details>:points}
  </div>
}
function Reading({entry,onOpen,preferText,onRefine}:{entry:RecordData;onRefine?:()=>void;preferText?:boolean;onOpen?:(url:string)=>void}){
  const [view,setView]=useState<Mode>(entry.summary&&!preferText?'summary':'text')
  return <div className="vp-reading">
    <div className="vp-meta"><span>{platform(entry.item)}</span>{entry.item.author&&<b>{entry.item.author}</b>}{entry.method&&<span>{entry.method}</span>}
      <span>来源 · {origin(entry.item)}</span>{entry.item.url&&<a href={entry.item.url} target="_blank" rel="noreferrer">查看原视频 <ExportOutlined/></a>}</div>
    {entry.item.url&&<Preview key={entry.item.url} url={entry.item.url} request={request}/>}
    {entry.method==='未识别到语音'?<div className="vp-missing">这条视频没有识别到人声，可打开原视频核对。</div>:<>
    <SummaryState entry={entry}/>
    {entry.previewPart&&<details className="vp-quota">
      <summary><strong>第 {entry.previewPart.part} 段 · {entry.previewPart.points.length} 条要点待复查</strong>　展开对照原文</summary>
      <p>{entry.previewPart.overview}</p>
      <ol>{entry.previewPart.points.map((p,i)=><li key={i}>{p.detail}<blockquote>{p.quote}</blockquote></li>)}</ol>
    </details>}
    {onRefine&&entry.text&&!entry.summaryInfo?.origin&&<div className="vp-refine">
      {running(entry)?<span><Spin size="small"/> {entry.status}</span>
        :(!entry.summaryInfo||!entry.saved)&&<Button onClick={onRefine}>{entry.summaryInfo?'重试私仓同步':entry.progress?'继续精读':entry.summary?'用原文重新精读':'精读并总结'}</Button>}
      {!entry.summaryInfo&&entry.summary&&<span>旧版总结未记录模型</span>}
      {entry.status==='已归档，私仓待同步'&&<span>已保存在工作台，私仓待同步</span>}
    </div>}
    <div className="vp-tabs">
      <button aria-pressed={view==='summary'} onClick={()=>setView('summary')}>AI 总结</button>
      <button aria-pressed={view==='text'} onClick={()=>setView('text')}>{entry.method==='图文正文'?'图文正文':'转写原文'} {entry.text&&<small>{entry.text.length} 字</small>}</button>
    </div>
    {view==='summary'&&entry.summary?<SummaryNote summary={entry.summary}/>:entry[view]?<Typography.Paragraph copyable={{tooltips:['复制内容','已复制']}} style={{whiteSpace:'pre-wrap'}}>{entry[view]}</Typography.Paragraph>
      :<div className="vp-missing">{view==='text'?'这条历史笔记没有保存转写原文。':'这条视频还没有生成总结。'}
        {onOpen&&entry.item.url&&<Button onClick={()=>onOpen(entry.item.url)}>回到提取页补充</Button>}</div>}
    </>}
  </div>
}
const archivePath=()=>/^#archive(?:\/|$)/.test(location.hash)
const currentNote=()=>location.hash.match(/^#archive\/note\/([a-zA-Z0-9_-]+)$/)?.[1]
const sites={all:'全部',bili:'B 站',douyin:'抖音',youtube:'YouTube',tiktok:'TikTok',other:'其他'} as const
type Site=keyof typeof sites
const origins={all:'全部来源',feishu:'飞书灵感箱',panel:'项目面板'} as const
type Origin=keyof typeof origins
const currentOrigin=():Origin=>location.hash.startsWith('#archive/feishu/')?'feishu':location.hash.startsWith('#archive/panel/')?'panel':'all'
const currentDay=()=>location.hash.match(/^#archive\/(?:(?:feishu|panel)\/)?(latest|all|unknown|\d{4}-\d{2}-\d{2})(?:\/(?:bili|douyin|youtube|tiktok|other))?$/)?.[1]||'latest'
const currentSite=():Site=>(Object.keys(sites) as Site[]).find(k=>location.hash.endsWith('/'+k))||'all'
const archiveHash=(day:string,site:Site,source:Origin)=>'archive/'+(source==='all'?'':source+'/')+day+(site==='all'?'':'/'+site)
const fullDay=(key:string)=>key==='all'?'全部归档':key==='unknown'?'日期未知':key==='latest'?'最近归档':
  new Date(key+'T00:00:00+08:00').toLocaleDateString('zh-CN',{timeZone:'Asia/Shanghai',year:'numeric',month:'long',day:'numeric',weekday:'short'})
const clock=(time:number)=>time?new Date(time).toLocaleTimeString('zh-CN',{timeZone:'Asia/Shanghai',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}):''
function dateLabel(key:string,today?:string){
  if(key===today)return '今天'
  if(today&&Date.parse(today)-Date.parse(key)===86400000)return '昨天'
  return ['周日','周一','周二','周三','周四','周五','周六'][new Date(key).getUTCDay()]
}
function Dates({list,selected,site,onPick,onSite,source,onSource}:{
  list?:Library;selected:string;site:Site;source:Origin;onSource:(key:Origin)=>void;onPick:(day:string)=>void;onSite:(site:Site)=>void
}){
  const [closed,setClosed]=useState<string[]>([])
  const groups=new Map<string,Library['days']>()
  for(const day of list?.days||[]){
    const month=day.date.slice(0,7)
    if(!groups.has(month))groups.set(month,[])
    groups.get(month)!.push(day)
  }
  function row(key:string,count:number){
    const dated=key!=='all'&&key!=='unknown'
    return <button key={key} className="vd-row" aria-current={selected===key?'date':undefined}
      aria-label={fullDay(key)+'，'+count+' 条'} onClick={()=>onPick(key)}>
      {dated?<><span>{Number(key.slice(5,7))}月{Number(key.slice(8))}日</span><small>{dateLabel(key,list?.today)}</small></>:<><InboxOutlined/>{fullDay(key)}</>}
      <b>{count}</b>
    </button>
  }
  return <div className="vd-dates">
    <fieldset className="vd-source"><legend>归档来源</legend>
      {(Object.keys(origins) as Origin[]).map(key=><label key={key}>
        <input type="radio" checked={key===source} onChange={()=>onSource(key)}/>{origins[key]}</label>)}
    </fieldset>
    <div className="vd-sites" role="group" aria-label="按视频平台筛选">
      {(Object.keys(sites) as Site[]).map(key=><button key={key} aria-pressed={key===site}
        onClick={()=>onSite(key)}>{sites[key]}</button>)}
    </div>
    <div className="vd-title"><CalendarOutlined/>归档日期</div>
    {row('all',list?.archiveTotal||0)}
    {[...groups].map(([key,days])=>{
      if(key==='unknown')return row(key,days[0].count)
      const open=!closed.includes(key)
      return <div className="vd-month" key={key}>
        <button className="vd-month-title" aria-expanded={open} onClick={()=>setClosed(prev=>open?[...prev,key]:prev.filter(k=>k!==key))}>
          <RightOutlined/>{key.slice(0,4)} 年 {Number(key.slice(5))} 月 <small>{days.reduce((sum,d)=>sum+d.count,0)} 条</small>
        </button>
        {open&&days.map(d=>row(d.date,d.count))}
      </div>
    })}
  </div>
}

const received=(at:number)=>new Date(at).toLocaleString('zh-CN',{timeZone:'Asia/Shanghai',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'})
function VideoReceipts({rows=[],expanded=false}:{rows?:Receipt[];expanded?:boolean}){
  const [open,setOpen]=useState(expanded)
  const [needsAttention,setNeedsAttention]=useState(false)
  const [page,setPage]=useState(1)
  if(!rows.length)return null
  const issues=rows.filter(row=>row.failed||row.blocked)
  const blocked=issues.filter(row=>row.blocked).length
  const failed=issues.length-blocked
  const done=rows.filter(row=>row.done).length
  const linked=rows.filter(row=>row.done&&row.linked).length
  const active=rows.length-issues.length-done
  const filtered=needsAttention&&issues.length?issues:rows
  const size=5,current=Math.min(page,Math.ceil(filtered.length/size))
  return <section className="vp-card vf-log">
    <button type="button" className="vf-toggle" aria-expanded={open} onClick={()=>setOpen(!open)}>
      <strong>飞书视频处理记录</strong>
      <span>最新收件 {received(rows[0].receivedAt)}</span>
      <span>已完成 {done} · 已回填 {linked}{active>0&&' · 处理中 '+active}{blocked>0&&' · 需登录 '+blocked}{failed>0&&<b className="vu-fail"> · 失败 {failed}</b>}</span>
      <span>{open?'收起':'展开'} <RightOutlined rotate={open?90:0}/></span>
    </button>
    {open&&<>
      <div className="vf-help"><span>按收件时间排列，同一链接只列一次。转写、会话补录和离线总结不计入外部模型调用。</span>
        <a href="/radar?view=videos#inbox">查看原灵感与总结 →</a>
        {!!issues.length&&<Checkbox checked={needsAttention} onChange={e=>{setNeedsAttention(e.target.checked);setPage(1)}}>{blocked?'只看需处理':'只看失败'}</Checkbox>}
      </div>
      {filtered.slice((current-1)*size,current*size).map(row=><div className="vf-row" key={row.url}>
        <time>{received(row.receivedAt)}</time>
        <a className="vf-original" href={row.url} target="_blank" rel="noreferrer" title={row.title||row.url}>
          {row.title||row.url} <ExportOutlined/>
        </a>
        <span className={row.failed?'vu-fail':''}>{row.linked||!row.done?row.stage:row.method||row.stage}{row.retryAt?' · '+received(row.retryAt)+' 重试':row.failed?' · 已暂停':''}</span>
        {row.videoId&&<div className="vf-links">
          <a href={'#archive/note/'+encodeURIComponent(row.videoId)}>{row.linked?'查看总结':row.method==='未识别到语音'?'查看详情':'查看原文'}</a>
          {row.inspirationId&&<a href={'/radar?view=videos&inspiration='+encodeURIComponent(row.inspirationId)+'#inbox'}>原灵感</a>}
        </div>}
      </div>)}
      {filtered.length>size&&<Pagination current={current} total={filtered.length} pageSize={size} showSizeChanger={false} size="small" simple onChange={setPage}/>}
    </>}
  </section>
}
function Archive({onOpen}:{onOpen:(url:string)=>void}){
  const [filter,setFilter]=useState('')
  const [day,setDay]=useState(currentDay)
  const [site,setSite]=useState(currentSite)
  const [source,setSource]=useState(currentOrigin)
  const [tag,setTag]=useState('all')
  const [page,setPage]=useState(1)
  const [list,setList]=useState<Library>()
  const [entry,setEntry]=useState<RecordData>()
  const [error,setError]=useState('')
  const [busy,setBusy]=useState(true)
  const [reading,setReading]=useState(false)
  const [drawer,setDrawer]=useState(false)
  const [retry,setRetry]=useState(0)
  const sequence=useRef(0)
  function reset(key:string){
    sequence.current++
    setEntry(undefined);setReading(false);setError('');setDrawer(false)
    setPage(1);setDay(key);setSite(currentSite());setSource(currentOrigin());setTag('all')
    window.scrollTo(0,0)
  }
  function pick(key:string){
    setFilter('')
    if(day!==key||currentNote())location.hash=archiveHash(key,site,source)
    else reset(key)
  }
  function pickSite(key:Site){
    if(key===site){setDrawer(false);return}
    location.hash=archiveHash(day,key,source)
  }
  useEffect(()=>{
    const nav=()=>{
      if(!archivePath())return
      reset(currentDay())
      const id=currentNote()
      if(id)void read(id)
    }
    if(currentNote())nav()
    window.addEventListener('hashchange',nav)
    return ()=>{sequence.current++;window.removeEventListener('hashchange',nav)}
  },[])
  useEffect(()=>{
    let live=true,attempts=0
    let timer:ReturnType<typeof setTimeout>
    async function load(){
      try{
        const d=await request<Library>('history',{filter,page,day,platform:site,origin:source,tag})
        if(!live)return
        setList(d)
        if(d.syncing&&++attempts<12)timer=setTimeout(load,1800)
        else if(d.feishu?.some(r=>!r.done&&!r.blocked&&(!r.failed||r.retryAt)))timer=setTimeout(load,15000)
      }catch(e){if(live)setError((e as Error).message)}
      finally{if(live)setBusy(false)}
    }
    setBusy(true);setError('')
    timer=setTimeout(load,filter?180:0)
    return ()=>{live=false;clearTimeout(timer)}
  },[filter,page,retry,day,site,source,tag])
  useEffect(()=>{
    if(!entry||!running(entry))return
    let active=true
    const timer=setTimeout(async()=>{
      try{
        const next=await request<RecordData>('detail',{videoId:entry.item.id})
        if(active){
          setEntry(next)
          if(!running(next))setRetry(n=>n+1)
        }
      }catch(e){if(active)setError((e as Error).message)}
    },2000)
    return ()=>{active=false;clearTimeout(timer)}
  },[entry])
  async function read(videoId:string,action='detail'){
    const n=++sequence.current
    setReading(true);setError('')
    try{
      const item=await request<RecordData>(action,{videoId})
      if(n===sequence.current){
        if(currentNote())setDay(item.at?new Date(item.at).toLocaleDateString('sv-SE',{timeZone:'Asia/Shanghai'}):'unknown')
        setEntry(item);window.scrollTo(0,0)
      }
    }catch(e){if(n===sequence.current)setError((e as Error).message)}
    finally{if(n===sequence.current)setReading(false)}
  }
  const selected=day==='latest'?list?.day||day:day
  const dates=<Dates list={list} selected={selected} site={site} onPick={pick} onSite={pickSite} source={source}
    onSource={key=>{setFilter('');location.hash=archiveHash('all',site,key)}}/>
  const count=selected==='all'?list?.archiveTotal:list?.days.find(d=>d.date===selected)?.count??0
  return <div className="vd-layout">
    <div className="vd-rail">{dates}</div>
    <Drawer title="筛选来源、平台与日期" placement="left" size={284} open={drawer} onClose={()=>setDrawer(false)} styles={{body:{padding:12}}}>{dates}</Drawer>
    <div className="vd-content">
      <div className="vp-heading"><h1>视频归档</h1>
        <Button className="vd-mobile" icon={<CalendarOutlined/>} onClick={()=>setDrawer(true)}>来源、平台与日期</Button>
        {!entry&&<Input aria-label="搜索归档" className="vp-filter" prefix={<SearchOutlined/>} value={filter} allowClear
          placeholder={selected==='all'?'搜索所有归档':'搜索当前日期的归档'} onChange={e=>{setFilter(e.target.value);setPage(1)}}/>}
      </div>
      {!entry&&source!=='panel'&&<VideoReceipts rows={list?.feishu}/>}
      <div className="vd-context">
        {entry?<Button type="text" icon={<ArrowLeftOutlined/>} onClick={()=>{
          if(currentNote())location.hash='archive/'+selected
          else{sequence.current++;setEntry(undefined);setReading(false)}
        }}>返回列表</Button>:<CalendarOutlined/>}
        <strong>{source!=='all'&&origins[source]+' · '}{site!=='all'&&sites[site]+' · '}{fullDay(selected)}</strong>
        {count!=null&&<span>{filter?('匹配 '+(list?.total||0)+' / '):'共 '}{count} 条</span>}
        {list?.syncing&&<Spin size="small"/>}
      </div>
      {!entry&&!!list?.tracks?.length&&<div className="vd-tracks">
        <button aria-pressed={tag==='all'} onClick={()=>{setTag('all');setPage(1)}}>全部赛道</button>
        {list.tracks.map(t=><button key={t} aria-pressed={tag===t} onClick={()=>{setTag(tag===t?'all':t);setPage(1)}}>{t}</button>)}
      </div>}
      {error&&<Alert type="error" title={error} action={<Button onClick={()=>{
        const id=currentNote()
        if(id&&!entry)void read(id)
        else setRetry(n=>n+1)
      }}>重试</Button>}/>}
      <Spin spinning={busy||reading}>
        {entry?<section className="vp-card vp-detail">
          <div className="vd-timestamp"><ClockCircleOutlined/> {entry.at?fullDay(new Date(entry.at).toLocaleDateString('sv-SE',{timeZone:'Asia/Shanghai'}))+' '+clock(entry.at)+' 归档':'历史导入 · 日期未知'}</div>
          <h2>{entry.item.title}</h2>
          {!entry.summaryInfo?.origin&&<QuotaBar ids={[entry.item.id]} refine activity={activityOf(entry)}/>}
          <Reading key={entry.item.id+!!entry.summaryInfo} entry={entry} onOpen={onOpen} onRefine={()=>read(entry.item.id,'refine')}/>
        </section>:<div className="vd-list">
          {list?.rows.map(row=><button className="vp-entry" key={row.item.id} onClick={()=>row.desktop?
            window.open('http://127.0.0.1:8935/video#archive/note/'+encodeURIComponent(row.item.id),'_blank','noopener,noreferrer'):read(row.item.id)}>
            <span className="vd-card-body">
              <span className="vd-byline">
                <span className={'vd-platform '+(platform(row.item)==='抖音'?'douyin':'bili')}><PlayCircleOutlined/>{platform(row.item)}</span>
                <span>{origin(row.item)}</span>
                {row.item.author&&<span className="vd-author">{row.item.author}</span>}
                <span className="vd-time">{selected==='all'&&row.day!=='unknown'?row.day+'　':''}{clock(row.at)||'历史导入'}</span>
              </span>
              <strong>{row.item.title}</strong>
              {!!row.tags?.length&&<span className="vd-tags">{row.tags.map(t=><span key={t}>{t}</span>)}</span>}
              <span className="vp-preview">{row.preview}</span>
              <span className="vd-badges">
                {row.method==='未识别到语音'?<span>未识别到语音</span>:row.hasText&&<span><FileTextOutlined/>{row.method==='图文正文'?'图文正文':'转写原文'}</span>}{row.hasSummary&&<span><ThunderboltOutlined/>AI 总结</span>}
                <span>{row.desktop?'在 Mac 查看原文':'查看笔记'} <ArrowRightOutlined/></span>
              </span>
            </span>
          </button>)}
          {!busy&&!list?.rows.length&&<Empty description={filter?'当前范围没有匹配的笔记':list?.archiveTotal?'当天没有归档':site!=='all'?'暂无'+sites[site]+'归档':'完成转写或总结后，笔记会按日期出现在这里'}>
            {filter?<Button onClick={()=>setFilter('')}>清除搜索</Button>:!!list?.archiveTotal&&<Button onClick={()=>pick('all')}>查看所有日期</Button>}
          </Empty>}
          {(list?.total||0)>10&&list&&<Pager page={list.page} count={list.total} change={n=>{setPage(n);window.scrollTo(0,0)}}/>}
        </div>}
      </Spin>
      {list?.warning&&!entry&&<div className="vd-warning"><InfoCircleOutlined/> {list.warning}</div>}
    </div>
  </div>
}
type UsageRow=CallUsage&{item:Item;note?:'local'|'cloud'|'desktop'|'text'|null}
type UsagePage={rows:UsageRow[];total:number;page:number;account?:Pick<Quota,'credits'|'tokens'|'ledger'>;feishu?:Receipt[]}
function UsageCost({row,account}:{row:UsageRow;account?:UsagePage['account']}){
  const meter=usageMeter(row,account)
  return <div className="vu-cost">
    <details className="vu-meter">
      <summary>
        <span>{meter.pool} · <strong>{meter.amount}</strong></span>
        <span><b>{meter.share}</b> · {meter.left} <InfoCircleOutlined/></span>
      </summary>
      <div>{meter.detail}</div>
    </details>
    <NoteLink row={row}/>
  </div>
}
function NoteLink({row}:{row:UsageRow}){
  if(!row.note)return <span className="vp-key">暂无笔记</span>
  const target=row.note==='cloud'?'https://gpm.quads.ltd/video':row.note==='desktop'?'http://127.0.0.1:8935/video':''
  return <a className="vu-note" href={target+'#archive/note/'+encodeURIComponent(row.item.id)}>
    <BookOutlined/>{row.note==='text'?'查看原文':row.note==='desktop'?'在 Mac 查看笔记':'查看笔记'} <ArrowRightOutlined/>
  </a>
}
function useLedgerFilter(){
  const [query,setQuery]=useState('')
  const [page,setPage]=useState(1)
  return {query,setQuery,page,setPage}
}
function UnmeteredRequests({ledger}:{ledger?:SharedLedger}){
  if(!ledger?.missing)return null
  const failed=ledger.failedUnmetered
  const label=failed==null?ledger.missing+' 次请求':[
    failed?failed+' 次失败请求':'',ledger.missing>failed?(ledger.missing-failed)+' 次成功请求':''
  ].filter(Boolean).join('、')
  return <details className="vp-quota vu-missing">
    <summary>DeepSeek 近 24 小时 · {label}未返回用量</summary>
    <p>这是 Mac 和腾讯云的合计。以下请求的消耗未知，未计入估算，实际余量可能更低。</p>
    {ledger.unmetered?.map((r,i)=><div key={i}>
      <time>{new Date(r.at).toLocaleString('zh-CN',{timeZone:'Asia/Shanghai',hour12:false})}</time>
      <span>{r.device==='desktop'?'Mac':'腾讯云'}</span>
      <span>{r.cause==='canceled'?'调用方中断请求':r.cause==='reasoning-limit'?'推理达到输出上限，未生成正文':r.failed?'请求失败':'请求成功，用量未知'}
        {r.ms!=null?' · '+(r.ms/1000).toFixed(1)+' 秒':''}</span>
    </div>)}
    {ledger.unmetered&&ledger.missing>ledger.unmetered.length&&<small>仅显示最近 {ledger.unmetered.length} 次</small>}
  </details>
}
function Ledger({query,setQuery,page,setPage}:ReturnType<typeof useLedgerFilter>){
  const [data,setData]=useState<UsagePage>()
  const [showBalances,setShowBalances]=useState(false)
  const [tick,setTick]=useState(0)
  const [error,setError]=useState(false)
  useEffect(()=>{
    let live=true
    const load=()=>request<UsagePage>('usage',{filter:query,page}).then(d=>{
      if(live){setData(d);setError(false)}
    }).catch(()=>{if(live)setError(true)})
    const timer=setTimeout(load,query?200:0)
    const repeat=setInterval(()=>{if(!document.hidden)load()},8000)
    return ()=>{live=false;clearTimeout(timer);clearInterval(repeat)}
  },[page,query,tick])
  const stamp=[tick,data?.total,data?.rows[0]?.at,data?.rows[0]?.ok].join('/')
  return <>
    <div className="vp-heading"><h1>使用记录</h1><div className="vu-controls">
      <Button aria-expanded={showBalances} onClick={()=>setShowBalances(v=>!v)}>{showBalances?'收起余额':'查看余额'}</Button>
      <Button onClick={()=>setTick(n=>n+1)}>刷新</Button>
    </div></div>
    {showBalances&&<section className="vp-card vu-balances"><h2>平台余额</h2>
      <QuotaBar ids={[]} activity={stamp} showMeter={false}/>
      <UnmeteredRequests ledger={data?.account?.ledger}/>
      <ProviderMeter automatic activity={stamp}/>
    </section>}
    <VideoReceipts rows={data?.feishu} expanded/>
    <section className="vp-card vu-list">
      <div className="vp-heading"><h2>视频总结明细</h2><Input allowClear aria-label="搜索使用记录" placeholder="搜索视频、作者或模型" value={query} onChange={e=>{setQuery(e.target.value);setPage(1)}}/></div>
      <div className="vp-meta">北京时间 · 每次调用单独记录</div>
      {error&&<Alert type="warning" title="使用记录读取失败，请刷新"/>}
      {!data&&!error&&<Spin/>}
      {data?.rows.map((row,i)=><div className="vu-row" key={row.item.id+'/'+(row.at??i)+'/'+i}>
        <div>
          <div className="vp-meta"><time>{row.at?new Date(row.at).toLocaleString('zh-CN',{timeZone:'Asia/Shanghai',hour12:false}):'时间未记录'}</time>
            <span>{row.device==='desktop'?'Mac':row.device==='cloud'?'腾讯云':gateway}</span>
            <span>{origin(row.item)}</span><span>{platform(row.item)}{row.item.author?' · '+row.item.author:''}</span>
            <b className={row.ok===false?'vu-fail':''}>{row.reason||(row.ok?'完成':row.ms!=null?'已记录':'等待结果')}</b>
          </div>
          {row.item.url?<a href={row.item.url} target="_blank" rel="noreferrer">{row.item.title} <ExportOutlined/></a>:<strong>{row.item.title}</strong>}
          <div className="vp-meta">{row.stage} · {row.model.replace(/^workbuddy-ai\//,'WorkBuddy / ')} {row.ms!=null&&<span className="vp-time"><ClockCircleOutlined/> {number(row.ms)} ms</span>}</div>
        </div>
        <UsageCost row={row} account={data.account}/>
      </div>)}
      {data&&!data.total&&<Empty description="暂无符合条件的视频调用"/>}
      {data&&<Pager page={data.page} count={data.total} change={setPage}/>}
    </section>
  </>
}
const legacyHashTarget=()=>{
  const seg=location.hash.replace(/^#/,'').split('/')[0]
  if(seg==='ideas'||seg==='flow')return '/radar#modules'
  if(seg==='inbox'||seg==='check-inbox')return '/radar#inbox'
  return ''
}

export default function Video(){
  const budget=useBudgetState()
  const ledgerFilter=useLedgerFilter()
  const [ledger,setLedger]=useState(location.hash==='#usage')
  const [library,setLibrary]=useState(archivePath())
  const [input,setInput]=useState('')
  const [data,setData]=useState<Data>()
  const [err,setErr]=useState('')
  const [busy,setBusy]=useState(false)
  const [ids,setIds]=useState<string[]>([])
  const [results,setResults]=useState(false)
  const [query,setQuery]=useState(initial)
  const [id,setId]=useState(()=>sessionStorage.getItem('video-inspect')||'')
  const [reload,setReload]=useState(0)
  const seq=useRef(0)
  useEffect(()=>{
    if(legacyHashTarget()){location.replace(legacyHashTarget());return}
    const nav=()=>{
      if(legacyHashTarget()){location.replace(legacyHashTarget());return}
      setLedger(location.hash==='#usage');setLibrary(archivePath());window.scrollTo(0,0)
    }
    window.addEventListener('hashchange',nav)
    return ()=>window.removeEventListener('hashchange',nav)
  },[])
  useEffect(()=>{document.title=(ledger?'使用记录':library?'视频归档':'视频提取')+' · GitHub Project Manager'},[library,ledger])
  useEffect(()=>{
    const qUrl=new URLSearchParams(location.search).get('url')
    if(!qUrl)return
    history.replaceState(null,'','/video'+(location.hash||'#extract'))
    setInput(qUrl)
    void submit(qUrl)
  },[])
  useEffect(()=>{
    if(!id||busy||library||ledger)return
    const n=++seq.current
    let timer:ReturnType<typeof setTimeout>
    async function refresh(){
      try{
        const next=await request<Data>('status',{id,...query})
        if(seq.current!==n)return
        setData(next);setInput(prev=>prev||next.url);setErr('')
        if(next.loading||next.jobs.some(running))timer=setTimeout(refresh,next.main?2600:900)
      }catch(e){
        if(seq.current!==n)return
        const msg=(e as Error).message
        setErr(msg)
        if(msg.includes('过期')){sessionStorage.removeItem('video-inspect');setId('')}
      }
    }
    timer=setTimeout(refresh,query.filter?200:0)
    return ()=>{seq.current++;clearTimeout(timer)}
  },[id,query,busy,library,reload,ledger])
  async function submit(url?:string,mode:Mode='summary',selected=ids){
    seq.current++;setBusy(true);setErr('')
    try{
      const d=url?await request<Data>('inspect',{url,refresh:data?.url===url}):await request<Data>('run',{id,ids:selected,mode,...query})
      sessionStorage.setItem('video-inspect',d.id)
      setId(d.id);setData(d);setResults(!url)
      if(url){setIds([]);setQuery(initial);setInput(url)}
      else setIds(prev=>prev.filter(k=>!selected.includes(k)))
    }catch(e){setErr((e as Error).message)}finally{setBusy(false)}
  }
  function openFromArchive(url:string){location.hash='extract';setLibrary(false);setInput(url);submit(url)}
  function change(q:Partial<Query>){setQuery(prev=>({...prev,page:1,...q}))}
  const rows=data?.rows||[]
  const checked=rows.filter(v=>ids.includes(v.id)).length
  const all=!!rows.length&&checked===rows.length
  const author=data?.list==='works'
  const pick=(keys:string[],remove=false)=>{
    const next=remove?ids.filter(k=>!keys.includes(k)):[...new Set([...ids,...keys])]
    if(next.length>10){setErr('每次最多选 10 条。请先处理或清空已选视频，再全选这一页。');return}
    setErr('');setIds(next)
  }
  const source=data?.main
  const actions=(single?:string)=><div className="vp-actions">
    <Button icon={<AudioOutlined/>} disabled={busy||(!single&&!ids.length)} onClick={()=>submit(undefined,'text',single?[single]:ids)}>{single?'转写':'批量转写'}</Button>
    <Button type="primary" icon={<ThunderboltOutlined/>} disabled={busy||(!single&&!ids.length)} onClick={()=>submit(undefined,'summary',single?[single]:ids)}>{single?'总结':'批量总结'}</Button>
  </div>
  return <><GlobalHeader current="video"/><div className={library?"vp vd-open":"vp"}>
    <aside>
      <div className="vp-side-label">视频工作台</div>
      <nav><a className={!ledger&&!library?'active':''} href="#extract"><PlaySquareOutlined/>视频提取</a>
        <a className={library?'active':''} href="#archive"><BookOutlined/>视频归档</a>
        <a className={ledger?'active':''} href="#usage"><ClockCircleOutlined/>使用记录</a><a href="/admin/vt?view=history">VT 模型管理</a></nav>
    </aside>
    <main><QuotaContext.Provider value={budget}>{ledger?<Ledger {...ledgerFilter}/>:library?<Archive onOpen={openFromArchive}/>:<>
      <div className="vp-heading"><h1>视频提取</h1></div>
      <QuotaBar ids={ids.length?ids:source?[source.id]:[]} activity={data?.jobs.map(activityOf).join(',')||''}/>
      <form onSubmit={e=>{e.preventDefault();if(input.trim())submit(input)}}>
        <Input prefix={<LinkOutlined/>} allowClear aria-label="视频链接" value={input} placeholder={gateway==='本机'?'粘贴 B 站、抖音、YouTube、TikTok 等公开视频链接':'粘贴 B 站或抖音链接，也可以粘贴分享文案'} onChange={e=>setInput(e.target.value)}/>
        <Button loading={busy} disabled={!input.trim()} type="primary" htmlType="submit">解析链接 <ArrowRightOutlined/></Button>
      </form>
      {(err||data?.error)&&<Alert type="warning" title={err||data?.error} showIcon closable={{onClose:()=>setErr('')}} action={id&&err?<Button onClick={()=>setReload(x=>x+1)}>刷新</Button>:undefined}/>}
      {!data&&!busy&&<section className="vp-card vp-intro"><PlayCircleOutlined/><h2>从一条视频，找到作者的代表作</h2>
        <p>查看合集和作者作品，选中感兴趣的视频转写或总结。</p>
        <Button onClick={()=>setInput('https://www.bilibili.com/video/BV1bP41177cf')}>填入 B 站合集示例</Button></section>}
      {data?.loading&&!source&&<section className="vp-card vp-intro"><Spin/> 正在读取视频和合集…</section>}
      {source&&data&&<>
        <section className="vp-card vp-main">
          <div><div className="vp-meta"><em>原视频</em>{platform(source)}<a href={data.profile} target="_blank" rel="noreferrer">{data.author} <ExportOutlined/></a></div>
          <h2><a href={source.url} target="_blank" rel="noreferrer">{source.title}</a></h2>
          <div className="vp-meta"><span><ClockCircleOutlined/> {duration(source.duration)}</span><span><LikeOutlined/> {number(source.likes)}</span><span><PlayCircleOutlined/> {number(source.views)}</span></div></div>
          {actions(source.id)}
        </section>
        <Preview key={source.url} url={source.url} request={request}/>
        <section className="vp-card vp-board">
          <div className="vp-tabs">
            {(['season','parts','works'] as const).map(key=>key==='works'||data.counts[key]?<button key={key} onClick={()=>{setResults(false);change({list:key,filter:''})}} aria-pressed={!results&&data.list===key}>{{season:'合集',parts:'分 P',works:'作者作品'}[key]} <small>{data.counts[key]}</small></button>:null)}
            <button aria-pressed={results} onClick={()=>setResults(true)}>提取结果 <small>{data.jobs.length}</small></button>
          </div>
          {results?<>{!data.jobs.length&&<Empty description="还没有提取任务"/>}
            {data.jobs.map(j=><article key={j.item.id}>
              <div className="vp-heading"><b>{j.item.title}</b><span>{running(j)?<Spin size="small"/>:j.status==='完成'?<CheckOutlined/>:null} {j.status}</span></div>
              {(j.status==='完成'||j.status==='已归档，私仓待同步')&&<a href={'#archive/note/'+encodeURIComponent(j.item.id)}><InboxOutlined/> 查看视频归档</a>}
              {!running(j)&&j.status!=='完成'&&<Button onClick={()=>submit(undefined,j.mode,[j.item.id])}>{j.status==='已归档，私仓待同步'?'重试同步':'重试'}</Button>}
              {j.text&&!j.summary&&!running(j)&&<Button onClick={()=>submit(undefined,'summary',[j.item.id])}>生成总结</Button>}
              {j.text&&<Reading key={j.mode+(j.summary?'summary':'text')} entry={j} preferText={j.mode==='text'}/>}
            </article>)}</>:<>
            <div className="vp-tools">
              {author?<div className="vp-sort">{(['likes','views'] as const).map(key=><button key={key} aria-pressed={query.sort===key} onClick={()=>change({sort:key})}>{key==='likes'?'点赞最高':'播放最多'}</button>)}</div>:<b>{data.list==='parts'?'视频分段':data.collection}</b>}
              <Input className="vp-filter" prefix={<SearchOutlined/>} value={query.filter} allowClear placeholder="筛选标题" onChange={e=>change({filter:e.target.value})}/>
            </div>
            {author&&<div className="vp-note">{data.loading?<><Spin size="small"/> 正在补充作品</>:data.complete?'已覆盖公开投稿':'仅对已读取的作品排序'}　已读 {data.counts.works}{data.total?' / '+data.total:''} 条 · {data.known} 条有点赞数据</div>}
            <div className="vp-line vp-columns"><Checkbox aria-label="全选本页" title="全选本页" checked={all} indeterminate={checked>0&&!all} disabled={!rows.length} onChange={()=>pick(rows.map(v=>v.id),all)}/><span>标题</span><span>时长</span><span>点赞</span><span>播放</span></div>
            {rows.map((v,n)=><div key={v.id} className={'vp-line '+(ids.includes(v.id)?'picked':'')}>
              <Checkbox aria-label={'选择 '+v.title} checked={ids.includes(v.id)} disabled={ids.length>=10&&!ids.includes(v.id)} onChange={()=>pick([v.id],ids.includes(v.id))}/>
              <span><small>{(data.page-1)*10+n+1}</small><a href={v.url} target="_blank" rel="noreferrer">{v.title}</a></span>
              <span>{duration(v.duration)}</span><span>{number(v.likes)}</span><span>{number(v.views)}</span>
            </div>)}
            {!rows.length&&<Empty description={data.loading?'正在读取…':'暂无匹配作品'}/>}
            <Pager page={data.page} count={data.matchCount} change={page=>change({page})}/>
          </>}
        </section>
        {!results&&<footer><div>已选 <b>{ids.length}</b> / 10 <Button type="text" disabled={!ids.length} onClick={()=>{setIds([]);setErr('')}}>清空</Button></div>{actions()}</footer>}
      </>}
    </>}</QuotaContext.Provider></main>
  </div></>
}
