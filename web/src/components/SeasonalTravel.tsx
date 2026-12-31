import {useEffect,useId,useMemo,useRef,useState} from 'react';
import {Button,Card,Empty,Flex,Input,Pagination,Space,Spin,Tag,Typography} from 'antd';
import {CloudDownloadOutlined,EnvironmentOutlined,LinkOutlined,ReloadOutlined,UploadOutlined} from '@ant-design/icons';
import GlobalHeader from './GlobalHeader';
import TravelPhoto from './TravelPhoto';
import {ALL_REGIONS,buildRegionModel,type RegionCatalog,type RegionSelection} from './travelRegionModel';
import './SeasonalTravel.css';

type Season='spring'|'summer'|'autumn'|'winter';
type Category='scenery'|'nature'|'food'|'notice'|'unknown'|'attraction';
type Row={
  provinceCode?:string|null;cityCode?:string|null;districtCode?:string|null;
  snapshotDate?:string|null;announcementDate?:string|null;grade?:string|null;
  id:string;sourceId:string;place:string|null;region:string|null;country:string;category:Category;
  seasons:Season[];months:number[];seasonBasis:string|null;summary:string|null;sourceUrl:string;sourceLocator?:string|null;provider:string;
  publishedDate:string|null;eventDate:string|null;sourceUpdatedAt:string|null;observedAt:string;
  validUntil:string|null;currentStatus:'unknown';isLive:false;event:string;license:string;licenseUrl:string|null;
  evidence:'source-read'|'open-index'|'user-import';entityId?:string;indexStatus?:'observed'|'retained';
};
type Run={
 id:string;mode:'collect'|'import';sourceId?:string;status:string;started:string;finished?:string;total:number;
 attempted:number;settled:number;succeeded:number;rawCount?:number|null;collected:number;message:string;
 retained?:boolean;retainedCount?:number;missingCount?:number|null;observations?:Row[];newCount?:number;recheckedCount?:number;
};
type Source={id:string;provider:string;url:string|null;license:string;termsUrl?:string;cadence:string;checkedAt:string|null;lastDataAt?:string|null;nextAllowedAt?:string|null;latestRun?:Run|null};
type Snapshot={version:1;active:Run|null;error:string|null;nextAllowedAt:string|null;coverage:string;rows:Row[];runs:Run[];sources:Source[];regions?:RegionCatalog};

const endpoint='/api/travel/runs';
const seasonLabel:Record<Season,string>={spring:'春季',summer:'夏季',autumn:'秋季',winter:'冬季'};
const seasonOrder:Season[]=['spring','summer','autumn','winter'];
const categoryLabel:Record<Category,string>={scenery:'山水风景',nature:'自然景观',food:'地方美食',notice:'开放与出行公告',unknown:'类别未核实',attraction:'官方历史景区'};
const categoryColor:Record<Category,string>={scenery:'blue',nature:'green',food:'gold',notice:'orange',unknown:'default',attraction:'cyan'};
const evidenceLabel:Record<Row['evidence'],string>={'source-read':'原文短事实','open-index':'开放实体索引','user-import':'用户导入 · 待核实'};
const statusLabel:Record<string,string>={running:'采集中',complete:'已结束',interrupted:'已中断',blocked:'来源受限',unavailable:'来源不可用',empty:'未取得可用记录',version_changed:'官方源更新 · 待核对'};
const runStats=(run:Run)=>'核对 '+run.collected+' 条'+(typeof run.newCount==='number'&&typeof run.recheckedCount==='number'?' · 新入库 '+run.newCount+' · 已有重核 '+run.recheckedCount:' · 新入库/重核未区分');
const events:Record<string,string>={closure_reported:'曾报告关闭',reopening_reported:'曾报告恢复'};
const format=(s:string|null|undefined)=>!s?'未知':s.length===10?s:new Date(s).toLocaleString('zh-CN',{timeZone:'Asia/Shanghai'});
const headers={'x-repo-board':'1'};
const pageSize=12;
const EMPTY_ROWS:Row[]=[];
const safeHref=(value:string)=>{try{const u=new URL(value);return u.protocol==='https:'&&!u.username&&!u.password?u.href:undefined}catch{return undefined}};
const opt=(v:string,l:string)=>({value:v,label:l});

