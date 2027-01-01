import {Authenticity} from './Authenticity';
import type {Evidence} from './comparison';
import {useState} from 'react';
import {CheckCircleOutlined,EditOutlined,LinkOutlined} from '@ant-design/icons';
import {styleWarnings,type Entry,type Finding} from './review';
import {analyzeDraft} from './format';

export function Proof({context,text,ledger,report,issues,locate,notes,save}:{
  context:Evidence;text:string;ledger:Entry[];report:ReturnType<typeof analyzeDraft>;issues:Finding[];
  locate:(item:Finding)=>void;notes:Record<string,string>;save:(item:Finding,note:string)=>void;
}){
  const links=ledger.filter(e=>e.status==='unverified');
  const material=ledger.filter(e=>e.status==='user_provided');
  const words=styleWarnings(text);
  const remaining=issues.filter(i=>!notes[i.sentence]).length;
  return <section className="proof">
    <Authenticity key={JSON.stringify([text,context.scope,context.media,context.generated,context.ai,ledger])}
      context={context} text={text} pending={issues.filter(i=>i.hard||!notes[i.sentence])} materials={material.length}/>
    <h2>事实核对 <small>{remaining?remaining+' 句待核对':'请本人复核'}</small></h2>
    {!material.length&&<p>没有材料正文。{links.length?'请打开出处核对，链接内容未自动读取。':'请补充依据或删除无据的说法。'}</p>}
    {text.trim()&&!issues.length&&<p>未检出需要提示的句子。请核实结论和个人经历。</p>}
    {!text.trim()&&<p role="alert">请先填写正文。</p>}
    {issues.map(item=><article className="proof-item" key={item.start+item.sentence}>
      <button className="proof-line" onClick={()=>locate(item)}><EditOutlined/> {item.sentence}</button>
      {notes[item.sentence]?<p><CheckCircleOutlined/> 本人已核对 · {notes[item.sentence]} <button onClick={()=>save(item,'')}>撤销</button></p>:<>
        <div className="proof-risk">{item.reason}</div>
        {item.excerpt&&<blockquote>相关材料 · {item.excerpt}</blockquote>}
        {!item.hard&&<details><summary>补充核对记录</summary>
          <form onSubmit={e=>{
            e.preventDefault();
            const note=String(new FormData(e.currentTarget).get('note')||'').trim();
            if(note)save(item,note);
          }}>
            <input required name="note" aria-label="核对依据" maxLength={300} placeholder="来源、实测记录或核对说明"/>
            <button>记录到本机</button>
          </form>
        </details>}
      </>}
    </article>)}
    <details className="proof-sources" open={!!ledger.length}>
      <summary>原始材料 · {material.length} 条正文，{links.length} 个出处</summary>
      {material.map(e=><p key={e.claim}>{e.claim}</p>)}
      {links.map(e=><a key={e.url+e.title} href={e.url} target="_blank" rel="noreferrer"><LinkOutlined/> {e.title} ↗</a>)}
    </details>
    <h2>排版与表达</h2>
    {report.issues.map(i=><p key={i.title} className={i.level==='error'?'proof-risk':''}>{i.title} · {i.detail}</p>)}
    {words.length>0&&<p>可精简的套话 · {words.join('、')}</p>}
    {!words.length&&!report.issues.length&&<p>未发现明显的排版问题。</p>}
  </section>;
}

export function Preview({report,platform,images}:{report:ReturnType<typeof analyzeDraft>;platform:string;images:string[]}){
  const [pos,select]=useState(0);
  return <div className="phone-paper">
    <small>{platform} · 手机宽度模拟</small>
    {!!images.length&&<><img src={'/drafts/images/'+(images[pos]||images[0])} alt="随文图片"/>
      {images.length>1&&images.map((img,i)=><button key={img+i} aria-pressed={i===pos} onClick={()=>select(i)}>图 {i+1}</button>)}</>}
    {report.title&&<h2>{report.title}</h2>}
    <div>{report.body.split(/(#[^\s#]+)/g).map((part,i)=>part.startsWith('#')?<span key={i}>{part}</span>:part)}</div>
  </div>;
}
