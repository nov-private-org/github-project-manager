import { useEffect, useRef, useState } from 'react';
import GlobalHeader from './GlobalHeader';
import './drafts.css';
import {DraftFeedback,SyncIndicator,saveRevision,type Revision,type SyncInfo} from './DraftFeedback';
import {DraftApproval,type Decision} from './DraftApproval';

type Version={style:string;text:string};
type Issue={
  sourceText?:string;problems?:Record<string,string>;progress?:{current:string;waiting:string[];elapsed:number};
  date:string; line:string; topic:string; platforms:Record<string,string>;
  versions:Record<string,Version[]>; methods?:Record<string,string>;
  edition:'daily'|'original'; history:Revision[];
  reviews?:Record<string,Decision>;
  models?:Record<string,string>; facts?:Record<string,string[]>; materials?:Record<string,Version[]>;
  cards?:{title:string}[]; images?:string[];
  sources?:{date:string;name:string;url:string}[];
};
type Archive={remaining?:number;sync?:SyncInfo;today:string;line:string;lines:Record<string,string[]>;dates:string[];draft:Issue|null;previous?:Issue|null};

const LINES:Record<string,string>={
  'baxian':'八仙读数据','aiblog':'AI博主日常','video-transcriber':'视频转文字',
  'fitness':'健身App','annual-party':'年会App','quick':'随手备稿',
};
const PUBLISH:Record<string,{name:string;url:string}>={
  xueqiu:{name:'雪球',url:'https://xueqiu.com/'},
  taoguba:{name:'淘股吧',url:'https://www.tgb.cn/'},
  twitter:{name:'X/Twitter',url:'https://x.com/compose/post'},
  xiaohongshu:{name:'小红书',url:'https://creator.xiaohongshu.com/publish/publish'},
  xianyu:{name:'闲鱼',url:'https://www.goofish.com/'},
  douyin:{name:'抖音',url:'https://creator.douyin.com/creator-micro/content/upload'},
  bilibili:{name:'B站',url:'https://member.bilibili.com/platform/upload/video/frame'},
};
const QUICK_PLATFORMS=['douyin','xiaohongshu','xianyu','twitter','bilibili'];
const pub=(p:string)=>PUBLISH[p]||{name:p,url:'https://www.google.com/search?q='+p};
const lineName=(l:string)=>LINES[l]||l;
const draftKey=(issue:Issue,p:string)=>'gpm:draft:'+issue.line+':'+issue.date+':'+p;

function stored(key:string,fallback:string) {
  try{return localStorage.getItem(key)??fallback}catch{return fallback}
}

