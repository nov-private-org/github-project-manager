import {useEffect, useState} from 'react';
import {Button, Empty, Input, Segmented, Select, Spin} from 'antd';
import {v2Req} from '../v2';
import './targets.css';

type Target = {
  company:string; title:string; city:string; pay:string; tier:string; experience?:string;
  url:string; evidence?:string; sourceName:string; direction:string; note:string; backend:string; size?:string; rmbK?:number;
};
type Pool = {date?:string; jobs:Target[]; stats?:{total:number; counts:{label:string;count:number}[]}};
const tiers = ['主投','兼容','待核薪'];
const cities = ['广深','广州','深圳','上海','杭州','远程','四城'];
const options = (values:string[]) => values.map(value=>({value,label:value}));

export default function JobTargets() {
  const [data,setData]=useState<Pool>();
  const [failed,setFailed]=useState(false);
  const [attempt,retry]=useState(0);
  const [city,region]=useState('广深');
  const [tier,choose]=useState('主投');
  const [role,filter]=useState('全部方向');
  const [query,search]=useState('');
  useEffect(()=>{
    let current=true;
    v2Req<Pool>('/api/clean-jobs',{method:'POST',body:{op:'targets'},signal:AbortSignal.timeout(15000)})
      .then(pool=>{if(current)setData(pool)})
      .catch(()=>{if(current)setFailed(true)});
    return ()=>{current=false};
  },[attempt]);
  if(failed) return <Empty description="投递池读取失败"><Button onClick={()=>{setFailed(false);retry(n=>n+1)}}>重试</Button></Empty>;
  if(!data) return <Spin />;
  if(!data.jobs.length) return <Empty description="暂无已筛选的岗位" />;
  const pool=data.jobs.filter(j=>city==='四城'||city===j.city||(city==='广深'&&['广州','深圳'].includes(j.city)));
  const matches=pool.filter(j=>(role==='全部方向'||role===j.direction)&&
    [j.title,j.company,j.note,j.direction].join(' ').toLowerCase().includes(query.trim().toLowerCase()));
  const rows=matches.filter(j=>j.tier===tier);
  const stats=data.stats;
  return <section className="jt">
    <div className="jt-controls">
      <Select aria-label="办公城市" value={city} options={options(cities)} onChange={region}/>
      <Select aria-label="岗位方向" value={role} options={options(['全部方向',...new Set(data.jobs.map(j=>j.direction))])} onChange={filter}/>
      <Input aria-label="搜索投递池" placeholder="公司、职位或技能" value={query} allowClear onChange={e=>search(e.target.value)}/>
      <Segmented value={tier} onChange={choose} options={tiers.map(value=>({value,label:value+' '+matches.filter(j=>j.tier===value).length}))}/>
    </div>
    <p><Button size="small" href="/jobs/practice" target="_blank" rel="noreferrer">练手面试 · 腾讯编辑器岗 →</Button></p>
    <p>{data.date} · 四城挂牌月薪下限 25K 起主投，20K 至不足 25K 兼容；远程按折合人民币月薪下限分档，未标薪待核。已排除明确外包、驻场和重后端。摘要可能不完整，直签、固定薪资与在招状态待核实。</p>
    {stats && <details>
      <summary>广深岗位要求统计 · {stats.total} 条官网样本</summary>
      <p>腾讯、网易、美团、蚂蚁、小红书、携程。按前端、全栈及框架词初筛，含筛除项。统计任职要求等字段命中的岗位数，可重叠，提及不代表必需。与下方薪资筛选独立。</p>
      <div className="jt-bars">{stats.counts.map(({label,count})=><div key={label}>
        <span>{label}</span><progress value={count} max={stats.total} aria-label={label}/><b>{count} · {Math.round(count/stats.total*100)}%</b>
      </div>)}</div>
      <p>22 条标题含全栈，18 条提到服务端或数据存储。按实际分工判断，以下是要求示例，未全部入选。</p>
      <ul>
        <li><a href="https://careers.tencent.com/jobdesc.html?postId=2124799769984548864" target="_blank" rel="noreferrer">偏前端全栈</a> · 开放平台的多端界面，前端经验可报。</li>
        <li><a href="https://hr.163.com/job-detail.html?id=73896" target="_blank" rel="noreferrer">AI 前端</a> · 图形渲染和工具调用，服务语言只需了解。</li>
        <li><a href="https://job.xiaohongshu.com/social/position?positionId=23495" target="_blank" rel="noreferrer">AI Native</a> · 跨端交付，理解、验证并维护生成代码。</li>
        <li><a href="https://zhaopin.meituan.com/web/position/detail?highlightType=social&amp;jobUnionId=4419842142" target="_blank" rel="noreferrer">AI 全栈</a> · 要求熟练掌握后端语言和独立上线，排除。</li>
        <li><a href="https://careers.tencent.com/jobdesc.html?postId=2127418559989727232" target="_blank" rel="noreferrer">AI Agent</a> · 负责工具编排、评测与故障追踪，暂不主投。</li>
      </ul>
    </details>}
    <div aria-live="polite">{!rows.length && <Empty description="当前分组没有匹配岗位">
      <Button onClick={()=>{filter('全部方向');region('广深');search('');choose('主投')}}>恢复广深主投</Button>
    </Empty>}</div>
    {rows.map(j=><article key={[j.company,j.title,j.city,j.url].join('|')}>
      <div><h3>{j.title}</h3><span>{[j.city,j.company,j.size,j.experience].filter(Boolean).join(' · ')}</span></div>
      <div><strong>{j.pay||'薪资未公开'}</strong><span>{j.direction} · 后端{j.backend}</span></div>
      <div>{j.note}</div>
      <div><a href={j.url} target="_blank" rel="noreferrer">{j.sourceName} ↗</a>
      {j.evidence && <a href={j.evidence} target="_blank" rel="noreferrer">挂牌列表 ↗</a>}</div>
    </article>)}
  </section>;
}
