import {useState} from 'react'
import {Download,FileUp} from '../../icons'
import {maxBytes,readSurvey,readReply,reply,survey,type Survey} from './exchange'
import type {Deck} from './decks'

type Props={
 deck?:Deck
 source:Survey|null
 person:number
 choices:number[]
 begin:(s:Survey,person:number)=>void
 reveal:(answers:number[])=>void
}

function download(data:object,name:string){
 const link=document.createElement('a')
 const url=URL.createObjectURL(new Blob([JSON.stringify(data)],{type:'application/json'}))
 link.href=url
 link.download=name+'.json'
 link.click()
 setTimeout(()=>URL.revokeObjectURL(url),30000)
}

export function Exchange({deck,source,person,choices,begin,reveal}:Props){
 const [error,setError]=useState('')
 const [busy,setBusy]=useState(false)
 const [consent,agree]=useState(false)
 const [incoming,setIncoming]=useState<Survey|null>(null)
 const [returned,setReturned]=useState<number[]|null>(null)
 const [done,mark]=useState(false)
 function report(e:unknown){setError(e instanceof Error?e.message:'文件操作失败，请重试。')}
 async function read(file:File){
  setBusy(true);setError('');setIncoming(null);setReturned(null);agree(false)
  try{
   if(file.size>maxBytes)throw Error('文件超过 32 KB。')
   const text=new TextDecoder('utf-8',{fatal:true}).decode(await file.arrayBuffer())
   if(source)setReturned(readReply(text,source).answers)
   else setIncoming(readSurvey(text))
  }catch(e){report(e)}
  finally{setBusy(false)}
 }
 function save(){
  if(!source)return
  try{
   download(person?reply(source,choices,consent):source,(person?'答卷-B-':'问卷-')+source.round.slice(0,8))
   mark(true);setError('')
  }catch(e){report(e)}
 }
 const upload=<label className="upload"><FileUp/>{source?'导入 B 的答卷':'导入问卷'}
  <input type="file" disabled={busy} accept=".json,application/json" onChange={e=>{
   const file=e.target.files?.[0]
   e.target.value=''
   if(file)void read(file)
  }}/></label>
 const approval=<label className="save"><input type="checkbox" checked={consent} onChange={e=>agree(e.target.checked)}/>
 {person?'我是成年人，自愿将我的选择交给 A 查看和对照。':'我是成年人，已与 B 确认双方自愿，同意查看对照。'}</label>
 return <section className="panel exchange">
  <h2>{!source?'异地双人问答':person?'把答卷交给 A':'等待 B 回答'}</h2>
  <p>仅限成年人自愿交流。JSON 文件为明文，可被阅读和修改，不防作弊。请自行传递给信任的人，用后删除。</p>
  {source&&<strong>{source.deck.name} · {source.deck.questions.length} 题 · 编号 {source.round.slice(0,8)}</strong>}
  {!source?<><h3>我来发起</h3>
   <p>先独立答完，再导出不含答案的问卷。对方也需打开默契问答。</p>
   {deck?<button disabled={busy} className="primary" onClick={()=>{
    try{begin(survey(deck,crypto.randomUUID()),0)}catch(e){report(e)}
   }}>用「{deck.name}」发起</button>:<p>请先返回新建题组。</p>}
   <h3>我有问卷文件</h3>{upload}
   {incoming&&<><p>{incoming.deck.name} · {incoming.deck.questions.length} 题 · 编号 {incoming.round.slice(0,8)}</p>
    <button className="primary" onClick={()=>begin(incoming,1)}>我是 B，独立答题</button>
    <button onClick={()=>begin(incoming,0)}>我是 A，重新作答后导回答卷</button></>}
  </>:person?<><p>答卷含原题、你的选择和同意标记。只有 A 导入后能在应用里看到对照。</p>
   {approval}<button className="primary" disabled={!consent} onClick={save}><Download/>导出我的答卷</button>
   {done&&<p role="status">请检查下载目录，确认文件已保存后再退出。</p>}
  </>:<><p>问卷只含编号和题组。请保留此页面，刷新后需导入原问卷重新作答。</p>
   <button onClick={save}><Download/>导出问卷</button>
   <h3>收到答卷后</h3>{upload}
   {returned&&<><p>题组和编号匹配，答卷已标记同意。</p>{approval}
    <button className="primary" disabled={!consent} onClick={()=>{if(consent)reveal(returned)}}>查看双方对照</button></>}
  </>}
  {error&&<p role="alert">{error}</p>}
 </section>
}
