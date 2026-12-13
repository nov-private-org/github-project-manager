import { useEffect, useState } from 'react';
import { Button } from 'antd';
import { eveningKey, focusIndex, lanes, launchSteps, stepFor, type Journal, type Night } from './eveningPlan';
import './evening.css';

const key = 'repo-board:evenings:1';
function read():Journal {
  return JSON.parse(localStorage.getItem(key) || '{}');
}
const focusKey='repo-board:video-launch:1';
function currentStep() {
  try { return focusIndex(localStorage.getItem(focusKey)); } catch { return 0; }
}

export default function Evening({all}:{all:()=>void}) {
  const [schedule,setSchedule]=useState(false);
  const [index,setIndex]=useState(currentStep);
  const [error,setError]=useState('');
  useEffect(()=>{
    function sync(e:StorageEvent) {
      if(e.key===focusKey || !e.key) setIndex(currentStep());
    }
    window.addEventListener('storage',sync);
    return ()=>window.removeEventListener('storage',sync);
  },[]);
  function move(delta:-1|1) {
    const next=focusIndex(String(index),delta);
    try {
      localStorage.setItem(focusKey,String(next));
      setIndex(next);
      setError('');
    } catch {setError('进度未保存，请允许浏览器使用本地存储。')}
  }
  if(schedule) return <Schedule all={all} back={()=>setSchedule(false)}/>;
  const step=launchSteps[index];
  return <div className="pl-root"><main className="evening ev-focus">
    <div className="pl-flex"><small>当前任务　/　视频转文字</small>
      <Button type="text" onClick={all}>全部计划与甘特</Button></div>
    <section aria-live="polite">
      <h1>{step?.[0] || '视频转文字首发已完成'}</h1>
      <p>{step?.[1] || '可以回到原排期，查看八仙和健身 App。'}</p>
      <div className="ev-actions">
        {index===0 && <Button type="primary" size="large" href="https://open.alipay.com/" target="_blank" rel="noreferrer">打开支付宝开放平台 ↗</Button>}
        {step && <Button type={index===0?'default':'primary'} size="large" onClick={()=>move(1)}>
          {index===0?'已签约，下一步':'完成这一步'}</Button>}
        {index>0 && <Button type="text" onClick={()=>move(-1)}>撤销上一步</Button>}
      </div>
      {error && <p role="alert">{error}</p>}
    </section>
    <div className="pl-flex"><small>进度仅存本浏览器，跨天保留</small>
      <Button type="link" onClick={()=>setSchedule(true)}>查看原排期</Button></div>
  </main></div>;
}

function Schedule({all,back}:{all:()=>void;back:()=>void}) {
  const [now,setNow]=useState(()=>new Date());
  const [journal,setJournal]=useState<Journal>(()=>{try{return read()}catch{return {}}});
  const [error,setError]=useState('');
  useEffect(()=>{
    const timer=setInterval(()=>setNow(new Date()),10000);
    function sync(e:StorageEvent){
      if(e.key===key) try{setJournal(read())}catch{setError('本机记录读取失败')}
    }
    window.addEventListener('storage',sync);
    return ()=>{clearInterval(timer);window.removeEventListener('storage',sync)};
  },[]);
  const day=eveningKey(now);
  const night=journal[day]||{};
  const last=Object.keys(journal).sort().reverse().find(d=>d<day && journal[d].review?.trim());
  const count=lanes.filter(l=>night.done?.[l.id]).length;
  const minute=now.getHours()*60+now.getMinutes();
  const active=minute<30?3:minute<1260?0:minute<1320?1:2;
  function save(change:Partial<Night>){
    const next={...journal,[day]:{...night,...change}};
    setJournal(next);
    try {localStorage.setItem(key,JSON.stringify(next));setError('')}
    catch {setError('未能保存，请先复制复盘内容再离开。')}
  }
  return <div className="pl-root"><main className="evening" key={day}>
    <div className="pl-flex"><Button onClick={back}>返回当前任务</Button><small>{day}　／　晚间工作台</small>
      <Button onClick={all}>全部计划与甘特</Button></div>
    <div className="pl-flex"><h1>今晚只做三件事</h1><b>{count} / 3 完成</b></div>
    <p>20:30 开始 · 专注 3 小时 30 分 · 00:00 复盘 · 00:30 收工</p>
    <div className="ev-strip" aria-hidden>{lanes.map(l=><span key={l.id} style={{flex:l.minutes}}/>)}</div>
    {last && <div className="ev-last">上次复盘　{journal[last].review}</div>}
    {lanes.map((l,i)=>{
      const [title,hint]=stepFor(l,journal,day);
      const done=!!night.done?.[l.id];
      return <section key={l.id} className={'ev-row '+(done?'done':active===i?'active':'')}>
        <div><b>{l.time}</b><small>{l.minutes} 分钟</small></div>
        <div><strong>{l.name}</strong><h3>{title}</h3>
          <details><summary>{i===0?'人设与审稿步骤':'具体怎么做'}</summary>{hint}</details>
        </div>
        <div className="ev-actions">
          {i===0 && <Button href="http://127.0.0.1:8944/" target="_blank" rel="noreferrer">打开备稿台</Button>}
          <Button type={!done && active===i?'primary':'default'} aria-pressed={done}
            onClick={()=>save({done:{...night.done,[l.id]:!done}})}>{done?'已完成 · 撤销':'完成'}</Button>
        </div>
      </section>;
    })}
    <section className={'ev-row '+(active===3?'active':'')}>
      <div><b>00:00–00:30</b><small>复盘</small></div>
      <div><label htmlFor="review">明晚从哪一步接着做？</label>
        <textarea id="review" rows={2} maxLength={300} value={night.review||''}
          placeholder="留一句话，明晚打开就能看到。" onChange={e=>save({review:e.target.value})}/></div>
    </section>
    {error && <p role="alert">{error}</p>}
    <small>进度保存在当前浏览器。未完成的目标保留到下一晚，不累加。白天有空再看反馈、回客户。</small>
  </main></div>;
}
