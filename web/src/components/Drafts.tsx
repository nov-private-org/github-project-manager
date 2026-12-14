import { useEffect, useRef, useState } from 'react';
import './drafts.css';

type Platform='xueqiu'|'taoguba';
type Issue={
  date:string; topic:string; xueqiu:string; taoguba:string;
  cards:{title:string}[]; images:string[];
  sources:{date:string;name:string;url:string}[];
};
type Archive={today:string;dates:string[];draft:Issue|null};

function Editor({issue,platform}:{issue:Issue;platform:Platform}) {
  const key='gpm:draft:'+issue.date+':'+platform;
  const original=issue[platform];
  const [value,setValue]=useState(()=>{try{return localStorage.getItem(key)??original}catch{return original}});
  const [warning,warn]=useState('');
  const [copied,setCopied]=useState(false);
  const field=useRef<HTMLTextAreaElement>(null);
  function change(text:string) {
    setValue(text);setCopied(false);
    try {
      if(text===original) localStorage.removeItem(key);
      else localStorage.setItem(key,text);
      warn('');
    } catch {warn('浏览器禁止保存，请先复制。')}
  }
  async function copy() {
    try {await navigator.clipboard.writeText(value);setCopied(true)}
    catch {
      field.current?.focus();field.current?.select();
      if(document.execCommand('copy')) setCopied(true);
      else warn('已选中全文，请用系统复制。');
    }
  }
  const name=platform==='xueqiu'?'雪球':'淘股吧';
  return <>
    <textarea ref={field} aria-label={name+'文案'} value={value}
      onChange={e=>change(e.target.value)} spellCheck={false}/>
    <div className="bx-foot">
      <span>{value.length} 字{value!==original?' · 本机修改':''}</span>
      {value!==original && <button onClick={()=>change(original)}>恢复原稿</button>}
      <button className="bx-copy" onClick={copy} disabled={!value.trim()} aria-live="polite">
        {copied?'✓ 已复制':'复制'+name+'全文'}</button>
    </div>
    {warning && <p role="alert">{warning}</p>}
  </>;
}

function Gallery({issue}:{issue:Issue}) {
  const modal=useRef<HTMLDialogElement>(null);
  const [zoom,setZoom]=useState(0);
  const [feedback,show]=useState('');
  async function copyImage(url:string) {
    try {
      const image=fetch(url).then(r=>{if(!r.ok)throw Error();return r.blob()});
      await navigator.clipboard.write([new ClipboardItem({'image/png':image})]);
      show('已复制配图，可在支持粘贴图片的编辑框使用。');
    } catch {show('当前浏览器无法复制图片，请点「保存」。')}
  }
  return <aside>
    <section><h2>随文配图 <small>PNG · 1080 × 1350</small></h2>
    <div className="bx-gallery">{issue.images.map((file,i)=>{
      const url='/drafts/images/'+file;
      return <div key={file}>
        <button className="bx-preview" onClick={()=>{setZoom(i);modal.current?.showModal()}}>
          <img src={url} alt={issue.cards[i].title}/></button>
        <div className="bx-imgfoot"><button onClick={()=>copyImage(url)}>复制图片</button>
          <a href={url} download={'八仙-'+issue.date+'-'+(i+1)+'.png'}>保存 ↓</a></div>
      </div>;
    })}</div>
    {feedback && <p role="status">{feedback}</p>}
    <dialog ref={modal} onClick={()=>modal.current?.close()}>
      <button aria-label="关闭大图">关闭 ×</button>
      <img src={'/drafts/images/'+issue.images[zoom]} alt={issue.cards[zoom].title}/>
    </dialog>
    </section>
    <section><h2>原始出处</h2>
      {issue.sources.map(s=><a className="bx-source" key={s.url} href={s.url} target="_blank" rel="noreferrer">
        <small>{s.date}　{new URL(s.url).hostname}</small>{s.name} ↗</a>)}
    </section>
  </aside>;
}

export default function Drafts(){
  const [date,selectDate]=useState('');
  const [archive,set]=useState<Archive>();
  const [platform,choose]=useState<Platform>('xueqiu');
  const [error,fail]=useState('');
  useEffect(()=>{
    const ctl=new AbortController();
    fetch('/api/drafts'+(date?'?date='+date:''),{headers:{'x-repo-board':'1'},signal:ctl.signal})
      .then(async r=>{
        if(!r.ok)throw Error(r.status===403?'登录已过期，请刷新后登录。':'暂时无法载入稿件。');
        const result=await r.json();
        if(!ctl.signal.aborted)set(result);
      }).catch(e=>{if(!ctl.signal.aborted)fail(e.message)});
    return ()=>ctl.abort();
  },[date]);
  const issue=archive?.draft;
  return <div className="bx"><header><nav>
    <a href="/">← 工作台</a><i/>八仙备稿
    {issue && <select aria-label="选择稿件日期" value={issue.date} onChange={e=>{selectDate(e.target.value);set(undefined)}}>
      {archive.dates.map(day=><option key={day} value={day}>{day===archive.today?'今天 · ':''}{day}</option>)}
    </select>}
  </nav></header>
  <main>{error?<p role="alert">{error} <a href="/drafts">重新加载</a></p>:!issue?
    <p>{archive?'今天的稿件还没准备好。':'正在取稿…'}</p>:<>
    <div className="bx-date">{issue.date===archive.today?'今日备稿':date?'历史稿件':'今日尚未出稿，最近一期'}　/　{issue.date}</div>
    <h1>{issue.topic}</h1>
    <div className="bx-columns"><section className="bx-card">
      <div className="bx-tabs">{(['xueqiu','taoguba'] as const).map(p=>
        <button key={p} aria-pressed={platform===p} onClick={()=>choose(p)}>{p==='xueqiu'?'雪球':'淘股吧'}</button>)}
        <small>可编辑 · 仅手动发布</small></div>
      <Editor key={issue.date+platform} issue={issue} platform={platform}/>
    </section><Gallery key={issue.date} issue={issue}/></div>
    </>}</main></div>;
}
