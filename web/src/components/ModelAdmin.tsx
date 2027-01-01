import { InboxControls } from './InboxProcessing';
import Tool from '../fieldkit/Tool';
import '../../../quota-kit/widget.js';
import './ModelAdmin.css';
import { channelItems, creditGuard, modelRows, modelStatus, modelProbeGuard, quotaDisplayBlocked, receiptLabel, verifiedSuccess, type ModelContext, type QuotaItem } from '../../../quota-kit/dashboard.mjs';
declare global {
  interface Window {
    QuotaKit:{batteryColor:(ratio:number)=>string; battery:(options:{remaining?:number|null;limit?:number|null;estimate:boolean})=>HTMLElement;
      panel:(root:HTMLElement,items:QuotaItem[])=>void}
  }
}
import { useEffect, useRef, useState } from 'react';
import { Alert, App, Button, Card, Form, Input, InputNumber, Popconfirm, Select, Space, Switch, Table, Tag, Typography } from 'antd';
import { req } from '../api';
import UsagePause, { type Policy } from './UsagePause';
import CloudResources from './CloudResources';
import { SubscriptionQuota } from './Briefing';

type Meter = {model:string; hours:number; used:number; limit:number|null; remaining:number|null; calls:number; ok:number; missing:number; headroom:number|null; availableCalls:number|null; last429?:number; until?:number; resetsAt?:string};
type Channel = {id:string;vendor:string;model:string;enabled:boolean;limit:number;used:number;until?:number};
type Receipt = {at:number;kind:string;model:string;status:number;input?:number;output?:number;total?:number;credits?:number};
type Trend = {
  cancelled?:number;
  hours:number; used:number; reference:number|null; remaining:number|null; safe:number|null;
  attempts:number; success:number; samples:number; episodes:number; latest?:number; last429?:number;
  reset?:number; expected?:number; recovered?:number; explicit:boolean; unconfirmed:boolean; partial?:boolean; missing:boolean;
};
type State = {
  trends?:{synced:boolean;at?:number;hy:Trend;native?:Trend;mira:Trend;cli:Trend;legacy?:number};
  vendors:string[]; paid:Channel[]; doubao:boolean; installed:boolean; log:Receipt[];
  cool:Record<string,number>; policy?: Policy & {free?:boolean}; pauseReason?: string;
  used:number;limit:number|null; quota?:{models:Meter[];credits:{remaining:number;limit:number};synced:boolean;asOf:number};
};
const fmt=(n?:number|null)=>n==null?'未知':n.toLocaleString('zh-CN',{maximumFractionDigits:3});
const time=(t?:number|string)=>t?new Date(t).toLocaleString('zh-CN',{hour12:false}):'—';
const short=(m:string)=>m.replace('workbuddy-ai/','');

function Battery({left,limit,estimate=false}:{left?:number|null;limit?:number|null;estimate?:boolean}){
  const node=useRef<HTMLSpanElement>(null);
  useEffect(()=>{node.current?.replaceChildren(window.QuotaKit.battery({remaining:left,limit,estimate}));},[left,limit,estimate]);
  return <span ref={node}/>;
}

const channels = {workbuddy:'WorkBuddy',doubao:'豆包 CLI',gpm:'GPM 网关'};
type ChannelKey = keyof typeof channels;

type Overview=Pick<State,'quota'|'trends'|'limit'|'used'> & {checkedAt:number;stale?:boolean;modelContext?:ModelContext;now?:number};
type Catalog={models:{id:string;free:boolean}[];policy?:Policy|null};
// Use the same-origin HTTP response Date, not the device wall clock, to measure
// freshness. The Date header has second precision: +999ms and request elapsed
// intentionally overestimate age. A missing/invalid anchor fails closed.
type ServerClock={at:number;tick:number};
const serverNow=(clock?:ServerClock)=>clock?clock.at+Math.max(0,performance.now()-clock.tick):undefined;
async function timedGet<T>(url:string):Promise<{value:T;clock?:ServerClock}>{
  const tick=performance.now();
  const response=await fetch(url,{headers:{'x-repo-board':'1'}});
  if(!response.ok)throw Error('HTTP '+response.status);
  const at=Date.parse(response.headers.get('Date')||'');
  const value=await response.json() as T;
  if(value&&typeof value==='object'&&'error' in value)throw Error('线路查询失败');
  return {value,clock:Number.isFinite(at)?{at:at+999,tick}:undefined};
}
function Dashboard({data}:{data:Overview}){
  const root=useRef<HTMLDivElement>(null);
  const [channel,setChannel]=useState<ChannelKey>(() => {
    const saved=sessionStorage.getItem('quota.channel');
    return saved==='doubao'||saved==='gpm'?saved:'workbuddy';
  });
  useEffect(()=>{
    if(root.current)window.QuotaKit.panel(root.current,channelItems(data,channel));
    sessionStorage.setItem('quota.channel',channel);
  },[data,channel]);
  return <section className="overview" data-channel={channel}>
    <header>
      <h2>额度概览</h2>
      <small>{data.stale?'上次快照':'最近检测'} {time(data.checkedAt)} · 每 5 分钟</small>
      <div role="radiogroup" aria-label="额度渠道">
        {(Object.keys(channels) as ChannelKey[]).map(key=>
          <label key={key}><input type="radio" name="quota-channel" checked={channel===key}
            onChange={()=>setChannel(key)}/><span>{channels[key]}</span></label>)}
      </div>
    </header>
    <div ref={root}/>
    {channel!=='gpm'&&<details key={channel}>
      <summary>用量与限流明细</summary>
      <History trends={data.trends} channel={channel}/>
    </details>}
  </section>;
}

