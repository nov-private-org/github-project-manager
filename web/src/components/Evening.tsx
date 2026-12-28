import { lazy, Suspense, useEffect, useState } from 'react';
import { Button, Dropdown } from 'antd';
import {
  SolutionOutlined, ArrowRightOutlined, DownOutlined, RightOutlined, BranchesOutlined,
  PlaySquareOutlined, FileTextOutlined, RadarChartOutlined, CalendarOutlined, OrderedListOutlined,
} from '@ant-design/icons';
import { useBoard } from '../store';
import { v2Req } from '../v2';
import { newPicks, previousPicks } from '../jobs/arrivals';
import { eveningKey, focusIndex, lanes, launchSteps, stepFor, type Journal, type Night } from './eveningPlan';
import { BriefingPreview } from './Briefing';
import './evening.css';


const Finder=lazy(()=>import('../atlas/Finder'));
const key = 'repo-board:evenings:1';
function read():Journal {
  return JSON.parse(localStorage.getItem(key) || '{}');
}
const focusKey='repo-board:video-launch:1';
function currentStep() {
  try { return focusIndex(localStorage.getItem(focusKey)); } catch { return 0; }
}

function JobsLink() {
  const [hint,setHint]=useState('');
  useEffect(()=>{
    const controller=new AbortController();
    let timer=0;
    const load=async(update:boolean)=>{
      try{
        const data=await v2Req<{ids:string[];refreshing:boolean}>('/api/clean-jobs',{
          method:'POST',signal:controller.signal,body:{op:'cityHighlights',update},
        });
        if(controller.signal.aborted)return;
        const count=newPicks(data.ids,previousPicks()).size;
        setHint(count?'新入选 '+count:data.ids.length?'已核 '+data.ids.length:data.refreshing?'更新中':'');
        if(data.refreshing)timer=window.setTimeout(()=>load(false),10000);
      }catch{ /* Job data must never block the rest of the workbench. */ }
    };
    void load(true);
    return ()=>{controller.abort();window.clearTimeout(timer)};
  },[]);
  return <a href="/?view=jobs"><SolutionOutlined/><span>纯净招聘</span>{hint&&<small className="ev-job-count">{hint}</small>}</a>;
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
  function go(next:number) {
    const target=focusIndex(String(next));
    try {
      localStorage.setItem(focusKey,String(target));
      setIndex(target);
      setError('');
    } catch {setError('进度未保存，请允许浏览器使用本地存储。')}
  }
  function move(delta:-1|1) { go(index+delta); }
  if(schedule) return <Schedule all={all} back={()=>setSchedule(false)}/>;
  const step=launchSteps[index];

  const upcoming=launchSteps.slice(index+1,index+4).map((s,k)=>({s,n:index+2+k}));
  const now=new Date();
  const today=now.toLocaleDateString('zh-CN',{month:'long',day:'numeric'});
  const weekday=now.toLocaleDateString('zh-CN',{weekday:'long'});
  return <div className="pl-root"><main className="ev-home">
    <div className="ev-home-head">
      <div>
        <h1>{today}</h1>
        <div className="ev-eyebrow">{weekday}</div>
      </div>
      <div className="ev-head-actions">
        <Button icon={<CalendarOutlined/>} onClick={()=>setSchedule(true)}>晚间三件事</Button>
        <Button icon={<OrderedListOutlined/>} onClick={all}>全部计划与甘特</Button>
      </div>
    </div>

    <Suspense fallback={null}><Finder/></Suspense>
    <div className="ev-home-grid">
      <div className="ev-desk">
        <section className="ev-panel ev-current-panel" aria-live="polite">
          <div className="ev-panel-meta">
            <span>视频转文字 / 上线清单</span>
            <Dropdown trigger={['click']} menu={{
              selectable:true, selectedKeys:[String(index)],
              items:launchSteps.map(([title],i)=>({key:String(i),label:(i+1)+'. '+title})),
              onClick:({key})=>go(Number(key))
            }}>
              <Button type="text" title="切换步骤，进度保存在本机">
                {step ? `第 ${index+1} / ${launchSteps.length} 步` : '全部完成'} <DownOutlined/>
              </Button>
            </Dropdown>
          </div>
          <h2>{step?.[0] || '视频转文字首发已完成'}</h2>
          <p className="ev-current-desc">{step?.[1] || '可以回到原排期，查看八仙和健身 App。'}</p>
          <div className="ev-current-actions">
            {index===0 && <Button size="large" href="https://open.alipay.com/" target="_blank" rel="noreferrer">打开支付宝开放平台 <ArrowRightOutlined/></Button>}
            {step && <Button type="primary" size="large" onClick={()=>move(1)}>{index===0?'已签约，进入下一步':'完成这一步'}</Button>}
            {index>0 && <Button size="large" onClick={()=>move(-1)}>上一步</Button>}
          </div>
          {error && <p role="alert" className="ev-error">{error}</p>}
        </section>
        <section className="ev-next">
          <h3>后续步骤</h3>
          {upcoming.length?upcoming.map(({s,n})=>
            <button type="button" key={s[0]} className="ev-next-item" onClick={()=>go(n-1)}>
              <span className="ev-next-num">{String(n).padStart(2,'0')}</span><span className="ev-next-title">{s[0]}</span><RightOutlined className="ev-next-arrow"/>
            </button>
          ):<p className="ev-empty-note">后面没有更多首发步骤了。</p>}
        </section>
        <section className="ev-panel ev-quick-panel">

          <div className="ev-quick-grid">
            <button type="button" onClick={()=>useBoard.getState().setView('table')}><BranchesOutlined/><span>仓库看板</span></button>
            <a href="/radar#inbox"><FileTextOutlined/><span>灵感收件</span></a>
            <a href="/video"><PlaySquareOutlined/><span>视频提取</span></a>
            <JobsLink/>
            <a href="/radar#radar"><RadarChartOutlined/><span>创业雷达</span></a>
          </div>
        </section>
      </div>
      <aside className="ev-side">
        <BriefingPreview />
      </aside>
    </div>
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
      <Button icon={<OrderedListOutlined/>} onClick={all}>全部计划与甘特</Button></div>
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
          {i===0 && <Button href="/drafts">打开备稿台</Button>}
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
