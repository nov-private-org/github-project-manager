import { useEffect, useState } from 'react';
import { Button } from 'antd';
import { eveningKey, lanes, stepFor, type Journal, type Night } from './eveningPlan';
import './evening.css';

const key = 'repo-board:evenings:1';
function read():Journal {
  return JSON.parse(localStorage.getItem(key) || '{}');
}
export default function Evening({all}:{all:()=>void}) {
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
    <div className="pl-flex"><small>{day}　／　晚间工作台</small>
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
