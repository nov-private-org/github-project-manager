import {useEffect, useState} from 'react';
import {Alert, Button, Card, Flex, Select, Space, Table, Tag, Typography} from 'antd';
import GlobalHeader from './GlobalHeader';

type Query = {skipped?:Record<string,number>; firstError?:string; direct?:string; directCalls?:number; directError?:string; engine?:string; indexCalls?:number; indexError?:string; domain:string; region:string; query:string; error?:string; hits:number; collected:number};
type Platform = {
  name:string; hits:number; calls:number; collected:number; rejected:number; pending:number;
  duplicate:number; modelTokens:number; queries:Query[];
};
type Listing = {
  platform:string; source:string; title:string; area:string; sqm:number; rent:number;
  layout?:string; direction?:string; updated?:string; published?:string; change:string;
  failed:string[]; missing:string[]; risks:string[]; status:'rejected'|'pending'|'duplicate';
  duplicateOf?:string; images:string[];
};
type Run = {started:string; provider:string; platforms:Platform[]; rows:Listing[]};
type Snapshot = {active?:{done:number;stage?:string}; error?:string; limit:number; runs:Run[]};
const labels={pending:'待核实',rejected:'淘汰',duplicate:'重复'};
const endpoint='/api/rental/runs';
const headers={'x-repo-board':'1'};
const format=(s:string)=>new Date(s).toLocaleString('zh-CN',{timeZone:'Asia/Shanghai'});

export function Report({run}:{run:Run}) {
  const [source,setSource]=useState('');
  const [status,setStatus]=useState('');
  const filtered=run.rows.filter(r=>(!source||r.platform===source)&&(!status||r.status===status));
  const imported=run.provider==='外部检索导入';
  const sum=(key:'calls'|'hits'|'collected'|'rejected'|'pending'|'duplicate')=>run.platforms.reduce((n,p)=>n+p[key],0);
  const incomplete=run.platforms.flatMap(p=>p.queries).filter(q=>q.error).length;
  return <>
    <Card size="small" title={run.provider+' · '+format(run.started)+'（北京时间）'}>
      <Space wrap>
        <b>采集 {sum('collected')}</b><span>淘汰 {sum('rejected')}</span>
        <span>待核实 {sum('pending')}</span><span>重复 {sum('duplicate')}</span>
        <span>原始条目 {sum('hits')}</span><span>未提取地区 {incomplete}</span>
      </Space>
      <p>GPM 本轮未调用生成模型，消耗 0 Token。{imported?'导入前的搜索和 AI 用量未知。':'网络请求 '+sum('calls')+' 次，服务方额度未返回。'}采集时间不代表房源更新时间。</p>
      <Table<Platform> size="small" rowKey="name" dataSource={run.platforms} pagination={false}
        scroll={{x:760}} expandable={{expandedRowRender:p=>p.queries.map(q=>
          <div key={q.region}>
            <b>{q.region} · 条目 {q.hits} / 采集 {q.collected}</b>
            {q.directCalls!=null&&<div>直连 {q.directCalls} 次 · {q.directError||'已提取'} {q.direct&&<a href={q.direct} target="_blank" rel="noreferrer">查看入口</a>}</div>}
            {q.skipped&&<div>{Object.entries(q.skipped).map(([why,n])=>why+' '+n).join(' · ')}</div>}
            {q.firstError&&<div>首次检索 {q.firstError}，已重试</div>}
            {(q.engine||q.directCalls==null)&&<div>{q.engine||'索引'} {q.indexCalls!=null?q.indexCalls+' 次':''} · site:{q.domain} {q.query} · {q.indexError||q.error||'完成'}</div>}
          </div>)}}
        columns={[
          {title:'平台',dataIndex:'name',render:name=><Button type="link" onClick={()=>setSource(name)}>{name}</Button>},
          {title:'查询',render:(_,p)=>p.collected?<Tag color="green">已提取</Tag>:p.queries.some(q=>q.error)?<Tag color="orange">查看原因</Tag>:'未提取详情'},
          {title:imported?'导入批次':'请求',dataIndex:'calls'},{title:'条目',dataIndex:'hits'},
          {title:'采集',dataIndex:'collected'},{title:'淘汰',dataIndex:'rejected'},
          {title:'待核实',dataIndex:'pending'},{title:'重复',dataIndex:'duplicate'},
          {title:'GPM Token',dataIndex:'modelTokens'},
        ]}/>
    </Card>
    <Card size="small" title="房源明细">
      <Space wrap>
        <Select aria-label="按平台过滤" value={source} onChange={setSource} style={{width:150}}
          options={['',...run.platforms.map(p=>p.name)].map(value=>({value,label:value||'全部平台'}))}/>
        <Select aria-label="按状态过滤" value={status} onChange={setStatus} style={{width:130}}
          options={[{value:'',label:'全部状态'},...Object.entries(labels).map(([value,label])=>({value,label}))]}/>
        <span>{filtered.length} 条 · 展开查看缺失证据和风险</span>
      </Space>
      <Table<Listing> size="small" scroll={{x:880}} dataSource={filtered}
        rowKey={r=>String(run.rows.indexOf(r))} pagination={{pageSize:15,showSizeChanger:false}}
        expandable={{expandedRowRender:r=><>
          <p>首次发布日期 {r.published||'未知'} · {r.change} · 图片链接指纹 {r.images.length} 个</p>
          {r.duplicateOf&&<p>重复来源 {r.duplicateOf}</p>}
          <p>风险 {r.risks.join('、')||'暂无已识别提示'}</p>
          <p>待核实 {r.missing.join('、')||'无'}</p>
        </>}} columns={[
          {title:'来源',dataIndex:'platform'},
          {title:'原帖',width:240,render:(_,r)=><a href={r.source} target="_blank" rel="noreferrer">{r.title||r.source}</a>},
          {title:'地区',dataIndex:'area'},{title:'月租',dataIndex:'rent'},
          {title:'面积 / 户型',render:(_,r)=>[r.sqm+'㎡',r.layout,r.direction].filter(Boolean).join(' ')},
          {title:'房源更新',render:(_,r)=>r.updated||'未知'},
          {title:'筛选结果',render:(_,r)=>[labels[r.status],...r.failed].join(' · ')},
        ]}/>
    </Card>
  </>;
}