function History({trends:t,channel}:{trends:State['trends'];channel:ChannelKey}){
  if(!t)return <Alert type="warning" title="历史用量暂不可读，无法估算"/>;
  const sources:[string,Trend,string][]=[
    ['混元 HY4.1 Flash',t.hy,'tokens'],
    ...(t.native?[['豆包原生 CLI · 所有模型',t.native,'个任务'] as [string,Trend,string]]:[]),
    ['豆包 DeepSeek Flash · Mira ACP',t.mira,'个任务'],
    ['豆包 DeepSeek Flash · GPM / doubao-meter',t.cli,'个任务']
  ];
  return <Card title="历史用量与恢复时间" extra={<Tag color={t.synced?'green':'orange'}>{t.synced?'已同步':'同步过期'}</Tag>}>
    <Space orientation="vertical" size={16} style={{width:'100%'}}>
      <Typography.Text type="secondary">最近 30 天留存记录 · 同步于 {time(t.at)} · 只做用量参考，不触发付费切换。</Typography.Text>
      {sources.filter((_,index)=>channel==='workbuddy'?index===0:index!==0).map(([name,r,unit])=>{
        const native=r===t.native;
        const amount=(n?:number|null)=>n==null?'未知':fmt(n)+' '+unit;
        const status=r.partial?'记录不完整':r.missing?'缺少 token 用量':!r.attempts?'尚无记录':
          native?'按任务去重':r.samples?(r.samples<3?'限流样本少 · 低置信度':'历史限流估算'):'仅有历史峰值';
        return <div key={name} style={{borderTop:'1px solid var(--ant-color-border-secondary, #eee)',paddingTop:12}}>
          <Space wrap><b>{name}</b><Battery left={r.samples&&!r.unconfirmed?r.remaining:null} limit={r.reference} estimate/><Tag color={r.partial||r.unconfirmed?'orange':'default'}>{status}</Tag></Space>
          <div style={{margin:'8px 0'}}><Space wrap size={16}>
            <span>近 {r.hours} 小时已用 <b>{amount(r.used)}</b></span>
            {native?<span>取消 {r.cancelled||0} 个，已排除</span>:<>
            <span>{r.samples?'限流前用量中位数':'同窗口历史峰值'} {amount(r.reference)}</span>
            <b>{r.samples?'估计剩余':'距峰值'} {amount(r.remaining)}</b></>}
            {!!r.samples&&<span>保留一半后约 {amount(r.safe)}</span>}
          </Space></div>
          <div>{native?(r.last429?'最近一次限流的重置时间 '+time(r.reset):'未观察到限流') : r.unconfirmed?
            (r.expected?(r.explicit?'服务端重置时间 ':'预计恢复 ')+time(r.expected):'尚未观察到恢复，等待后续成功记录'):
            r.recovered?'限流后首次成功 '+time(r.recovered):'未观察到限流，恢复时间未知'}</div>
          <Typography.Text type="secondary">成功 {r.success} / {r.attempts} · 最近记录 {time(r.latest)} · 限流 {r.episodes} {native?'次':'轮 · 有效用量样本 '+r.samples} · 最近限流 {time(r.last429)} · 最近服务端重置 {time(r.reset)}</Typography.Text>
        </div>;
      })}
      <Typography.Text type="secondary">优先采用服务端重置时间，否则参考历次等待时长。首次成功只能说明当时已恢复。按历史重置推测窗口，缺少依据时按 24 小时滚动统计。峰值差额不代表剩余额度。{channel==='doubao'?'豆包原生日志未标明模型和额度上限。各入口的任务可能重合，请勿相加。单个任务可能包含多次请求。':t.legacy?'旧版 hy4flash-free 的限流记录已单独排除。':''}</Typography.Text>
    </Space>
  </Card>;
}

