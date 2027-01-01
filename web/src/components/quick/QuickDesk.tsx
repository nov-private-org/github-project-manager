import {useCallback,useEffect,useRef,useState} from 'react';
import {App,Button,Checkbox,Input,Modal} from 'antd';
import {CloudDownloadOutlined,PlusOutlined,ReloadOutlined} from '@ant-design/icons';
import {v2Req,type ModuleDetail} from '../../v2';
import {StoryPicker} from '../DraftStory';
import Backup from './Backup';
import Editor from './Editor';
import ImportDrafts from './ImportDrafts';
import {channels,platforms,problem,read,readLocal,RequestError,send,storeLocal,type Channel,type Desk,type Edit,type Topic} from './model';
import './quick.css';

// The editor can finish a save while a refresh is in flight. Never roll back an
// acknowledged revision when that earlier read completes.
function merge(old:Desk|undefined,next:Desk):Desk {
  if(!old?.draft||!next.draft||old.draft.id!==next.draft.id)return next;
  for(const [key,entry] of Object.entries(old.draft.edits)){
    if((next.draft.edits[key]?.rev??0)<entry.rev)next.draft.edits[key]=entry;
  }
  return next;
}
const baseUrl=(mobile:boolean)=>mobile?'/m?tab=drafts':'/drafts?line=quick';

type SourceProps={openModule?:(id:string)=>void};
export default function QuickDesk({mobile=false,openModule}:SourceProps & {mobile?:boolean}) {
  const {message}=App.useApp();
  const [params]=useState(()=>new URLSearchParams(location.search));
  const [moduleId,link]=useState(params.get('module')||'');
  const [composing,showComposer]=useState(params.has('new')||!!moduleId);
  const [importing,showImport]=useState(false);
  const [data,setData]=useState<Desk>();
  const [loading,setLoading]=useState(false),[busy,setBusy]=useState(false);
  const [error,warn]=useState(''),[saveError,warnSave]=useState('');
  const [initial,setInitial]=useState('');
  const target=useRef(params.get('id')||'');
  const reading=useRef<AbortController|null>(null);
  const creating=useRef<{key:string;id:string}|null>(null);
  const draft=data?.draft;
  const generating=!!draft&&Object.values(draft.variants).some(v=>v.run);
  const refresh=useCallback(async(id?:string)=>{
    if(id===undefined&&reading.current&&!reading.current.signal.aborted)return false;
    const selected=id??target.current;
    reading.current?.abort();
    const ctl=new AbortController();
    reading.current=ctl;
    const request=read<Desk>(selected?'?id='+encodeURIComponent(selected):'',ctl.signal);
    return request.then(result=>{
      if(ctl.signal.aborted)return false;
      target.current=result.draft?.id||'';
      if(!result.draft)showComposer(true);
      setData(old=>merge(old,result));warn('');
      if(id!==undefined)history.replaceState(history.state,'',baseUrl(mobile)+(target.current?'&id='+target.current:''));
      return true;
    }).catch(e=>{
      if(ctl.signal.aborted)return false;
      warn(problem(e));
      if(e instanceof RequestError && (e.status===400||e.status===404))target.current='';
      return false;
    }).finally(()=>{if(!ctl.signal.aborted)reading.current=null;});
  },[mobile]);
  useEffect(()=>{
    void refresh();
    return ()=>reading.current?.abort();
  },[refresh]);
  useEffect(()=>{
    const check=()=>{if(!document.hidden&&!busy&&!reading.current)void refresh();};
    const interval=window.setInterval(()=>{if(!loading)check();},generating?3000:20000);
    window.addEventListener('focus',check);
    document.addEventListener('visibilitychange',check);
    return ()=>{
      window.removeEventListener('focus',check);
      document.removeEventListener('visibilitychange',check);
      window.clearInterval(interval);
    };
  },[generating,loading,busy,refresh]);

  function committed(key:string,edit:Edit) {
    const id=draft?.id;
    setData(old=>{
      const d=old?.draft;
      if(!old||!d||d.id!==id||(d.edits[key]?.rev??0)>=edit.rev)return old;
      return {...old,draft:{...d,lastSlot:key,edits:{...d.edits,[key]:edit}}};
    });
  }
  async function reload(id?:string) {
    setLoading(true);
    try {return await refresh(id);}
    finally {setLoading(false);}
  }
  async function choose(id:string) {
    if(await reload(id)){
      showComposer(false);setInitial('');link('');warnSave('');
      window.scrollTo(0,0);
      return true;
    }
    return false;
  }
  function begin(idea='') {
    link('');setInitial(idea);showComposer(true);showImport(false);warnSave('');
    history.replaceState(history.state,'',baseUrl(mobile)+'&new=1');
    window.scrollTo(0,0);
  }
  async function create(input:object) {
    if(busy)return;
    setBusy(true);warnSave('');
    try{
      const key=JSON.stringify(input);
      if(creating.current?.key!==key)creating.current={key,id:crypto.randomUUID()};
      const result=await send<{id:string;created:boolean}>({...input,id:creating.current.id});
      // Keep the composer/modal in place until its own topic is ready. Otherwise
      // a fast first keystroke could land in the previously selected topic.
      if(!await choose(result.id)){
        warnSave('已存入 GPM，读取时连接中断。可再次点击，无需重复填写。');
        return;
      }
      if(!importing)storeLocal(pendingKey(moduleId),null);
      creating.current=null;
      showImport(false);
      message.success(result.created?'草稿已存入 GPM':'已打开保存过的原稿');
    }catch(e){warnSave(problem(e));}
    finally{setBusy(false);}
  }
  const showNew=composing||!draft;
  return <div className={'qw'+(mobile?' qw-mobile':'')}>
    <div className="qw-top">
      {!mobile&&<h1>随手备稿</h1>}
      <div className="qw-switch">
        {!!data?.items.length&&<select aria-label="切换选题" value={showNew?'':draft.id} disabled={busy||loading}
          onChange={e=>{if(e.target.value)void choose(e.target.value);}}>
          {showNew&&<option value="" disabled>切换已保存的选题（{data.items.length}）</option>}
          {data.items.map(row=><option key={row.id} value={row.id}>
            {row.label.replace(/\s+/g,' ')}　· {row.day}{row.posted?' · 已发 '+row.posted+' 个平台':''}
          </option>)}
        </select>}
        <Button icon={<ReloadOutlined aria-hidden="true" spin={loading}/>} aria-label="刷新稿件" disabled={loading||busy}
          onClick={()=>void reload()}/>
      </div>
      <div className="qw-row">
        <Button type="text" icon={<CloudDownloadOutlined aria-hidden="true"/>} disabled={busy}
          onClick={()=>{warnSave('');showImport(true);}}>导入旧稿</Button>
        {!!data?.items.length&&<Backup current={showNew?undefined:draft.id}/>}
        {!showNew&&<Button type="primary" icon={<PlusOutlined aria-hidden="true"/>} disabled={busy} onClick={()=>begin()}>新建草稿</Button>}
      </div>
    </div>
    {error&&<div className="qw-warning" role="alert">{error} <Button onClick={()=>void refresh()}>重新加载</Button></div>}
    {!data&&!error?<p role="status">正在读取草稿…</p>:
      showNew?<Composer key={moduleId+'|'+initial} moduleId={moduleId} initial={initial} busy={busy}
        error={importing?'':saveError} create={create} cancel={draft?()=>void choose(draft.id):undefined}
        unlink={text=>begin(text)}/>:
      <Workspace key={draft.id} draft={draft} openModule={openModule} remaining={data!.remaining} refresh={()=>void refresh()} committed={committed}/>}
    {importing&&<ImportDrafts busy={busy} error={saveError} create={create} fill={begin}
      close={()=>{showImport(false);warnSave('');}}/>}
  </div>;
}

