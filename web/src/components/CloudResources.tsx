import { useEffect, useState } from 'react';
import { Alert, Progress } from 'antd';
import { CloudServerOutlined, DatabaseOutlined, DashboardOutlined, HddOutlined } from '@ant-design/icons';
import { req } from '../api';

type Usage={percent:number;level:0|1|2};
type Capacity=Usage & {total:number;available:number};
type Snapshot={at:number;disk:Capacity;memory:Capacity;cpu:null|(Usage & {cores:number;seconds:number});notificationFailed?:boolean};
const size=(bytes:number)=>(bytes/1073741824).toFixed(1)+' GiB';
const space=(item:Capacity)=>'可用 '+size(item.available)+' / 共 '+size(item.total);
const colors=['#3370ff','#d58200','#d92d20'];

export default function CloudResources({refreshKey}:{refreshKey:number}){
  const [data,setData]=useState<Snapshot>();
  const [offline,setOffline]=useState(false);
  useEffect(()=>{
    let active=true;
    async function read(){
      if(!active||document.hidden)return;
      try{
        const next=await req<Snapshot>('/api/models/resources');
        if(active){setData(next);setOffline(Date.now()-next.at>360000);}
      }catch{if(active)setOffline(true);}
    }
    void read();
    const timer=setInterval(read,300000);
    document.addEventListener('visibilitychange',read);
    return ()=>{active=false;clearInterval(timer);document.removeEventListener('visibilitychange',read);};
  },[refreshKey]);
  if(!data)return <div className="cloud-row">{offline?'云服务器资源暂不可用':'正在读取云服务器资源…'}</div>;
  const cpu=data.cpu;
  const items=[
    {name:'系统盘',icon:<HddOutlined/>,usage:data.disk,detail:space(data.disk)},
    {name:'内存',icon:<DatabaseOutlined/>,usage:data.memory,detail:space(data.memory)},
    {name:'CPU',icon:<DashboardOutlined/>,usage:cpu,detail:cpu?cpu.cores+' 核 · '+(cpu.seconds<295?'启动采样':'近 '+Math.round(cpu.seconds/60)+' 分钟平均'):'等待下一次采样'},
  ];
  const alerts=items.filter(i=>i.usage?.level);
  return <section className="cloud-row" aria-label="云服务器资源">
    <header><strong><CloudServerOutlined/> 腾讯云服务器</strong>
      <small>{offline?'上次读数':'最近检测'} {new Date(data.at).toLocaleTimeString('zh-CN',{timeZone:'Asia/Shanghai',hour12:false})} · 每 5 分钟</small>
      <small>使用率 ≥85% 预警 · ≥95% 紧急 · 飞书私信</small>
    </header>
    {offline&&<Alert type="warning" showIcon title="采样延迟，以下为上次读数"/>}
    {data.notificationFailed&&<Alert type="error" showIcon title="飞书提醒未确认，下一轮重试"/>}
    <div className="cloud-meters" aria-live="polite">
      {items.map(({name,icon,usage,detail})=>{
        const level=usage?.level??0;
        return <article key={name} data-level={level}>
          <div><strong>{icon} {name}</strong>
            <b>{usage?usage.percent.toFixed(1)+'%':'—'} {level===2?'紧急':level===1?'预警':usage?'已用':''}</b></div>
          <Progress size="small" percent={usage?.percent??0} showInfo={false} strokeColor={colors[level]}/>
          <small>{detail}</small>
        </article>;
      })}
    </div>
    {!!alerts.length&&!offline&&<span role="alert" className="cloud-warning">{alerts.map(i=>i.name).join('、')}使用率偏高，请检查负载或可用空间。</span>}
  </section>;
}
