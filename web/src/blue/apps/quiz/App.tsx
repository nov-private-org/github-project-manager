import {useState,useEffect} from 'react'
import {Heart,UsersRound,UserRound,Coffee,MoonStar,Plus,Settings2,ArrowRight,ArrowLeft,ShieldCheck,Check,EyeOff,PencilLine,Trash2,RotateCcw,Download,Clock3,Layers3,MessagesSquare,BookHeart} from '../../icons'
import {samples,load,key,valid,limits,type Deck,type Question} from './decks'
import {Birds} from './Birds'
import {Exchange} from './ExchangePanel'
import type {Survey} from './exchange'
import './quiz.css'

const blank=():Question=>['','','','']
const icons=[Heart,Coffee,MoonStar]
type Stage='exchange'|'home'|'manage'|'edit'|'play'|'pass'|'ready'|'result'
export default function App(){
 const [initial]=useState(load)
 const [list,setList]=useState(initial.list)
 const [saved,setSaved]=useState(initial.saved)
 const [error,warn]=useState(initial.error)
 const [index,pick]=useState(0)
 const [duo,mode]=useState(true)
 const [stage,show]=useState<Stage>('home')
 const [draft,edit]=useState<Deck>({name:'',questions:[blank()]})
 const duplicate=list.some((d,i)=>i!==index && d.name.trim()===draft.name.trim())
 const [person,turn]=useState(0)
 const [pos,move]=useState(0)
 const [answers,fill]=useState<number[][]>([[],[]])
 const [hidden,cover]=useState(false)
 const [filter,view]=useState('全部')
 const [preview,card]=useState('')
 const [source,setSource]=useState<Survey|null>(null)
 const deck=source?.deck??list[index]
 const qs=deck?.questions??[]
 const q=qs[pos]
 const a=answers[person][pos]
 const answered=qs.filter((_,i)=>answers[0][i]&&(!duo||answers[1][i])).length
 const same=qs.filter((_,i)=>answers[0][i]&&answers[0][i]===answers[1][i]).length
 const summary=duo?'共同作答 '+answered+' 题 · 相同 '+same+' 题':'已回答 '+answered+' 题 · 跳过 '+(qs.length-answered)+' 题'
 useEffect(()=>{
  if(stage==='home'){
   const el=document.querySelector<HTMLElement>('.bolQuiz .choices [aria-pressed=true]')
   if(el?.parentElement){
    const box=el.parentElement
    box.scrollLeft=el.offsetLeft-box.offsetLeft-6
    box.scrollTop=el.offsetTop-box.offsetTop-6
   }
  }
 },[stage,index])
 useEffect(()=>{window.scrollTo(0,0)},[stage,pos])
 useEffect(()=>{
  function hide(){if(document.hidden && ['play','result'].includes(stage))cover(true)}
  document.addEventListener('visibilitychange',hide)
  return ()=>document.removeEventListener('visibilitychange',hide)
 },[stage])
 function reset(){
  setSource(null);turn(0);move(0);fill([[],[]]);view('全部');cover(false);card('');show('home')
 }
 function update(next:Deck[],remember=saved,clear=false){
  try{
   if(remember)localStorage.setItem(key,JSON.stringify(next))
   else if(saved||clear)localStorage.removeItem(key)
  }catch{warn('本机存储不可用，操作未保存。请检查浏览器权限或空间。');return false}
  warn('')
  setList(next);setSaved(remember);pick(0);return true
 }
 function editor(i:number){
  edit(list[i]??{name:'',questions:[blank()]});pick(i);show('edit')
 }
 function choose(n:number){
  const next=answers.map(row=>row.slice())
  next[person][pos]=n;fill(next)
 }
 function advance(){
  if(pos+1<qs.length)move(pos+1)
  else if(source)show('exchange')
  else if(!duo)show('result')
  else if(!person){turn(1);move(0);show('pass')}
  else show('ready')
 }
 function exportCard(){
  try{
   const canvas=document.createElement('canvas')
   canvas.width=1080;canvas.height=1080
   const ctx=canvas.getContext('2d')!
   ctx.fillStyle='#fff0e6';ctx.fillRect(0,0,1080,1080)
   ctx.strokeStyle='#e58e76';ctx.lineWidth=3;ctx.setLineDash([12,10]);ctx.strokeRect(42,42,996,996)
   ctx.textAlign='center'
   function line(s:string,y:number,size:number,color='#392932'){
    ctx.fillStyle=color;ctx.font='bold '+size+'px sans-serif';ctx.fillText(s,540,y,920)
   }
   line('默 契 问 答',180,44)
   line('♥',380,145,'#e45052')
   line(duo?'今天，我们一起聊了聊':'今天，听听自己的答案',530,65)
   line(summary,660,52)
   line('下次想聊什么？',880,40,'#936353')
   card(canvas.toDataURL('image/png'))
  }catch{warn('图片生成失败，请允许浏览器使用画布后重试。')}
 }
 const back=(label:string,act:()=>void)=><button className="link" onClick={act}><ArrowLeft/>{label}</button>
 const add=<button className="add" disabled={list.length>=30} onClick={()=>editor(list.length)}><Plus/>{list.length>=30?'已达 30 组上限':'新建题组'}</button>
 const start=<button className="primary" onClick={()=>show('play')}>开始{duo?'双人':'个人'}答题<ArrowRight/></button>
 const quit=()=>{if(confirm('退出将清空本轮所有答案，确认退出？'))reset()}
 return <main className="bolQuiz"><div className="wrap">
 <header><h1><span><MessagesSquare/></span>默契问答</h1>
 {stage==='home'?<button onClick={()=>show('manage')}><Settings2/>题组管理</button>:
 stage==='exchange'&&!source?back('返回',reset):stage==='manage'?back('返回',reset):stage==='edit'?back('取消编辑',()=>{if(confirm('放弃本次编辑？'))reset()}):
 <button onClick={stage==='result'?reset:quit}><RotateCcw/>{stage==='result'?'清空并重来':'退出本轮'}</button>}</header>
 {error&&<p role="alert">{error}</p>}
 {stage==='home'&&<div className="desk">
 <section className="controls">
 <h2>答题模式</h2>
 <div className="modes">{[true,false].map(d=><button key={String(d)} aria-pressed={duo===d} onClick={()=>mode(d)}>{d?<UsersRound/>:<UserRound/>}{d?'双人轮流':'个人作答'}</button>)}</div>
 <button className="remote" onClick={()=>show('exchange')}>异地双人 · 发起或导入问卷<ArrowRight/></button>
 <h2>选择题组 <small>{list.length}</small></h2>
 <div className="choices">{list.map((item,i)=>{
 const n=samples.findIndex(s=>s.name===item.name)
 const Icon=icons[n]??BookHeart
 return <button key={i} aria-pressed={index===i} onClick={()=>pick(i)}><span className={'tile c'+n}><Icon/></span><span>{item.name}<small>{item.questions.length} 道题</small></span>{i===index&&<Check/>}</button>
 })}{add}</div></section>
 {deck?<section className="post">
 <div className="paper">
 <div className="meta"><span><Layers3/>{qs.length} 道题</span><span><Clock3/>约 {Math.ceil(qs.length*(duo ? 0.6 : 0.3))} 分钟</span></div>
 <div className="birds"><Birds/></div>
 <h2>{deck.name}</h2>
 <p>「{qs[0][0]}」</p>
 </div>
 <p>{duo?'共用一台设备，各自答完再一起揭晓。':'按自己的喜好选择，答完回看偏好和谈话建议。'}</p>{start}</section>:
 <section className="panel center"><Birds/><h2>还没有题组</h2><p>新建一组问题，或恢复三个示例题组。</p><button onClick={()=>update(samples)}>恢复示例</button></section>}
 </div>}
 {stage==='exchange'&&<Exchange deck={deck} source={source} choices={answers[person]} person={person}
  begin={(s,n)=>{setSource(s);turn(n);mode(true);show('play')}}
  reveal={row=>{fill([answers[0],row]);show('result')}}/>}
 {stage==='manage'&&<section className="panel">
 <h2>题组管理</h2>
 <label className="save"><input type="checkbox" checked={saved} onChange={()=>{if(confirm(saved?'删除本机保存的题组？当前页面仍可使用。':'将全部题组明文保存在此浏览器？共用设备的其他人也能查看。'))update(list,!saved)}}/>在本机保存题组（不含答卷）</label>
 <p>{saved?'后续修改自动保存在此浏览器。':'刷新或离开后，未保存的修改会丢失。'}</p>
 {list.map((item,i)=><div className="row" key={i}><strong>{item.name}</strong>
 <button onClick={()=>editor(i)}><PencilLine/>编辑</button>
 <button aria-label={'删除'+item.name} onClick={()=>{if(confirm('删除题组「'+item.name+'」？'))update(list.filter((_,j)=>i!==j))}}><Trash2/></button></div>)}
 {add}
 <div className="row"><button onClick={()=>{if(confirm('用示例替换所有题组？自定义内容将丢失。'))update(samples)}}>重置为示例</button>
 <button onClick={()=>{if(confirm('清空所有题组及本机记录？关闭保存后刷新会重新载入示例。'))update([],false,true)}}>全部清除</button></div>
 </section>}
 {stage==='edit'&&<section className="panel">
 <h2>{deck?'编辑':'新建'}题组</h2><p>{saved?'完成后保存到本机。':'仅本次有效，可在题组管理开启本机保存。'}</p>
 <label>题组名称<input maxLength={18} value={draft.name} onChange={e=>edit({...draft,name:e.target.value})}/></label>
 {draft.questions.map((item,i)=><div className="fields" key={i}>
 <div className="row"><strong>第 {i+1} 题</strong><button disabled={draft.questions.length===1} onClick={()=>edit({...draft,questions:draft.questions.filter((_,j)=>i!==j)})}><Trash2/>移除</button></div>
 {item.map((v,k)=><label key={k}>{['问题','选项 A','选项 B','谈话建议'][k]}<input value={v} maxLength={limits[k]} onChange={e=>{
 const questions=draft.questions.slice();questions[i]=[...item];questions[i][k]=e.target.value;edit({...draft,questions})
 }}/></label>)}</div>)}
 <button className="add" disabled={draft.questions.length>=20} onClick={()=>edit({...draft,questions:[...draft.questions,blank()]})}><Plus/>添加问题（{draft.questions.length}/20）</button>
 {duplicate&&<p role="alert">题组名称已存在，请换个名称。</p>}
 {!valid(draft)&&<p>请填写所有字段，两个选项需不同。</p>}
 <button className="primary" disabled={!valid(draft)||duplicate} onClick={()=>{
 const next=list.slice();next[index]={...draft,name:draft.name.trim()}
 if(update(next)){pick(index);show('home')}
 }}>完成编辑</button></section>}
 {hidden?<section className="panel center"><EyeOff/><h2>内容已遮挡</h2><button onClick={()=>cover(false)}>继续查看</button></section>:
 stage==='play'?<section className="panel">
 <div className="row"><strong>{duo?'答题人 '+(person?'B':'A'):'个人作答'} · {deck.name}</strong><button onClick={()=>cover(true)}><EyeOff/>遮挡</button></div>
 <progress value={pos+1} max={qs.length}/><p>第 {pos+1} / {qs.length} 题{duo&&pos===0&&(source?' · 不想回答可跳过，答完后自行导出。':' · 提交后双方可见，不想公开可跳过。')}</p>
 <h2>{q[0]}</h2>
 {[1,2,0].map(n=><button key={n} className={n?'option':'skip'} aria-pressed={a===n} onClick={()=>choose(n)}>{n?q[n]:'跳过此题'}{a===n&&<Check/>}</button>)}
 <div className="row"><button disabled={!pos} onClick={()=>move(pos-1)}>上一题</button>
 <button className="primary" disabled={a===undefined} onClick={advance}>{pos+1<qs.length?'下一题':duo?'提交并隐藏':'查看结果'}<ArrowRight/></button></div></section>:
 stage==='pass'||stage==='ready'?<section className="panel center"><EyeOff/><h2>{stage==='pass'?'请把设备交给 B':'两人都已完成'}</h2><p>{stage==='pass'?'A 的答案已隐藏。请 B 独立作答。':'请两人一起查看，揭晓后双方的选择都会显示。'}</p>
 <button className="primary" onClick={()=>show(stage==='pass'?'play':'result')}>{stage==='pass'?'我是 B，开始答题':'一起揭晓'}</button></section>:
 stage==='result'&&<section className="panel">
 <h2>{duo?'我们的答案':'我的偏好'}</h2><p>{deck.name} · {summary}</p>
 <p>{!answered?'没有可比较的答案，仍可用下面的问题开启对话。':duo?'有 '+(answered-same)+' 题选择不同。可以轮流说说各自的理由。':'试着用「我喜欢……因为……」分享自己的选择。'}</p>
 <button onClick={exportCard}><Download/>生成分享卡片</button>
 {preview&&<div className="center"><img src={preview} alt={summary}/><a download="默契问答.png" href={preview}>下载 PNG（仅含统计）</a></div>}
 {duo&&<div className="tabs">{['全部','不同','相同','跳过'].map(f=><button key={f} aria-pressed={filter===f} onClick={()=>view(f)}>{f}</button>)}</div>}
 <div className="results">{qs.map((item,i)=>{
 const x=answers[0][i],y=answers[1][i]
 const label=!x||!y?'跳过':x===y?'相同':'不同'
 return filter==='全部'||label===filter?<article key={i}><strong>{i+1}. {item[0]}</strong>{duo&&<small>{label}</small>}
 <p>{duo?'A':'我'} · {x?item[x]:'已跳过'}{duo&&<><br/>B · {y?item[y]:'已跳过'}</>}</p>
 <div>聊一聊 · {item[3]}</div></article>:null
 })}</div><button className="primary" onClick={reset}>结束并清空答案</button></section>}
 <footer><ShieldCheck/>仅供成年人自愿交流 · 不作心理诊断 · 页面答案刷新即清空</footer>
 </div></main>
}
