import '../../../quota-kit/widget.js';
import { summary } from '../../../quota-kit/dashboard.mjs';
declare global {
  interface Window {
    QuotaKit:{battery:(options:{remaining?:number|null;limit?:number|null;estimate:boolean})=>HTMLElement;
      panel:(root:HTMLElement,items:ReturnType<typeof summary>)=>void}
  }
}
import { useEffect, useRef, useState } from 'react';
import { Alert, App, Button, Card, Form, Input, InputNumber, Popconfirm, Select, Space, Switch, Table, Tag, Typography } from 'antd';
import { req } from '../api';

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
  privateStoreBlocked?:string|null; vendors:string[]; paid:Channel[]; doubao:boolean; installed:boolean; log:Receipt[];
  cool:Record<string,number>; policy?:{id:string;members:string[];paused?:boolean};
  used:number;limit:number; quota?:{models:Meter[];credits:{remaining:number;limit:number};synced:boolean;asOf:number};
};
const fmt=(n?:number|null)=>n==null?'未知':n.toLocaleString('zh-CN',{maximumFractionDigits:3});
const time=(t?:number|string)=>t?new Date(t).toLocaleString('zh-CN',{hour12:false}):'—';
const short=(m:string)=>m.replace('workbuddy-ai/','');

function Battery({left,limit,estimate=false}:{left?:number|null;limit?:number|null;estimate?:boolean}){
  const node=useRef<HTMLSpanElement>(null);
  useEffect(()=>{node.current?.replaceChildren(window.QuotaKit.battery({remaining:left,limit,estimate}));},[left,limit,estimate]);
  return <span ref={node}/>;
}

function Dashboard({data}:{data:State}){
  const root=useRef<HTMLDivElement>(null);
  useEffect(()=>{if(root.current)window.QuotaKit.panel(root.current,summary(data));},[data]);
  return <div ref={root}/>;
}

