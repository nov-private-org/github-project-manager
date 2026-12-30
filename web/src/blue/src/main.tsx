import { Component, lazy, Suspense, useEffect, useState, type ComponentType, type ReactNode } from 'react';
import GlobalHeader from '../../components/GlobalHeader';
import { ChevronLeft, ExternalLink } from '../icons';
import { currentApp, clearUnrelatedHandoff } from './bridge';
import {tools as board} from './catalog';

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
    <button onClick={()=>location.reload()}>重新载入</button>　<a href="#/">返回产品排行</a></section> : this.props.children}
}
let returnTo='#/';
function Shell(){
 const [route,setRoute]=useState(location.hash);
 const slug=currentApp();
 const entry=board.find(x=>x.slug===slug);
 const Product=entry && apps[slug];
 if(!entry)returnTo=route||'#/';
 const lastLabel=returnTo.startsWith('#/app/media21')?'自媒体孵化':/^#\/(runs|sessions)/.test(returnTo)?'执行监控':returnTo.startsWith('#/markets')?'生意机会':returnTo.startsWith('#/path/')?'工作流程':returnTo.startsWith('#/practice')?'面试复盘':returnTo.startsWith('#/ranking')?'成交排行':'产品排行';
 useEffect(()=>{
   const onHash=()=>{ clearUnrelatedHandoff();setRoute(location.hash);window.scrollTo(0,0); };
   window.addEventListener('hashchange',onHash);
   return ()=>{window.removeEventListener('hashchange',onHash)};
 },[]);
 useEffect(()=>{document.title=entry ? entry.name+' · 蓝海工作台 · GPM':slug==='media21'?'今天发什么 · 自媒体孵化 · GPM':'蓝海工作台 · GPM'},[entry,slug]);
 return <Boundary key={entry?.slug || 'library'}><Suspense fallback={<div className="bol-fallback" role="status">正在打开…</div>}>
   {entry ? <>
    <nav className="bol-top" aria-label="工作台导航">
     <a href={returnTo} className="bol-back"><ChevronLeft size={18}/>{lastLabel}</a>
     <span>{entry.name}</span>
     <a className="bol-origin" href={'#/runs?run='+entry.slug}>执行详情</a>
     <a className="bol-origin bol-source"  href={entry.link} target="_blank" rel="noreferrer">看板原任务 <ExternalLink size={14}/></a>
    </nav>
    {Product ? <Product/> : <section className="bol-fallback"><h2>{entry.name}</h2>{entry.brief}<p>正在开发中</p></section>}
   </> : <Home route={route}/>}
 </Suspense></Boundary>
}
export default function BlueWorkspace(){
  return <><GlobalHeader current="blue"/><div className="gpm-blue"><Shell/></div></>;
}