const pendingKey=(moduleId:string)=>'gpm:quick:new:v1:'+moduleId;
function Composer({moduleId,initial,busy,error,create,cancel,unlink}:{
  moduleId:string;initial:string;busy:boolean;error:string;create:(item:object)=>void;
  cancel?():void;unlink:(text:string)=>void
}) {
  const key=pendingKey(moduleId);
  const [text,setText]=useState(()=>initial||readLocal(key)||'');
  const [title,setTitle]=useState(''),[note,warn]=useState(''),[saved,mark]=useState(true);
  useEffect(()=>{
    if(!moduleId)return;
    let current=true;
    v2Req<ModuleDetail>('/api/v2/modules/'+encodeURIComponent(moduleId)).then(result=>{
      if(!current)return;
      setTitle(result.module.title);setText(old=>old||result.module.title);
    }).catch(()=>{if(current)warn('无法读取来源点子，可取消关联后继续。');});
    return ()=>{current=false;};
  },[moduleId]);
  return <section className="qw-compose">
    <h2><label htmlFor="qw-idea">先记下这一刻的想法</label></h2>
    {moduleId&&<div className="qw-row"><span>{note||'来自灵感与雷达 · '+(title||'正在读取')}</span>
      <Button type="text" disabled={busy} onClick={()=>unlink(text)}>取消关联</Button></div>}
    <Input.TextArea id="qw-idea" readOnly={busy} rows={5} maxLength={6000} value={text}
      placeholder="可以直接用手机键盘听写。比如，今天直播结束，我只想知道观众最关心哪三个问题。"
      onChange={e=>{const v=e.target.value;setText(v);mark(storeLocal(key,v||null));}}/>
    <div className="qw-heading"><p className="qw-hint">保存后可分别编辑五个平台的文案</p>
      <span className="qw-hint">{[...text].length} 字</span></div>
    {!saved&&<p role="alert">本机无法暂存，请保存后再离开。</p>}
    {error&&<p role="alert">{error}</p>}
    <div className="qw-row">
      <Button type="primary" size="large" loading={busy} disabled={!text.trim()||!!moduleId&&!title||text.length>6000}
        onClick={()=>create({action:'create',source:text.trim(),moduleId:moduleId||undefined})}>保存草稿</Button>
      {cancel&&<Button size="large" disabled={busy} onClick={cancel}>返回上一稿</Button>}
    </div>
    <p className="qw-hint">手稿不消耗额度。想用 AI 生成三版文案，请将原话控制在 4 到 120 字。</p>
  </section>;
}

