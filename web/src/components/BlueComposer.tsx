import { useState } from 'react';
import { Alert, Button, Input, Modal, Select } from 'antd';
import { SendOutlined } from '@ant-design/icons';
import { splitIntent } from './blueIntent';
import { latest, waiting, type Board, type Run } from './blueStatus';

type Assignment={questId:string;after:string;text:string};
type Props={
  data:Board; now:number; enabled:boolean; busy:boolean; initial?:string;
  dispatch:(batch:string,tasks:Assignment[])=>Promise<boolean>;
};
const label=(r:Run)=>r.title.split(' · ')[0];
const draft=(r:Run,text:string)=>({questId:r.questId,after:latest(r)?.id||'',text});
function locked(r?:Run){
  if(!r||!latest(r)?.completedAt||r.status==='unknown')return r?.status==='running'?'正在执行':'无法核对';
  if(waiting(r))return '已有派单';
  if(r.delivery?.state==='unknown'&&r.delivery.created>=(latest(r)?.completedAt||0))return '需要核对上次回执';
  return '';
}
const example='岗位雷达按猎头去重，简历工坊支持 PDF 导出';

export default function BlueComposer({data,now,enabled,busy,initial,dispatch}:Props){
  const items=data.items;
  const target=items.find(r=>r.slug===initial);
  const [raw,type]=useState(()=>target?target.title.split(' · ')[0].slice(3)+' ':'');
  const [tasks,setTasks]=useState<Assignment[]>([]);
  const [batch,identify]=useState('');
  const [notes,note]=useState<string[]>([]);
  const [show,preview]=useState(false);
  const parsed=splitIntent(raw,items,initial);
  const quota=data.quota;
  const reserve=quota?.periods.some(w=>w.remaining<=data.limits.reserve&&(!w.reset||w.reset>now));
  const reason=!enabled||!data.dispatch?'本机控制端未就绪，可以先拆分任务。':
    reserve?'已到 '+data.limits.reserve+'% 额度保留线，草稿不会自动发送。':'';
  function open(){
    setTasks(parsed.drafts.map(d=>draft(items.find(r=>r.slug===d.slug)!,d.text)));
    note(parsed.skipped);
    identify(crypto.randomUUID());preview(true);
  }
  const selected=new Set(tasks.map(t=>t.questId));
  const eligible=items.filter(r=>!selected.has(r.questId));
  const find=(id:string)=>items.find(r=>r.questId===id);
  function problem(t:Assignment){
    const r=find(t.questId);
    return locked(r)||(t.after!==latest(r!)?.id?'已切换轮次，请重新拆分':'')||(!t.text.trim()?'请输入具体任务':t.text.length>1200?'请缩短到 1200 字以内':'');
  }
  const valid=!reason&&tasks.length>0&&!tasks.some(problem);
  async function send(){
    if(!valid||busy)return;
    if(await dispatch(batch,tasks)){preview(false);type('');setTasks([])}
  }
  return <>
    <div className="brun-compose">
      <Input.TextArea value={raw} aria-label="给会话分配任务" placeholder={'一句话分任务，例如「'+example+'」'}
        autoSize={{minRows:1,maxRows:4}} maxLength={3600} onChange={e=>type(e.target.value)}
        onPressEnter={e=>{if(!e.shiftKey&&!e.nativeEvent.isComposing&&raw.trim()){e.preventDefault();open()}}}/>
      <Button type="primary" onClick={open} disabled={!raw.trim()} icon={<SendOutlined/>}>
        {parsed.drafts.length?'预览 '+parsed.drafts.length+' 项':'拆分任务'}
      </Button>
    </div>
    <Modal className="brun-preview" title="确认分发给哪些会话" width={640} open={show}
      okText={'确认分发 '+tasks.length+' 项'} cancelText="返回修改" okButtonProps={{disabled:!valid}}
      onCancel={()=>{if(!busy)preview(false)}} confirmLoading={busy} onOk={send} keyboard={!busy} mask={{closable:!busy}}>
      {reason&&<Alert type="warning" title={reason} showIcon/>}
      <p>每个会话只收到自己这一条。编号按会话固定，和收入排名分开。</p>
      {notes.length>0&&<div className="brun-unclear" role="status">以下内容没有分配，需手动补到对应任务中<br/>{notes.join('，')}</div>}
      {tasks.map(t=>{
        const run=find(t.questId);
        const error=problem(t);
        return <div className="brun-editor" key={t.questId}>
          <div><b>{run?label(run):'会话已变更'}</b>
            <Button type="link" size="small" disabled={busy} onClick={()=>setTasks(tasks.filter(x=>x!==t))}>移除</Button></div>
          <Input.TextArea aria-label={'任务 '+(run?label(run):'未知')} value={t.text} autoSize={{minRows:1,maxRows:5}} disabled={busy}
            maxLength={1200} status={error?'error':undefined} onChange={e=>setTasks(tasks.map(x=>x===t?{...x,text:e.target.value}:x))}/>
          {error&&<small>{error}</small>}
        </div>;
      })}
      {!!eligible.length&&<Select style={{width:'100%'}} value={null} disabled={busy} showSearch placeholder="手动添加会话"
        aria-label="手动添加会话" optionFilterProp="label"
        options={eligible.map(r=>({value:r.questId,label:label(r)+(locked(r)?' · '+locked(r):''),disabled:!!locked(r)}))}
        onChange={id=>{const r=find(String(id));if(r)setTasks([...tasks,draft(r,tasks.length?'':raw)])}}/>}
      <p>分发前会核对额度。每轮最多 {data.limits.minutes} 分钟、{data.limits.actions} 次工具调用。排队 90 秒未开工会尝试撤回，不自动重发。</p>
    </Modal>
  </>;
}