function Review({issue,platform,today,remember}:{issue:Issue;platform:string;today:boolean;remember:(e:Revision)=>void}) {
  const variants=issue.versions[platform];
  const multi=variants.length>1;
  const model=issue.models?.[platform];
  const facts=issue.facts?.[platform]||[];
  const materials=issue.materials?.[platform];
  const pending=issue.methods?.[platform]==='模板';
  const oldKey=draftKey(issue,platform);
  const base=oldKey+(model?':ai':'');
  const keyOf=(v:Version)=>multi?base+':version:'+v.style:base;
  const reviewed=issue.reviews?.[platform];

  const target=(index:number)=>({date:issue.date,line:issue.line,edition:issue.edition,platform,index});
  const [initial]=useState(()=>variants.map((v,i)=>{
    const latest=issue.history.find(e=>e.index===i&&e.platform===platform&&['apply','edit','verified','approved'].includes(e.kind));
    return latest?.text??(reviewed?.index===i?reviewed.text:v.text);
  }));
  const [values,setValues]=useState(()=>variants.map((v,i)=>stored(keyOf(v),initial[i])));
  const saved=useRef([...initial]);

  function useRevision(e:Revision){
    const i=e.index;
    saved.current[i]=e.text;
    setValues(old=>old.map((s,j)=>i===j?e.text:s));
    try{localStorage.removeItem(keyOf(variants[i]))}catch{}
  }
  async function persist(i:number,text=values[i]){
    if(!text.trim()||text===saved.current[i])return;
    try{
      const event=await saveRevision(target(i),{action:'edit',text});
      remember(event);
      saved.current[i]=text;
      const key=keyOf(variants[i]);
      if(stored(key,'')===text)localStorage.removeItem(key);
    }catch{warn('修改暂未同步，请保留本机副本并检查网络、字数或敏感信息。')}
  }
  const [choice,choose]=useState(()=>multi?stored(base+':choice',reviewed?variants[reviewed.index]?.style||'':''):variants[0].style);
  const [warning,warn]=useState('');
  const selected=variants.findIndex(v=>v.style===choice);
  function save(key:string,text:string,original?:string) {
    try {
      if(text===original) localStorage.removeItem(key);
      else localStorage.setItem(key,text);
      warn('');
    } catch {warn('浏览器禁止保存，切换前请先复制。')}
  }
  function pick(style:string) {
    const next=choice===style?'':style;
    choose(next);
    save(base+':choice',next,'');
  }
  if(pending) return <section className="bx-pending">
    <h2>尚未生成可审核的文案</h2>
    <p>{today?'页面每 30 秒检查一次更新。可以先看其他平台的稿件。':'这期只有模板素材。'}</p>
    <details><summary>查看模板素材</summary>{variants.map(v=><p key={v.style}>
      <b>{v.style}</b>{'\n'}{stored(keyOf(v),v.text)}
    </p>)}</details>
  </section>;
  return <>
    {model && <details className="bx-evidence">
      <summary>{facts.length?'项目进展':'功能教程'} · {facts[0]?.replace(/^# /,'')||issue.topic}　查看素材</summary>
      {facts.slice(1).map(f=><p key={f}>{f.replace(/^- /,'')}</p>)}
      {issue.sources?.map(s=><a key={s.url} href={s.url} target="_blank" rel="noreferrer">{s.name} ↗</a>)}
      {materials && <details><summary>润色前的底稿及本机修改</summary>
        {materials.map(v=><p key={v.style}><b>{v.style}</b>{'\n'}{stored(oldKey+':version:'+v.style,v.text)}</p>)}
      </details>}
    </details>}
    {multi && <div className="bx-review">
      <span>{selected<0?'待选稿':'已选 '+('ABC'[selected])+' 稿'} · 离开编辑框自动保存 · 发布仍需本人终审</span>
      <small>{platform==='xianyu'?'跨渠道案例参考 · ':''}{model?'AI 润色 · '+model+' · ':''}{platform==='xiaohongshu'&&model?'可定时发布':'手动发布'}</small>
    </div>}
    {warning && <p role="alert">{warning}</p>}
    <div className={multi?'bx-compare':'bx-columns'}>
      {variants.map((v,i)=><section key={v.style} className={'bx-card'+(multi&&selected===i?' chosen':'')}>
        {multi && <div className="bx-version">
          <b>{'ABC'[i]}</b><h2>{v.style}</h2>
          <button aria-pressed={selected===i} onClick={()=>pick(v.style)}>{selected===i?'✓ 已选':'选这版'}</button>
        </div>}
        <Editor onBlur={()=>persist(i)} allowCopy={!model} name={pub(platform).name+(multi?' '+('ABC'[i])+' 稿':'')} value={values[i]} original={v.text}
          onChange={text=>{
            setValues(old=>old.map((value,j)=>j===i?text:value));
            save(keyOf(v),text);
            if(text===v.text)void persist(i,text);
          }}/>
      </section>)}
      {!multi && <Gallery issue={issue}/>}
    </div>
    {selected>=0&&<DraftFeedback key={selected} target={target(selected)} text={values[selected]}
      history={issue.history} onSaved={remember} onUse={useRevision}/>}
    {model&&selected>=0&&<DraftApproval date={issue.date} platform={platform} index={selected} text={values[selected]}
      onRestore={d=>{
        const v=variants[d.index];
        choose(v.style);save(base+':choice',v.style,'');
        setValues(old=>old.map((s,i)=>i===d.index?d.text:s));save(keyOf(v),d.text);void persist(d.index,d.text);
      }}>
      {images=><>
        <Steps issue={{...issue,images}} platform={platform} text={values[selected]}/>
        {images.length>0&&<Gallery issue={{...issue,images,sources:[]}}/>}
      </>}
    </DraftApproval>}
    {!model && today && selected>=0 && <Steps key={choice+':'+values[selected]} issue={issue} platform={platform} text={values[selected]}/>}
    {multi && (!model||!!issue.images?.length) && <Gallery issue={issue}/>}
  </>;
}

function Editor({name,value,original,onChange,allowCopy,onBlur}:{onBlur:()=>void;allowCopy:boolean;name:string;value:string;original:string;onChange:(text:string)=>void}) {
  const [warning,warn]=useState('');
  const [copied,setCopied]=useState(false);
  const field=useRef<HTMLTextAreaElement>(null);
  function change(text:string) {
    onChange(text);setCopied(false);warn('');
  }
  async function copy() {
    try {await navigator.clipboard.writeText(value);setCopied(true)}
    catch {
      field.current?.focus();field.current?.select();
      if(document.execCommand('copy')) setCopied(true);
      else warn('已选中全文，请用系统复制。');
    }
  }

  return <>
    <textarea onBlur={onBlur} ref={field} aria-label={name+'文案'} value={value}
      onChange={e=>change(e.target.value)} spellCheck={false}/>
    <div className="bx-foot">
      <span>{value.length} 字{value!==original?' · 已修改':''}</span>
      {value!==original && <button onClick={()=>change(original)}>恢复原稿</button>}
      {allowCopy&&<button className="bx-copy" onClick={copy} disabled={!value.trim()} aria-live="polite">
        {copied?'✓ 已复制':'复制全文'}</button>}
    </div>
    {warning && <p role="alert">{warning}</p>}
  </>;
}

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
function Steps({issue,platform,text}:{issue:Issue;platform:string;text:string}){
  const [done,setDone]=useState<Record<string,boolean>>({});
  const [msg,setMsg]=useState('');
  const pubMeta=pub(platform);
  const images=issue.images||[];
  const mark=(k:string)=>setDone(d=>({...d,[k]:true}));
  /* 必须同步完成：先用同步复制（此刻页面仍有焦点），再在同一次点击里开新窗口——
     先 await 再开窗会丢失用户手势被拦截；带 noopener 时 window.open 恒返回 null，故开完再断 opener */
  function step1(){

    const t=document.createElement('textarea');t.value=text;t.style.position='fixed';t.style.opacity='0';
    document.body.appendChild(t);t.select();let ok=false;try{ok=document.execCommand('copy')}catch{}t.remove();
    const w=window.open(pubMeta.url,'_blank');
    if(w) w.opener=null;
    mark('t');
    const tail=w?(platform==='xianyu'?' 已打开闲鱼首页，请用手机核对商品信息。':' 已在新窗口打开'+pubMeta.name+'，请手动粘贴。'):' 浏览器拦截了新窗口，请点右上「手动打开'+pubMeta.name+'」。';
    if(images.length && w) setMsg((ok?'✓ 文案已在剪贴板。':'')+tail+(ok?'':'')+' 然后回来点第 2 步。');
    else if(ok) setMsg('✓ 文案已在剪贴板。'+tail);
    else copyText(text).then(r=>setMsg((r?'✓ 文案已在剪贴板。':'⚠ 自动复制失败，请用「复制全文」。')+tail));
  }
  async function stepImg(i:number){
    try{await copyPng('/drafts/images/'+images[i]);mark('i'+i);
      setMsg('✓ 配图 '+(i+1)+' 已在剪贴板，切到'+pubMeta.name+'窗口 Ctrl+V 粘贴。'+(i+1<images.length?' 然后回来点下一步。':' 全部素材就绪，检查无误后发布。'));}
    catch{setMsg('⚠ 当前浏览器不支持复制图片，请用右侧「保存」后上传。')}
  }
  const btn=(k:string,n:number,label:string,fn:()=>void)=>
    <button key={k} disabled={k==='t'&&!text.trim()} className={'bx-step'+(done[k]?' done':'')} onClick={fn}>
      <b>{done[k]?'✓':n}</b>{label}</button>;
  return <section className="bx-steps">
    <div className="bx-steps-head"><h2>准备发布 · {pubMeta.name}</h2>
      <a href={pubMeta.url} target="_blank" rel="noreferrer">手动打开{pubMeta.name} ↗</a>
      {Object.keys(done).length>0 && <button onClick={()=>{setDone({});setMsg('')}}>重来</button>}</div>
    <div className="bx-steps-row">
      {btn('t',1,'复制文案 + 打开'+pubMeta.name,step1)}
      {images.map((_,i)=>btn('i'+i,i+2,'复制配图 '+(i+1),()=>stepImg(i)))}
    </div>
    <p role="status" aria-live="polite">{msg||(platform==='xianyu'?'网页只打开闲鱼首页，请在手机端核对商品信息后自行发布。':'复制后请在平台内自行检查和发布。')}</p>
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

function QuickDesk({issue,platform,choose,today,retry,busy,error,remaining}:{
  remaining?:number;issue:Issue;platform:string;choose:(p:string)=>void;today:boolean;retry:(p:string)=>void;busy:boolean;error:string
}){
  const channels=Object.keys(issue.platforms);
  const ready=(p:string)=>issue.methods?.[p]==='AI';
  const count=channels.filter(ready).length;
  const task=issue.progress;
  const state=(p:string)=>ready(p)?'已生成':task?.current===p?'生成中':task?.waiting.includes(p)?'排队中':'未生成';
  const current=state(platform);
  const running=current==='生成中'||current==='排队中';
  const source=issue.sourceText||issue.topic;
  return <div className="qd">
    <div className="qd-summary">
      <div><div className="bx-date">随手备稿　/　{issue.date}</div><h1>{source}</h1></div>
      <div className="qd-progress" role="status">
        <strong>{count} / {channels.length} 个平台已生成</strong>
        <progress max={channels.length} value={count} aria-label="已生成平台数"/>
        <span>{task?pub(task.current).name+'正在生成 · 已用 '+(task.elapsed||0)+' 秒':count===channels.length?'可选择平台查看文案':'生成已结束 · 未生成的可单独重试'}</span>
      </div>
    </div>
    <div className="qd-layout">
      <aside aria-label="选择发布平台">
        <h2>发布平台</h2>
        {channels.map(p=><button key={p} aria-pressed={p===platform} onClick={()=>choose(p)}>
          <b>{pub(p).name}</b><span data-state={state(p)}>{state(p)}</span>
        </button>)}
      </aside>
      <section className="qd-main">
        <div className="qd-head"><h2>{pub(platform).name}文案</h2>
          {!ready(platform)&&today&&remaining!==undefined&&<small className="qd-quota">今日备稿剩余 {remaining} 次</small>}
          {!ready(platform)&&today&&<button className="bx-copy" disabled={busy||!!task||remaining===0} onClick={()=>retry(platform)}>
            {running?current:busy?'提交中…':'重新生成'+pub(platform).name+'稿'}</button>}
        </div>
        {error&&<p role="alert">{error}</p>}
        <p aria-live="polite">{ready(platform)?'选择一个版本，修改后复制到平台。':running?'每 3 秒自动更新，本平台最多等待 90 秒。手动编辑的内容会保留在「我的手稿」。':
          (issue.problems?.[platform]||'上次未生成可用文案')+'。'+(task?'本轮结束后可重试。':'')+'可直接编辑下方原文。'}</p>
        <QuickEditor key={JSON.stringify([issue.date,source,platform])} issue={issue} platform={platform} ready={ready(platform)} source={source}/>
      </section>
    </div>
  </div>;
}
function QuickEditor({issue,platform,ready,source}:{issue:Issue;platform:string;ready:boolean;source:string}){
  const [choice,pick]=useState<number>();
  const index=choice??(ready?0:-1);
  const variants=ready?issue.versions[platform]:[];
  const selected=variants[index];
  const initial=selected?.text||source;
  const id=JSON.stringify([issue.date,platform,source,index,initial]);
  return <>
    {ready&&<div className="qd-versions">
      {variants.map((v,i)=><button key={v.style} aria-pressed={index===i} onClick={()=>pick(i)}>{'ABC'[i]} · {v.style}</button>)}
      <button aria-pressed={!selected} onClick={()=>pick(-1)}>我的手稿</button>
    </div>}
    <QuickText key={id} storageKey={'gpm:quick:'+id} onEdit={()=>pick(index)} initial={initial} platform={platform}/>
  </>;
}
function QuickText({storageKey,initial,platform,onEdit}:{storageKey:string;initial:string;platform:string;onEdit:()=>void}){
  const [text,set]=useState(()=>stored(storageKey,initial));
  const [error,warn]=useState(false);
  return <div className="qd-text">
    <Editor name={pub(platform).name} value={text} original={initial} allowCopy onBlur={()=>{}} onChange={value=>{
      onEdit();set(value);
      try{localStorage.setItem(storageKey,value);warn(false)}catch{warn(true)}
    }}/>
    <div className="qd-bottom"><small>{error?'本机保存失败，请先复制':text===initial?'修改仅保存在此浏览器':'修改已保存在此浏览器'}</small>
      <a href={pub(platform).url} target="_blank" rel="noreferrer">去{pub(platform).name}手动发布 ↗</a></div>
  </div>
}

export default function Drafts(){
  const [date,selectDate]=useState('');
  const [line,selectLine]=useState(()=>new URLSearchParams(location.search).get('line')||'');
  const [previous,showPrevious]=useState(false);
  const [archive,set]=useState<Archive>();
  const [platform,choose]=useState('');
  const [error,fail]=useState('');
  const [reload,bumpReload]=useState(0);
  const [quickOpen,setQuickOpen]=useState(false);
  const [quickTopic,setQuickTopic]=useState('');
  const [quickPlats,setQuickPlats]=useState<string[]>(QUICK_PLATFORMS);
  const [quickBusy,setQuickBusy]=useState(false);
  const [quickErr,setQuickErr]=useState('');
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
        if(!ctl.signal.aborted){set(result);fail('')}
      }).catch(e=>{if(!ctl.signal.aborted)fail(e.message)});
    return ()=>ctl.abort();
  },[date,line,reload]);
  const polling=!!archive?.draft?.progress;
  const dailyPending=archive?.draft?.line==='video-transcriber'&&archive.draft.date===archive.today&&Object.values(archive.draft.methods||{}).includes('模板');
  useEffect(()=>{
    if(!polling&&!dailyPending)return;
    const timer=setTimeout(()=>bumpReload(n=>n+1),polling?3000:30000);
    return ()=>clearTimeout(timer);
  },[polling,dailyPending,archive]);
  async function submitQuick(retry?:string){
    if(quickBusy)return;
    setQuickBusy(true);setQuickErr('');
    try{
      const r=await fetch('/api/drafts/quick',{method:'POST',headers:{'x-repo-board':'1','Content-Type':'application/json'},
        body:JSON.stringify(retry?{retry,date:issue?.date,topic:issue?.sourceText||issue?.topic}:{topic:quickTopic,platforms:quickPlats})});
      const d=await r.json();
      if(!r.ok)throw Error(d.error||'生成失败');
      if(retry){bumpReload(n=>n+1);return}
      choose(quickPlats[0]);setQuickOpen(false);setQuickTopic('');
      selectLine('quick');selectDate('');showPrevious(false);set(undefined);
      bumpReload(n=>n+1);
      history.replaceState(null,'','/drafts?line=quick');
    }catch(e){setQuickErr(e instanceof Error?e.message:'生成失败')}
    finally{setQuickBusy(false)}
  }
  function remember(e:Revision) {
    set(old=>{
      if(!old)return old;
      const add=(d?:Issue|null)=>d&&d.date===e.date&&d.line===e.line&&d.edition===e.edition?
        {...d,history:[e,...d.history]}:d;
      return {...old,draft:add(old.draft)??null,previous:add(old.previous)};
    });
  }
  const issue=previous?archive?.previous:archive?.draft;
  useEffect(()=>{document.title='备稿中心 · GitHub Project Manager'},[]);
  const platforms=issue?Object.keys(issue.platforms):[];
  const activePlatform=platforms.includes(platform)?platform:platforms.find(p=>issue?.methods?.[p]==='AI')||platforms[0];
  useEffect(()=>{
    if(issue&&activePlatform&&!platform)choose(activePlatform);
  },[issue,activePlatform,platform]);
  const lineSlugs=[...new Set([...Object.keys(LINES),...Object.keys(archive?.lines||{})])];
  return <><GlobalHeader current="drafts"/><div className="bx"><header><nav>
    <span>备稿中心</span><div className="qd-tools">
    <a className="bx-quick-btn" href="/drafts/tech">技术口播</a>
    <button className="bx-quick-btn" onClick={()=>{setQuickErr('');if((archive?.remaining??5)<5)setQuickPlats(['xiaohongshu']);setQuickOpen(true)}}>＋ 新建草稿</button></div>
    {issue && <select aria-label="选择稿件日期" value={issue.date} onChange={e=>{selectDate(e.target.value);showPrevious(false);set(undefined)}}>
      {archive!.dates.map(day=><option key={day} value={day}>{day===archive!.today?'今天 · ':''}{day}</option>)}
    </select>}
  </nav>
  <div className="bx-lines"><strong>稿件分类</strong>{lineSlugs.map(slug=>{
    const has=(archive?.lines?.[slug]||[]).length>0;
    return <button key={slug} className={(archive?.line===slug?'on':'')+(has?'':' empty')}
      onClick={()=>{if(slug===archive?.line&&!date)return;choose('');setQuickErr('');selectLine(slug);selectDate('');showPrevious(false);set(undefined);fail('');history.replaceState(null,'','/drafts?line='+encodeURIComponent(slug))}}>
      {lineName(slug)}{!has&&<span> · 待备稿</span>}</button>;
  })}</div>
  </header>
  <main>{error?<p role="alert">{error} <a href="/drafts">重新加载</a></p>:!issue?
    <p>{archive?'「'+lineName(archive.line)+'」今天还没有备稿。':'正在取稿…'}</p>:issue.line==='quick'?
    <QuickDesk issue={issue} platform={activePlatform} choose={p=>{choose(p);setQuickErr('')}} today={issue.date===archive!.today}
      remaining={archive?.remaining} busy={quickBusy} error={quickOpen?'':quickErr} retry={p=>void submitQuick(p)}/>:<>
    <div className="bx-row"><div className="bx-date">{issue.date===archive!.today?'今日备稿':date?'历史稿件':'今日尚未出稿，最近一期'}　/　{issue.date}</div><SyncIndicator initial={archive?.sync}/></div>
    <div className="bx-heading"><h1>{issue.topic}</h1>
      {archive?.previous && <button onClick={()=>showPrevious(!previous)}>{previous?'返回三稿对比':'查看旧稿'}</button>}
    </div>
    <div className="bx-tabs">{platforms.map(p=>
      <button key={p} aria-pressed={activePlatform===p} onClick={()=>choose(p)}>{pub(p).name}{issue.methods?.[p]==='模板'?' · 未生成':''}</button>)}
    </div>
    {activePlatform && <Review key={[issue.line,issue.date,activePlatform,issue.methods?.[activePlatform],previous].join(':')}
      issue={issue} platform={activePlatform} today={issue.date===archive!.today} remember={remember}/>}
    </>}</main></div>
    {quickOpen && <div className="bx-modal" role="dialog" aria-label="随手备稿">
      <div className="bx-modal-card">
        <h2>新建随手稿</h2>
        <p>写下产品或想法。每个平台生成三个版本，完成后自动更新。</p>
        {archive?.lines.quick?.includes(archive.today)&&<p>新稿会替换今天展示的随手稿，旧稿将归档。</p>}
        <textarea maxLength={120} rows={3} value={quickTopic} onChange={e=>setQuickTopic(e.target.value)} placeholder="例如：健身 APP，周末用 Swift 做一个训练记录原型，试上架 App Store"/>
        <div className="bx-modal-plats">{QUICK_PLATFORMS.map(p=>
          <label key={p}><input type="checkbox" checked={quickPlats.includes(p)} onChange={e=>
            setQuickPlats(list=>e.target.checked?[...list,p]:list.filter(x=>x!==p))}/>{pub(p).name}</label>)}
        </div>
        {archive?.remaining!==undefined&&<p>今日剩余 {archive.remaining} 次，每个平台用 1 次。{quickPlats.length>archive.remaining?'请减少平台数量或稍后再试。':''}</p>}
        {quickErr && <p className="bx-modal-err">{quickErr}</p>}
        <div className="bx-modal-actions"><button onClick={()=>setQuickOpen(false)}>取消</button>
          <button className="on" disabled={quickBusy||quickPlats.length>(archive?.remaining??5)||quickTopic.trim().length<4||!quickPlats.length} onClick={()=>void submitQuick()}>
            {quickBusy?'生成中…':'生成草稿'}</button></div>
      </div>
    </div>}
  </>;
}
