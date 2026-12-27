import { useState } from 'react';
import { Button, Drawer, Input, Tag } from 'antd';
import { answer, deliveryNotice, duration, elapsed, lab, latest, pending, receipt, stamp, states, status, type Run } from './blueStatus';

const questions=['做到哪了','怎么做的','交付成果','卡在哪里','花了多少'];
const external={target:'_blank',rel:'noreferrer'};
export default function BlueRunDetail({item,close,now,online,canStop,stop}:{
  item:Run;close:()=>void;now:number;online:boolean;canStop:boolean;stop:()=>void;
}){
  const [query,ask]=useState(questions[0]);
  const [custom,type]=useState('');
  const current=latest(item);
  const sent=pending(item);
  return <Drawer open onClose={close} title={item.title} width={640}
    extra={item.status==='running'?<Button danger disabled={!canStop||sent} onClick={stop}>{sent?'等待回执':'停止本轮'}</Button>:<Tag>{status(item,online)}</Tag>}>
    <div className="brun-detail">
      <p>{item.brief}</p>
      <div className="brun-flex">
        <a href={lab+'app/'+item.slug} {...external}>打开软件 ↗</a>
        <a href={'/radar?quest='+item.questId+'#quests'} {...external}>原任务 ↗</a>
        <a href={'codex://threads/'+item.threadId}>在 Codex 中打开</a>
      </div>
      {item.delivery&&<div className="brun-receipt" role="status">{stamp(item.delivery.created)}　{deliveryNotice(item)}</div>}
      {item.command&&<div className="brun-receipt" role="status">{stamp(item.command.created)}　{receipt(item.command)}</div>}
      <section className="brun-question">
        <h3>工作汇报 <small>按公开记录整理，不发起模型请求</small></h3>
        <div className="brun-flex">{questions.map(s=><button key={s} type="button" aria-pressed={query===s} onClick={()=>{type('');ask(s);}}>{s}</button>)}</div>
        <p aria-live="polite">{answer(item,query,now,online)}</p>
        <Input.Search allowClear placeholder="问进度、过程、卡点、交付或用量" aria-label="查询执行记录" value={custom}
          onChange={e=>type(e.target.value)} onSearch={s=>ask(s.trim()||questions[0])} enterButton="查记录"/>
      </section>
      <h3>执行过程 <small>共 {item.total} 轮{item.total>item.turns.length?'，显示最近 '+item.turns.length+' 轮':''}</small></h3>
      {[...item.turns].reverse().map((t,i)=><details key={t.id} open={t===current} className="brun-turn">
        <summary>第 {item.total-i} 轮 · {states[t.status]}　{duration(elapsed(t,now))} · 工具 {t.actions} 次</summary>
        <ol>
          <li><time>{stamp(t.startedAt)}</time>开始执行</li>
          {t.steps.map((s,n)=><li key={n}><time>{stamp(s.at)}</time>{s.message}</li>)}
          {t.completedAt&&<li><time>{stamp(t.completedAt)}</time>{t.status==='completed'?'本轮结束，等待人工验收':states[t.status]}</li>}
        </ol>
        {t.result&&<div className="brun-result">{t.result}</div>}
      </details>)}
      <small>只保留每轮最近 16 条进度说明与交付摘要。工具次数、模型请求次数和计费量分别统计，无法从工具次数推算费用。</small>
    </div>
  </Drawer>;
}
