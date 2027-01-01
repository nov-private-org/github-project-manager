import {useEffect,useState} from 'react';
import {App,Button,Input,Modal,Space,Tag} from 'antd';
import type {Decision} from '../DraftApproval';

type Item={id:string;platform:string;title:string;body:string;images?:string[];video?:string;script?:string;cover:string;guide:string;status:string;comment?:string};
type Pack={revision:number;items:Item[];source:string;hashes:string[]};
export default function Editions({date,source}:{date:string;source?:Decision}){
  const {message,modal}=App.useApp();
  const [data,set]=useState<Pack|null>(null);
  const [open,show]=useState(['six','eight'].includes(new URLSearchParams(location.search).get('review')||''));
  const [current,select]=useState<Item>();
  const [error,warn]=useState('');
  const [busy,loading]=useState(false);
  const [retry,refresh]=useState(0);
  const url='/api/drafts/editions?date='+date;
  const asset=(name:string)=>'/drafts/editions/'+date+'/'+name;
  useEffect(()=>{
    const ctl=new AbortController();
    warn('');
    fetch(url,{signal:ctl.signal,headers:{'x-repo-board':'1'},cache:'no-store'}).then(async r=>{
      if(!r.ok)throw Error();
      const {edition}=await r.json();
      if(!ctl.signal.aborted){set(edition);select(edition?.items.find((i:Item)=>i.id===new URLSearchParams(location.search).get('item'))||edition?.items[0])}
    }).catch(()=>{if(!ctl.signal.aborted)warn('多平台成品读取失败')});
    return ()=>ctl.abort();
  },[url,retry]);
  if(error)return <Button onClick={()=>refresh(retry+1)}>{error}，重试</Button>;
  if(!data||!current)return open?<span>暂未读取到多平台成品 <Button onClick={()=>refresh(retry+1)}>刷新</Button></span>:null;
  const item=current,pack=data,original=data.items.find(i=>i.id===item.id)!;
  const edited=original.title!==item.title||original.body!==item.body;
  const dirty=edited||(original.comment||'')!==(item.comment||'');
  const stale=source?.index!==2||source?.text!==pack.source||JSON.stringify(source.slots.map(s=>s.image))!==JSON.stringify(pack.hashes);
  function leave(action:()=>void){
    if(busy)return;
    if(!dirty)return action();
    modal.confirm({title:'放弃这份未保存的修改？',okText:'放弃',cancelText:'继续编辑',onOk:action});
  }
  async function save(status:string){
    loading(true);
    try{
      const r=await fetch(url,{method:'POST',headers:{'content-type':'application/json','x-repo-board':'1'},
        body:JSON.stringify({revision:pack.revision,id:item.id,title:item.title,body:item.body,status,comment:item.comment||''})});
      const result=await r.json();
      if(!r.ok)throw Error(result.error||'未保存，请重试');
      set(result.edition);select(result.edition.items.find((i:Item)=>i.id===item.id));message.success('已保存，仅更新审阅记录');
    }catch(e){message.error(e instanceof Error?e.message:'未保存，请重试')}
    finally{loading(false)}
  }
  const pending=pack.items.filter(i=>i.status!=='已审阅').length;
  return <><Button type="primary" onClick={()=>show(true)}>一稿多发 · {pending?pending+' 份待审':'已审阅'}</Button>
    <Modal open={open} width={1150} title={'一稿多发　'+date+' · 小红书 C 稿'} footer={null}
      onCancel={()=>leave(()=>{select(original);show(false)})} destroyOnHidden>
      <p>{stale?'原稿或配图已变化，当前为制作时的快照。':new Set(pack.items.map(i=>i.platform)).size+' 个平台 · '+pack.items.length+' 份成品。'} 审阅结果不会触发发布或排期。</p>
      <div className="editions">
        <aside>{pack.items.map(i=><button key={i.id} aria-pressed={item.id===i.id} onClick={()=>i.id!==item.id&&leave(()=>select(i))}>
          <b>{i.platform} · {i.video?'视频':'图文'}</b><span>{i.status}</span></button>)}</aside>
        <div className="edition-media" key={item.id}>
          {item.video?<video controls playsInline preload="metadata" src={asset(item.video)} poster={asset(item.cover)}/>:<img src={asset(item.cover)} alt="封面"/>}
          <Space wrap><a href={asset(item.cover)} download>下载封面</a>
            {item.video&&<a href={asset(item.video)} download>下载视频</a>}</Space>
          {item.video&&<details><summary>封面与配音稿</summary><img src={asset(item.cover)} alt="封面"/><p>{item.script}</p></details>}
          {item.images&&<div className="edition-images">{item.images.map((n,i)=><a key={n} href={asset(n)} target="_blank" rel="noreferrer"><img alt={'配图'+(i+1)} src={asset(n)}/>查看图 {i+1}</a>)}</div>}
          <details><summary>核对原 C 稿</summary><p>{pack.source}</p></details>
        </div>
        <section>
          <Tag color="cyan">{item.platform} · {item.video?'视频':'图文'}</Tag><Tag>{item.status}</Tag>
          <p>{item.guide}</p>
          <Input aria-label="成品标题" disabled={busy} value={item.title} maxLength={item.id==='youtube'?100:120} onChange={e=>select({...item,title:e.target.value})}/>
          <Input.TextArea aria-label="成品正文" disabled={busy} value={item.body} rows={10} onChange={e=>select({...item,body:e.target.value})}/>
          <Input.TextArea aria-label="审阅意见" placeholder="审阅意见（选填）" disabled={busy} value={item.comment} maxLength={800} rows={2} onChange={e=>select({...item,comment:e.target.value})}/>
          {edited&&<p>仅修改配文，保存后重新待审。视频与封面保持原样。</p>}
          <Space wrap><Button loading={busy} type="primary" disabled={stale&&!dirty} onClick={()=>save(dirty?(edited?'待审核':item.status):'已审阅')}>{dirty?'保存修改':'标为已审阅'}</Button>
            <Button disabled={busy||edited} onClick={()=>save(item.status==='待审核'?'需修改':'待审核')}>{item.status==='待审核'?'需修改':'恢复待审'}</Button>
            <Button onClick={async()=>{try{await navigator.clipboard.writeText(item.id==='x'?item.body:item.title+'\n\n'+item.body);message.success('已复制')}catch{message.error('请手动复制正文')}}}>复制文案</Button>
          </Space>
        </section>
      </div>
    </Modal></>;
}
