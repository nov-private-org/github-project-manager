import {useEffect,useRef,useState} from 'react';
import {App,Button,Input,Modal,Segmented} from 'antd';
import {CloudUploadOutlined,PictureOutlined,VideoCameraOutlined} from '@ant-design/icons';
import {assetFile, download,fullText, problem,read,send,share,upload,type Asset,type Copy,type Cover,type Topic} from './model';
import CoverEditor from './CoverEditor';

function Preview({file,thumbnail=false}:{file:File;thumbnail?:boolean}) {
  const image=useRef<HTMLImageElement>(null);
  const video=useRef<HTMLVideoElement>(null);
  useEffect(()=>{
    const node=image.current||video.current;
    if(!node)return;
    const url=URL.createObjectURL(file);
    node.src=url;
    return ()=>URL.revokeObjectURL(url);
  },[file]);
  return file.type.startsWith('video/')?<video ref={video} playsInline controls={!thumbnail} muted={thumbnail} preload={thumbnail?"auto":"metadata"} aria-label={file.name}/>:
    <img ref={image} alt={file.name}/>;
}
function Stored({asset,load,add,remove,busy,chosen}:{asset:Asset;load:()=>Promise<File>;add:(file:File)=>void;
  remove:()=>void;busy:boolean;chosen:boolean}) {
  const [file,setFile]=useState<File>(),[waiting,setWaiting]=useState(false),[note,warn]=useState('');
  async function get() {
    setWaiting(true);warn('');
    try {setFile(await load());} catch(e){warn(problem(e));}finally{setWaiting(false);}
  }
  return <div className="qw-stored">
    <div className="qw-file-title">{asset.mime.startsWith('video/')?<VideoCameraOutlined aria-hidden="true"/>:<PictureOutlined aria-hidden="true"/>}
      <span>{asset.name}</span>{asset.size&&<small>{Math.ceil(asset.size/1024)} KB</small>}
    </div>
    {file&&<Preview file={file}/>}
    <div className="qw-row">
      {!file?<Button loading={waiting} onClick={get}>预览素材</Button>:<>
        <Button disabled={chosen} onClick={()=>add(file)}>{chosen?'已选用':'选入分享'}</Button>
        <Button onClick={()=>download(file)}>下载</Button>
      </>}
      <Button type="text" onClick={remove} disabled={busy}>从本稿移除</Button>
    </div>
    {note&&<p role="alert">{note}</p>}
  </div>;
}

