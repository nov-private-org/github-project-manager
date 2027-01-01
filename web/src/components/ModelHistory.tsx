import { InboxControls } from './InboxProcessing';
import {useEffect,useState} from 'react';
import {Alert, Button, Card, Input, Select, Space, Table, Tag} from 'antd';
import {v2Req} from '../v2';
import './ModelAdmin.css';

type Usage={input?:number;output?:number;total?:number;credits?:number};
type Row=Usage & {at:number;app:string;device?:string;model:string;kind:string;status?:number;
  id?:string;purpose?:string;candidate?:string;request?:string;links?:Conversion[]};
type Conversion={created_at:string;provider:string;channel:string;model:string;inspiration_id:string;
  module_id?:string;module_title?:string;tasks?:{id:string;title:string;status:string}[];
  title:string;stage:string;outcome:string;request_id:string;audit?:{usage?:Usage;device?:string}};
type History={logs:Row[];inbox:Conversion[];updated:Record<string,string>};
const format=(n?:number)=>n==null?'未知':n.toLocaleString('zh-CN');
const time=(n:string|number)=>new Date(n).toLocaleString('zh-CN',{hour12:false});
const device=(s?:string)=>s==='mac'?'本机':s==='cloud'?'云端':'设备未知';
const start='/admin/models?view=history';
const purposes:Record<string,string>={
  sample:'收件箱 → 任务看板（脱敏试跑）',group:'收件箱 → 灵感模块分组',draft:'灵感模块 → 起草看板任务',
  modules:'灵感模块整理',video:'视频提取 · 总结',videoDraft:'视频备稿',writing:'备稿中心 · 起草',
  shop:'万能购 · 搜索',review:'任务池 · 材料复核',probe:'模型试跑',distill:'文字蒸馏',
  qa:'视频问答',vtText:'VT 文字处理',text:'单条文字起草',
};
const states:Record<string,string>={pending_approval:'待审核，未执行',available:'待领取',claimed:'进行中',
  submitted:'待验收',completed:'已完成',rejected:'已驳回',paused:'已搁置',cancelled:'已取消'};
