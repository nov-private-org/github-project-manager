import { Component, lazy, Suspense, useEffect, useState, type ComponentType, type ReactNode } from 'react';
import GlobalHeader from '../../components/GlobalHeader';
import { ChevronLeft, ExternalLink, Star } from '../icons';
import { currentApp, clearUnrelatedHandoff } from './bridge';
import {tools as board} from './catalog';
import { readStars, toggleStar } from './stars';

import './shell.css';
const apps:Record<string,ComponentType> = {
  jobs: lazy(()=>import('../apps/jobs/App')),
  resume: lazy(()=>import('../apps/resume/App')),
  campaign: lazy(()=>import('../apps/campaign/App')),
  transcript: lazy(()=>import('../apps/transcript/App')),
  vote: lazy(()=>import('../apps/vote/App')),
  prompt: lazy(()=>import('../apps/prompt/App')),
  flashcards: lazy(()=>import('../apps/flashcards/App')),
  privacy: lazy(()=>import('../apps/privacy/App')),
  speech: lazy(()=>import('../apps/speech/App')),
  compare: lazy(()=>import('../apps/compare/App')),
  minutes: lazy(()=>import('../apps/minutes/App')),
  budget: lazy(()=>import('../apps/budget/App')),
  greeting: lazy(()=>import('../apps/greeting/App')),
  inbox: lazy(()=>import('../apps/inbox/App')),
  breakeven: lazy(()=>import('../apps/breakeven/App')),
  quiz: lazy(()=>import('../apps/quiz/App')),
  valuation: lazy(()=>import('../apps/valuation/App')),
  choice: lazy(()=>import('../apps/choice/App')),
  portfolio: lazy(()=>import('../apps/portfolio/App')),
  live: lazy(()=>import('../apps/live/App')),
};
const Home = lazy(()=>import('./Home'));

class Boundary extends Component<{children:ReactNode},{error:boolean}> {
  state={error:false};
  static getDerivedStateFromError(){return {error:true}}
  render(){return this.state.error ? <section className="bol-fallback"><h2>这个页面暂时无法打开</h2>
    <button onClick={()=>location.reload()}>重新载入</button>　<a href="#/">返回产品库</a></section> : this.props.children}
}
let returnTo='#/';
function Shell(){
 const [route,setRoute]=useState(location.hash);
 const [stars,setStars]=useState(readStars);
 const slug=currentApp();
 const entry=board.find(x=>x.slug===slug);
 const Product=entry && apps[slug];
 if(!entry)returnTo=route||'#/';
 const lastLabel=returnTo.startsWith('#/sessions')?'会话列表':returnTo.startsWith('#/markets')?'生意机会':returnTo.startsWith('#/path/')?'工作流程':returnTo.startsWith('#/practice')?'面试复盘':returnTo.startsWith('#/ranking')?'成交排行':returnTo.startsWith('#/stars')?'收藏':'产品库';
 useEffect(()=>{
   const onHash=()=>{ clearUnrelatedHandoff();setRoute(location.hash);window.scrollTo(0,0); };
   const onStorage=()=>setStars(readStars());
   window.addEventListener('hashchange',onHash);
   window.addEventListener('storage',onStorage);
   return ()=>{window.removeEventListener('hashchange',onHash);window.removeEventListener('storage',onStorage)};
 },[]);
 useEffect(()=>{document.title=entry ? entry.name+' · 蓝海工作台 · GPM':'蓝海工作台 · GPM'},[entry]);
 const star=(s:string)=>setStars(toggleStar(stars,s));
 return <Boundary key={entry?.slug || 'library'}><Suspense fallback={<div className="bol-fallback" role="status">正在打开…</div>}>
   {entry ? <>
    <nav className="bol-top" aria-label="工作台导航">
     <a href={returnTo} className="bol-back"><ChevronLeft size={18}/>{lastLabel}</a>
     <span>{entry.name}</span>
     <a className="bol-origin" href={'/radar?run='+entry.slug+'#runs'}>执行详情 <ExternalLink size={14}/></a>
     <a className="bol-origin bol-source"  href={entry.link} target="_blank" rel="noreferrer">看板原任务 <ExternalLink size={14}/></a>
     <button aria-label={stars.includes(slug)?'取消收藏':'收藏'} aria-pressed={stars.includes(slug)} onClick={()=>star(slug)}><Star size={18} fill={stars.includes(slug)?'currentColor':'none'}/></button>
    </nav>
    {Product ? <Product/> : <section className="bol-fallback"><h2>{entry.name}</h2>{entry.brief}<p>正在开发中</p></section>}
   </> : <Home route={route} stars={stars} star={star} available={Object.keys(apps)}/>}
 </Suspense></Boundary>
}
export default function BlueWorkspace(){
  return <><GlobalHeader current="blue"/><div className="gpm-blue"><Shell/></div></>;
}
