import {useState, useRef, useEffect} from 'react';
import { ArrowRight, Check, ChevronRight, Download, FileUp, Languages, Mic, Printer, RotateCcw } from '../icons';
import { blankReview, compare, decodeReview, encodeReview, examples, focus, labels, ready, report, roles, sampleRatings, type Example, type Review } from './practiceModel';
import { sendTo } from './bridge';
import './research.css';
import './practice.css';

const treatments=['补问原始证据','保留原话','删去无依据结论','保留分歧'];
function download(name:string,body:string){
 const link=document.createElement('a');
 link.href=URL.createObjectURL(new Blob([body],{type:name.endsWith('.json')?'application/json':'text/plain;charset=utf-8'}));
 link.download=name;link.click();
 setTimeout(()=>URL.revokeObjectURL(link.href),2500);
}
function ReviewForm({m,role,submit,solo}:{m:Example;role:number;solo:boolean;submit:(r:Review)=>void}){
 const [rows,save]=useState(blankReview);
 const [active,set]=useState(0);
 const [message,say]=useState('');
 const [en,english]=useState(false);
 const upload=useRef<HTMLInputElement>(null);
 const curr=rows[active];
 const valid=rows.map(r=>ready(r,m.text.length));
 const done=valid.filter(Boolean).length;
 const next=()=>{const after=valid.findIndex((v,i)=>!v&&i>active);set(after===-1?valid.indexOf(false):after)};
 function change(level:number,line:number){save(rows.map((r,i)=>active===i?{level,line}:r));say('')}
 async function read(f:File){
   try{if(f.size>6000)throw Error('回执不能超过 6 KB。');
    const loaded=decodeReview(await f.text(),m,role);save(loaded);say('已读入相同案例和角色的回执，确认后再提交。')
   }catch(e){say((e as Error).message)}
 }
 return <><div className="bp-state">
 <strong>{role+1} / 2　{roles[role]}</strong><span>已核对 {done} / {focus.length}</span>
 <button aria-pressed={en} onClick={()=>english(!en)}><Languages size={15}/>{en?'隐藏英文':'中英对照'}</button></div>
 <div className="bp-grid">
  <section>
   <p>选择一句原话作为依据</p>
   <h2>{m.question}</h2>
   {en&&<p lang="en">{m.en}</p>}
   <ol className="bp-quotes">{m.text.map((t,i)=><li key={i}>
   <button aria-pressed={curr.line===i} onClick={()=>change(curr.level>0?curr.level:-1,i)}><span>{i+1}</span><div>{t}{en&&<small lang="en">{m.english[i]}</small>}</div></button></li>)}</ol>
  </section>
  <section className="bp-check">
   <div className="bp-step">{focus.map(([t],i)=><button key={t} aria-pressed={i===active} onClick={()=>set(i)}>{valid[i]&&<Check size={15}/>}{t}</button>)}</div>
   <h2>{focus[active][1]}</h2>
   <p>{curr.line!==-1?'已引用第 '+(curr.line+1)+' 句':curr.level===0?'未听到相关信息，无需引文。':'选择一条原话，再标记它能说明多少。'}</p>
   <div className="bp-levels">{labels.map((name,i)=><button key={name} aria-pressed={curr.level===i} onClick={()=>change(i,i===0?-1:curr.line)}>
    <i/>{name}</button>)}</div>
   <div className="br-buttons">{done===focus.length?
    <button className="br-primary" onClick={()=>submit(rows)}>{solo?'下载技术回执':role?'对照两份反馈':'提交并交给技术同伴'}<ArrowRight size={17}/></button>:
    <button className="br-primary" disabled={!valid[active]} onClick={next}>下一项 <ArrowRight size={17}/></button>}
   </div>
  </section>
 </div>
 <div className="br-buttons">
  <button disabled={done!==4} onClick={()=>download(m.name+'-'+roles[role]+'.json',encodeReview(m,role,rows))}><Download size={16}/>保存本轮回执</button>
  <button onClick={()=>upload.current?.click()}><FileUp size={16}/>导入{roles[role]}回执</button>
  <input hidden ref={upload} type="file" accept=".json" onChange={e=>{const f=e.target.files?.[0];e.target.value='';if(f)void read(f)}}/>
 </div>
 <p role="status" className="bp-help">{message||'同机可直接交接。也可由两人在各自的工作台完成相同案例，保存结果再由主持人导入。回执只有编号和选项，无法核验填写人。'}</p>
 </>
}