export default function Materials({draft,value,change,refresh,sales}:{
  draft:Topic;value:Copy;change:(cover:Cover)=>void;refresh:()=>void;sales:boolean
}) {
  const {message}=App.useApp();
  const input=useRef<HTMLInputElement>(null);
  const [selection,select]=useState<File[]>([]);
  const [library,showLibrary]=useState<Asset[]>();
  const [progress,setProgress]=useState(''),[error,warn]=useState('');
  const [coverOpen,toggleCover]=useState(false);
  const [filter,setFilter]=useState('');
  const [kind,setKind]=useState('全部');
  const matches=(library||[]).filter(a=>a.name.toLowerCase().includes(filter.trim().toLowerCase())&&
    (kind==='全部'||a.mime.startsWith(kind==='视频'?'video/':'image/')));
  const busy=!!progress;
  function choose(incoming:File[]) {
    warn('');
    if (incoming.length>9||incoming.some(f=>!/^image\/|^video\//.test(f.type))||
      (incoming.length>1&&incoming.some(f=>f.type.startsWith('video/')))){
      warn('请选择至多 9 张图片，或单独选择一段视频。');return;
    }
    select(incoming);
  }
  async function save(files:File[]) {
    if (busy)return;
    warn('');setProgress('正在上传…');
    try {
      for(const [i,file] of files.entries()){
        await upload(draft.id,file,n=>setProgress('保存素材 '+(i+1)+' / '+files.length+' · '+n+'%'));
      }
      message.success('已保存到 GPM，其他设备可以使用');
    } catch(e) {warn(problem(e));}
    finally {setProgress('');refresh();}
  }
  async function updateAsset(action:'attach'|'detach',assetId:string) {
    if (busy)return;
    warn('');setProgress('正在更新素材…');
    try {
      await send({action,id:draft.id,assetId});
      showLibrary(undefined);
      if (action==='detach')select([]);
      message.success(action==='attach'?'已加入本稿':'已从本稿移除，素材库仍保留');
      refresh();
    } catch(e){warn(problem(e));}
    finally {setProgress('');}
  }
  async function openLibrary() {
    warn('');setProgress('正在加载素材库…');
    try {const data=await read<{items:Asset[]}>('?library=1');showLibrary(data.items);setFilter('');setKind('全部');}
    catch(e){warn(problem(e));}finally{setProgress('');}
  }
  async function shareFiles() {
    try {const msg=await share(fullText(value),selection);if(msg)message.info(msg);}
    catch(e){warn(problem(e));}
  }
  return <div className="qw-materials">
    <div className="qw-heading"><h3>配图与视频</h3><Button type="link" disabled={busy} onClick={openLibrary}>从素材库选</Button></div>
    <div className="qw-row">
      <input hidden ref={input} type="file" accept="image/*,video/*" multiple onChange={e=>{
        const files=Array.from(e.target.files||[]);e.target.value='';if(files.length)choose(files);
      }}/>
      <Button disabled={busy} icon={<PictureOutlined aria-hidden="true"/>} onClick={()=>input.current?.click()}>选照片或视频</Button>
      {!sales&&<Button aria-expanded={coverOpen} onClick={()=>toggleCover(x=>!x)}>{coverOpen?'收起封面':'用标题做封面'}</Button>}
    </div>
    <p className="qw-hint">{sales?'请使用商品实拍图。':''}本机选图不会自动上传。存入 GPM 后可在电脑续用，单个文件限 32 MB。</p>
    {progress&&<p role="status">{progress}</p>}
    {error&&!library&&<p role="alert">{error}</p>}
    {!!selection.length&&<>
      <div className="qw-selected">{selection.map((f,i)=><Preview key={f.name+i} file={f}/>)}</div>
      <div className="qw-row">
        {!sales&&<Button type="primary" onClick={shareFiles}>分享素材和文案</Button>}
        <Button icon={<CloudUploadOutlined aria-hidden="true"/>} disabled={busy} onClick={()=>void save(selection)}>存入 GPM</Button>
        <Button type="text" disabled={busy} onClick={()=>select([])}>清空选择</Button>
      </div>
      <p className="qw-hint">切换选题、平台或版本会清空本次选择。接收 App 可能只保留素材。</p>
    </>}
    {coverOpen&&!sales&&<CoverEditor value={value} day={draft.day} change={change} save={save} busy={busy}/>}
    {!!draft.assets.length&&<h4>这条稿件的素材 · {draft.assets.length}</h4>}
    {draft.assets.map(a=><Stored key={a.id} asset={a} load={()=>assetFile(a)} add={file=>choose([...selection,file])}
      remove={()=>void updateAsset('detach',a.id)} busy={busy} chosen={selection.some(f=>f.name===a.name&&f.size===a.size)}/>)}
    <Modal open={!!library} width={840} title="素材库" footer={null} onCancel={()=>showLibrary(undefined)}>
      <div className="qw-library">
        <div className="qw-find">
          <Segmented options={['全部','图片','视频']} value={kind} onChange={setKind}/>
          <Input allowClear placeholder="搜索素材" aria-label="搜索素材" value={filter} onChange={e=>setFilter(e.target.value)}/>
        </div>
        {!matches.length&&<p>{library?.length?'没有匹配的素材':'还没有保存的素材'}</p>}
        {error&&<p role="alert">{error}</p>}
        <div className="qw-gallery" key={kind+filter}>
          {matches.map(a=><LibraryItem key={a.id} asset={a} used={draft.assets.some(f=>f.id===a.id)}
            add={()=>void updateAsset('attach',a.id)} busy={busy}/>)}
        </div>
      </div>
    </Modal>
  </div>;
}

function LibraryItem({asset,add,used,busy}:{asset:Asset;add:()=>void;used:boolean;busy:boolean}) {
  const ref=useRef<HTMLButtonElement>(null);
  const [file,setFile]=useState<File>(),[open,toggle]=useState(false),[failed,fail]=useState(false);
  const [duration,setDuration]=useState(''),[attempt,retry]=useState(0);
  const video=asset.mime.startsWith('video/');
  useEffect(()=>{
    const abort=new AbortController();
    const observer=new IntersectionObserver(entries=>{
      if(!entries.some(e=>e.isIntersecting))return;
      observer.disconnect();
      void assetFile(asset,abort.signal).then(f=>{if(!abort.signal.aborted)setFile(f)})
        .catch(()=>{if(!abort.signal.aborted)fail(true)});
    });
    observer.observe(ref.current!);
    return ()=>{observer.disconnect();abort.abort();};
  },[asset,attempt]);
  return <div className="qw-tile">
    <button type="button" ref={ref} className="qw-thumb" aria-label={'预览 '+asset.name}
      onClick={()=>{if(failed){fail(false);retry(n=>n+1);}else if(file)toggle(true);}}
      onLoadedMetadata={e=>{
        const t=Math.ceil((e.target as HTMLVideoElement).duration);
        if(Number.isFinite(t))setDuration(Math.floor(t/60)+':'+String(t%60).padStart(2,'0'));
      }}>
      {failed?'加载失败，点此重试':file?<Preview file={file} thumbnail/>:'加载中…'}
      {video&&<span>▶ {duration||'视频'}</span>}
    </button>
    <div title={asset.name}>{asset.name.replace(/\.[^.]+$/,'')}</div>
    <Button block type={used?'default':'primary'} disabled={used||busy} onClick={add}>{used?'已加入':'加入本稿'}</Button>
    {open&&file&&<Modal open title={asset.name} footer={null} onCancel={()=>toggle(false)}>
      <div className="qw-full"><Preview file={file}/></div>
    </Modal>}
  </div>;
}
