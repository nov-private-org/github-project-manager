import {useMemo,useState} from 'react';
import {duplicates,published,type Evidence} from './comparison';
import type {Finding} from './review';

export function Authenticity({text,context:c,pending,materials}:{
  text:string;context:Evidence;pending:Finding[];materials:number;
}){
  const local=useMemo(()=>{
    try{return published(localStorage,c.scope)}catch{return null}
  },[c.scope]);
  const rows=[...local||[],...c.posts||[]];
  const hits=duplicates(text,rows);
  const personal=pending.filter(i=>i.personal);
  const ai=c.ai||c.generated;
  const [checked,setChecked]=useState<string[]>([]);
  const confirm=(label:string)=><label><input type="checkbox" checked={checked.includes(label)}
    onChange={e=>setChecked(e.target.checked?[...checked,label]:checked.filter(x=>x!==label))}/>{label}</label>;
  return <div className="auth-check">
    <h2>发布前真实性检查</h2>
    <p><b>出处</b>{materials} 条材料 · {pending.length?pending.length+' 句待核对，见下方':'请对照原文复核'}</p>
    <p><b>经历</b>{personal.length?personal.length+' 句需核实，补操作记录或改为客观描述':'确认亲历与转述没有混用'}</p>
    <p><b>素材</b>{c.generated?'含生成图，不能作为实测凭证':c.media.length?c.media.length+' 份素材，核对来源与使用权':'未附素材，实测建议补原始截图'}</p>
    <details open={!!hits.length}><summary>查重 · {!text.trim()?'正文为空':!rows.length?'无已发布样本':hits.length?'疑似重复 '+hits.length+' 篇':'对比 '+rows.length+' 篇，未见近似'}</summary>
      <p>{local?'仅对比本浏览器其他已发布日稿':'本机记录读取失败'}{c.posts?'和本选题发布记录':''}。按连续五字重合度筛查，短文仅比全文。</p>
      {hits.map((h,i)=><blockquote key={i}>{h.label} · {h.text.slice(0,100)}</blockquote>)}
    </details>
    <p className={ai?'proof-risk':''}><b>{c.platform}</b>{ai?'含 AI 辅助，发布时请按平台要求声明':'核对 AI 使用情况，按平台要求声明'}。检查夸大承诺与隐私。</p>
    <details><summary>人工复核 · {checked.length}/3</summary>
      {confirm('事实和个人经历有依据')}
      {confirm('已核对素材权属和隐私，或无配图')}
      {confirm('已核对声明要求和宣传用语')}
      <small>仅本次查看有效，不改变稿件状态。</small>
    </details>
  </div>;
}