function purpose(r:Row){
  const stage=r.links?.[0]?.stage;
  if(stage==='脱敏试跑')return purposes.sample;
  if(stage==='意图分组')return purposes.group;
  if(stage==='任务沉淀')return purposes.draft;
  return purposes[r.purpose||'']||stage||'未记录任务来源';
}
function Source({item}:{item:Conversion}){
  return <div>
    <a href={'/radar?inspiration='+encodeURIComponent(item.inspiration_id)+'#inbox'}>原始灵感 · {item.title||'查看原文'}</a>
    {item.module_id&&<div><a href={'/radar?view=modules&module='+encodeURIComponent(item.module_id)+'#radar'}>所属模块 · {item.module_title||'查看模块'}</a></div>}
    {item.tasks?.map(task=><div key={task.id}>
      <a href={'/radar?quest='+encodeURIComponent(task.id)+'#quests'}>关联任务 · {task.title}</a>
      <div>{states[task.status]||task.status}</div>
    </div>)}
  </div>;
}
function Work({row:r}:{row:Row}){
  const [first,...rest]=r.links||[];
  return <div style={{overflowWrap:'anywhere',lineHeight:1.65}}>
    {r.candidate&&<Tag color="orange" title="旧记录无共同请求编号，按时间、设备、模型和用量推断">推测关联</Tag>}
    <b>{purpose(r)}</b>
    {first&&<Source item={first}/>}
    {!!rest.length&&<details><summary>另有 {rest.length} 条灵感</summary>
      {rest.map(item=><Source key={item.inspiration_id} item={item}/>)}</details>}
  </div>;
}
function Result({row:r}:{row:Row}){
  const outcome=r.links?.[0]?.outcome;
  if(r.app==='inbox')return <Tag>{outcome}</Tag>;
  if(r.kind==='unverified')return <Tag color="orange">对账异常</Tag>;
  if(r.status!==200)return <Tag color="red">请求失败 {r.status||''}</Tag>;
  return <><Tag color="green">模型已返回</Tag>{outcome&&!r.candidate&&<div>{outcome}</div>}</>;
}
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
  const grouped=new Map<string,Conversion[]>();
  for(const c of data?.inbox||[]){
    if(!grouped.has(c.request_id))grouped.set(c.request_id,[]);
    grouped.get(c.request_id)!.push(c);
  }
  const source:Row[]=inbox?(data?.inbox||[]).map(r=>({...r.audit?.usage,at:Date.parse(r.created_at),app:'inbox',
    device:r.audit?.device,model:r.model,kind:[r.provider,r.channel].filter(Boolean).join(' · '),
    id:r.inspiration_id,links:[r],request:r.request_id})):
    (data?.logs||[]).filter(r=>r.app===(vt?'vt':'gpm')).map(r=>({...r,links:grouped.get(r.request||r.candidate||'')}));
  const rows=source.filter(r=>(host==='all'||r.device===host)&&[r.model,r.kind,purpose(r),r.request,
    ...r.links?.flatMap(c=>[c.title,c.module_title,c.stage,c.outcome,c.request_id,...c.tasks?.map(t=>t.title)||[]])||[]]
    .join(' ').toLowerCase().includes(term.trim().toLowerCase()));
  const metered=rows.filter(r=>r.total!=null);
  return <main className="model-admin">
    <Space wrap><h2>模型管理</h2><Button href="/radar#inbox">收件箱</Button>
      <Button href={location.pathname}>额度与线路</Button><Button href="/video#usage">视频使用记录</Button></Space>
      {!vt && <InboxControls/>}
    <Space wrap>
      <Button type={!vt&&!inbox?'primary':'default'} href={start}>GPM 用量</Button>
      <Button type={vt?'primary':'default'} href="/admin/vt?view=history">VT 用量</Button>
      <Button type={inbox?'primary':'default'} href={start+'&tab=inbox'}>收件箱转化</Button>
    </Space>
    {error&&<Alert type="error" title="暂时无法更新记录，请重试"/>}
    <Card title={inbox?'收件箱转化记录':(vt?'VT':'GPM')+' 模型使用记录'} extra={<Button onClick={()=>reload(n=>n+1)}>刷新</Button>}>
      <Space wrap>
        <Input allowClear placeholder="搜索任务、灵感、模块或模型" value={term} onChange={e=>search(e.target.value)}/>
        <Select aria-label="设备" value={host} onChange={select} options={['all','cloud','mac'].map(value=>({value,label:value==='all'?'全部设备':device(value)}))}/>
        <b>{rows.length} {inbox?'条关联记录':'次请求'}</b>
        {!inbox&&<span>已知用量 {metered.length?format(metered.reduce((a,r)=>a+(r.total||0),0)):'未知'} tokens · {metered.length} 次有回执</span>}
      </Space>
      <p style={{color:'#546475'}}>{inbox?'最近 2,000 条关联。历史任务按创建时间显示，来源不代表模型。同一请求关联多条灵感时只计费一次。':'两端共享最近 300 次路由请求。缺少关联凭据的记录会标明来源未知或推测关联。'}
        {data&&!inbox&&'　读取于 '+time(data.updated.shared)}</p>
      <Table<Row> key={inbox?"inbox":vt?"vt":"gpm"} size="small" loading={!data&&!error} scroll={{x:1150}} pagination={{pageSize:15,showSizeChanger:false}}
        locale={{emptyText:'没有匹配的记录'}} rowKey={r=>[r.request,r.id,r.device,r.at,r.model,r.status].join('-')} dataSource={rows} columns={[
          {title:'处理内容与关联任务',width:330,render:(_,r)=><Work row={r}/>},
          {title:'调用结果',width:135,render:(_,r)=><Result row={r}/>},
          {title:'时间',width:164,render:(_,r)=>time(r.at)},
          {title:'模型 / 渠道',width:220,render:(_,r)=><><b style={{overflowWrap:'anywhere'}}>{r.model||'模型未确认'}</b><br/>{device(r.device)} · {r.kind||'未知'}</>},
          {title:'输入 / 输出',render:(_,r)=>format(r.input)+' / '+format(r.output)},
          {title:'总 tokens',render:(_,r)=>format(r.total)},
          {title:'积分',render:(_,r)=>format(r.credits)}
        ]}/>
    </Card>
  </main>;
}
