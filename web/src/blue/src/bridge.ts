import { useEffect, useState } from 'react';
import apps from '../docs/board.json';
export type Handoff = {from: string; text: string; title: string};
let pending: (Handoff & {to:string}) | null = null;

export function currentApp() {
  return window.location.hash.match(/^#\/app\/([\w-]+)(?:[?/]|$)/)?.[1] ?? '';
}

// Deliberately memory-only. Documents should never appear in URLs or survive a page reload.
export function sendTo(to: string, title: string, text: string) {
  if (!apps.some(a=>a.slug===to) || !text.trim() || to===currentApp()) return false;
  pending={from:currentApp()||'home', title, text, to};
  if(location.pathname==='/blue'||location.pathname==='/blue/')window.location.hash='/app/'+to;
  else{
    history.pushState(null,'','/blue#/app/'+to);
    window.dispatchEvent(new PopStateEvent('popstate'));
    window.scrollTo(0,0);
  }
  return true;
}

export function clearUnrelatedHandoff() {
  if (pending && pending.to!==currentApp()) pending=null;
}
export function useHandoff(): Handoff|null {
  const [value] = useState<Handoff|null>(()=> pending && pending.to===currentApp()
    ? {from:pending.from, title:pending.title, text:pending.text} : null);
  useEffect(()=>{ if(pending?.to===currentApp())pending=null; },[]);
  return value;
}
