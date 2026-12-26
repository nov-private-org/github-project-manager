import { useEffect, useState } from 'react';
import { Alert, App, Button, Card, Form, Input, InputNumber, Popconfirm, Select, Space, Switch, Table, Tag, Typography } from 'antd';
import { req } from '../api';

type Meter = {model:string; hours:number; used:number; limit:number|null; remaining:number|null; calls:number; ok:number; missing:number; headroom:number|null; availableCalls:number|null; last429?:number; until?:number; resetsAt?:string};
type Channel = {id:string;vendor:string;model:string;enabled:boolean;limit:number;used:number;until?:number};
type Receipt = {at:number;kind:string;model:string;status:number;input?:number;output?:number;total?:number;credits?:number};
type State = {
  privateStoreBlocked?:string|null; vendors:string[]; paid:Channel[]; doubao:boolean; installed:boolean; log:Receipt[];
  cool:Record<string,number>; policy?:{id:string;members:string[];paused?:boolean};
  used:number;limit:number; quota?:{models:Meter[];credits:{remaining:number;limit:number};synced:boolean;asOf:number};
};
const fmt=(n?:number|null)=>n==null?'未知':n.toLocaleString('zh-CN',{maximumFractionDigits:3});
const time=(t?:number|string)=>t?new Date(t).toLocaleString('zh-CN',{hour12:false}):'—';
const short=(m:string)=>m.replace('workbuddy-ai/','');

export default function ModelAdmin(){
  const vt=location.pathname==='/admin/vt';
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
  useEffect(()=>{void load();},[vt]);
  const q=data?.quota;
  const members=data?.policy?.members||[];
  return <main style={{maxWidth:1096,margin:'0 auto',padding:'24px 16px',height:'100dvh',overflowY:'auto'}}>
    <Space orientation="vertical" size={16} style={{width:'100%'}}>
      <Space wrap><Button href="/">返回 GPM</Button><Button href={vt?'/admin/models':'/admin/vt'}>{vt?'管理 GPM':'管理 Video Transcriber'}</Button>
        <Button onClick={()=>load()} loading={busy}>刷新额度</Button></Space>
      <Typography.Title level={2} style={{margin:0}}>{vt?'Video Transcriber':'GPM'} · 模型管理</Typography.Title>
      <Typography.Text type="secondary">仅管理员可见。免费账号共用，付费线路与调用记录按应用隔离。{vt?'仅管理摘要，转写与用户分钟数单独计算。':''}</Typography.Text>
      {error&&<Alert type="error" showIcon title={error}/>}
      {data&&<>
        {data.privateStoreBlocked&&<Alert type="warning" showIcon title={data.privateStoreBlocked}/>}
        <Card title="WorkBuddy AI · 共享额度" extra={<Tag color={q?.synced?'green':'orange'}>{q?.synced?'两端已同步':'账本未同步'}</Tag>}>
          <Space orientation="vertical" size={12} style={{width:'100%'}}>
            <Space wrap size={20}><b>积分 {fmt(q?.credits.remaining)} / {fmt(q?.credits.limit)}</b>
              <span>保留 {fmt(q&&q.credits.limit/2)}</span><span>网关今日请求 {data.used} / {data.limit}（UTC）</span>
              <span>余额更新 {time(q?.asOf)}</span></Space>
            <div>路由组 <b>{data.policy?.id||'未绑定'}</b>　{members.map(short).join(' → ')}</div>
            {(!members.length||!q?.synced)&&<Alert type="warning" title="请检查路由组及共享账本，授权或计量异常时暂停请求。"/>}
            <Table size="small" pagination={false} rowKey="model" scroll={{x:930}} dataSource={q?.models||[]} columns={[
              {title:'模型',render:(_,r)=><b>{short(r.model)}</b>},
              {title:'窗口',render:(_,r)=>r.hours+' 小时'},
              {title:'成功 / 请求',render:(_,r)=>r.ok+' / '+r.calls},
              {title:'已用 tokens',render:(_,r)=>fmt(r.used)},
              {title:'估余 / 上限',render:(_,r)=>fmt(r.remaining)+' / '+fmt(r.limit)},
              {title:'保留一半后约可调用',render:(_,r)=>fmt(r.availableCalls)},
              {title:'限流与重置',render:(_,r)=>{
                const until=Math.max(r.until||0,data.cool[r.model]||0);
                return <>{until>Date.now()?<Tag color="orange">暂停至 {time(until)}</Tag>:null}
                  <div>最近 429　{time(r.last429)}</div><div>重置　{time(r.resetsAt)}</div></>;
              }}
            ]}/>
            <Typography.Text type="secondary">Tokens 使用两端去重的滚动用量与插件估算中的较大值。次数按窗口内成功请求均值推算，不代表完整任务轮数。混元未公布上限，按最近 24 小时计量。额度充足仍可能触发频率限制。</Typography.Text>
          </Space>
        </Card>
        <Card title="豆包 CLI · DeepSeek V4.1 Flash" extra={<Tag>{data.installed?'本机已安装':'当前服务器未安装'}</Tag>}>
          <Space wrap><Popconfirm title="已确认当前账号此模型仍免费，允许向豆包发送此应用的文本？" disabled={data.doubao}
            onConfirm={()=>load({action:'doubao',enabled:true})}>
            <Switch checked={data.doubao} disabled={busy||!!data.privateStoreBlocked||(!data.installed&&!data.doubao)} onChange={v=>{if(!v)void load({action:'doubao',enabled:false});}}/>
          </Popconfirm><span>上限未知，按实际请求统计。收到 429 后进入冷却。</span></Space>
        </Card>
        <Card title="付费 API · 按顺序兜底">
          <Space orientation="vertical" size={12} style={{width:'100%'}}>
            <Typography.Text>仅在免费线路耗尽或限流后调用。每日上限按北京时间计请求，失败也计入。密钥仅存当前主机、不会跨设备同步，保存后不可回显。</Typography.Text>
            {data.paid.map((p,i)=><Space key={p.id} wrap>
              <b>{i+1} · {p.vendor} / {p.model}</b><Tag>今日 {p.used} / {p.limit}</Tag>
              {!!p.until&&p.until>Date.now()&&<Tag>冷却至 {time(p.until)}</Tag>}
              <Switch disabled={busy||!!data.privateStoreBlocked} checked={p.enabled} onChange={enabled=>load({action:'toggle',id:p.id,enabled})}/>
              <Button disabled={busy||!!data.privateStoreBlocked||!i} onClick={()=>load({action:'up',id:p.id})}>上移</Button>
              <Popconfirm title="删除此线路及保存的密钥？" onConfirm={()=>load({action:'remove',id:p.id})}><Button disabled={busy||!!data.privateStoreBlocked} danger>删除</Button></Popconfirm>
            </Space>)}
            <Form layout="vertical" form={form} autoComplete="off" onFinish={values=>load({...values,action:'add'})}>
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