// The scrolling travel shell can leave a portal-based popup at its initial
// off-screen alignment sentinel. A small in-flow list keeps every option
// inside the same scroll container and works with mouse, touch and keyboard.
function TravelPicker({label,value,options,onChange,history=false,disabled=false}:{
 label:string;value:string;options:{value:string;label:string}[];onChange:(value:string)=>void;history?:boolean;disabled?:boolean;
}){
 const id=useId(),[open,setOpen]=useState(false);
 const root=useRef<HTMLDivElement>(null),trigger=useRef<HTMLButtonElement>(null),list=useRef<HTMLDivElement>(null),keyboardOpen=useRef(false);
 const current=Math.max(0,options.findIndex(o=>o.value===value));
 const pick=(index:number)=>{list.current?.querySelectorAll<HTMLButtonElement>('[role="option"]')[Math.max(0,Math.min(options.length-1,index))]?.focus();};
 const close=()=>{setOpen(false);trigger.current?.focus({preventScroll:true});};
 const choose=(next:string)=>{onChange(next);close();};
 useEffect(()=>{
  if(!open)return;
  // The list participates in normal layout; scrolling it into view cannot
  // create an overlapping/floating element or an off-screen portal.
  list.current?.scrollIntoView({block:'nearest',inline:'nearest'});
  if(keyboardOpen.current){keyboardOpen.current=false;pick(current);}
  const outside=(e:PointerEvent)=>{if(e.target instanceof Node&&!root.current?.contains(e.target))setOpen(false);};
  document.addEventListener('pointerdown',outside);
  return()=>document.removeEventListener('pointerdown',outside);
 },[open,current,options.length]);
 return <div ref={root} className={'travel-picker'+(history?' travel-picker-history':'')} onBlur={e=>{
  if(e.relatedTarget instanceof Node&&!e.currentTarget.contains(e.relatedTarget))setOpen(false);
 }}>
  <button ref={trigger} type="button" className="travel-picker-trigger" aria-label={label}
   disabled={disabled} aria-haspopup="listbox" aria-expanded={!disabled&&open} aria-controls={!disabled&&open?id:undefined}
   onClick={()=>{keyboardOpen.current=false;setOpen(!open);}}
   onKeyDown={e=>{
    if(e.key==='Escape'&&open){e.preventDefault();close();}
    if(e.key==='ArrowDown'||e.key==='ArrowUp'){e.preventDefault();if(open)pick(current);else{keyboardOpen.current=true;setOpen(true);}}
   }}>
   <span className="travel-picker-value">{options[current]?.label||value}</span>
   <span className={'travel-picker-chevron'+(open?' is-open':'')} aria-hidden="true"/>
  </button>
  {!disabled&&open&&<div ref={list} id={id} className="travel-picker-list" role="listbox" aria-label={label}>
   {options.map((option,i)=><button key={option.value} type="button" role="option" aria-selected={option.value===value}
    className="travel-picker-option" onClick={()=>choose(option.value)} onKeyDown={e=>{
     if(e.key==='Escape'){e.preventDefault();close();}
     else if(e.key==='ArrowDown'){e.preventDefault();pick(i+1);}
     else if(e.key==='ArrowUp'){e.preventDefault();pick(i-1);}
     else if(e.key==='Home'){e.preventDefault();pick(0);}
     else if(e.key==='End'){e.preventDefault();pick(options.length-1);}
    }}>{option.label}</button>)}
  </div>}
 </div>;
}
function SourceLink({url,children}:{url:string|null;children:React.ReactNode}){
 const href=url?safeHref(url):undefined;
 return href?<a href={href} target="_blank" rel="noopener noreferrer"><LinkOutlined aria-hidden="true"/> {children}</a>:<span>{children}</span>;
}

