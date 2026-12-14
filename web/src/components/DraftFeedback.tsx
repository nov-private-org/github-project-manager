import {useEffect,useState} from 'react';

export type Target={date:string;line:string;edition:'daily'|'original';platform:string;index:number};
export type Revision=Target&{
  id:string;at:string;kind:'edit'|'rewrite'|'failed'|'apply'|'verified'|'approved';
  text:string;before?:string;model?:string;note?:string;remember?:boolean;
};
export type SyncInfo={state:string;err?:string;repo?:string;at?:string};
const labels={edit:'手动修改',rewrite:'AI 改稿',failed:'未完成',apply:'已采用',verified:'已核验',approved:'已终审'};

export async function saveRevision(target:Target,fields:object) {
  const r=await fetch('/api/drafts/feedback',{method:'POST',headers:{'x-repo-board':'1','content-type':'application/json'},
    body:JSON.stringify({...target,...fields})});
  if(r.status===504)throw Error('等待超时，请稍后刷新查看改稿历史');
  const data=await r.json();
  if(!r.ok)throw Error(data.error||'保存失败');
  return data.event as Revision;
}

export function SyncIndicator({initial}:{initial?:SyncInfo}){
  const [info,set]=useState(initial);
  useEffect(()=>{
    if(!initial)return;
    let disposed=false;
    async function refresh(){
      try {
        const r=await fetch('/api/drafts/sync',{headers:{'x-repo-board':'1'}});
        if(!r.ok)throw Error();
        const data=await r.json();
        if(!disposed)set(data);
      }catch{if(!disposed)set({state:'error',err:'无法读取同步进度'})}
    }
    const timer=setInterval(refresh,6000);
    return ()=>{disposed=true;clearInterval(timer)};
  },[initial]);
  if(!info)return null;
  const label=info.state==='ok'?'✓ 文字已同步至私有仓':info.state==='error'?info.err:'正在同步备稿…';
  return <small role="status">{info.repo?<a href={'https://github.com/'+info.repo+'/tree/HEAD/drafts'} target="_blank" rel="noreferrer">{label} ↗</a>:label}</small>;
}

export function DraftFeedback({target,text,history,onSaved,onUse}:{
  target:Target;text:string;history:Revision[];
  onSaved:(event:Revision)=>void;onUse:(event:Revision)=>void;
}) {
  const [note,setNote]=useState('');
  const [busy,setBusy]=useState(false);
  const [remember,setRemember]=useState(false);
  const [error,fail]=useState('');
  const [preview,show]=useState<Revision>();
  const items=history.filter(e=>e.platform===target.platform&&e.index===target.index);
  async function send(item?:Revision){
    setBusy(true);fail('');
    try {
      const result=await saveRevision(target,item?{action:'apply',text,id:item.id,remember}:{action:'rewrite',text,note});
      onSaved(result);
      if(item){
        onUse(result);show(undefined);setNote('');
      }else if(result.kind==='failed'){
        fail('免费模型暂不可用或输出未通过检查。意见已保存，原文未改，可稍后重试。');
      }else show(result);
      setRemember(false);
    } catch(e){fail(e instanceof Error?e.message:'改稿未完成')}
    finally{setBusy(false)}
  }
  return <section className="bx-feedback">
    <div className="bx-row"><h2>按反馈改稿 · {'ABC'[target.index]} 稿</h2>
      <small>只改这一版，采用后重新核验</small>
    </div>
    <textarea aria-label="改稿意见或发布效果" maxLength={800} rows={3} value={note}
      placeholder="写下不满意的地方或发布后的反馈。例如，读者都在问怎么安装，把操作步骤提前，少写技术细节。"
      onChange={e=>setNote(e.target.value)}/>
    <div className="bx-row"><small>只将所选文案、相关素材和意见发送给免费模型</small>
      <button className="bx-copy" disabled={busy||!text.trim()||!note.trim()} onClick={()=>send()}>{busy?'处理中…':'按意见改写'}</button>
    </div>
    {error&&<p role="alert">{error}</p>}
    {preview&&<div className="bx-revision">
      <strong>{labels[preview.kind]} · {preview.model||'历史版本'}</strong>
      {preview.note&&<p>反馈 · {preview.note}</p>}
      <div className="bx-diff"><div><small>当前正文</small><p>{text}</p></div><div><small>待采用版本</small><p>{preview.text}</p></div></div>
      {preview.kind==='rewrite'&&<label><input type="checkbox" checked={remember} onChange={e=>setRemember(e.target.checked)}/> 以后同平台也参考这条意见</label>}
      <div className="bx-row">
        <button disabled={busy} onClick={()=>show(undefined)}>保留当前版</button>
        <button className="bx-copy" disabled={busy||preview.text===text} onClick={()=>send(preview)}>采用这版</button>
      </div>
    </div>}
    {!!items.length&&<details><summary>修改历史 · {items.length} 条</summary>
      {items.map(item=><article key={item.id}>
        <small>{new Date(item.at).toLocaleString('zh-CN')} · {labels[item.kind]}{item.remember?' · 已记住写法':''}</small>
        {item.note&&<p>{item.note}</p>}
        <p>{item.text}</p>
        {item.note&&<button onClick={()=>setNote(item.note!)}>复用意见</button>}
        {item.kind!=='failed'&&item.text!==text&&<button onClick={()=>{setRemember(false);show(item)}}>对比这版</button>}
      </article>)}
    </details>}
  </section>;
}