function Workspace({draft,remaining,refresh,committed,openModule}:SourceProps & {
  draft:Topic;remaining:number|null;refresh:()=>void;committed:(key:string,edit:Edit)=>void
}) {
  const last=draft.lastSlot?.split(':');
  const [p,pick]=useState<Channel>(()=>{
    const q=new URLSearchParams(location.search);
    const requested=q.get('id')===draft.id?q.get('platform'):null;
    return platforms.find(x=>x===requested)||platforms.find(x=>x===last?.[0])||platforms[0];
  });
  const [choices,choose]=useState<Partial<Record<Channel,number>>>(()=>({[p]:Number(last?.[1])||0}));
  const [selected,select]=useState<Channel[]>();
  const [error,warn]=useState(''),[busy,setBusy]=useState(false);
  const [story,setStory]=useState('');
  const generated=draft.variants[p];
  const version=choices[p]||0;
  const running=platforms.filter(k=>draft.variants[k]?.run);
  const available=platforms.filter(k=>!draft.variants[k]?.versions&&!draft.variants[k]?.run);
  const eligible=draft.source.length>=4&&draft.source.length<=120;
  const targets=selected?.filter(k=>available.includes(k))||[];
  async function generate() {
    if(busy||!targets.length)return;
    setBusy(true);warn('');
    try{
      await send({action:'generate',id:draft.id,platforms:targets,story:story||undefined});
      select(undefined);
    }catch(e){warn(problem(e));}
    finally{setBusy(false);refresh();}
  }
  return <>
    {draft.moduleId&&(openModule?
      <Button className="qw-origin" type="link" onClick={()=>openModule(draft.moduleId!)}>
        来源 · {draft.moduleTitle||'查看原点子'}</Button>:
      <a className="qw-origin" href={'/radar?module='+encodeURIComponent(draft.moduleId)+'#radar'}>
        来源 · {draft.moduleTitle||'查看原点子'} ↗</a>)}
    <div className="qw-tabs" role="group" aria-label="选择平台">
      {platforms.map(k=><button key={k} type="button" aria-pressed={k===p} onClick={()=>pick(k)}>
        {channels[k].name}{draft.posts.some(entry=>entry.platform===k)&&<span aria-label="已登记"> ✓</span>}
      </button>)}
    </div>
    <div className="qw-generation">
      {generated?.versions?<div className="qw-versions" role="group" aria-label="切换版本">
        {['手稿',...generated.versions.map((v,i)=>'ABC'[i]+' · '+v.style)].map((name,i)=>
          <button key={i} aria-pressed={i===version} type="button" onClick={()=>choose(prev=>({...prev,[p]:i}))}>{name}</button>)}
      </div>:<span className="qw-hint">{generated?.error||generated?.state||'我的手稿'}</span>}
      {available.length>0&&!running.length&&<Button type="link" onClick={()=>{
        warn('');select(available.includes(p)?[p]:[]);
      }}>{generated?.error?'AI 重新生成':'AI 生成三稿'}</Button>}
      {!!running.length&&<span className="qw-hint" role="status">{running.map(k=>channels[k].name).join('、')}正在准备，可以继续写</span>}
    </div>
    <Editor key={p+':'+version} draft={draft} platform={p} version={version} committed={committed} refresh={refresh}/>
    <Modal title="按选题生成三个版本" open={!!selected} onCancel={()=>{if(!busy)select(undefined);}}
      onOk={generate} okText="开始生成" cancelText="返回" confirmLoading={busy}
      okButtonProps={{disabled:!eligible||!targets.length||(remaining!==null&&targets.length>remaining)||!!running.length}}>
      <div className="qw-generate">
        <pre className="qw-snapshot">{draft.source}</pre>
        <strong>叙述思路</strong>
        <StoryPicker optional disabled={busy} value={story} onChange={setStory}/>
        <p>按选定写法处理上面的原话，不发送手稿或素材。每个平台请求一次，逐次核对额度并保留一半。手稿、图片和视频会保留。</p>
        <div className="qw-row">
          {platforms.map(k=><Checkbox key={k} checked={targets.includes(k)} disabled={!available.includes(k)||busy}
            onChange={e=>select(e.target.checked?[...targets,k]:targets.filter(x=>x!==k))}>
            {channels[k].name}{draft.variants[k]?.versions?'（已有）':''}</Checkbox>)}
        </div>
        {!eligible?<p role="alert">请新建一条 4 到 120 字的选题，现有手稿不受影响。</p>:
          remaining===0?<p role="alert">免费备稿未开启。仍可继续写手稿。</p>:
          remaining!==null&&targets.length>remaining&&<p role="alert">请选择不超过 {remaining} 个平台。</p>}
        {error&&<p role="alert">{error}</p>}
      </div>
    </Modal>
  </>;
}
