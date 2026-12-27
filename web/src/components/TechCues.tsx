import { useEffect, useRef, useState } from 'react';
import { Alert, App, Button, Empty, Input, Segmented, Select, Spin } from 'antd';
import { CopyOutlined, LinkOutlined, PlayCircleOutlined, ReloadOutlined } from '@ant-design/icons';
import { v2Req } from '../v2';
import GlobalHeader from './GlobalHeader';
import './TechCues.css';

const labels = {draft:'草稿',ready:'待录',recorded:'已录'};
type State = keyof typeof labels;
type Cue = {
  id:string; title:string; topic:string; point:string; author:string; url:string; at:number;
  body:string; demo:string; doc?:string; origin:string; state:State; revision:number;
};
type Feed = {items:Cue[];checked:number;feedAt:number|null};
const endpoint='/api/v2/tech-cues';
const chars = (s:string)=>Array.from(s.replace(/\s/g,'')).length;
const stamp = (s:number)=>new Date(s*1000).toLocaleDateString('zh-CN',{timeZone:'Asia/Shanghai'});
const link = {target:'_blank',rel:'noreferrer'};

function Prompter({body,onClose}:{body:string;onClose:()=>void}){
  const dialog=useRef<HTMLDialogElement>(null);
  const viewport=useRef<HTMLDivElement>(null);
  const [speed,setSpeed]=useState(210);
  const [size,setSize]=useState(42);
  const [mirror,setMirror]=useState(false);
  const [playing,play]=useState(false);
  const [progress,seek]=useState(0);
  const seconds=Math.max(1,Math.ceil(chars(body)*60/speed));
  useEffect(()=>{
    const node=dialog.current!;
    node.showModal();
    return ()=>node.close();
  },[]);
  useEffect(()=>{
    if(!playing)return;
    const start=performance.now();
    const offset=viewport.current!.scrollTop;
    const move=()=>{
      const area=viewport.current!;
      const distance=area.scrollHeight-area.clientHeight;
      const next=offset+(performance.now()-start)*distance/(seconds*1000);
      area.scrollTop=next;
      if(next>=distance){play(false);return;}
      frame=requestAnimationFrame(move);
    };
    let frame=requestAnimationFrame(move);
    const pause=()=>{ if(document.hidden)play(false); };
    document.addEventListener('visibilitychange',pause);
    return ()=>{ cancelAnimationFrame(frame);document.removeEventListener('visibilitychange',pause); };
  },[playing,seconds,size]);
  function rewind(){play(false);viewport.current!.scrollTop=0;seek(0);}
  function toggle(){if(progress>=0.999)rewind();play(!playing);}
  return <dialog className="tc-prompt" aria-label="口播提词器" ref={dialog} onCancel={onClose}>
    <div className="tc-bar">
      <strong>提词器</strong>
      <label>语速 <select value={speed} onChange={e=>setSpeed(+e.target.value)}>{[160,180,210,240,270].map(n=><option key={n} value={n}>{n} 字/分</option>)}</select></label>
      <label>字号 <select value={size} onChange={e=>setSize(+e.target.value)}>{[28,36,42,54,64].map(n=><option key={n}>{n}</option>)}</select></label>
      <label><input type="checkbox" checked={mirror} onChange={e=>setMirror(e.target.checked)}/> 镜像</label>
      <button type="button" onClick={onClose}>退出</button>
    </div>
    <div className="tc-window" ref={viewport} onWheel={()=>play(false)} onTouchStart={()=>play(false)}
      onScroll={e=>{ const a=e.currentTarget; seek(a.scrollTop/Math.max(1,a.scrollHeight-a.clientHeight)); }}>
      <div style={{fontSize:size,transform:mirror?'scaleX(-1)':'none'}}>{body}</div>
    </div>
    <div className="tc-bar">
      <button type="button" onClick={rewind}>从头读</button>
      <Button type="primary" size="large" onClick={toggle}>{playing?'暂停':progress>=0.999?'再读一遍':progress>0?'继续':'开始提词'}</Button>
      <span>约剩 {Math.ceil(seconds*(1-progress))} 秒</span>
    </div>
  </dialog>;
}

