import {useEffect, useState} from 'react';
import {useSearchParams} from 'react-router';
import {Button, Empty, Input, Spin} from 'antd';
import {SearchOutlined, ReloadOutlined} from '@ant-design/icons';
import {v2Req} from '../v2';
import {currentListing, rankReason, type Board} from './hubModel';
import {describe, refine, type Vacancy, type Key, type Picks} from './facets';

const keys:Key[]=['招聘平台','岗位方向','公司性质','人员规模','企业标签','所属行业','用工方式','工作城市'];
const sizes=['不足 100 人','100–499 人','500–999 人','千人规模','万人以上'];
const order:Partial<Record<Key,string[]>>={
  '人员规模':sizes,'工作城市':['广州','深圳','上海','杭州'],
  '招聘平台':['BOSS 直聘','猎聘','智联招聘','企业官网'],
  '岗位方向':['前端','后端','全栈','AI 前端','AI Agent','AI Native','3D'],
  '所属行业':['互联网','电商','制造业','软件与 IT'],
};
const missing=['未披露','其他 / 待识别','待核实','未标注','其他地区','其他行业'];
const pageSize=20;

export default function JobCatalog({board}:{board?:Board}){
  const [data,setData]=useState<Vacancy[]>();
  const [error,setError]=useState(false);
  const [retry,setRetry]=useState(0);
  const [page,setPage]=useSearchParams();
  useEffect(()=>{
    let current=true;
    v2Req<{jobs:Vacancy[]}>('/api/clean-jobs',{method:'POST',body:{op:'catalog'},signal:AbortSignal.timeout(15000)})
      .then(result=>{if(current)setData(result.jobs)})
      .catch(()=>{if(current)setError(true)});
    return ()=>{current=false};
  },[retry]);
  if(error)return <Empty description="读取市场数据失败"><Button onClick={()=>{setError(false);setRetry(retry+1)}}>重新加载</Button></Empty>;
  if(!data)return <Spin/>;
  const now=Date.now();
  const official:Vacancy[]=(board?.jobs||[]).filter(j=>j.source!=='manual-import'&&currentListing(j,now)&&!rankReason(j,now))
    .map(j=>({...j,signals:j.roles,sourceName:'企业官网'}));
  const all=[...official,...data].map(job=>({job,tags:describe(job)}));
  const picks:Picks=Object.fromEntries(keys.map(k=>[k,page.getAll(k)]));
  const query=page.get('q')||'';
  const {rows,counts}=refine(all.filter(({job})=>
    (job.company+' '+job.title+' '+job.city).toLowerCase().includes(query.trim().toLowerCase())),keys,picks);
  const limit=Math.max(pageSize,Number(page.get('limit'))||pageSize);
  const reset=()=>setPage({tab:'market'});
  function change(k:Key,value:string){
    const p=new URLSearchParams(page);
    const active=p.getAll(k);
    p.delete(k);p.delete('limit');
    if(value)for(const t of active.includes(value)?active.filter(t=>t!==value):[...active,value])p.append(k,t);
    setPage(p,{preventScrollReset:true});
  }
  return <div className="jc">
    <div className="jc-head">
      <h1>市场历史数据统计</h1>
      <Input prefix={<SearchOutlined/>} placeholder="搜索职位、公司、城市" aria-label="搜索市场历史数据" value={query} allowClear onChange={e=>{
        const p=new URLSearchParams(page);
        if(e.target.value)p.set('q',e.target.value);else p.delete('q');
        p.delete('limit');setPage(p,{replace:true,preventScrollReset:true});
      }}/>
      <Button type="text" icon={<ReloadOutlined/>} onClick={reset}>重置</Button>
    </div>
    <section className="jc-panel" aria-label="岗位分类">
      {keys.map(k=>{
        const bucket=counts.get(k)!;
        const values=[...new Set([...all.flatMap(x=>x.tags[k]),...(picks[k]||[])])];
        const rank=(v:string)=>{
          if(missing.includes(v))return 100;
          const i=order[k]?.indexOf(v)??-1;
          return i<0?50:i;
        };
        values.sort((a,b)=>rank(a)-rank(b));
        return <div key={k} role="group" aria-label={k} className="jc-line">
          <b>{k}</b>
          <div>{['',...values].map(t=>{
            const active=t?picks[k]?.includes(t):!picks[k]?.length;
            const count=bucket.get(t)||0;
            return <button key={t} aria-pressed={active} disabled={!!t&&!count&&!active}
              onClick={()=>change(k,t)}>{t||'全部'} <span>{count}</span></button>;
          })}</div>
        </div>;
      })}
    </section>
    <div className="jc-summary">
      <strong aria-live="polite">匹配 {rows.length} 条岗位</strong>
      <details><summary>统计口径</summary>
        同行多选取并集，跨行同时满足。每行数字保留其他行筛选，同一岗位可命中多个标签。
        三平台为 2027-01-01 样本 {data.length} 条，官网为当前核验记录 {official.length} 条，按来源计数，跨平台可能重复。
        按标题、可见摘要和平台字段归类。大厂按样本名单，行业按平台词归并。第三方线索不等于确认外包。原始列表可能变化。
      </details>
    </div>
    <section className="jc-panel jc-list">
      {rows.slice(0,limit).map(({job:j,tags:t},i)=><article key={j.url+i}>
        <div><h3>{j.title}</h3><p>{j.company} · {j.city||'地区未披露'}</p></div>
        <div><strong>{j.pay||t.招聘平台[0]}</strong><p>{[j.ownership,j.size,j.industry,j.group,j.staff].filter(Boolean).join(' · ')||t.岗位方向.join(' · ')}</p></div>
        <a href={j.url} target="_blank" rel="noreferrer">{j.pay?t.招聘平台[0]:j.url.includes('/zhaopin/')?'查看列表':'查看岗位'} ↗</a>
      </article>)}
      {!rows.length&&<Empty description="没有匹配的岗位"><Button onClick={reset}>清除筛选</Button></Empty>}
      {rows.length>limit&&<Button block type="link" onClick={()=>{const p=new URLSearchParams(page);p.set('limit',String(limit+pageSize));setPage(p,{replace:true,preventScrollReset:true})}}>再看 {Math.min(pageSize,rows.length-limit)} 条</Button>}
    </section>
  </div>;
}
