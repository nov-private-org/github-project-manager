import { useEffect, useRef, useState } from 'react';
import './drafts.css';

type Issue={
  date:string; line:string; topic:string; platforms:Record<string,string>;
  cards?:{title:string}[]; images?:string[];
  sources?:{date:string;name:string;url:string}[];
};
type Archive={today:string;line:string;lines:Record<string,string[]>;dates:string[];draft:Issue|null};

const LINES:Record<string,string>={
  'baxian':'八仙读数据','aiblog':'AI博主日常','video-transcriber':'视频转文字',
  'fitness':'健身App','annual-party':'年会App',
};
const PUBLISH:Record<string,{name:string;url:string}>={
  xueqiu:{name:'雪球',url:'https://xueqiu.com/'},
  taoguba:{name:'淘股吧',url:'https://www.tgb.cn/'},
  twitter:{name:'X/Twitter',url:'https://x.com/compose/post'},
  xiaohongshu:{name:'小红书',url:'https://creator.xiaohongshu.com/publish/publish'},
  xianyu:{name:'闲鱼',url:'https://www.goofish.com/'},
  douyin:{name:'抖音',url:'https://creator.douyin.com/creator-micro/content/upload'},
};
const pub=(p:string)=>PUBLISH[p]||{name:p,url:'https://www.google.com/search?q='+p};
const lineName=(l:string)=>LINES[l]||l;
const draftKey=(issue:Issue,p:string)=>'gpm:draft:'+issue.line+':'+issue.date+':'+p;