function TravelCard({row}:{row:Row}){
 return <Card size="small" className="travel-record" title={<Space size={6} wrap><Tag color={categoryColor[row.category]}>{categoryLabel[row.category]}</Tag><Tag>{evidenceLabel[row.evidence]}</Tag></Space>}>
   <h3>{row.place||'具体地点待核实'}</h3>
   <TravelPhoto row={row}/>
   <div className="travel-location"><EnvironmentOutlined aria-hidden="true"/> {[row.country,row.region||'地区未知'].join(' · ')}</div>
   <div className="travel-seasons">{row.seasons.length?row.seasons.map(s=><Tag key={s}>{seasonLabel[s]}</Tag>):<Tag>适游季未知</Tag>}
   {row.months.length>0&&<span>{row.months.join('、')}月</span>}</div>
   {row.summary&&<p className="travel-fact">{row.summary}</p>}
   {row.seasonBasis&&<p className="travel-note">季节依据：{row.seasonBasis}</p>}
   {row.event!=='reference'&&<p className="travel-note">历史事件：{events[row.event]||row.event}</p>}
   <dl className="travel-dates">
      <dt>原文发布日期</dt><dd>{format(row.publishedDate)}</dd>
      <dt>事件日期</dt><dd>{format(row.eventDate)}</dd>
      <dt>来源更新时间</dt><dd>{format(row.sourceUpdatedAt)}</dd>
      <dt>资料核对/采集</dt><dd>{format(row.observedAt)}</dd>
      {row.snapshotDate&&<><dt>名录截至</dt><dd>{format(row.snapshotDate)}</dd></>}
      {row.announcementDate&&<><dt>评定公告日</dt><dd>{format(row.announcementDate)}</dd></>}
      {row.grade&&<><dt>历史等级</dt><dd>{row.grade}（当前等级未知）</dd></>}
   </dl>
   {row.indexStatus==='retained'&&<div className="travel-note"><Tag color="orange">本轮未取到 · 保留历史记录</Tag> 原采集时间未更新。</div>}
   <div className="travel-note">当前开放、客流与实际游览体验均未知。非现场实时数据。</div>
   <div className="travel-source"><SourceLink url={row.sourceUrl}>{row.provider} · 原始来源</SourceLink></div>
   {row.sourceLocator&&<div className="travel-note">原文位置：{row.sourceLocator}</div>}
   <div className="travel-note"><SourceLink url={row.licenseUrl}>{row.license}</SourceLink></div>
 </Card>;
}