function Result({m,pair,demo}:{m:Example;pair:Review[];demo:boolean}){
 const [resolutions,set]=useState(focus.map(()=>''));const diff=compare(m,pair);
 const count=diff.filter(r=>r.different).length;
 const doc=report(m,pair,resolutions,demo);
 const short=m.text.join('\n');
 return <section className="bp-result">
  <div className="bp-state"><strong>{demo?'内置演示 · ':''}两份反馈有 {count} 处差异</strong><span>{diff.filter(r=>r.probe&&!resolutions[diff.indexOf(r)]).length} 处待讨论</span></div>
  {diff.map(({title,indices,probe,different,follow},i)=><section className="bp-compare" key={title}>
   <h3>{title}<small>{different?'标注不同':probe?'一致追问':'一致保留'}</small></h3>
   <div>{indices.map(({level,line},k)=><div key={k}><b>{roles[k]} · {labels[level]}</b>
    <p>{line===-1?'没有对应原话':'第 '+(line+1)+' 句　'+m.text[line]}</p></div>)}</div>
   {probe&&<div className="bp-question"><span>{follow}</span>
   <select aria-label={title+'处理'} value={resolutions[i]} onChange={e=>set(resolutions.map((v,j)=>j===i?e.target.value:v))}><option value="">待讨论</option>
   {treatments.map(t=><option key={t}>{t}</option>)}</select></div>}
  </section>)}
  <div className="br-note">{m.teaching}</div>
  <div className="br-buttons">
  <button className="br-primary" onClick={()=>download('虚构面试复盘-'+m.name+'.txt',doc)}><Download size={16}/>导出双语复盘</button>
  <button onClick={()=>window.print()}><Printer size={16}/>打印</button>
  <button onClick={()=>sendTo('speech','面试复盘 · '+m.name,short)}><Mic size={16}/>用原回答练两遍</button>
  <button onClick={()=>sendTo('prompt','面试追问',diff.filter(r=>r.probe).map(r=>r.follow).join('\n')||m.question)}>追问转提词稿</button>
  </div>
  <p className="bp-help">先导出再转交。只转交这道虚构练习题的回答或追问，转交后本次标注清空。</p>
  <a className="bl-link" href="#/trials?region=CN">有真实试单后再记工时和回款 <ChevronRight size={16}/></a>
 </section>
}

export default function Practice(){
 const [m,select]=useState(examples[0]);
 const [pair,fill]=useState<Review[]>([]);
 const [demo,isDemo]=useState(false);
 const [stage,turn]=useState(0);
 const [version,reset]=useState(0);
 useEffect(()=>{window.scrollTo(0,0)},[stage]);
 function start(item:Example,show=false){
  if(!demo&&stage>0&&!confirm('清空当前标注并重新开始？'))return;
  select(item);isDemo(show);fill(show?sampleRatings(item):[]);turn(show?3:0);reset(x=>x+1)
 }
 return <article className="br-page bp-page">
  <div className="bl-title"><h1>双人面试复盘</h1>
   <div className="br-buttons">{!demo&&stage===0?<button onClick={()=>start(m,true)}>看一份成品</button>:<button onClick={()=>start(m)}><RotateCcw size={15}/>{demo?'自己试一次':'重新开始'}</button>}</div>
  </div>
  <p className="br-intro">请招聘朋友与工程师分别标出听到的证据。你主持对照，追问意见不同的地方。全程使用虚构回答，练习结束不保存。</p>
  <div className="br-options">{examples.map(item=><button key={item.key} aria-pressed={item.key===m.key} onClick={()=>{if(item!==m)start(item,demo)}}>{item.name}</button>)}
  {stage===0&&<button className="bp-other" onClick={()=>turn(2)}>我只填技术反馈</button>}</div>
  {(stage===0||stage===2)&&<ReviewForm m={m} key={version+':'+stage} solo={stage===2&&!pair.length} role={stage===0?0:1} submit={r=>{
    if(stage===0){fill([r]);turn(1)}else if(pair.length===1){fill([...pair,r]);turn(3)}
    else {download(m.name+'-技术视角.json',encodeReview(m,1,r));turn(4)}
  }}/>}
  {stage===1&&<section className="bp-handover"><h2>现在交给技术同伴</h2><p>第一份标注已收起。第二位先独立阅读同一份回答，提交后才显示两份反馈。</p>
   <div className="br-buttons"><button className="br-primary" onClick={()=>turn(2)}>开始技术复核 <ArrowRight size={16}/></button></div></section>}
  {stage===4&&<section className="bp-handover"><h2>已请求下载技术回执</h2><p>核对下载后，可将 JSON 文件交给主持人在技术复核环节导入。</p><div className="br-buttons"><button onClick={()=>start(m)}>返回练习</button></div></section>}
  {stage===3&&<Result m={m} pair={pair} demo={demo} key={version}/>}
 </article>
}