function History({trends:t}:{trends:State['trends']}){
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
      {sources.map(([name,r,unit])=>{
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
      <Typography.Text type="secondary">优先采用服务端重置时间，否则参考历次等待时长。首次成功只能说明当时已恢复。按历史重置推测窗口，缺少依据时按 24 小时滚动统计。峰值差额不代表剩余额度。豆包原生日志未标明模型和额度上限。各入口的任务可能重合，请勿相加。单个任务可能包含多次请求。{t.legacy?'旧版 hy4flash-free 的限流记录已单独排除。':''}</Typography.Text>
    </Space>
  </Card>;
}

export default function ModelAdmin(){
  const vt=location.pathname==='/admin/vt';
  const standalone=new URLSearchParams(location.search).get('view')==='quota';
  const [data,setData]=useState<State>();
  const [error,setError]=useState('');
  const [busy,setBusy]=useState(false);
  const [form]=Form.useForm();
  const {message}=App.useApp();
  async function load(body?:Record<string,unknown>){
    setBusy(true);
    try{
      const result=await req<State>('/api/models/routes?app='+(vt?'vt':'gpm'),body?{method:'POST',body}:{});
      setData(result);setError('');
      if(body){message.success('已保存');if(body.action==='add')form.resetFields();}
    }catch(e){setError((e as Error).message);}
    finally{setBusy(false);}
  }
  useEffect(()=>{
    void load();
    if(!standalone)return;
    const timer=setInterval(()=>{if(!document.hidden)void load();},120000);
    return ()=>clearInterval(timer);
  },[vt,standalone]);
  const q=data?.quota;
  const members=data?.policy?.members||[];
  return <main style={{maxWidth:1096,margin:'0 auto',padding:'24px 16px',height:'100dvh',overflowY:'auto'}}>
    <Space orientation="vertical" size={16} style={{width:'100%'}}>
      <Space wrap><Button href="/">返回 GPM</Button><Button href={vt?'/admin/models':'/admin/vt'}>{vt?'管理 GPM':'管理 Video Transcriber'}</Button>
        <Button href={standalone?location.pathname:location.pathname+'?view=quota'}>{standalone?'线路管理':'独立额度看板'}</Button>
        <Button onClick={()=>load()} loading={busy}>刷新额度</Button></Space>
      <Typography.Title level={2} style={{margin:0}}>{standalone?'个人额度':(vt?'Video Transcriber':'GPM')+' · 模型管理'}</Typography.Title>
      <Typography.Text type="secondary">仅管理员可见。免费账号共用，付费线路与调用记录按应用隔离。{vt?'仅管理摘要，转写与用户分钟数单独计算。':''}</Typography.Text>
      {error&&<Alert type="error" showIcon title={error}/>}
      {data?.privateStoreBlocked&&<Alert type="warning" showIcon title={data.privateStoreBlocked}/>}
      {data&&!error&&<Card title="额度概览" extra={<Tag>只读</Tag>}><Dashboard data={data}/></Card>}
      {data&&!standalone&&<>
        <Card title="WorkBuddy AI · 共享额度" extra={<Tag color={q?.synced?'green':'orange'}>{q?.synced?'两端已同步':'账本未同步'}</Tag>}>
          <Space orientation="vertical" size={12} style={{width:'100%'}}>
            <Space wrap size={20}><Battery left={q?.credits.remaining} limit={q?.credits.limit}/><b>积分 {fmt(q?.credits.remaining)} / {fmt(q?.credits.limit)}</b>
              <span>保留 {fmt(q&&q.credits.limit/2)}</span><Space wrap><Battery left={Math.max(0,data.limit-data.used)} limit={data.limit}/><span>网关今日剩 {Math.max(0,data.limit-data.used)} / {data.limit} 次（UTC）</span></Space>
              <span>余额更新 {time(q?.asOf)}</span></Space>
            <div>路由组 <b>{data.policy?.id||'未绑定'}</b>　{members.map(short).join(' → ')}</div>
            {(!members.length||!q?.synced)&&<Alert type="warning" title="请检查路由组及共享账本，授权或计量异常时暂停请求。"/>}
            <Table size="small" pagination={false} rowKey="model" scroll={{x:930}} dataSource={q?.models||[]} columns={[
              {title:'模型',render:(_,r)=><b>{short(r.model)}</b>},
              {title:'窗口',render:(_,r)=>r.hours+' 小时'},
              {title:'成功 / 请求',render:(_,r)=>r.ok+' / '+r.calls},
              {title:'已用 tokens',render:(_,r)=>fmt(r.used)},
              {title:'估余 / 上限',render:(_,r)=>r.model.endsWith('/hy4.1-flash')?'见上方历史估算':<><Battery left={q?.synced&&!r.missing?r.remaining:null} limit={r.limit} estimate/><div>{fmt(r.remaining)} / {fmt(r.limit)}</div></>},
              {title:'保留一半后约可调用',render:(_,r)=>fmt(r.availableCalls)},
              {title:'限流与重置',render:(_,r)=>{
                const until=Math.max(r.until||0,data.cool[r.model]||0);
                return <>{until>Date.now()?<Tag color="orange">暂停至 {time(until)}</Tag>:null}
                  <div>最近 429　{time(r.last429)}</div><div>重置　{time(r.resetsAt)}</div></>;
              }}
            ]}/>
            <Typography.Text type="secondary">Tokens 使用两端去重的滚动用量与插件估算中的较大值。次数按窗口内成功请求均值推算，不代表完整任务轮数。混元另见下方历史窗口估算。额度充足仍可能触发频率限制。</Typography.Text>
          </Space>
        </Card>
        <History trends={data.trends}/>
        <Card title="豆包 CLI · DeepSeek V4.1 Flash" extra={<Tag>{data.installed?'本机已安装':'当前服务器未安装'}</Tag>}>
          <Space wrap><Popconfirm title="已确认当前账号此模型仍免费，允许向豆包发送此应用的文本？" disabled={data.doubao||!!data.privateStoreBlocked}
            onConfirm={()=>load({action:'doubao',enabled:true})}>
            <Switch checked={data.doubao} disabled={busy||!!data.privateStoreBlocked||(!data.installed&&!data.doubao)} onChange={v=>{if(!v)void load({action:'doubao',enabled:false});}}/>
          </Popconfirm><span>上限未知，按已接入的任务统计。收到 429 后进入冷却。</span></Space>
        </Card>
        <Card title="付费 API · 按顺序兜底">
          <Space orientation="vertical" size={12} style={{width:'100%'}}>
            <Typography.Text>仅在免费线路耗尽或限流后调用。每日上限按北京时间计请求，失败也计入。密钥仅存当前主机、不会跨设备同步，保存后不可回显。</Typography.Text>
            {data.paid.map((p,i)=><Space key={p.id} wrap>
              <b>{i+1} · {p.vendor} / {p.model}</b><Battery left={data.privateStoreBlocked?null:Math.max(0,p.limit-p.used)} limit={p.limit}/><Tag>{data.privateStoreBlocked?'本机新账本已用':'今日已用'} {p.used} / {p.limit}</Tag>
              {!!p.until&&p.until>Date.now()&&<Tag>冷却至 {time(p.until)}</Tag>}
              <Switch disabled={busy||!!data.privateStoreBlocked} checked={p.enabled} onChange={enabled=>load({action:'toggle',id:p.id,enabled})}/>
              <Button disabled={busy||!!data.privateStoreBlocked||!i} onClick={()=>load({action:'up',id:p.id})}>上移</Button>
              <Popconfirm title="删除此线路及保存的密钥？" onConfirm={()=>load({action:'remove',id:p.id})}><Button disabled={busy||!!data.privateStoreBlocked} danger>删除</Button></Popconfirm>
            </Space>)}
            <Form layout="vertical" form={form} autoComplete="off" disabled={busy||!!data.privateStoreBlocked} onFinish={values=>load({...values,action:'add'})}>
              <Space wrap align="start">
                <Form.Item name="vendor" label="供应商" rules={[{required:true}]}><Select style={{width:155}} options={data.vendors.map(value=>({label:value,value}))}/></Form.Item>
                <Form.Item name="model" label="模型 ID" rules={[{required:true}]}><Input /></Form.Item>
                <Form.Item name="key" label="API Key" rules={[{required:true}]}><Input.Password autoComplete="new-password"/></Form.Item>
                <Form.Item name="limit" label="每日请求上限" rules={[{required:true}]}><InputNumber min={1} max={1000000} precision={0}/></Form.Item>
              </Space>
              <Button type="primary" htmlType="submit" loading={busy} disabled={!!data.privateStoreBlocked}>添加并启用付费兜底</Button>
            </Form>
          </Space>
        </Card>
        <Card title="当前应用 · 最近 30 次请求">
          <Table size="small" scroll={{x:720}} pagination={false} rowKey={r=>r.at+r.model} dataSource={data.log} columns={[
            {title:'时间',render:(_,r)=>time(r.at)},{title:'渠道',dataIndex:'kind'},{title:'模型',dataIndex:'model'},
            {title:'响应',render:(_,r)=><Tag color={r.status===200?'green':'orange'}>{r.status||'失败'}</Tag>},
            {title:'输入 / 输出',render:(_,r)=>fmt(r.input)+' / '+fmt(r.output)},
            {title:'总 tokens',render:(_,r)=>fmt(r.total)},{title:'积分',render:(_,r)=>fmt(r.credits)}
          ]}/>
        </Card>
      </>}
    </Space>
  </main>
}