export default function ModelAdmin(){
  const vt=location.pathname==='/admin/vt';
  const standalone=new URLSearchParams(location.search).get('view')==='quota';
  const [data,setData]=useState<State>();
  const [overview,setOverview]=useState<Overview>();
  const [catalog,setCatalog]=useState<Catalog>();
  const [overviewClock,setOverviewClock]=useState<ServerClock>();
  const [routeClock,setRouteClock]=useState<ServerClock>();
  const [,setAgeTick]=useState(0);
  const [catalogError,setCatalogError]=useState(false);
  const [snapshotError,setSnapshotError]=useState(false);
  const [checking,setChecking]=useState(false);
  const requestId=useRef(0);
  async function check(force=false){
    const id=++requestId.current;
    setChecking(true);
    try{
      const routes='/api/models/routes?app='+(vt?'vt':'gpm');
      // The standalone overview also needs the live catalogue and route receipts.
      // A failed read clears eligibility rather than showing stale "free" or binding state.
      const [snapshot,route,magpie]=await Promise.allSettled([
        timedGet<Overview>(routes+'&overview='+(force?'refresh':'latest')),
        timedGet<State>(routes),req<Catalog>('/api/models/magpie')
      ]);
      if(id!==requestId.current)return;
      if(snapshot.status==='fulfilled'){setOverview(snapshot.value.value);setOverviewClock(snapshot.value.clock);setSnapshotError(!!snapshot.value.value.stale||!snapshot.value.clock);}
      else {setOverviewClock(undefined);setSnapshotError(true);}
      if(route.status==='fulfilled'){setData(route.value.value);setRouteClock(route.value.clock);setError('');}
      else {setData(undefined);setRouteClock(undefined);setError('当前线路状态不可读');}
      if(magpie.status==='fulfilled'&&Array.isArray(magpie.value.models)){setCatalog(magpie.value);setCatalogError(false);}
      else {setCatalog(undefined);setCatalogError(true);}
    }finally{if(id===requestId.current)setChecking(false);}
  }
  const [error,setError]=useState('');
  const [busy,setBusy]=useState(false);
  const [refreshKey,refreshQuota]=useState(0);
  const [form]=Form.useForm();
  const {message}=App.useApp();
  async function load(body?:Record<string,unknown>){
    setBusy(true);
    if(body){requestId.current++;setRouteClock(undefined);}
    try{
      const result=await req<State>('/api/models/routes?app='+(vt?'vt':'gpm'),body?{method:'POST',body}:{});
      setData(result);setError('');
      if(body){message.success('已保存');if(body.action==='add')form.resetFields();await check();}
    }catch(e){setError((e as Error).message);}
    finally{setBusy(false);}
  }
  useEffect(()=>{
    void check();
    const update=()=>{if(!document.hidden)void check();};
    const timer=setInterval(update,300000);
    const ageTimer=setInterval(()=>setAgeTick(v=>v+1),15000);
    document.addEventListener('visibilitychange',update);
    return ()=>{clearInterval(timer);clearInterval(ageTimer);document.removeEventListener('visibilitychange',update);};
  },[vt,standalone]);
  const q=data?.quota;
  const members=data?.policy?.members||[];
  const context:ModelContext={catalog:checking?undefined:catalog?.models,routeKnown:!!data&&!checking,policy:data?.policy,log:data?.log,
    installed:data?.installed,doubao:data?.doubao,cool:data?.cool};
  const routeNow=serverNow(routeClock),overviewNow=serverNow(overviewClock);
  const guard=creditGuard(q,checking||snapshotError||routeNow==null,routeNow);
  const rows=modelRows(q,context);
  const overviewData=overview?{...overview,stale:checking||snapshotError||overview.stale||overviewNow==null,now:overviewNow,modelContext:context}:undefined;
  const doubaoReceipt=data?.log.find(r=>r.kind==='doubao');
  return <main className="model-admin">
      <Space wrap><h2>{vt?'视频转文字用量':'模型管理'}</h2><Button type="primary" href={location.pathname+'?view=history'}>模型使用记录</Button><Button href={vt?'/admin/models':'/admin/vt'}>{vt?'管理 GPM':'管理视频转文字用量'}</Button>
        {!vt&&<Tool name="timezones">重置时间换算</Tool>}
        <Button href={standalone?location.pathname:location.pathname+'?view=quota'}>{standalone?'线路管理':'独立额度看板'}</Button>
        <Button onClick={()=>{refreshQuota(k=>k+1);void check(true);}} loading={busy||checking}>刷新额度</Button></Space>
      {!vt && <InboxControls/>}
      {!vt&&<SubscriptionQuota refreshKey={refreshKey}/>}
      <CloudResources refreshKey={refreshKey}/>
      {error&&<Alert type="error" showIcon title={error}/>}
      {snapshotError&&<Alert type="warning" showIcon title={overview?'暂时无法更新，保留上次额度快照':'额度快照暂不可用，请稍后刷新'}/>}
      {catalogError&&<Alert type="warning" showIcon title="WorkBuddy 模型目录不可读，免费资格待核，不显示可用模型额度"/>}
      {overviewData&&<Dashboard data={overviewData}/>}
      {data&&!standalone&&<>
        <h2>{vt?'视频转文字 · 摘要':'GPM'}线路管理</h2>
        <Card title="WorkBuddy AI · 路由组" extra={<Tag color={q?.synced?'green':'orange'}>{q?.synced?'两端已同步':'账本未同步'}</Tag>}>
          <Space orientation="vertical" size={12} style={{width:'100%'}}>
            <div>路由组 <b>{data.policy?.id||'未绑定'}</b>　{members.map(short).join(' → ')}</div>
            <UsagePause policy={data.policy} reason={data.pauseReason}/>
            {!members.length&&!data.policy?.paused&&<Alert type="info" title="未绑定文字整理组"/>}
            {!q?.synced&&<Alert type="warning" title="共享用量尚未同步，余额核实前暂停请求"/>}
            <Alert type={guard.state==='open'?'info':'warning'} showIcon title="免费模型与共享积分是两回事"
              description={<><div>目录标为零价的模型费率为 0，正常无需模型积分；实际扣点以已核成功回执为准。共享积分 50% 保留线是 GPM 本地预防保护，不是模型费率。</div>
                <div>{guard.label}。</div></>}/>
            <details open><summary>模型资格、真实调用与重置记录</summary>
            <Table size="small" pagination={false} rowKey="model" scroll={{x:1200}} dataSource={rows} columns={[
              {title:'模型',render:(_,r)=><b>{short(r.model)}</b>},
              {title:'目录资格 / 绑定',render:(_,r)=>{
                const m=modelStatus(context,r.model);
                return <><Tag color={m.eligibility==='free'?'green':'default'}>{m.qualification}</Tag><div>{m.bound}</div></>;
              }},
              {title:'当前应用最近实测',render:(_,r)=>{
                const m=modelStatus(context,r.model);
                return <><div>{m.observation}</div>{m.prior&&<Typography.Text type="secondary">{m.prior}</Typography.Text>}</>;
              }},
              {title:'窗口',render:(_,r)=>r.hours!=null?r.hours+' 小时':'未知'},
              {title:'成功 / 请求（共享窗口）',render:(_,r)=>fmt(r.ok)+' / '+fmt(r.calls)},
              {title:'已用 tokens',render:(_,r)=>fmt(r.used)},
              {title:'估余 / 上限',render:(_,r)=>{
                const blocked=quotaDisplayBlocked(modelStatus(context,r.model),guard,r,routeNow);
                if(blocked)return <Typography.Text type="secondary">{blocked==='Token 本地保护中'?modelProbeGuard(r).label:blocked+' · 不显示可用估余'}</Typography.Text>;
                return r.model.endsWith('/hy4.1-flash')?'见 WorkBuddy 概览':<><Battery left={q?.synced&&!r.missing?r.remaining:null} limit={r.limit} estimate/><div>{fmt(r.remaining)} / {fmt(r.limit)}</div></>;
              }},
              {title:'保留一半后约可调用',render:(_,r)=>quotaDisplayBlocked(modelStatus(context,r.model),guard,r,routeNow)?'—':fmt(r.availableCalls)},
              {title:'限流与重置',render:(_,r)=>{
                const until=Math.max(r.until||0,data.cool[r.model]||0);
                return <>{until&&(routeNow==null||until>routeNow)?<Tag color="orange">{routeNow==null?'冷却记录（时间待核）至':'暂停至'} {time(until)}</Tag>:null}
                  <div>最近 429　{time(r.last429)}</div><div>重置　{time(r.resetsAt)}</div></>;
              }}
            ]}/>
            <Typography.Text type="secondary">Tokens 使用两端去重的滚动用量与插件估算中的较大值。次数按窗口内成功请求均值推算，不代表完整任务轮数。额度充足仍可能触发频率限制。实测状态基于当前应用最近 30 条流水，未找到成功样本不等于模型不可用。</Typography.Text></details>
          </Space>
        </Card>
        <Card title="豆包 CLI · DeepSeek V4.1 Flash" extra={<Tag>{data.installed?'本机已安装':'当前服务器未安装'}</Tag>}>
          <Space wrap><Popconfirm title="已确认当前账号此模型仍免费，允许向豆包发送此应用的文本？" disabled={data.doubao}
            onConfirm={()=>load({action:'doubao',enabled:true})}>
            <Switch checked={data.doubao} disabled={busy||(!data.installed&&!data.doubao)} onChange={v=>{if(!v)void load({action:'doubao',enabled:false});}}/>
          </Popconfirm><span>{data.installed?(data.doubao?'已启用；上限未知，按任务统计。收到 429 后进入冷却。':'已安装，未启用。'):'当前服务器没有 CLI，不能在本机实测。'}</span></Space>
          <div style={{marginTop:8}}>{doubaoReceipt?(doubaoReceipt.status===200?'最近实际请求 HTTP 200':'最近实际请求 HTTP '+(doubaoReceipt.status||'失败'))+' · '+time(doubaoReceipt.at):'未实测（当前应用最近 30 条无记录）'}</div>
        </Card>
        <Card title="付费 API · 按顺序兜底">
          <Space orientation="vertical" size={12} style={{width:'100%'}}>
            <Typography.Text>仅在免费线路耗尽或限流后调用。每日上限按北京时间计请求，失败也计入。密钥保存后不可回显。</Typography.Text>
            {data.paid.map((p,i)=><Space key={p.id} wrap>
              <b>{i+1} · {p.vendor} / {p.model}</b><Battery left={Math.max(0,p.limit-p.used)} limit={p.limit}/><Tag>今日已用 {p.used} / {p.limit}</Tag>
              {!!p.until&&p.until>Date.now()&&<Tag>冷却至 {time(p.until)}</Tag>}
              <Switch disabled={busy} checked={p.enabled} onChange={enabled=>load({action:'toggle',id:p.id,enabled})}/>
              <Button disabled={busy||!i} onClick={()=>load({action:'up',id:p.id})}>上移</Button>
              <Popconfirm title="删除此线路及保存的密钥？" onConfirm={()=>load({action:'remove',id:p.id})}><Button disabled={busy} danger>删除</Button></Popconfirm>
            </Space>)}
            <Form layout="vertical" form={form} autoComplete="off" onFinish={values=>load({...values,action:'add'})}>
              <Space wrap align="start">
                <Form.Item name="vendor" label="供应商" rules={[{required:true}]}><Select style={{width:155}} options={data.vendors.map(value=>({label:value,value}))}/></Form.Item>
                <Form.Item name="model" label="模型 ID" rules={[{required:true}]}><Input /></Form.Item>
                <Form.Item name="key" label="API Key" rules={[{required:true}]}><Input.Password autoComplete="new-password"/></Form.Item>
                <Form.Item name="limit" label="每日请求上限" rules={[{required:true}]}><InputNumber min={1} max={1000000} precision={0}/></Form.Item>
              </Space>
              <Button type="primary" htmlType="submit" loading={busy}>添加并启用付费兜底</Button>
            </Form>
          </Space>
        </Card>
        <Card title="当前应用 · 最近 30 次请求">
          <Table size="small" scroll={{x:720}} pagination={false} rowKey={r=>r.at+r.model} dataSource={data.log} columns={[
            {title:'时间',render:(_,r)=>time(r.at)},{title:'渠道',dataIndex:'kind'},{title:'模型',dataIndex:'model'},
            {title:'响应',render:(_,r)=><Tag color={r.kind==='magpie'||r.kind==='unverified'?(verifiedSuccess(r)?'green':'orange'):(r.status===200?'green':'orange')}>{r.kind==='magpie'||r.kind==='unverified'?receiptLabel(r):r.status||'失败'}</Tag>},
            {title:'输入 / 输出',render:(_,r)=>fmt(r.input)+' / '+fmt(r.output)},
            {title:'总 tokens',render:(_,r)=>fmt(r.total)},{title:'积分',render:(_,r)=>fmt(r.credits)}
          ]}/>
        </Card>
      </>}
  </main>
}
