import {useEffect,useRef,useState} from 'react';
import {Button,Modal} from 'antd';
import {channels,fullText,parseBackup,platforms,problem,read,type Imported,type Legacy} from './model';

export default function ImportDrafts({close,create,fill,busy,error}:{
  close:()=>void;create:(item:object)=>void;fill:(text:string)=>void;busy:boolean;error:string
}) {
  const [backup,setBackup]=useState<{items:Imported[];idea:string}>();
  const [history,setHistory]=useState<Legacy[]>();
  const [note,warn]=useState(''),[legacyError,legacyWarn]=useState('');
  const [chosen,pick]=useState(0);
  const file=useRef<HTMLInputElement>(null);
  const item=backup?.items[chosen];
  useEffect(()=>{
    const ctl=new AbortController();
    read<{items:Legacy[]}>('?legacy=1',ctl.signal).then(d=>setHistory(d.items))
      .catch(e=>{if(!ctl.signal.aborted)legacyWarn(problem(e));});
    return ()=>ctl.abort();
  },[]);
  async function open(f:File) {
    setBackup(undefined);warn('');
    try{
      if(f.size>8_000_000)throw Error('备份超过 8 MB，请检查文件');
      const data=parseBackup(await f.text());
      pick(0);setBackup(data);
    }catch(e){warn(e instanceof SyntaxError?'无法解析，请选择导出的 JSON 备份':problem(e));}
  }
  return <Modal title="导入旧稿" open footer={null} onCancel={()=>{if(!busy)close();}}>
    <div className="qw-import">
      <h3>从手机备份导入</h3>
      <p>在旧版随手备稿里导出 JSON，再选择文件。只会将选中的一条存入 GPM，原稿保留。</p>
      <input ref={file} type="file" hidden accept=".json,application/json" onChange={e=>{
        const f=e.target.files?.[0];e.target.value='';if(f)void open(f);
      }}/>
      <Button onClick={()=>file.current?.click()} disabled={busy}>选择 JSON 备份</Button>
      {note&&<p role="alert">{note}</p>}
      {item&&backup&&<>
        <select aria-label="选择备份中的选题" value={chosen} disabled={busy} onChange={e=>pick(Number(e.target.value))}>
          {backup.items.map((d,i)=><option key={i} value={i}>{d.source}</option>)}
        </select>
        <details><summary>预览五个平台的文案</summary>
          {platforms.map(p=><div key={p}><strong>{channels[p].name}</strong><pre>{fullText(item.rows[p])}</pre></div>)}
        </details>
        <Button type="primary" onClick={()=>create({action:'import',...item})} loading={busy}>导入这一条</Button>
        {backup.idea.trim()&&<Button disabled={busy} onClick={()=>fill(backup.idea)}>取出未完成的想法</Button>}
      </>}
      {error&&<p role="alert">{error}</p>}
      <h3>GPM 旧版随手稿</h3>
      {legacyError?<p role="alert">{legacyError}</p>:!history?<p>正在读取…</p>:!history.length&&<p>暂无可导入的历史稿。</p>}
      {history?.map(item=><div className="qw-legacy" key={item.token}>
        <div><small>{item.day}</small><p>{item.source}</p></div>
        <Button disabled={busy} onClick={()=>create({action:'restore',legacy:item.token})}>导入</Button>
      </div>)}
    </div>
  </Modal>;
}
