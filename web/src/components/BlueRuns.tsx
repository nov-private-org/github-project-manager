import { useEffect, useState } from 'react';
import { Alert, App, Button, Empty, Input, InputNumber, Modal, Spin } from 'antd';
import { ReloadOutlined, SettingOutlined } from '@ant-design/icons';
import { v2Req } from '../v2';
import BlueComposer from './BlueComposer';
import BlueRunDetail from './BlueRunDetail';
import { detail, duration, elapsed, endpoint, faults, lab, latest, pending, receipt, stamp, status, verifiedStop, waiting, type Board, type Limits, type Run } from './blueStatus';
import './BlueRuns.css';

const filters=['全部','进行中','待验收','需处理'];
const external={target:'_blank',rel:'noreferrer'};
const columns=[['slot','编号'],['name','软件 / 会话'],['state','状态'],['summary','最近一次汇报'],['total','轮次'],['time','本轮耗时'],['actions','工具次数'],['updated','更新于']];
function match(r:Run,i:number){
  if(r.status!=='running'&&r.delivery&&r.delivery.created>=(latest(r)?.completedAt||0)){
    if(waiting(r))return i===0||i===1;
    if(['blocked','unknown','expired'].includes(r.delivery.state))return i===0||i===3;
  }
  return i===0 || (i===1&&r.status==='running') || (i===2&&(r.status==='completed'||verifiedStop(r))) ||
    (i===3&&!verifiedStop(r)&&(!['running','completed'].includes(r.status)||r.stalled||['failed','expired'].includes(r.command?.state||'')));
}
function metric(r:Run,key:string,now:number){
  const t=latest(r);
  switch(key){
    case 'name': return r.title.slice(3);
    case 'state': return status(r);
    case 'summary': return detail(r);
    case 'total': return r.total;
    case 'time': return elapsed(t,now);
    case 'actions': return t?.actions||0;
    case 'updated': return t?.updatedAt||0;
    case 'slot': return r.slot;
    default: return (r.status==='running'||waiting(r)?0:100)+r.slot;
  }
}
const reason=(err:unknown)=>err instanceof Error?err.message:'暂时无法读取监控数据';
function useRuns(reload:number){
  const [data,setData]=useState<Board>();
  const [error,report]=useState('');
  const [reading,read]=useState(true);
  const [fetched,setTime]=useState(0);
  useEffect(()=>{
    let timer:number,active=true,flight=false;
    const abort=new AbortController();
    async function fetchData(){
      if(!active||flight||document.hidden)return;
      flight=true;
      window.clearTimeout(timer);
      let delay=10000;
      try{
        const board=await v2Req<Board>(endpoint,{signal:AbortSignal.any([abort.signal,AbortSignal.timeout(12000)])});
        if(!active)return;
        setData(board);report('');setTime(Date.now());
        if(board.items.some(i=>i.status==='running'||waiting(i)))delay=2000;
        else if(['127.0.0.1','localhost'].includes(location.hostname))delay=4500;
      }catch(err){if(active)report(reason(err));}
      finally{
        flight=false;
        if(active){ read(false);timer=window.setTimeout(fetchData,delay); }
      }
    }
    void fetchData();
    document.addEventListener('visibilitychange',fetchData);
    return ()=>{active=false;abort.abort();window.clearTimeout(timer);document.removeEventListener('visibilitychange',fetchData);};
  },[reload]);
  return {data,error,reading,fetched};
}