export default function SeasonalTravel(){
 const [snapshot,setSnapshot]=useState<Snapshot>();
 const [error,setError]=useState('');
 const [busy,setBusy]=useState(false);
 const [refresh,setRefresh]=useState(0);
 const [season,setSeason]=useState('all'),[month,setMonth]=useState('all'),[category,setCategory]=useState('all');
 const [region,setRegion]=useState<RegionSelection>(ALL_REGIONS),[query,setQuery]=useState(''),[historyId,setHistoryId]=useState('current');
 const [page,setPage]=useState(1);
 const [officialSourceId,setOfficialSourceId]=useState('none');
 const fileRef=useRef<HTMLInputElement>(null);
 const [now,setNow]=useState(Date.now());
 useEffect(()=>{
    let live=true;let timer:number|undefined;const controller=new AbortController();
    async function load(){
      try{
        const res=await fetch(endpoint,{headers,cache:'no-store',signal:controller.signal});
        if(!res.ok)throw Error('旅行资料读取失败 '+res.status);
        const data:Snapshot=await res.json();
        if(data.version!==1||!Array.isArray(data.rows)||!Array.isArray(data.runs))throw Error('旅行资料格式不符');
        if(!live)return;
        setSnapshot(data);setBusy(!!data.active);setError(data.error||'');
        if(data.active)timer=window.setTimeout(load,1500);
      }catch(e){if(live){setError(String(e));setBusy(false);}}
    }
    void load();
    return()=>{live=false;controller.abort();window.clearTimeout(timer);};
 },[refresh]);
 useEffect(()=>{
   const timer=window.setInterval(()=>setNow(Date.now()),30000);
   return()=>window.clearInterval(timer);
 },[]);
 const selected=historyId==='current'?undefined:snapshot?.runs.find(r=>r.id===historyId);
 const rows=selected?(selected.observations||EMPTY_ROWS):(snapshot?.rows||EMPTY_ROWS);
 const regionModel=useMemo(()=>buildRegionModel(snapshot?.regions,rows),[snapshot?.regions,rows]);
 const selectedRegion=useMemo(()=>regionModel.normalize(region),[regionModel,region]);
 const cityOptions=regionModel.cityOptions(selectedRegion.province);
 const districtOptions=regionModel.districtOptions(selectedRegion.province,selectedRegion.city);
 const filtered=useMemo(()=>rows.filter(r=>
   (season==='all'||(season==='unknown'?!r.seasons.length:r.seasons.includes(season as Season)))&&
   (month==='all'||r.months.includes(Number(month)))&&
   (category==='all'||r.category===category)&&
   regionModel.matches(r,selectedRegion)&&
   (!query.trim()||[r.place,r.region,r.country,r.summary,r.provider].filter(Boolean).join(' ').toLocaleLowerCase().includes(query.trim().toLocaleLowerCase()))
 ),[rows,season,month,category,regionModel,selectedRegion,query]);
 const known=rows.filter(r=>r.seasons.length>0).length;
 const unknown=rows.length-known;
 const pendingSeason=rows.filter(r=>r.seasons.length>0&&r.evidence==='user-import').length;
 const last=snapshot?.runs[0];
 const sources=snapshot?.sources.filter(s=>s.id!=='curated')||[];
 const officialSources=sources.filter(s=>['fujian-official','beijing-official','wuhan-official'].includes(s.id));
 const officialSource=officialSources.find(s=>s.id===officialSourceId);
 const cooling=(id:string)=>{const t=sources.find(s=>s.id===id)?.nextAllowedAt;return !!t&&Date.parse(t)>now;};
 function resetPage(){setPage(1);}
 function resetFilters(){setSeason('all');setMonth('all');setCategory('all');setRegion(ALL_REGIONS);setQuery('');resetPage();}
 async function submit(action:'collect'|'import',file?:File,sourceId?:string){
   if(busy)return;setBusy(true);setError('');
   try{
     if(file&&file.size>1024*1024)throw Error('JSON不得超过1MB');
     const body=action==='collect'?{action,sourceId}:{action,data:JSON.parse(await file!.text())};
     const res=await fetch(endpoint,{method:'POST',headers:{...headers,'Content-Type':'application/json'},body:JSON.stringify(body)});
     const result=await res.json();
     if(!res.ok)throw Error(result.error||'请求失败 '+res.status);
     setHistoryId('current');resetFilters();setRefresh(v=>v+1);
   }catch(e){setError(String(e));setBusy(false);}
 }
 const currentPage=Math.min(page,Math.max(1,Math.ceil(filtered.length/pageSize)));
 return <div className="travel-shell">
  <GlobalHeader current="travel"/>
  <main className="travel-main">
    <section className="travel-head">
      <div><Typography.Title level={3} style={{margin:'0 0 6px'}}>四季旅游</Typography.Title>
       <div className="travel-note">按季节、地区寻找山水、自然景观和地方美食。先看真实来源，再决定去哪。</div></div>
      <Space wrap>
       <div className="travel-official-source"><TravelPicker label="官方景区名录来源" value={officialSource?officialSourceId:'none'} onChange={setOfficialSourceId} disabled={!officialSources.length} options={[opt('none','选择官方景区名录来源'),...officialSources.map(s=>opt(s.id,s.provider+(cooling(s.id)?' · 冷却中':'')))]}/></div>
       <Button type="primary" icon={<CloudDownloadOutlined/>} loading={busy} disabled={!officialSource||busy||cooling(officialSource.id)} onClick={()=>void submit('collect',undefined,officialSource?.id)}>核对官方景区名录</Button>
       <Button icon={<CloudDownloadOutlined/>} disabled={!snapshot||busy||!sources.some(s=>s.id==='wikidata-cn')||cooling('wikidata-cn')} onClick={()=>void submit('collect',undefined,'wikidata-cn')}>采集首批公开实体</Button>
       <Button icon={<ReloadOutlined/>} onClick={()=>setRefresh(v=>v+1)}>刷新记录</Button>
       <Button icon={<UploadOutlined/>} disabled={!snapshot||busy} onClick={()=>fileRef.current?.click()}>导入资料 JSON</Button>
       <input ref={fileRef} type="file" accept=".json,application/json" hidden aria-label="导入资料 JSON 文件" onChange={e=>{const f=e.target.files?.[0];if(f)void submit('import',f);e.target.value='';}}/>
      </Space>
    </section>
    {!snapshot&&!error?<Spin size="large"/>:<>
      <div className="travel-season-grid" role="group" aria-label="季节快捷筛选">
       {seasonOrder.map(s=><button key={s} type="button" aria-pressed={season===s} className={'travel-season travel-'+s+(season===s?' is-active':'')} onClick={()=>{setSeason(season===s?'all':s);resetPage();}}>
         <span>{seasonLabel[s]}</span><b>{rows.filter(r=>r.seasons.includes(s)).length}</b><small>{season===s?'已选择 · 再点取消':'季节线索（含待核）'}</small>
       </button>)}
      </div>
      <Card size="small" title="旅行资料" extra={<Button type="link" onClick={resetFilters}>清空筛选</Button>}>
       <div className="travel-filters">
        <Input.Search allowClear aria-label="搜索旅行资料" placeholder="搜地点、美食、地区、来源" value={query} onChange={e=>{setQuery(e.target.value);resetPage();}}/>
        <TravelPicker label="季节线索" value={season} onChange={v=>{setSeason(v);resetPage();}} options={[opt('all','所有季节'),...seasonOrder.map(s=>opt(s,seasonLabel[s])),opt('unknown','季节未知')]}/>
        <TravelPicker label="月份" value={month} onChange={v=>{setMonth(v);resetPage();}} options={[opt('all','所有月份'),...Array.from({length:12},(_,i)=>opt(String(i+1),(i+1)+'月'))]}/>
        <TravelPicker label="类别" value={category} onChange={v=>{setCategory(v);resetPage();}} options={[opt('all','所有类别'),...Object.entries(categoryLabel).map(([k,v])=>opt(k,v))]}/>
       </div>
       <section className="travel-region-section" aria-label="行政区划筛选">
        <div className="travel-region-heading"><strong>地区 · 省 / 市 / 区县</strong>
         <Button size="small" type="link" disabled={selectedRegion.province==='all'} onClick={()=>{setRegion(regionModel.back(selectedRegion));resetPage();}}>返回上一级</Button>
        </div>
        <div className="travel-region-grid">
         <div><span className="travel-region-label">省 / 直辖市</span><TravelPicker label="省 / 直辖市" value={selectedRegion.province} onChange={v=>{setRegion({province:v,city:'all',district:'all'});resetPage();}} options={regionModel.provinceOptions}/></div>
         <div><span className="travel-region-label">地级市 / 直属县区</span><TravelPicker key={selectedRegion.province} label="地级市 / 直属县区" disabled={cityOptions.length<=1} value={selectedRegion.city} onChange={v=>{setRegion({...selectedRegion,city:v,district:'all'});resetPage();}} options={cityOptions}/></div>
         <div><span className="travel-region-label">区县 / 县级市</span><TravelPicker key={selectedRegion.province+'/'+selectedRegion.city} label="区县 / 县级市" disabled={districtOptions.length<=1} value={selectedRegion.district} onChange={v=>{setRegion({...selectedRegion,district:v});resetPage();}} options={districtOptions}/></div>
        </div>
        <p className="travel-note">行政目录：{regionModel.provinceCount} 个省级 / {regionModel.cityCount} 个地级 / {regionModel.districtCount} 个县级（共 {regionModel.nodeCount} 节点）{snapshot?.regions?.version&&<> · 版本 {snapshot.regions.version}</>}{snapshot?.regions?.sourceUrl&&<> · <SourceLink url={snapshot.regions.sourceUrl}>原始行政区划</SourceLink></>}{snapshot?.regions?.sourceAsOf&&<> · 数据基准日 {format(snapshot.regions.sourceAsOf)}</>}{snapshot?.regions?.observedAt&&<> · 核对 {format(snapshot.regions.observedAt)}</>}{snapshot?.regions?.license&&<> · 许可 {snapshot.regions.license}</>}。{regionModel.unexpandedProvinces.length>0&&<>未展开下级：{regionModel.unexpandedProvinces.join('、')}。 </>}基准日后的行政变更待核。目录范围不等于旅游覆盖；{regionModel.nodeCount===0?'暂无行政目录，可用地点/地区原文搜索。':''}各层统计为本资料库的记录数（含历史或待核），景点线索为有地点的景区/自然/风景记录，非去重景点总数。0条表示待补，不代表当地没有景点。未核地区不强行归入区县。</p>
       </section>
       <p className="travel-note" aria-live="polite">{filtered.length} 条符合筛选 · 未知季节不会混入指定季节或月份。</p>
       {filtered.length?<><div className="travel-record-grid">{filtered.slice((currentPage-1)*pageSize,currentPage*pageSize).map(r=><TravelCard key={r.id} row={r}/>)}</div>
         <Pagination simple current={currentPage} total={filtered.length} pageSize={pageSize} onChange={setPage} className="travel-pagination"/></>:
         <Empty description={snapshot?'当前筛选没有符合条件的资料':'暂无可读取资料'}/>}
      </Card>
      <Card size="small" title="采集来源与历史" extra={<span className="travel-note">当前资料 {rows.length} 条 · 季节线索 {known}（待核 {pendingSeason}） · 未知 {unknown}</span>}>
       <div className="travel-source-overview"><Tag>历史资料 · 非实时</Tag><span className="travel-note">当前开放、客流、天气及游览体验未核实。</span></div>
       {snapshot?.coverage&&<details className="travel-import-help"><summary>资料范围与限制</summary><p>{snapshot.coverage}</p></details>}
       {error&&<div className="travel-source-message" role="alert"><Tag color="error">读取/采集失败</Tag>{error}；历史资料未视为新数据。</div>}
       {snapshot?.active&&<div className="travel-source-message" role="status"><Tag color="processing">采集中</Tag>{snapshot.active.message} · 尝试 {snapshot.active.attempted} / 已结算 {snapshot.active.settled} / 成功 {snapshot.active.succeeded} / 计划 {snapshot.active.total}</div>}
       <div className="travel-sources-grid">{snapshot?.sources.map(s=>{const run=s.latestRun;return <div key={s.id} className="travel-source-info">
        <strong><SourceLink url={s.url}>{s.provider}</SourceLink></strong><div className="travel-note">{s.cadence}</div><div className="travel-note">本资料视图：{rows.filter(r=>r.sourceId===s.id).length} 条</div>
        {run&&<><div className="travel-note"><Tag color={run.status==='complete'?'success':'warning'}>{run.status==='complete'&&run.missingCount?'部分记录未取得':statusLabel[run.status]||run.status}</Tag> 最近运行：{runStats(run)}</div><div className="travel-note">{run.message}{run.retained?'；'+(run.retainedCount??'部分')+' 条旧资料保留原采集时间，未计入本轮新增。':''}</div></>}
        {cooling(s.id)&&<div className="travel-note"><Tag color="orange">来源冷却</Tag>至 {format(s.nextAllowedAt)} · 不自动切换</div>}
        {s.lastDataAt&&now-Date.parse(s.lastDataAt)>24*60*60*1000&&<div className="travel-note">超过24小时未取得新资料，属于历史参考。</div>}
        <div><SourceLink url={s.termsUrl||null}>{s.license}</SourceLink></div><div className="travel-note">{s.id!=='curated'?'最近有效来源应答：':'最近原文核对：'}{format(s.checkedAt)}</div>{s.id!=='curated'&&<div className="travel-note">最近取得数据时间：{format(s.lastDataAt)}</div>}
       </div>;})}</div>
       <Flex gap={8} wrap="wrap" align="center" style={{marginTop:12}}>
        <TravelPicker label="采集历史" history value={historyId} onChange={v=>{setHistoryId(v);resetFilters();}}
         options={[opt('current','当前资料库'),...(snapshot?.runs||[]).map(r=>opt(r.id,(r.mode==='import'?'导入':sources.find(s=>s.id===(r.mode==='collect'&&r.sourceId==null?'wikidata-cn':r.sourceId))?.provider||'来源未核')+' · '+format(r.started)+' · '+(statusLabel[r.status]||r.status)))]}/>
        {(selected||last)&&<span className="travel-note">{(selected||last)!.message} · {runStats((selected||last)!)}；尝试 {(selected||last)!.attempted} · 已结算 {(selected||last)!.settled} · 成功 {(selected||last)!.succeeded}</span>}
       </Flex>
       <details className="travel-import-help"><summary>JSON 导入格式与许可边界</summary>
        <p>文件为 version: 1 与 rows 数组（最多200条）。每条必填 country、category、provider、sourceUrl，place 或 region 至少一个。可选 seasons（spring/summer/autumn/winter）、months（1–12）、seasonBasis、publishedDate、sourceUpdatedAt（YYYY-MM-DD）、sourceLocator（原文事实位置）、summary（最多160字符的自写事实）、license、licenseUrl。用户导入只标“待核实”；不会自动读取链接、保存媒体或变成实时数据。禁止输入私人/敏感链接、账号、凭证或个人数据。</p>
        <pre>{JSON.stringify({version:1,rows:[{place:'（填写实际地点）',region:'（实际地区）',country:'中国',category:'nature',seasons:[],provider:'（原始来源机构）',sourceUrl:'https://example.org/source',publishedDate:null,summary:null}]},null,2)}</pre>
       </details>
      </Card>
    </>}
  </main>
 </div>;
}
