import {useEffect,useState} from 'react';
import {Button,Input,Modal,Space,Typography} from 'antd';
import type {Decision} from './DraftApproval';

type Status={
  device:{online:boolean;session?:string;info?:string};
  job?:{state:string;due:string;info?:string;ticket:string;revision:string};
};
const labels:Record<string,string>={queued:'待发布',cancelled:'已取消',expired:'已错过，请重新安排',running:'正在处理',submitted:'平台提示发布成功',unknown:'结果未知，请前往创作中心核对',failed:'未提交'};
async function request(date:string,action:string,extra:object={}):Promise<Status>{
  const r=await fetch('/api/drafts/publish',{method:'POST',headers:{'content-type':'application/json','x-repo-board':'1'},body:JSON.stringify({date,action,...extra})});
  const data=await r.json();
  if(!r.ok)throw Error(data.error||'无法读取发布队列');
  return data;
}
export function XhsPublish({date,decision}:{date:string;decision?:Decision|null}){
  const [status,set]=useState<Status>();
  const [busy,working]=useState(false);
  const [message,tell]=useState('');
  const [at,time]=useState('');
  const [open,show]=useState(false);
  const {job,device}=status||{};
  const [first,...lines]=(decision?.text||'').trim().split('\n');
  const title=first.trim(),body=lines.join('\n').trim();
  const valid=!!decision?.approvedAt&&!!decision.slots.length&&!!title&&[...title].length<=20&&!!body&&body.length<=1000;
  const locked=!!job&&!['cancelled','expired','failed'].includes(job.state);
  useEffect(()=>{
    if(busy||open)return;
    let stop=false;
    const refresh=()=>request(date,'status').then(s=>{if(!stop)set(s)}).catch(()=>{if(!stop)set(undefined)});
    void refresh();
    const id=setInterval(refresh,15000);
    return ()=>{stop=true;clearInterval(id)};
  },[date,busy,open]);
  async function act(action:string){
    working(true);tell('');
    try{
      const result=await request(date,action,{revision:decision?.revision,session:device?.session,ticket:job?.ticket,
        confirmed:action==='schedule',at:at?at+':00+08:00':null,title,body});
      set(result);show(false);
      if(action==='login')tell('请在 Ubuntu 桌面等待登录窗口，扫码后窗口会自动关闭。');
    }catch(e){tell(e instanceof Error?e.message:'操作失败');show(false)}
    finally{working(false)}
  }
  return <section className="bx-review" aria-label="小红书自动发布">
    <Space direction="vertical" style={{width:'100%'}}>
      <Space wrap>
        <strong>小红书图文发布</strong>
        <Typography.Text type="secondary">{!status?'正在连接发布队列…':!device?.online?'Ubuntu 发布服务离线':device.session?'已保存桌面登录会话':'请登录小红书'}</Typography.Text>
        <Button disabled={busy||!device?.online||locked} onClick={()=>act('login')}>{device?.session?'重新登录':'在 Ubuntu 登录'}</Button>
      </Space>
      {device?.info&&<span>{device.info}</span>}
      {job&&<Space wrap><strong>{labels[job.state]}</strong>{new Date(job.due).toLocaleString('zh-CN',{timeZone:'Asia/Shanghai'})} 北京时间
        {job.state==='queued'&&<Button disabled={busy} onClick={()=>act('cancel')}>取消排期</Button>}
        <span>{job.info}</span></Space>}
      {!locked&&<><small>第一行是标题（最多 20 字），换行写正文。请核对 AI 内容声明、账号和配图，终审后可安排发布。电脑需在线，超时 5 分钟不补发。</small>
        <Space wrap>
          <label>北京时间（留空立即发） <Input style={{width:230}} type="datetime-local" value={at} onChange={e=>time(e.target.value)}/></label>
          <Button type="primary" disabled={!valid||!device?.online||!device.session||busy} onClick={()=>show(true)}>{at?'安排定时发布':'立即发布'}</Button>
        </Space>
        {decision?.approvedAt&&!valid&&<span role="alert">请撤销终审，核对标题、正文和至少一张配图。</span>}</>}
      {message&&<span role="status">{message}</span>}
    </Space>
    <Modal title="确认公开发布到小红书" open={open} onCancel={()=>show(false)} onOk={()=>act('schedule')} confirmLoading={busy} okButtonProps={{disabled:!valid}} okText="确认授权发布" cancelText="返回">
      <p>将使用 Ubuntu 上次扫码的账号，{at?at.replace('T',' ')+'（北京时间）':'立即'}发布。请确认账号正确，内容已按平台要求标注。</p>
      <strong>{title}</strong><p style={{whiteSpace:'pre-wrap'}}>{body}</p>
      {decision?.slots.map((s,i)=><img key={s.id} width="80" src={'/drafts/images/'+s.image} alt={'配图 '+(i+1)}/>)}
    </Modal>
  </section>;
}