export default function TechCues(){
  const {message}=App.useApp();
  const [feed,setFeed]=useState<Feed>();
  const [id,select]=useState(()=>location.hash.slice(1));
  const [filter,setFilter]=useState('全部');
  const [query,search]=useState('');
  const [edits,setEdits]=useState<Record<string,string>>({});
  const [error,setError]=useState('');
  const [loading,setLoading]=useState(true);
  const [saving,setSaving]=useState(false);
  const [open,prompt]=useState(false);
  const [reload,refresh]=useState(0);
  const editor=useRef<HTMLElement>(null);
  useEffect(()=>{
    document.title='技术口播 · 备稿中心';
    const abort=new AbortController();
    setLoading(true);setError('');
    v2Req<Feed>(endpoint,{signal:abort.signal}).then(data=>{ if(!abort.signal.aborted)setFeed(data); })
      .catch(e=>{ if(!abort.signal.aborted)setError(e.message); })
      .finally(()=>{ if(!abort.signal.aborted)setLoading(false); });
    return ()=>abort.abort();
  },[reload]);
  const dirty=Object.keys(edits).length>0;
  useEffect(()=>{
    if(!dirty)return;
    const warn=(e:BeforeUnloadEvent)=>{e.preventDefault();e.returnValue=true;};
    const leave=(e:MouseEvent)=>{
      const anchor=(e.target as Element)?.closest?.('a');
      if(anchor && !anchor.target && !confirm('有未保存的口播稿，仍然离开吗？')){e.preventDefault();e.stopPropagation();}
    };
    window.addEventListener('beforeunload',warn);
    document.addEventListener('click',leave,true);
    return ()=>{window.removeEventListener('beforeunload',warn);document.removeEventListener('click',leave,true);};
  },[dirty]);
  const available=feed?.items||[];
  const matches=available.filter(r=>(filter==='全部'||filter===labels[r.state])&&
    [r.title,r.topic,r.author,r.point].join(' ').toLowerCase().includes(query.trim().toLowerCase()));
  const item=matches.find(r=>r.id===id)||matches[0];
  const value=item?(edits[item.id]??item.body):'';
  function choose(key:string){
    select(key);history.replaceState(null,'','#'+key);
    if(matchMedia('(max-width: 820px)').matches)editor.current?.scrollIntoView({block:'start'});
  }
  async function save(state:State){
    if(!item || saving || !value.trim())return;
    setSaving(true);
    try{
      const result=await v2Req<{revision:number}>(endpoint,{method:'POST',body:{id:item.id,body:value,state,revision:item.revision}});
      setFeed(old=>old&&({...old,items:old.items.map(v=>v.id===item.id?{...v,state,body:value.trim(),revision:result.revision}:v)}));
      setEdits(old=>{const next={...old};delete next[item.id];return next;});
      message.success('已保存为'+labels[state]);
    }catch(e){message.error(e instanceof Error?e.message:'保存未成功');}finally{setSaving(false);}
  }
  async function rehearse(){
    if(!item||!value.trim())return;
    if(dirty){message.info('请先保存改过的口播稿，避免切换时丢失文稿');return;}
    try{
      const {sendTo}=await import('../blue/src/bridge');
      sendTo('speech',item.title,value.trim());
    }catch{message.error('暂时无法打开表达练习');}
  }
  async function copy(){
    try{await navigator.clipboard.writeText(value.trim());message.success('已复制口播正文');}
    catch{document.querySelector<HTMLTextAreaElement>('#tc-script')?.select();message.info('已选中正文，请用系统复制');}
  }
  return <><GlobalHeader current="drafts"/>
    <main className="tc-wrap">
      <header>
        <div><a href="/drafts">备稿中心</a><span> / </span><h1>技术口播</h1></div>
        <div className="tc-tools">
          <a href="/briefing">AI 快讯</a>
          <Button icon={<ReloadOutlined/>} disabled={dirty||saving} loading={loading} onClick={()=>refresh(n=>n+1)}>更新选题</Button>
        </div>
      </header>
      {error&&<Alert showIcon type="error" title={error}/>}
      {!feed&&loading&&<Spin/>}
      {feed&&<div className="tc-grid">
        <section className="tc-index" aria-label="口播稿列表">
          <div className="tc-find">
            <Input.Search placeholder="搜索选题、作者" aria-label="搜索选题或作者" allowClear value={query} onChange={e=>search(e.target.value)}/>
            <Segmented block value={filter} options={['全部',...Object.values(labels)]} onChange={setFilter}/>
          </div>
          <div className="tc-rows">
            {matches.map((r,i)=><button className="tc-row" key={r.id} type="button" onClick={()=>choose(r.id)} aria-pressed={r===item}>
              <span>{String(i+1).padStart(2,'0')}</span>
              <div><strong>{r.title}</strong><small>{r.topic} · @{r.author}</small></div>
              <small data-state={r.state}>{edits[r.id]!=null?'未存':labels[r.state]}</small>
            </button>)}
            {!matches.length&&<Empty description="当前筛选没有稿件"/>}
          </div>
        </section>
        <section className="tc-editor" ref={editor} aria-label="口播正文">
          {item?<>
            <div className="tc-meta"><span>{item.topic}</span><span>{chars(value)} 字 · 约 {Math.ceil(chars(value)/3.5)} 秒</span></div>
            <h2>{item.title}</h2>
            <div className="tc-point">{item.point}</div>
            <Input.TextArea id="tc-script" aria-label="编辑口播正文" value={value} maxLength={600} disabled={saving}
              autoSize={{minRows:7,maxRows:15}} onChange={e=>{
                const next={...edits,[item.id]:e.target.value};
                if(next[item.id]===item.body)delete next[item.id];
                setEdits(next);
              }}/>
            <div className="tc-actions">
              <Button type="primary" icon={<PlayCircleOutlined/>} disabled={!value.trim()} onClick={()=>prompt(true)}>提词试读</Button>
              <Button icon={<CopyOutlined/>} onClick={copy} disabled={!value.trim()}>复制正文</Button>
              <Button onClick={()=>void rehearse()} disabled={!value.trim()}>录音练习</Button>
              <div className="tc-save">
                <Select aria-label="保存录制状态" value={item.state} disabled={!value.trim()||saving} onChange={save}
                  options={Object.entries(labels).map(([k,v])=>({value:k,label:v}))}/>
                <Button onClick={()=>save(item.state)} loading={saving} disabled={!value.trim()||(!edits[item.id]&&!!item.revision)}>{edits[item.id]!=null||!item.revision?'保存':'已保存'}</Button>
              </div>
            </div>
            <aside><strong>镜头提示</strong><p>{item.demo}</p>
              <div className="tc-tools">
                <span>选题来源 · {item.origin}</span>
                <a {...link} href={item.url}><LinkOutlined/> @{item.author} · {stamp(item.at)}</a>
                {item.doc&&<a {...link} href={item.doc}>技术资料 ↗</a>}
              </div>
              <small>案例和判断为原创延伸，作者只提供选题线索。复制和提词只包含正文。</small>
            </aside>
          </>:<Empty description="换个关键词或查看全部"/>}
        </section>
      </div>}
      {feed&&<footer>共 {available.length} 条口播 · {feed.feedAt?stamp(feed.feedAt)+' 读取 '+feed.checked+' 条 X 动态':'推流暂不可用，显示已留存稿件'} · 本地规则选题，不调用模型，不自动发布{dirty?' · '+Object.keys(edits).length+' 篇未保存':''}</footer>}
      {open&&<Prompter body={value} onClose={()=>prompt(false)}/>}
    </main></>;
}