export default function BlueRuns({embedded=false,initial,run}:{embedded?:boolean;initial?:string;run?:string}){
  const {modal,message}=App.useApp();
  const [reload,refresh]=useState(0);
  const {data,error,reading,fetched}=useRuns(reload);
  const [query,search]=useState('');
  const [filter,chooseFilter]=useState(0);
  const [selected,select]=useState('');
  const [config,change]=useState<Limits|null>(null);
  const [busy,submit]=useState(false);
  const [tick,tock]=useState(Date.now());
  const [sort,order]=useState({key:'',dir:1});
  const items=data?.items||[];
  useEffect(()=>{
    const slug=embedded?run:new URLSearchParams(location.search).get('run');
    const match=slug&&data?.items.find(r=>r.slug===slug);
    if(match){
      select(match.questId);
      if(embedded)location.replace('#/runs');
      else history.replaceState(null,'','/radar#runs');
    }
  },[data,embedded,run]);
  const focused=items.find(r=>r.questId===selected);
  const [batch,setBatch]=useState('');
  const assigned=items.filter(i=>batch&&i.delivery?.batch===batch);
  const active=items.filter(r=>r.status==='running');
  const ready=active.filter(r=>!pending(r));
  const seconds=Math.max(0,Math.floor((tick-fetched)/1000));
  const now=(data?.now||0)+seconds;
  const live=!!data?.online&&!error&&seconds<35&&!!data.heartbeat&&now-Date.parse(data.heartbeat)/1000<35;
  const canStop=live&&data?.desktop==='available'&&!busy;
  const clock=live?now:data?.now||0;
  const filtered=items.filter(r=>match(r,filter)&&[r.title,r.brief,detail(r)].join(' ').toLowerCase().includes(query.toLowerCase().trim()))
    .sort((a,b)=>{
      const x=metric(a,sort.key,clock),y=metric(b,sort.key,clock);
      return (typeof x==='number'&&typeof y==='number'?x-y:String(x).localeCompare(String(y),'zh-CN'))*sort.dir||a.slot-b.slot;
    });
  const tcount=items.reduce((s,r)=>s+r.total,0);
  useEffect(()=>{
    const id=window.setInterval(()=>{if(!document.hidden)tock(Date.now());},active.length?1000:5000);
    return ()=>window.clearInterval(id);
  },[active.length]);
  function sortBy(key:string){
    order(s=>({key,dir:s.key===key?-s.dir:['total','time','actions','updated'].includes(key)?-1:1}));
  }
  async function write(path:string,body:unknown){
    submit(true);
    try{
      await v2Req(endpoint+'/'+path,{method:'POST',body,signal:AbortSignal.timeout(12000)});
      refresh(n=>n+1);
      return true;
    }catch(err){message.error(reason(err));refresh(n=>n+1);return false;}
    finally{submit(false);}
  }
  function stop(rows:Run[]){
    if(!canStop||!rows.length)return;
    const targets=rows.map(r=>({questId:r.questId,turnId:latest(r)?.id}));
    modal.confirm({
      title:rows.length===1?'停止「'+rows[0].title.slice(3)+'」本轮执行？':'停止当前 '+rows.length+' 个运行中的会话？',
      content:<><p>本机将依次切到所选 Codex 会话，核对标题和轮次后点击停止。保留已写入的文件，无法撤回已发生的用量。不会自动续跑。</p>
        {rows.length>1&&<p>{rows.map(r=>r.title.split(' · ')[0]).join('、')}</p>}</>,
      okText:'确认停止',cancelText:'继续运行',okButtonProps:{danger:true},autoFocusButton:'cancel',
      onOk:async()=>{if(await write('stop',{targets}))message.info('已提交停止请求，等待 Codex 回执');},
    });
  }
  function tone(r:Run){
    if(r.status!=='running'&&r.delivery&&r.delivery.created>=(latest(r)?.completedAt||0)){
      if(waiting(r))return 'running';
      if(['unknown','blocked','expired'].includes(r.delivery.state))return 'failed';
      if(r.delivery.state==='withdrawn')return 'interrupted';
    }
    return live||r.status!=='running'?r.status:'unknown';
  }
  return <section className="brun">
    <header className="brun-title">
      <div className="brun-flex"><strong>本机 Codex 会话</strong>
        <span role="status" className={'brun-live'+(live?' up':'')}>{reading?'正在连接':live?'本机在线':data?'上次记录':'未连接'}</span>
        {data&&<span>{tcount} 轮 · {data?.heartbeat?stamp(Date.parse(data.heartbeat)/1000)+' 同步':'尚未同步'}</span>}
      </div>
      <div className="brun-flex">
        {!embedded&&<a href={lab}>产品排行</a>}
        <Button icon={<ReloadOutlined/>} aria-label="刷新状态" title="刷新状态" onClick={()=>refresh(n=>n+1)}>刷新</Button>
      </div>
    </header>
    <p>查看蓝海项目的开发进度、最近汇报和待验收结果。连接本机后可停止运行中的任务。</p>
    {error&&<Alert type="error" showIcon title={data?'任务进度更新失败，以下是上次记录。暂时无法远程停止。':'暂时无法获取 Codex 任务进度。'} description={/登录|权限/.test(error)?'请重新登录工作台。':'稍后会自动重试，也可以点击刷新。'}/>}
    {!error&&data&&(!live||data.desktop!=='available')&&<Alert type="warning" showIcon title={!live?'未收到电脑上的最新进度。请确认电脑已唤醒、联网，且同步服务正在运行。当前只能查看上次记录。':(faults[data.desktop]||'本机控制不可用')+'，暂时只能查看进度。'}/>}
    {data&&<div className="brun-guard">
      <div className="brun-flex">
        <span title={'最近一次 Codex 读数 '+stamp(data.quota?.at)}>
          {data.quota&&now-data.quota.at>120&&<small>上次读数　</small>}
          {data.quota?data.quota.periods.map(w=><span key={w.minutes}>
            {w.minutes===10080?'周':w.minutes+' 分钟'}额度剩 <strong>{w.remaining}%</strong>　
          </span>):'额度未读到'}
          {data.quota&&now-data.quota.at>120&&<small>{stamp(data.quota.at).slice(-8)} 读数</small>}
        </span>
        <span>每轮 {data.limits.minutes} 分钟 / {data.limits.actions} 次工具调用 · 保留 {data.limits.reserve}% · 不自动续跑</span>
      </div>
      <Button type="link" size="small" disabled={!live} icon={<SettingOutlined/>} onClick={()=>change({...data.limits})}>停止条件</Button>
    </div>}
    {!!data?.items.length&&<BlueComposer key={initial} initial={initial} data={data} now={now} enabled={canStop} busy={busy}
      dispatch={async(id,tasks)=>{
        if(!await write('assign',{batch:id,tasks}))return false;
        setBatch(id);chooseFilter(0);search('');refresh(n=>n+1);message.info('已提交 '+tasks.length+' 项，等待本机核对');return true;
      }}/>}
    {!!assigned.length&&<div className="brun-sent" role="status">
      {assigned.map(r=><button type="button" key={r.questId} onClick={()=>select(r.questId)}>{r.title.split(' · ')[0]} · {status(r,live)}</button>)}
      <button type="button" onClick={()=>setBatch('')}>收起</button>
    </div>}
    {data&&<div className="brun-controls">
      <div className="brun-filters">{filters.map((s,i)=><button type="button" aria-pressed={filter===i} key={s} onClick={()=>chooseFilter(i)}>{s} <span>{items.filter(r=>match(r,i)).length}</span></button>)}</div>
      <div className="brun-flex">
        <Input placeholder="搜软件、任务或汇报" aria-label="搜索执行记录" value={query} onChange={e=>search(e.target.value)} allowClear/>
        <Button danger disabled={!canStop||!ready.length} onClick={()=>stop(ready)}>停止全部运行项{ready.length?' ('+ready.length+')':''}</Button>
      </div>
    </div>}
    {reading?<Spin/>:error&&!data?null:!items.length?<Empty description="尚未收到本机蓝海工作流的配对记录"/>:
    <div className="brun-scroll" tabIndex={0} aria-label="全部会话进度">
      <table>
        <colgroup>{columns.map(([key])=><col className={'brun-'+key} key={key}/>)}<col className="brun-act"/></colgroup>
        <thead><tr>{columns.map(([key,text])=><th key={key} aria-sort={sort.key!==key?'none':sort.dir===1?'ascending':'descending'}>
          <button type="button" onClick={()=>sortBy(key)}>{text} <span>{sort.key===key?sort.dir===1?'↑':'↓':'↕'}</span></button></th>)}<th>操作</th></tr></thead>
        <tbody>{filtered.map(r=>{
          const t=latest(r);
          const running=r.status==='running';
          const summary=!verifiedStop(r)&&r.command&&r.command.turnId===t?.id&&r.command.state!=='finished'?receipt(r.command):detail(r);
          return <tr key={r.questId} data-state={r.status} onClick={()=>select(r.questId)}>
            <td>{String(r.slot).padStart(2,'0')}</td>
            <td><button className="brun-name-btn" type="button" title={r.title} onClick={()=>select(r.questId)}>{r.title.slice(3)}</button></td>
            <td><span className={'brun-state-tag '+tone(r)}>{status(r,live)}</span></td>
            <td title={summary}>{summary}</td><td>{r.total}</td>
            <td>{t?duration(elapsed(t,clock)):'—'}</td><td>{t?.actions??'—'}</td><td>{stamp(t?.updatedAt).slice(-8)}</td>
            <td onClick={e=>e.stopPropagation()}><div className="brun-row-actions">
              <button type="button" onClick={()=>select(r.questId)}>详情</button>
              {running?<button className="brun-stop" type="button" disabled={!canStop||pending(r)} onClick={()=>stop([r])}>{pending(r)?'等待':'停止'}</button>:
                r.delivery&&['waiting','queued'].includes(r.delivery.state)?<button className="brun-stop" type="button" disabled={busy||!live}
                  onClick={()=>void write('withdraw',{questId:r.questId,id:r.delivery?.id})}>撤回</button>:
                <a href={lab+'app/'+r.slug} title="在 GPM 打开" {...external}>试用</a>}
            </div></td>
          </tr>;
        })}</tbody>
      </table>
      {!filtered.length&&<Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={filter===1?'没有正在运行的任务':'暂无匹配结果'}/>}
    </div>}
    {focused&&<BlueRunDetail key={focused.questId} item={focused} close={()=>select('')} now={clock} online={live} canStop={canStop} stop={()=>stop([focused])}/>}
    <Modal title="停止条件" open={!!config} onCancel={()=>change(null)} okText="保存条件" cancelText="取消" confirmLoading={busy}
      okButtonProps={{disabled:!live}} onOk={async()=>{if(config&&await write('limits',config)){change(null);message.success('停止条件已保存');}}}>
      <div className="brun-limits"><p>仅对配对的蓝海会话生效，包括当前轮次。任一条件达到时，Mac 会尝试一次停止。已运行超出新上限的任务也会立即触发。</p>
        {config&&([['minutes','每轮最长时间（分钟）',1,60],['actions','每轮工具调用上限',5,200],['reserve','账户额度保留比例（%）',50,95]] as const).map(([key,title,min,max])=>
          <label key={key}>{title}<InputNumber aria-label={title} precision={0} min={min} max={max} value={config[key]} onChange={n=>{if(n!=null)change({...config,[key]:n});}}/></label>)}
        <p>保持本机 GPM 和 Codex 打开，并展开「蓝海工作流」。本机需有辅助功能权限。停止会切换到对应聊天。额度取最近两分钟内的账户读数，可能滞后，不能保证精确停在保留线。</p>
        <p>查看进度不启动任务。未收到回执时，请在详情里打开原会话核实。</p>
      </div>
    </Modal>
  </section>;
}
