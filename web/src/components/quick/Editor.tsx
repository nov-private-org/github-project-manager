import {analyzeDraft} from '../manuscript/format';
import {inspect,sourceLedger,type Finding} from '../manuscript/review';
import {Preview,Proof} from '../manuscript/Proof';
import '../manuscript/desk.css';
import {useState} from 'react';
import {App,Button,Input,Modal} from 'antd';
import {CheckCircleOutlined,CopyOutlined,ExportOutlined,ShareAltOutlined} from '@ant-design/icons';
import {channels,copyText,edition,fullText,previousEdit,problem,send,share,slot,
  type Channel,type Edit,type Topic} from './model';
import {useQuickEdit} from './useQuickEdit';
import DraftStory from '../DraftStory';
import Materials from './Materials';

type Props={
  draft:Topic;platform:Channel;version:number;
  committed:(key:string,edit:Edit)=>void;refresh:()=>void;
};
const salesFields='\n\n规格与数量：\n成色及瑕疵：\n价格与运费：\n交付方式与范围：';
const versionName=(n:number)=>n?'版本 '+'ABC'[n-1]:'手稿';

export default function Editor({draft,platform,version,committed,refresh}:Props) {
  const {message,modal}=App.useApp();
  const meta=channels[platform],sales=platform==='xianyu',short=platform==='twitter';
  const remote=draft.edits[slot(platform,version)]||edition(draft,platform,version);
  const {value,status,error,conflict,change,flush,resolve}=useQuickEdit(draft.id,platform,version,remote,committed,refresh);
  const [prior]=useState(()=>previousEdit(draft,platform,version));
  const [recordId,startRecord]=useState(''),[url,setUrl]=useState('');
  const [problemText,warn]=useState(''),[busy,setBusy]=useState(false);
  const text=fullText(value);
  const [checking,showChecks]=useState(false);
  const noteKey='gpm:proof:'+draft.id+':'+slot(platform,version);
  const [notes,setNotes]=useState<Record<string,string>>(()=>{
    try{return JSON.parse(localStorage.getItem(noteKey)||'{}')||{}}catch{return {}}
  });
  const ledger=sourceLedger([],draft.source===text?[]:[draft.source]);
  const report=checking?analyzeDraft(text,platform==='xiaohongshu',!!value.cover,value):null;
  function locate(item:Finding){
    showChecks(false);
    const inTitle=item.start<value.title.trim().length;
    const field=document.getElementById(inTitle?'qw-title':'qw-body') as HTMLInputElement|null;
    if(!field)return;
    const offset=field.value.length-field.value.trimStart().length;
    const pos=item.start+offset-(!inTitle&&value.title.trim()?value.title.trim().length+2:0);
    field.focus();
    field.setSelectionRange(pos,pos+item.sentence.length);
  }
  function saveNote(item:Finding,note:string){
    const next={...notes,[item.sentence]:note};
    try{localStorage.setItem(noteKey,JSON.stringify(next));setNotes(next)}
    catch{message.error('本机未能保存核对记录')}
  }
  async function copy(str:string,label:string) {
    try {await copyText(str);message.success(label+'已复制');}catch(e){message.error(problem(e));}
  }
  async function shareText() {
    try {const info=await share(text);if(info)message.info(info);}
    catch(e){message.error(problem(e));}
  }
  async function record(){
    if(busy)return;
    warn('');setBusy(true);
    try{
      const saved=await flush(true);
      if(!saved){warn('文案尚未同步，请先返回编辑区处理。');return;}
      await send({action:'record',id:draft.id,postId:recordId,platform,version,rev:saved.rev,url,confirmed:true});
      message.success('已记入发布记录');startRecord('');refresh();
    }catch(e){warn(problem(e));refresh();}finally{setBusy(false);}
  }
  const count=[...value.title].length;
  return <div className="qw-columns">
    <section className="qw-writing" aria-label={meta.name+'文案'}>
      <div className="qw-heading">
        <h3>{meta.format}</h3><span className={'qw-sync'+(conflict||error?' is-error':'')} role="status">
          {!conflict&&!error&&status.includes('GPM')&&<CheckCircleOutlined aria-hidden="true"/>} {conflict?'需要合并':status}
        </span>
      </div>
      {conflict?<div className="qw-warning" role="alert">
        <strong>两台设备都修改了这版</strong>
        <p>编辑框保留了本机内容。先复制需要的部分，再选用哪一份。</p>
        <details open><summary>查看云端版本</summary><pre>{fullText(remote)||'（空白）'}</pre></details>
        <div className="qw-row">
          <Button onClick={()=>void copy(text,'本机文案')}>复制本机</Button>
          <Button onClick={()=>modal.confirm({title:'用云端版本替换本机内容？',content:'本机未同步的修改会丢失。',
            okText:'采用云端',cancelText:'返回',onOk:()=>resolve(false)})}>采用云端</Button>
          <Button onClick={()=>modal.confirm({title:'用本机内容替换云端版本？',content:'确认已经合并了需要保留的文字。',
            okText:'使用本机',cancelText:'返回',onOk:()=>resolve(true)})}>使用本机</Button>
        </div>
      </div>:error&&<div className="qw-warning" role="alert">{error} <Button onClick={()=>void flush()}>重新同步</Button></div>}
      {prior&&prior!==text&&prior!==fullText(edition(draft,platform,version))&&
        <details className="qw-warning"><summary>发现旧版浏览器里的修改</summary><pre>{prior}</pre>
          <Button onClick={()=>change({title:'',body:prior})}>将上面的内容填入当前版本</Button>
        </details>}
      {(!short||value.title)&&<div className="qw-field">
        <div className="qw-heading">
          <label htmlFor="qw-title">{sales?'商品标题':'标题'}</label>
          <span className="qw-hint">{count} 字</span>
          <Button type="link" disabled={!value.title.trim()} onClick={()=>void copy(value.title,'标题')}>复制标题</Button>
        </div>
        <Input id="qw-title" value={value.title} maxLength={240} placeholder={sales?'品类、型号、成色':'写个标题（选填）'}
          onChange={e=>change({title:e.target.value})}/>
        {platform==='xiaohongshu'&&count>20&&<span className="qw-hint">标题偏长，建议精简到 20 字以内。</span>}
      </div>}
      <div className="qw-field">
        <div className="qw-heading" style={{flexWrap:'wrap'}}>
          <label htmlFor="qw-body">{sales?'商品描述':'正文'}</label><span className="qw-hint">{[...value.body].length} 字</span>
          <DraftStory body={value.body} limit={12000} disabled={conflict} apply={body=>change({body})}/>
          <Button type="link" disabled={!value.body.trim()} onClick={()=>void copy(value.body,'正文')}>复制正文</Button>
        </div>
        <Input.TextArea id="qw-body" value={value.body} maxLength={12000} rows={5}
          placeholder="在这里编辑要发布的内容" onChange={e=>change({body:e.target.value})}/>
      </div>
      {sales&&<Button type="link" disabled={value.body.includes('成色及瑕疵：')||value.body.length+salesFields.length>12000}
        onClick={()=>change({body:value.body+salesFields})}>补充商品信息栏</Button>}
      <Modal open={checking} onCancel={()=>showChecks(false)} title={meta.name+' · 发布前检查'} width={860} footer={null} focusable={{focusTriggerAfterClose:false}}>
        {report&&<div className="quick-proof">
          <Preview report={report} platform={meta.name} images={[]}/>
          <Proof context={{scope:noteKey,platform:meta.name,media:draft.assets.map(a=>a.id),generated:false,
            ai:version>0,posts:draft.posts.map(p=>({label:p.at.slice(0,10)+' · '+channels[p.platform].name,text:fullText(p.snapshot)}))}} text={text} ledger={ledger} report={report} issues={inspect(text,ledger)} locate={locate} notes={notes} save={saveNote}/>
        </div>}
      </Modal>
      <div className="qw-actions">
        <Button disabled={!text} onClick={()=>showChecks(true)}>预览与核对</Button>
        <Button icon={<CopyOutlined aria-hidden="true"/>} type="primary" disabled={!text} onClick={()=>void copy(text,'全文')}>复制全文</Button>
        {!sales&&<Button icon={<ShareAltOutlined aria-hidden="true"/>} disabled={!text} onClick={shareText}>系统分享</Button>}
        {short?<Button icon={<ExportOutlined aria-hidden="true"/>} disabled={!text} onClick={()=>{
          window.open(meta.url+'?text='+encodeURIComponent(text),'_blank','noopener,noreferrer');
        }}>带文案去 X</Button>:
          <Button icon={<ExportOutlined aria-hidden="true"/>} href={meta.url} target="_blank" rel="noreferrer">打开{meta.name}</Button>}
      </div>
      <p className="qw-hint">{sales?'在闲鱼 App 核对实拍图、价格和运费后手动发布。':
        short?'X 会打开撰写页，请在那里检查字数和内容后发送。':'用系统分享选择 App，或复制后去平台粘贴。最后由你确认发布。'}</p>
      <div className="qw-journal">
        <Button disabled={conflict||!value.body.trim()} onClick={()=>{setUrl('');warn('');startRecord(crypto.randomUUID());}}>
          已在平台发布
        </Button>
        <span className="qw-hint">只登记，不会代发</span>
      </div>
      <Modal title={'登记已发布的'+meta.name+'内容'} open={!!recordId} onCancel={()=>{if(!busy)startRecord('');}}
        onOk={record} okText="确认已发布" cancelText="返回" confirmLoading={busy}>
        <p>请确认你已经在{meta.name}发布。GPM 将保存这次的文案和登记时间。</p>
        <pre className="qw-snapshot">{text}</pre>
        <label>作品链接（选填）<Input inputMode="url" placeholder="https://" maxLength={1024}
          value={url} onChange={e=>setUrl(e.target.value)}/></label>
        {problemText&&<p role="alert">{problemText}</p>}
      </Modal>
    </section>
    <aside className="qw-side">
      <Materials draft={draft} value={value} sales={sales} change={cover=>change({cover})} refresh={refresh}/>
      <History draft={draft} refresh={refresh}/>
    </aside>
  </div>;
}

function History({draft,refresh}:{draft:Topic;refresh:()=>void}) {
  const {message,modal}=App.useApp();
  function undo(postId:string) {
    modal.confirm({title:'撤销这条发布记录？',content:'只移除 GPM 的这条登记，平台上的作品会保留。',
      okText:'撤销记录',cancelText:'返回',onOk:async()=>{
        try{await send({action:'undo',id:draft.id,postId});refresh();}
        catch(e){message.error(problem(e));}
      }});
  }
  return <div className="qw-history">
    <h3>发布记录{draft.posts.length?' · '+draft.posts.length:''}</h3>
    {!draft.posts.length&&<p className="qw-hint">这条选题还没有登记发布。</p>}
    {draft.posts.map(row=><details key={row.id}>
      <summary>{channels[row.platform].name} · {versionName(row.version)} <time dateTime={row.at}>
        {new Date(row.at).toLocaleString('zh-CN',{month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit'})}</time></summary>
      <pre>{fullText(row.snapshot)}</pre>
      <div className="qw-row">
        {row.url&&<a href={row.url} target="_blank" rel="noreferrer">查看作品 ↗</a>}
        <Button type="text" onClick={()=>undo(row.id)}>撤销记录</Button>
      </div>
    </details>)}
  </div>;
}