function Editor({issue,platform}:{issue:Issue;platform:string}) {
  const key=draftKey(issue,platform);
  const original=issue.platforms[platform]||'';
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
  const name=pub(platform).name;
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

const textOf=(issue:Issue,p:string)=>{
  try{return localStorage.getItem(draftKey(issue,p))??(issue.topic+'\n\n'+(issue.platforms[p]||''))}catch{return issue.topic+'\n\n'+(issue.platforms[p]||'')}
};
async function copyText(text:string){
  try{await navigator.clipboard.writeText(text);return true}
  catch{
    const t=document.createElement('textarea');t.value=text;t.style.position='fixed';t.style.opacity='0';
    document.body.appendChild(t);t.select();const ok=document.execCommand('copy');t.remove();return ok;
  }
}
async function copyPng(url:string){
  const blob=fetch(url).then(r=>{if(!r.ok)throw Error();return r.blob()});
  await navigator.clipboard.write([new ClipboardItem({'image/png':blob})]);
}

/* 傻瓜式发布链路：按顺序点——文案进剪贴板并新窗口打开平台 → 配图1 → 配图2，每步粘贴即可 */
function Steps({issue,platform}:{issue:Issue;platform:string}){
  const [done,setDone]=useState<Record<string,boolean>>({});
  const [msg,setMsg]=useState('');
  const pubMeta=pub(platform);
  const images=issue.images||[];
  const mark=(k:string)=>setDone(d=>({...d,[k]:true}));
  /* 必须同步完成：先用同步复制（此刻页面仍有焦点），再在同一次点击里开新窗口——
     先 await 再开窗会丢失用户手势被拦截；带 noopener 时 window.open 恒返回 null，故开完再断 opener */
  function step1(){
    const text=textOf(issue,platform);
    const t=document.createElement('textarea');t.value=text;t.style.position='fixed';t.style.opacity='0';
    document.body.appendChild(t);t.select();let ok=false;try{ok=document.execCommand('copy')}catch{}t.remove();
    const w=window.open(pubMeta.url,'_blank');
    if(w) w.opener=null;
    mark('t');
    const tail=w?' 已在新窗口打开'+pubMeta.name+'，点发帖框 Ctrl+V 粘贴。':' 浏览器拦截了新窗口，请点右上「手动打开'+pubMeta.name+'」。';
    if(images.length && w) setMsg((ok?'✓ 文案已在剪贴板。':'')+tail+(ok?'':'')+' 然后回来点第 2 步。');
    else if(ok) setMsg('✓ 文案已在剪贴板。'+tail);
    else copyText(text).then(r=>setMsg((r?'✓ 文案已在剪贴板。':'⚠ 自动复制失败，请用下方「复制全文」。')+tail));
  }
  async function stepImg(i:number){
    try{await copyPng('/drafts/images/'+images[i]);mark('i'+i);
      setMsg('✓ 配图 '+(i+1)+' 已在剪贴板，切到'+pubMeta.name+'窗口 Ctrl+V 粘贴。'+(i+1<images.length?' 然后回来点下一步。':' 全部素材就绪，检查无误后发布。'));}
    catch{setMsg('⚠ 当前浏览器不支持复制图片，请用右侧「保存」后上传。')}
  }
  const btn=(k:string,n:number,label:string,fn:()=>void)=>
    <button key={k} className={'bx-step'+(done[k]?' done':'')} onClick={fn}>
      <b>{done[k]?'✓':n}</b>{label}</button>;
  return <section className="bx-steps">
    <div className="bx-steps-head"><h2>发布到{pubMeta.name} · 照着点 {1+images.length} 下</h2>
      <a href={pubMeta.url} target="_blank" rel="noreferrer">手动打开{pubMeta.name} ↗</a>
      {Object.keys(done).length>0 && <button onClick={()=>{setDone({});setMsg('')}}>重来</button>}</div>
    <div className="bx-steps-row">
      {btn('t',1,'复制文案 + 打开'+pubMeta.name,step1)}
      {images.map((_,i)=>btn('i'+i,i+2,'复制配图 '+(i+1),()=>stepImg(i)))}
    </div>
    <p role="status" aria-live="polite">{msg||'每一步都会把素材放进剪贴板，切到'+pubMeta.name+'窗口按 Ctrl+V 即可。'}</p>
  </section>;
}

function Gallery({issue}:{issue:Issue}) {
  const modal=useRef<HTMLDialogElement>(null);
  const [zoom,setZoom]=useState(0);
  const [feedback,show]=useState('');
  const images=issue.images||[];
  async function copyImage(url:string) {
    try {
      const image=fetch(url).then(r=>{if(!r.ok)throw Error();return r.blob()});
      await navigator.clipboard.write([new ClipboardItem({'image/png':image})]);
      show('已复制配图，可在支持粘贴图片的编辑框使用。');
    } catch {show('当前浏览器无法复制图片，请点「保存」。')}
  }
  if(!images.length && !issue.sources?.length) return null;
  return <aside>
    {images.length>0 && <section><h2>随文配图 <small>PNG</small></h2>
    <div className="bx-gallery">{images.map((file,i)=>{
      const url='/drafts/images/'+file;
      return <div key={file}>
        <button className="bx-preview" onClick={()=>{setZoom(i);modal.current?.showModal()}}>
          <img src={url} alt={issue.cards?.[i]?.title||'配图'+(i+1)}/></button>
        <div className="bx-imgfoot"><button onClick={()=>copyImage(url)}>复制图片</button>
          <a href={url} download={lineName(issue.line)+'-'+issue.date+'-'+(i+1)+'.png'}>保存 ↓</a></div>
      </div>;
    })}</div>
    {feedback && <p role="status">{feedback}</p>}
    <dialog ref={modal} onClick={()=>modal.current?.close()}>
      <button aria-label="关闭大图">关闭 ×</button>
      <img src={'/drafts/images/'+images[zoom]} alt={issue.cards?.[zoom]?.title||'配图'}/>
    </dialog>
    </section>}
    {issue.sources?.length ? <section><h2>原始出处</h2>
      {issue.sources.map(s=><a className="bx-source" key={s.url} href={s.url} target="_blank" rel="noreferrer">
        <small>{s.date}　{new URL(s.url).hostname}</small>{s.name} ↗</a>)}
    </section> : null}
  </aside>;
}

export default function Drafts(){
  const [date,selectDate]=useState('');
  const [line,selectLine]=useState('');
  const [archive,set]=useState<Archive>();
  const [platform,choose]=useState('');
  const [error,fail]=useState('');
  useEffect(()=>{
    const ctl=new AbortController();
    const q=new URLSearchParams();
    if(line)q.set('line',line);
    if(date)q.set('date',date);
    const qs=q.toString();
    fetch('/api/drafts'+(qs?'?'+qs:''),{headers:{'x-repo-board':'1'},signal:ctl.signal})
      .then(async r=>{
        if(!r.ok)throw Error(r.status===403?'登录已过期，请刷新后登录。':'暂时无法载入稿件。');
        const result=await r.json();
        if(!ctl.signal.aborted)set(result);
      }).catch(e=>{if(!ctl.signal.aborted)fail(e.message)});
    return ()=>ctl.abort();
  },[date,line]);
  const issue=archive?.draft;
  const platforms=issue?Object.keys(issue.platforms):[];
  const activePlatform=platforms.includes(platform)?platform:platforms[0];
  const lineSlugs=[...new Set([...Object.keys(LINES),...Object.keys(archive?.lines||{})])];
  return <div className="bx"><header><nav>
    <a href="/">← 工作台</a><i/>{lineName(archive?.line||'baxian')}备稿
    {issue && <select aria-label="选择稿件日期" value={issue.date} onChange={e=>{selectDate(e.target.value);set(undefined)}}>
      {archive!.dates.map(day=><option key={day} value={day}>{day===archive!.today?'今天 · ':''}{day}</option>)}
    </select>}
  </nav>
  <div className="bx-lines">{lineSlugs.map(slug=>{
    const has=(archive?.lines?.[slug]||[]).length>0;
    return <button key={slug} className={(archive?.line===slug?'on':'')+(has?'':' empty')}
      onClick={()=>{selectLine(slug);selectDate('');set(undefined)}}>
      {lineName(slug)}{has?'':' · 待备稿'}</button>;
  })}</div>
  </header>
  <main>{error?<p role="alert">{error} <a href="/drafts">重新加载</a></p>:!issue?
    <p>{archive?'「'+lineName(archive.line)+'」今天还没有备稿。':'正在取稿…'}</p>:<>
    <div className="bx-date">{issue.date===archive!.today?'今日备稿':date?'历史稿件':'今日尚未出稿，最近一期'}　/　{issue.date}</div>
    <h1>{issue.topic}</h1>
    {issue.date===archive!.today && activePlatform && <Steps key={issue.line+issue.date+activePlatform} issue={issue} platform={activePlatform}/>}
    <div className="bx-columns"><section className="bx-card">
      <div className="bx-tabs">{platforms.map(p=>
        <button key={p} aria-pressed={activePlatform===p} onClick={()=>choose(p)}>{pub(p).name}</button>)}
        <small>可编辑 · 仅手动发布</small></div>
      {activePlatform && <Editor key={issue.line+issue.date+activePlatform} issue={issue} platform={activePlatform}/>}
    </section><Gallery key={issue.line+issue.date} issue={issue}/></div>
    </>}</main></div>;
}
