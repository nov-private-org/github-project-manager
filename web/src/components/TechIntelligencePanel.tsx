import { useEffect, useRef, useState } from 'react';
import { Alert, Button, Empty, Input, Modal, Select, Spin, Tag } from 'antd';
import { CopyOutlined, LinkOutlined, ReloadOutlined, SearchOutlined } from '@ant-design/icons';
import { v2Req } from '../v2';
import { questHref } from '../desire';
import {
  categoryLabels, dateText, endpoint, factText, filterRecords, labelOf, mergeRecords,
  obj, platformRows, platformStatusLabels, riskLabels,
  rows, safeExternalUrl, scoreBandLabel, scoreText, shareText, sourceIds, sourceRows,
  stateLabels, stringOf, techHref, validScore, type Obj, type TechRecord,
} from '../techIntelligence';
import './TechIntelligencePanel.css';

type Resource<T> = { data: T|null; loading: boolean; error: string };
const initial = <T,>(): Resource<T> => ({data:null,loading:true,error:''});
function useRead(path: string|null, revision: number) {
  const [state,setState]=useState<Resource<Obj>>(initial);
  useEffect(()=>{
    if(!path){setState({data:null,loading:false,error:''});return;}
    const controller=new AbortController();
    setState(initial());
    v2Req<unknown>(path,{signal:controller.signal}).then(value=>{
      if(controller.signal.aborted)return;
      const data=obj(value);
      if(!Object.keys(data).length)throw new Error('接口没有返回可识别数据');
      setState({data,loading:false,error:''});
    }).catch(e=>{if(!controller.signal.aborted)setState({data:null,loading:false,error:e instanceof Error?e.message:'读取失败'});});
    return ()=>controller.abort();
  },[path,revision]);
  return state;
}
function Status({loading,error,empty,children}:{loading:boolean;error:string;empty?:boolean;children:React.ReactNode}) {
  if(loading)return <div className="ti-state" role="status"><Spin size="small" /> 正在读取…</div>;
  if(error)return <Alert type="error" showIcon message="读取失败" description={error} />;
  if(empty)return <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="当前没有记录" />;
  return <>{children}</>;
}
function Link({url,children}:{url:unknown;children?:React.ReactNode}) {
  const href=safeExternalUrl(url);
  return href?<a href={href} target="_blank" rel="noopener noreferrer" className="ti-link">{children||href}<LinkOutlined aria-hidden/></a>:
    <span className="ti-muted">{children||'未提供可核查的公开链接'}</span>;
}
function Fact({value,compact=false}:{value:unknown;compact?:boolean}) {
  const text=factText(value),ids=sourceIds(value);
  return <div className={'ti-fact'+(compact?' ti-compact':'')}>
    <span className={!text?'ti-muted':undefined}>{text||'未知 / 尚未提供'}</span>
    {ids.length>0&&<small className="ti-source-ids">证据：{ids.join('、')}</small>}
  </div>;
}
const scoreOf=(record:Obj)=>record.score??record.technical_score;
const riskOf=(record:Obj)=>stringOf(record.risk_level)||factText(record.risk_level)||'unknown';
function Risk({value}:{value:unknown}) {
  const k=stringOf(value)||'unknown',color=k==='low'?'green':k==='medium'?'orange':k==='high'?'red':'default';
  return <Tag color={color}>{labelOf(k,riskLabels)}</Tag>;
}
function Score({value}:{value:unknown}) {
  const v=validScore(value);
  return <div className="ti-score" aria-label="技术价值评分">
    <strong>{scoreText(value)}</strong>
    <small>{scoreBandLabel(value)}</small>
    {v&&<div className="ti-score-track" aria-hidden>
      <span style={{width:v.known+'%'}}/><i style={{width:(v.maxPossible-v.known)+'%'}}/>
    </div>}
  </div>;
}
function SubTitle({children,id}:{children:React.ReactNode;id?:string}) {
  return <h3 id={id} className="ti-heading">{children}</h3>;
}
function SeatRoles({plan,runs}:{plan:Resource<Obj>;runs:Resource<Obj>}) {
  const roles=rows(plan.data?.seat_roles).map(obj);
  const latest=obj(rows(runs.data?.items)[0]);
  const receipts=rows(latest.seats).map(obj);
  const stamp=obj(plan.data?.owner_profile);
  const same=Object.keys(latest).length>0&&stamp.revision!=null&&stamp.digest!=null&&latest.profile_revision===stamp.revision&&latest.profile_digest===stamp.digest;
  const states:Record<string,string>={planned:'计划中',dispatched:'已派发',reported:'已回报',failed:'失败'};
  const colors:Record<string,string>={planned:'default',dispatched:'blue',reported:'green',failed:'red'};
  return <section className="ti-card ti-seats" aria-labelledby="ti-seat-heading">
    <div className="ti-section-head"><SubTitle id="ti-seat-heading">六个独立技术席位</SubTitle><span className="ti-muted">以最近调度回执为准，非实时进程遥测</span></div>
    <Status loading={plan.loading} error={plan.error} empty={!roles.length}>
      {runs.loading?<div className="ti-note" role="status">正在读取实际调度回执…</div>:
        runs.error?<Alert showIcon type="warning" message="调度回执暂不可读" description={runs.error}/>:
        !Object.keys(latest).length?<div className="ti-note">暂无实际运行回执；以下仅是分工，不代表已派发。</div>:
        <div className="ti-note">最近回执 {dateText(latest.created_at)} · {same?'与当前主人画像一致':'画像版本未确认或已变化；仅显示历史回执'}</div>}
      <div className="ti-seat-grid">
        {roles.map((r,i)=>{
          const id=stringOf(r.id),receipt=receipts.find(s=>s.seat_id===id),stage=stringOf(receipt?.state);
          return <div className="ti-seat" key={id||i}>
            <div className="ti-seat-title"><span className="ti-seat-num">{id||'—'}</span><strong>{factText(r.name)||'未命名席位'}</strong>
              <Tag color={colors[stage]||'default'}>{stage&&states[stage]?states[stage]:runs.loading?'读取中':'无回执'}</Tag></div>
            <p>{factText(r.focus)||factText(r.ownership)||'未返回具体分工'}</p>
            {receipt&&<small className="ti-muted">{receipt.reported_at?'回报 '+dateText(receipt.reported_at):receipt.dispatched_at?'派发 '+dateText(receipt.dispatched_at):'尚无派发时间'}</small>}
          </div>;
        })}
      </div>
      <details className="ti-relations"><summary>评分口径与调度计划</summary>
        <KeyGrid entries={[["评分权重（计划）",obj(plan.data?.score).weights],["评分分档（计划）",obj(plan.data?.score).bands],["每日 / 每周计划",plan.data?.schedule]]}/>
      </details>
    </Status>
  </section>;
}
function SourceList({record}:{record:Obj}) {
  const sources=sourceRows(record);
  return sources.length?<div className="ti-sources-list">{sources.map((s,i)=>{
    const key=stringOf(s.id||s.source_id)||String(i+1),url=s.url||s.source_url;
    return <article className="ti-source" key={key+'-'+i}>
      <div><strong>{key} · <Link url={url}>{factText(s.label||s.title)||stringOf(url)||'未提供链接'}</Link></strong>
       <div className="ti-source-meta"><Tag>{labelOf(s.kind||s.source_kind,stateLabels)}</Tag><Tag>{labelOf(s.access||s.status,stateLabels)}</Tag></div></div>
      <small>{'发布日期：'+dateText(s.published_at)+' · 核验：'+dateText(s.last_checked_at||s.checked_at||s.observed_at)}</small>
      {Boolean(s.locator)&&<small>{'出处：'+factText(s.locator)}</small>}
      {Boolean(s.excerpt||s.note)&&<Fact compact value={s.excerpt||s.note}/>}
    </article>;
  })}</div>:<div className="ti-note">暂无独立证据记录。未核验的来源不计入实际证据。</div>;
}
function KeyGrid({entries}:{entries:[string,unknown][]}) {
  return <dl className="ti-keygrid">{entries.map(([label,value])=><div key={label}><dt>{label}</dt><dd><Fact value={value}/></dd></div>)}</dl>;
}
function DetailFacts({record}:{record:Obj}) {
  const platforms=platformRows(record.platform_support);
  const peers=rows(record.competitors||record.comparisons);
  const basic=obj(record.basic_evidence);
  const evidenced=(field:string)=>({value:record[field],source_ids:rows(basic[field]).length?basic[field]:sourceIds(obj(basic[field]))});
  return <>
    <section className="ti-subsection">
      <SubTitle>项目与架构</SubTitle>
      <div className="ti-links"><Link url={record.project_url}>官方网站</Link><Link url={record.github_url}>GitHub</Link><Link url={record.source_url}>发现原文</Link></div>
      <KeyGrid entries={[
        ['作者 / 组织',evidenced('author')], ['首次公开',evidenced('first_public_at')],
        ['最新版本',evidenced('version')], ['开源许可证',evidenced('license')],
        ['技术栈',evidenced('technology_stack')],['主要用途',evidenced('use_cases')],
        ['核心架构',evidenced('architecture_summary')],['运行时 / 渲染机制',record.architecture||record.runtime],
      ]}/>
    </section>
    <section className="ti-subsection"><SubTitle>平台兼容性 · 8 项逐一核验</SubTitle>
      <div className="ti-platforms">{platforms.map(p=><div key={p.platform} className="ti-platform">
        <div><strong>{p.platform}</strong><Tag color={p.status==='official'?'green':p.status==='community'?'blue':p.status==='unsupported'||p.status==='not_supported'?'red':'default'}>{platformStatusLabels[p.status]}</Tag></div>
        {p.notes&&<p>{p.notes}</p>}
        {p.ids.length>0&&<small>证据：{p.ids.join('、')}</small>}
      </div>)}</div>
      <small className="ti-muted">Android 不等于 HarmonyOS NEXT；Web 不等于微信小程序。未知不是不支持。</small>
    </section>
    <section className="ti-subsection"><SubTitle>性能与生态</SubTitle>
      <KeyGrid entries={[['Benchmark、设备与测试条件',record.benchmark_evidence],['生态成熟度、活跃度与生产应用',record.ecosystem_status]]}/>
    </section>
    <section className="ti-subsection"><SubTitle>竞品差异</SubTitle>
      {peers.length>0?<div className="ti-compare">{peers.map((p,i)=>{
        const v=obj(p);
        return <article key={i}><strong>{factText(v.name||v.title||v.project||v.competitor)||('对照 '+(i+1))}</strong><Fact value={p}/></article>;
      })}</div>:<Fact value={record.competitor_comparison||record.comparisons||record.comparison}/>}
    </section>
    <section className="ti-subsection"><SubTitle>评分依据与风险</SubTitle>
      <div className="ti-eval"><Score value={scoreOf(record)}/><Risk value={riskOf(record)}/></div>
      <Fact value={record.score_dimensions||record.score_evidence||record.technical_score}/>
      <Fact compact value={{value:record.risk_reasons||record.risk_reason||record.risk_notes||record.risks,source_ids:record.risk_source_ids}}/>
    </section>
    <section className="ti-subsection"><SubTitle>原始证据及日期</SubTitle><SourceList record={record}/>{rows(record.source_edges).length>0&&<><h4>本条情报的来源关系</h4><div className="ti-network-list">{rows(record.source_edges).map((edge,i)=>{const e=obj(edge);return <div key={i}><strong>{factText(e.from)||'未知'} → {factText(e.to)||'未知'}</strong><small>{factText(e.relation)||'未知'} · 证据 {sourceIds(e).join('、')||'未返回'}</small></div>;})}</div></>}</section>
  </>;
}
function RelatedTasks({record}:{record:Obj}) {
  const tasks=rows(record.tasks).map(obj);
  return <section className="ti-subsection"><SubTitle>主人项目关联与工程验证</SubTitle>
    <KeyGrid entries={[['路线匹配与实际价值',record.owner_relevance],['现有项目关联、场景和验证标准',record.related_projects],
      ['验证任务方案（非已执行）',record.verification_task],['技术验证状态',labelOf(record.verification_status,stateLabels)],['Agent 报告的工程验证结果（非主人验收）',record.verification_result],['草稿门禁与原因',record.draft_reason]]}/>
    <h4>真实任务看板关联</h4>
    {tasks.length?<div className="ti-task-list">{tasks.map((t,i)=>{
      const id=stringOf(t.id);
      return <div key={id||i} className="ti-task-row"><div><Tag color={t.intent==='verify'?'blue':'default'}>{t.intent==='verify'?'工程验证':t.intent==='share'?'技术分享':factText(t.intent)||'任务'}</Tag>
        {id?<a href={questHref(id)}>{factText(t.title)||id}</a>:<span>{factText(t.title)||'任务 ID 未返回'}</span>}</div>
        <span><Tag>{labelOf(t.status,stateLabels)}</Tag>{t.require_human_review===true&&<Tag color="orange">须主人审核</Tag>}</span>
      </div>;
    })}</div>:<div className="ti-note">尚无已关联任务记录。任务方案不代表已经创建、审批或执行。</div>}
  </section>;
}
function History({resource,projectId}:{resource:Resource<Obj>;projectId:string}) {
  const [extra,setExtra]=useState<Obj[]>([]);
  const [next,setNext]=useState('');
  const [more,setMore]=useState(false);
  const [error,setError]=useState('');
  const pending=useRef<AbortController|null>(null);
  useEffect(()=>{
    pending.current?.abort();setExtra([]);setNext(stringOf(resource.data?.next_cursor));setMore(false);setError('');
    return ()=>pending.current?.abort();
  },[resource.data,projectId]);
  const items=[...rows(resource.data?.items).map(obj),...extra];
  async function moreHistory(){
    if(!next||more)return;
    const c=new AbortController();pending.current=c;setMore(true);setError('');
    try{
      const result=obj(await v2Req<unknown>(endpoint+'/'+encodeURIComponent(projectId)+'/history?cursor='+encodeURIComponent(next),{signal:c.signal}));
      if(c.signal.aborted)return;
      if(result.project_id!==projectId||!Array.isArray(result.items))throw new Error('历史记录不匹配');
      const incoming=result.items.map(obj);
      setExtra(old=>[...old,...incoming]);setNext(stringOf(result.next_cursor));
    }catch(e){if(!c.signal.aborted)setError(e instanceof Error?e.message:'历史读取失败');}
    finally{if(!c.signal.aborted)setMore(false);}
  }
  return <section className="ti-subsection"><SubTitle>历史版本与评分变化</SubTitle>
    <Status loading={resource.loading} error={resource.error} empty={!items.length}>
      <div className="ti-history">{items.map((v,i)=>{
        const r=obj(v.record);
        return <details className="ti-history-item" key={stringOf(v.id)||i}>
          <summary><strong>{factText(v.version)||'版本未知'}</strong><span>{scoreText(scoreOf(r))} · {dateText(v.created_at)}</span></summary>
          <div><small>观察记录 {factText(v.seq)||'未知'} · 证据摘要 {stringOf(v.evidence_hash).slice(0,12)||'未知'}</small>
            <Fact value={r.architecture_summary}/><SourceList record={r}/></div>
        </details>;
      })}</div>
      {next&&<Button loading={more} onClick={()=>void moreHistory()}>加载更多历史</Button>}
      {error&&<Alert showIcon type="error" message={error}/>}
    </Status>
  </section>;
}
function SourceNetwork({plan,network}:{plan:Resource<Obj>;network:Resource<Obj>}) {
  const sources=rows(network.data?.items).map(obj),edges=rows(network.data?.edges).map(obj);
  const seeds=rows(plan.data?.sources).map(obj);
  return <section className="ti-card ti-network" aria-labelledby="ti-network-heading">
    <SubTitle id="ti-network-heading">信息源与关系沉淀</SubTitle>
    <div className="ti-note">只显示实际返回的来源及关系。未读取的 Following 不会被视为已取得关注关系。</div>
    <Status loading={network.loading} error={network.error}>
      <p className="ti-muted">本次返回来源 {sources.length} · 实际关系记录 {edges.length}{network.data?.truncated===true?' · 来源已截断':''}{network.data?.edges_truncated===true?' · 关系已截断':''}</p>
      {sources.length?<div className="ti-network-list">{sources.map((s,i)=><div key={stringOf(s.source_url)||i}>
        <Link url={s.source_url}>{stringOf(s.source_url)||'未返回链接'}</Link><small>{labelOf(s.source_kind,stateLabels)} · 项目 {factText(s.project_count)||'未知'} · 观察 {factText(s.observation_count)||'未知'} · 核验 {dateText(s.last_checked_at)}</small>
      </div>)}</div>:<div className="ti-note">尚无实际来源记录。</div>}
      {edges.length?<details className="ti-relations"><summary>查看来源关系（{edges.length}）</summary>
        <div className="ti-network-list">{edges.map((e,i)=><div key={i}><strong>{factText(e.from)||'未知'} → {factText(e.to)||'未知'}</strong>
          <small>{factText(e.relation)||'关系未知'} · 证据 {sourceIds(e).join('、')||'未返回'}</small></div>)}</div></details>:
        <div className="ti-note">尚无已记录的人物 / 项目关系。</div>}
    </Status>
    {!plan.loading&&!plan.error&&seeds.length>0&&<details className="ti-relations"><summary>计划中的候选信息源（不算证据，{seeds.length}）</summary>
      <div className="ti-network-list">{seeds.map((s,i)=><div key={stringOf(s.id)||i}><Link url={s.url}>{factText(s.title)||'候选原站'}</Link>
        <small>{labelOf(s.status,stateLabels)} · {factText(s.kind)}</small></div>)}</div></details>}
  </section>;
}
function Share({record}:{record:Obj}) {
  const [open,setOpen]=useState(false);
  const [copied,setCopied]=useState('');
  const text=shareText(record),copyArea=useRef<HTMLTextAreaElement>(null);
  useEffect(()=>{setCopied('');setOpen(false);},[record.id,record.latest_observation_id]);
  async function copy(){
    try{await navigator.clipboard.writeText(text);setCopied('已复制完整分享草稿');}
    catch{setOpen(true);setCopied('剪贴板不可用，请在独立阅读中手动复制');}
  }
  return <section className="ti-subsection"><SubTitle>技术分享初稿</SubTitle>
    {text?<>{Array.isArray(record.draft_intents)&&!record.draft_intents.includes('share')&&<Alert showIcon type="warning" message="该稿未通过分享任务门禁，仅供核对，请勿作为已验收分享发布。" description={factText(record.draft_reason)||undefined}/>}<div className="ti-share-actions"><Button icon={<CopyOutlined/>} onClick={()=>void copy()}>复制分享</Button>
      <Button type="primary" onClick={()=>setOpen(true)}>独立阅读</Button><span role="status">{copied}</span></div>
      <pre className="ti-share-preview">{text}</pre>
      <Modal title="技术分享 · 独立阅读" open={open} onCancel={()=>setOpen(false)} width={760}
        footer={<><span role="status">{copied} </span><Button type="primary" icon={<CopyOutlined/>} onClick={()=>void copy()}>复制正文</Button><Button onClick={()=>setOpen(false)}>关闭</Button></>}>
        <p className="ti-muted">仅呈现已提交的草稿，不替代原始证据；未确认的内容不得视为已验证。</p>
        <article className="ti-reader"><pre>{text}</pre></article>
        {copied.includes('手动')&&<textarea aria-label="分享草稿正文" ref={copyArea} value={text} readOnly onFocus={()=>copyArea.current?.select()} rows={8}/>}
      </Modal></>:<div className="ti-note">尚无可独立阅读的技术分享草稿。</div>}
  </section>;
}
export default function TechIntelligencePanel(){
  const [revision,setRevision]=useState(0);
  const plan=useRead(endpoint+'/plan',revision);
  const network=useRead(endpoint+'/sources',revision);
  const runs=useRead(endpoint+'/runs',revision);
  const [list,setList]=useState<Resource<TechRecord[]>>(initial);
  const [cursor,setCursor]=useState('');
  const [more,setMore]=useState(false);
  const [moreError,setMoreError]=useState('');
  const [q,setQ]=useState('');
  const [category,setCategory]=useState('');
  const [band,setBand]=useState('');
  const [risk,setRisk]=useState('');
  const [selected,setSelected]=useState(()=>new URLSearchParams(location.search).get('tech')||'');
  const detailRef=useRef<HTMLElement>(null);
  const moreAbort=useRef<AbortController|null>(null);
  useEffect(()=>{
    const ctrl=new AbortController();moreAbort.current?.abort();
    setList(initial());setCursor('');setMore(false);setMoreError('');
    v2Req<unknown>(endpoint+'?limit=50',{signal:ctrl.signal}).then(raw=>{
      if(ctrl.signal.aborted)return;
      const data=obj(raw);if(!Array.isArray(data.items))throw new Error('接口未返回技术情报列表');
      setList({data:mergeRecords([],data.items.map(obj)),loading:false,error:''});setCursor(stringOf(data.next_cursor));
    }).catch(e=>{if(!ctrl.signal.aborted)setList({data:null,loading:false,error:e instanceof Error?e.message:'无法读取列表'});});
    return ()=>{ctrl.abort();moreAbort.current?.abort();};
  },[revision]);
  useEffect(()=>{
    const sync=()=>setSelected(new URLSearchParams(location.search).get('tech')||'');
    addEventListener('popstate',sync);return()=>removeEventListener('popstate',sync);
  },[]);
  const entries=list.data||[];
  const matches=filterRecords(entries,q,category,band,risk);
  const hasFilter=Boolean(q.trim()||category||band||risk);
  const activeId=(selected&&(!hasFilter||matches.some(r=>r.id===selected))?selected:matches[0]?.id)||'';
  const detail=useRead(activeId?endpoint+'/'+encodeURIComponent(activeId):null,revision);
  const history=useRead(activeId?endpoint+'/'+encodeURIComponent(activeId)+'/history':null,revision);
  const current = detail.data && (obj(detail.data.item).id?obj(detail.data.item):detail.data);
  const resolved=current?.id===activeId?current:null;
  function select(id:string){
    setSelected(id);window.history.replaceState(null,'',techHref(id));
    if(matchMedia('(max-width: 760px)').matches)requestAnimationFrame(()=>detailRef.current?.scrollIntoView({block:'start'}));
  }
  async function loadMore(){
    if(!cursor||more)return;
    const ctrl=new AbortController();moreAbort.current=ctrl;setMore(true);setMoreError('');
    try{
      const raw=obj(await v2Req<unknown>(endpoint+'?limit=50&cursor='+encodeURIComponent(cursor),{signal:ctrl.signal}));
      if(ctrl.signal.aborted)return;
      if(!Array.isArray(raw.items))throw new Error('接口未返回下一页');
      const incoming=raw.items.map(obj);
      setList(old=>({...old,data:mergeRecords(old.data||[],incoming)}));
      setCursor(stringOf(raw.next_cursor));
    }catch(e){if(!ctrl.signal.aborted)setMoreError(e instanceof Error?e.message:'下一页读取失败');}
    finally{if(!ctrl.signal.aborted)setMore(false);}
  }
  const categories=[...new Set(entries.map(r=>stringOf(r.category)).filter(Boolean))];
  const bands=[...new Set(entries.map(r=>scoreBandLabel(scoreOf(r))))];
  const risks=[...new Set(entries.map(riskOf))];
  return <div className="ti-page">
    <header className="ti-header">
      <div><p className="ti-kicker">技术工作台 / TECHNOLOGY INTELLIGENCE</p><h1>技术情报雷达</h1>
        <p>一手技术来源、架构差异、主人路线关联与可追溯的工程验证。</p></div>
      <div className="ti-header-actions"><Tag>{plan.data?factText(plan.data.version)||'计划版本未知':'计划待读取'}</Tag>
        <Button aria-label="刷新技术情报" icon={<ReloadOutlined/>} onClick={()=>setRevision(x=>x+1)}>刷新</Button></div>
    </header>
    <SeatRoles plan={plan} runs={runs}/>
    <section className="ti-card ti-board" aria-label="技术情报列表与详情">
      <div className="ti-board-head"><div><SubTitle>技术情报</SubTitle><small className="ti-muted">已加载 {entries.length} 条{cursor?'（仍有下一页）':''}，筛选仅作用于已加载数据。</small></div>
        <div className="ti-filters">
          <Input aria-label="搜索技术情报" prefix={<SearchOutlined/>} placeholder="搜索名称、技术栈" value={q} onChange={e=>setQ(e.target.value)} allowClear/>
          <Select aria-label="按技术分类筛选" value={category} onChange={setCategory} options={[{value:'',label:'全部分类'},...categories.map(x=>({value:x,label:labelOf(x,categoryLabels)}))]}/>
          <Select aria-label="按评分筛选" value={band} onChange={setBand} options={[{value:'',label:'全部评分'},...bands.map(x=>({value:x,label:x}))]}/>
          <Select aria-label="按风险筛选" value={risk} onChange={setRisk} options={[{value:'',label:'全部风险'},...risks.map(x=>({value:x,label:labelOf(x,riskLabels)}))]}/>
        </div>
      </div>
      <div className="ti-split">
        <aside className="ti-list" aria-label="技术记录列表">
          <Status loading={list.loading} error={list.error} empty={!entries.length}>
            {!matches.length&&<div className="ti-note">当前筛选无匹配结果。</div>}
            {matches.map(r=><button type="button" key={r.id} className={'ti-record'+(r.id===activeId?' is-selected':'')} aria-pressed={r.id===activeId}
              onClick={()=>r.id&&select(r.id)}>
              <div className="ti-record-title">{r.title||'未命名项目'}</div>
              <small>{labelOf(r.category,categoryLabels)} · {dateText(r.observed_at||r.created_at)}</small>
              <div className="ti-record-meta"><Score value={scoreOf(r)}/><Risk value={riskOf(r)}/></div>
              {Boolean(r.observation_count!=null||r.task_count!=null)&&<small>历史观察 {factText(r.observation_count)||'未知'} · 任务 {factText(r.task_count)||'未知'}</small>}
            </button>)}
            {cursor&&<Button block loading={more} onClick={()=>void loadMore()}>加载更多</Button>}
            {moreError&&<Alert type="error" message={moreError} showIcon/>}
          </Status>
        </aside>
        <article className="ti-detail" ref={detailRef} aria-label="技术情报详情">
          {!activeId?<Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="选择一条实际技术情报查看详情"/>:
            <Status loading={detail.loading} error={detail.error} empty={!resolved}>
              {resolved&&<>
                <div className="ti-detail-head"><div><span className="ti-muted">{labelOf(resolved.category,categoryLabels)}</span><h2>{factText(resolved.title)||'未返回标题'}</h2>
                  <small>发现 {dateText(resolved.discovered_at)} · 发布 {dateText(resolved.published_at)} · 最近核验 {dateText(resolved.last_checked_at)}</small></div>
                  <div><Score value={scoreOf(resolved)}/><Risk value={riskOf(resolved)}/></div></div>
                <DetailFacts record={resolved}/><RelatedTasks record={resolved}/><Share record={resolved}/><History projectId={activeId} resource={history.data&&history.data.project_id!==activeId?{data:null,loading:true,error:''}:history}/>
              </>}
            </Status>}
        </article>
      </div>
    </section>
    <SourceNetwork plan={plan} network={network}/>
  </div>;
}
