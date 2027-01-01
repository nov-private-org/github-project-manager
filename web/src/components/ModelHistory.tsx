import {useEffect,useState} from 'react';
import {Alert, Button, Card, Input, Select, Space, Table, Tag} from 'antd';
import {v2Req} from '../v2';
import './ModelAdmin.css';

type Usage={input?:number;output?:number;total?:number;credits?:number};
type Row=Usage & {at:number;app:string;device?:string;model:string;kind:string;status?:number;
  title?:string;id?:string;stage?:string;outcome?:string;request?:string};
type Conversion={created_at:string;provider:string;channel:string;model:string;inspiration_id:string;
  title:string;stage:string;outcome:string;request_id:string;audit?:{usage?:Usage;device?:string}};
type History={logs:Row[];inbox:Conversion[];updated:Record<string,string>};
const format=(n?:number)=>n==null?'未知':n.toLocaleString('zh-CN');
const time=(n:string|number)=>new Date(n).toLocaleString('zh-CN',{hour12:false});
const device=(s?:string)=>s==='mac'?'本机':s==='cloud'?'云端':'未知';
const start='/admin/models?view=history';
export default function ModelHistory(){
  const vt=location.pathname==='/admin/vt';
  const inbox=new URLSearchParams(location.search).get('tab')==='inbox';
  const [data,setData]=useState<History>();
  const [error,fail]=useState(false);
  const [tick,reload]=useState(0);
  const [term,search]=useState('');
  const [host,select]=useState('all');
  useEffect(()=>{
    let active=true;
    const load=()=>v2Req<History>('/api/v2/owner/model-history').then(r=>{
      if(active){setData(r);fail(false);}
    }).catch(()=>{if(active)fail(true);});
    void load();
    const timer=setInterval(()=>{if(!document.hidden)void load();},30000);
    return ()=>{active=false;clearInterval(timer);};
  },[tick]);
  const source:Row[]=inbox?(data?.inbox||[]).map(r=>({...r.audit?.usage,at:Date.parse(r.created_at),app:'inbox',
    device:r.audit?.device,model:r.model,kind:[r.provider,r.channel].filter(Boolean).join(' · '),
    title:r.title,id:r.inspiration_id,stage:r.stage,outcome:r.outcome,request:r.request_id})):
    (data?.logs||[]).filter(r=>r.app===(vt?'vt':'gpm'));
  const rows=source.filter(r=>(host==='all'||r.device===host)&&[r.model,r.kind,r.title,r.stage,r.request].join(' ').toLowerCase().includes(term.trim().toLowerCase()));
  const metered=rows.filter(r=>r.total!=null);
  return <main className="model-admin">
    <Space wrap><h2>模型管理</h2><Button href="/">工作台</Button><Button href="/radar#inbox">收件箱</Button>
      <Button href={location.pathname}>额度与线路</Button><Button href="/video#usage">视频使用记录</Button></Space>
    <Space wrap>
      <Button type={!vt&&!inbox?'primary':'default'} href={start}>GPM 用量</Button>
      <Button type={vt?'primary':'default'} href="/admin/vt?view=history">VT 用量</Button>
      <Button type={inbox?'primary':'default'} href={start+'&tab=inbox'}>飞书转化</Button>
    </Space>
    {error&&<Alert type="error" title="暂时无法更新记录，请重试"/>}
    <Card title={inbox?'飞书转化记录':(vt?'VT':'GPM')+' 模型使用记录'} extra={<Button onClick={()=>reload(n=>n+1)}>刷新</Button>}>
      <Space wrap>
        <Input allowClear placeholder="搜索模型、渠道或灵感" value={term} onChange={e=>search(e.target.value)}/>
        <Select aria-label="设备" value={host} onChange={select} options={['all','cloud','mac'].map(value=>({value,label:value==='all'?'全部设备':device(value)}))}/>
        <b>{rows.length} {inbox?'条关联记录':'次请求'}</b>
        {!inbox&&<span>已知用量 {metered.length?format(metered.reduce((a,r)=>a+(r.total||0),0)):'未知'} tokens · {metered.length} 次有回执</span>}
      </Space>
      <p style={{color:'#546475'}}>{inbox?'最近 500 条关联，同一请求可对应多条灵感，不能重复计费。':'每台设备最近 300 次路由请求。缺失用量显示未知。'}
        {data&&!inbox&&['cloud','mac'].map(k=>'　'+device(k)+'同步 '+(data.updated[k]?time(data.updated[k]):'未收到'))}</p>
      <Table<Row> size="small" loading={!data&&!error} scroll={{x:920}} pagination={{pageSize:15,showSizeChanger:false}}
        locale={{emptyText:'没有匹配的记录'}} rowKey={r=>[r.request,r.id,r.device,r.at,r.model].join('-')} dataSource={rows} columns={[
          {title:'时间',width:164,render:(_,r)=>time(r.at)},
          {title:'模型 / 渠道',render:(_,r)=><><b style={{overflowWrap:'anywhere'}}>{r.model||'模型未确认'}</b><br/>{device(r.device)} · {r.kind||'未知'}</>},
          {title:'灵感 / 阶段',hidden:!inbox,render:(_,r)=><a href={'/radar?inspiration='+encodeURIComponent(r.id||'')+'#inbox'}>{r.title||'查看原文'} · {r.stage}</a>},
          {title:'结果',render:(_,r)=><Tag color={r.kind==='unverified'?'orange':r.status===200?'green':r.outcome?'blue':'red'}>{r.outcome||(r.status?'HTTP '+r.status:'请求失败')}{r.kind==='unverified'?' · 对账异常':''}</Tag>},
          {title:'输入 / 输出',render:(_,r)=>format(r.input)+' / '+format(r.output)},
          {title:'总 tokens',render:(_,r)=>format(r.total)},
          {title:'积分',render:(_,r)=>format(r.credits)}
        ]}/>
    </Card>
  </main>;
}
