import {useEffect, useState} from 'react'
import {ArrowRight, BookOpen, CheckCircle2, ChevronLeft, ChevronRight, CircleX, FileText, List, PencilLine, RotateCcw, RotateCw, Sparkle} from '../../icons'
import {Editor, Modal} from './Panels'
import {itemKey, day, grade, intervals, labels, submit, type Deck, type Item, type Mode} from './model'
import s from './style.module.css'

function Landscape(){
  return <svg className={s.land} aria-hidden="true" viewBox="0 0 800 190" fill="none" preserveAspectRatio="none">
    <circle cx="665" cy="92" r="38" fill="#ffe1af"/>
    <path d="M0 94 Q60 80 140 129 T350 162 Q450 157 590 100 T800 98 V190 H0" fill="#dedcff"/>
    <path d="M0 120 Q70 104 184 153 T390 173 Q485 122 570 138 T715 95 T800 50 V190 H0" fill="#c8c3ff"/>
    <path d="M0 136 Q60 115 190 165 T460 174 Q520 139 616 154 T800 87 V190 H0" fill="#aaa3f7"/>
    {Array.from({length:10},(_,i)=><path key={i} transform={`translate(0 ${i*6})`} d="M0 141 Q70 120 188 165 T460 174 Q532 140 610 155 T800 93" stroke="white" strokeOpacity=".5"/>)}
  </svg>
}
function waitTime(ms:number){return ms<day?'10 分钟':+(ms/day).toFixed(1)+' 天'}
export function Study({deck,mode,change,initialLine}:{deck:Deck;mode:Mode;change:(i:Item,action?:Mode)=>void;initialLine?:number}){
  const cards=mode==='card'
  const [dueOnly,setDueOnly]=useState(cards)
  const build=(due:boolean)=>deck.items.filter(i=>!due || i.due<=Date.now()).map(itemKey)
  const [lines,setLines]=useState(()=>build(dueOnly))
  const [index,setIndex]=useState(()=>Math.max(0,lines.indexOf(initialLine||0)))
  const [flipped,setFlipped]=useState(false)
  const [input,setInput]=useState('')
  const [result,setResult]=useState<boolean|null>(null)
  const [panel,setPanel]=useState<'edit'|'source'|'list'|null>(null)
  const [done,setDone]=useState<Record<number,boolean>>({})
  const byLine=new Map(deck.items.map(i=>[itemKey(i),i]))
  const item=byLine.get(lines[index])
  const pair=item?.[mode]
  function move(n:number){
    setIndex(n);setFlipped(false);setInput('');setResult(null);setPanel(null)
  }
  function restart(due:boolean){
    setDueOnly(due);setLines(build(due));setDone({});move(0)
  }
  function advance(completed:Record<number,boolean>){
    let n=lines.findIndex((line,j)=>j>index && !(line in completed))
    if(n<0)n=lines.findIndex(line=>!(line in completed))
    move(n<0?lines.length:n)
  }
  function rate(n:number){
    if(!item)return
    change(grade(item,n),mode)
    const next={...done,[itemKey(item)]:true}
    setDone(next);advance(next)
  }
  function check(){
    if(!item || !input.trim())return
    const updated=submit(item,input)
    change(updated,mode)
    setResult(!updated.wrong)
    setDone({...done,[itemKey(item)]:!updated.wrong})
  }
  useEffect(()=>{
    function key(e:KeyboardEvent){
      if(!cards || !item || panel || document.querySelector('dialog[open]') || e.repeat || e.metaKey || e.ctrlKey || e.altKey)return
      if(e.code==='Space' && !(e.target instanceof HTMLButtonElement)){e.preventDefault();setFlipped(v=>!v)}
      if(flipped && /^[1-4]$/.test(e.key))rate(Number(e.key)-1)
    }
    window.addEventListener('keydown',key)
    return ()=>window.removeEventListener('keydown',key)
  })
  const count=Object.keys(done).length
  if(!item || !pair)return <section className={s.empty}>
    <CheckCircle2/><h2>{count?'本轮完成':'暂无到期卡片'}</h2>
    <p>{cards?`已评分 ${count} 张 · 下次到期 ${new Date(Math.min(...deck.items.map(i=>i.due))).toLocaleString()}`:`答对 ${Object.values(done).filter(Boolean).length} / ${count} 题`}</p>
    <button className={s.primary} onClick={()=>restart(false)}><RotateCcw/>再练全部</button>
    {cards && <button onClick={()=>restart(true)}>检查到期卡片</button>}
  </section>
  return <section className={s.study}>
    <div className={s.row}>
      <div className={s.group}>
        {cards?<select aria-label="复习范围" value={dueOnly?'due':'all'} onChange={e=>restart(e.target.value==='due')}>
          <option value="due">到期与新卡</option><option value="all">全部闪卡</option>
        </select>:<strong>{item.blank?'补全原句':'看释义，写术语'}</strong>}
        <span className={s.counter}>{index+1} / {lines.length}</span>
      </div>
      <div className={s.group}>
        <button onClick={()=>setPanel('list')}><List/>目录</button>
        <button onClick={()=>setPanel('edit')}><PencilLine/>校对</button>
      </div>
    </div>
    <div className={s.track}><div style={{width:((index+1)/lines.length*100)+'%'}}/></div>
    {cards?<div className={s.stack}>
      <button className={s.face} data-back={flipped} onClick={()=>setFlipped(!flipped)}>
        <Landscape/>
        <span className={s.corner}><Sparkle/>{item.blank?(flipped?'背面 · 原词':'正面 · 原文挖空'):(flipped?'背面 · 释义':'正面 · 术语')}</span>
        <span className={s.term}>{flipped?pair.a:pair.q}</span>
        <span className={s.hint}><RotateCw/>{flipped?'返回正面':'点击翻面'}</span>
      </button>
    </div>:<form className={s.question} onSubmit={e=>{e.preventDefault();if(result===null)check();else advance(done)}}>
      <small>填空题 · 本地规则生成</small>
      <h3>{pair.q}</h3>
      <input autoComplete="off" aria-label="你的答案" placeholder={item.blank?'输入原词':'输入术语'} value={input} disabled={result!==null} onChange={e=>setInput(e.target.value)}/>
      {result===null?<small>按文本匹配，忽略首尾空格、大小写与全半角差异。</small>:
        <div role="status" className={s.feedback} data-ok={result}>{result?<CheckCircle2/>:<CircleX/>}{result?'回答正确':'已记入错题本'} · 参考答案：{pair.a}</div>}
      <button className={s.primary} disabled={!input.trim()}>{result===null?'提交答案':'继续'}<ArrowRight/></button>
    </form>}
    {cards && (flipped?<div className={s.ratings}>{intervals(item).map((t,n)=>
      <button key={n} onClick={()=>rate(n)}><b>{labels[n]}</b><span>{waitTime(t)}</span></button>)}</div>:
      <div className={s.controls}>
        <button aria-label="上一张" disabled={!index} onClick={()=>move(index-1)}><ChevronLeft/></button>
        <button className={s.primary} onClick={()=>setFlipped(true)}>显示答案 <kbd>空格</kbd></button>
        <button aria-label="下一张" disabled={index===lines.length-1} onClick={()=>move(index+1)}><ChevronRight/></button>
      </div>)}
    <div className={s.source}>
      <button onClick={()=>setPanel('source')}><FileText/>查看讲义 · 第 {item.line} 行<ChevronRight/></button>
      <small>{cards?'规则提取 · 已评分 '+count+' 张':'已答 '+count+' 题'}</small>
    </div>
    {panel==='source' && <Modal title={deck.title} close={()=>setPanel(null)}>
      <small>完整讲义 · 已标出当前出处</small>
      <div className={s.lines}>{deck.source.split('\n').map((t,n)=><div key={n} data-active={n+1===item.line} ref={el=>{if(el && n+1===item.line)requestAnimationFrame(()=>el.scrollIntoView({block:'center'}))}}><small>{n+1}</small>{n+1===item.line && item.blank ? <>{t.slice(0,item.blank.column)}<mark>{t.slice(item.blank.column,item.blank.column+item.blank.length)}</mark>{t.slice(item.blank.column+item.blank.length)}</>:t}</div>)}</div>
    </Modal>}
    {panel==='list' && <Modal title={cards?'闪卡目录':'测验目录'} close={()=>setPanel(null)}>
      {lines.map((l,n)=><button key={l} className={s.entry} aria-current={n===index} onClick={()=>move(n)}><BookOpen/>{n+1}. {byLine.get(l)?.[mode].q}{l in done&&<CheckCircle2/>}</button>)}
    </Modal>}
    {panel==='edit' && <Editor item={item} source={deck.source} mode={mode} close={()=>setPanel(null)} save={updated=>{change(updated);move(index)}}/>}
  </section>
}