export default function Rental() {
  const [data,setData]=useState<Snapshot>();
  const [index,setIndex]=useState(0);
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState('');
  const [tick,setTick]=useState(0);
  useEffect(()=>{
    let live=true;
    let timer:number;
    async function load(){
      try {
        const res=await fetch(endpoint,{headers,cache:'no-store'});
        if (!res.ok) throw Error('读取失败 '+res.status);
        const result:Snapshot=await res.json();
        if (!live) return;
        setData(result);
        setBusy(!!result.active);
        if(result.active) timer=window.setTimeout(load,3000);
      } catch(e){if(live){setError(String(e));setBusy(false);}}
    }
    void load();
    return ()=>{live=false;window.clearTimeout(timer);};
  },[tick]);
  async function start(file?:File){
    setError('');setBusy(true);
    try {
      const res=await fetch(endpoint,{method:'POST',headers:file?{...headers,'Content-Type':'application/json'}:headers,body:file});
      if (!res.ok) throw Error((await res.json()).error||'启动失败');
      setIndex(0);
    }catch(e){setError(String(e));}
    finally{setTick(t=>t+1);}
  }
  const run=data?.runs[index];
  return <div style={{height:'100dvh',overflow:'auto'}}>
    <GlobalHeader current="rental"/>
    <Flex vertical gap={16} style={{maxWidth:1280,margin:'auto',padding:16}}>
      <Typography.Title level={3}>找租房</Typography.Title>
      <div>广州新塘、惠州 · 月租 ≤ 1000 元 · 35–45㎡ · 纯住宅一室一厅 · 朝南独立阳台</div>
      <Space wrap>
        <Button type="primary" loading={busy} disabled={!data} onClick={()=>void start()}>开始采集</Button>
        <Button onClick={()=>{setTick(t=>t+1);setError('');}}>刷新</Button>
        <label>导入检索 JSON <input type="file" accept=".json" disabled={busy} onChange={e=>{
          const f=e.target.files?.[0]; if(f) void start(f); e.target.value='';
        }}/></label>
        {!!data?.runs.length&&<Select aria-label="采集历史" value={index} onChange={setIndex} style={{width:230}}
          options={data.runs.map((r,value)=>({value,label:format(r.started)}))}/>}
      </Space>
      <div>先直连公开页面，缺少房源时自动补查索引。每轮最多 32 次直连和 33 次检索（含一次限流重试）。受限渠道单独冷却。缺少实拍、日照或夜间噪音证据的房源不作推荐。</div>
      {data?.active&&<Alert type="info" title={(data.active.stage||'正在采集')+' '+data.active.done+' / '+data.limit+'，下方保留历史结果'}/>}
      {(error||data?.error)&&<Alert type="error" title={error||data?.error}/>}
      {run?<Report key={run.started} run={run}/>:<p>暂无已完成的采集记录</p>}
    </Flex>
  </div>;
}
