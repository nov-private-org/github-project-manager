import { useEffect, useEffectEvent, useRef, useState } from 'react';
import { problem, readLocal, RequestError, send, slot, storeLocal, type Channel, type Copy, type Edit } from './model';

function same(a:Copy,b:Copy) {
  return a.title===b.title && a.body===b.body && a.cover?.tone===b.cover?.tone &&
    a.cover?.h===b.cover?.h && a.cover?.sub===b.cover?.sub;
}
function recover(key:string,remote:Edit):Edit {
  try {
    const cache=JSON.parse(readLocal(key)||'null');
    if (cache && Number.isInteger(cache.rev) && typeof cache.title==='string' &&
      typeof cache.body==='string' && !same(cache,remote)) return cache;
  } catch { /* Use the server copy if browser storage was cleared. */ }
  return remote;
}

// Mounted once per [draft, platform, variant]. A single writer drains changes in
// order. Navigating away flushes the latest value, including edits made in flight.
export function useQuickEdit(id:string,platform:Channel,version:number,remote:Edit,
  committed:(key:string,edit:Edit)=>void,refresh:()=>void) {
  const key=slot(platform,version);
  const backup='gpm:quick:pending:v1:'+id+':'+key;
  const [value,setValue]=useState(()=>recover(backup,remote));
  const draft=useRef(value),server=useRef(remote),dirty=useRef(value!==remote);
  const [conflict,setConflict]=useState(value.rev!==remote.rev);
  const [status,setStatus]=useState(value!==remote?'本机有待同步修改':remote.rev?'已同步至 GPM':'原稿已存入 GPM');
  const [error,setError]=useState('');
  const inflight=useRef<Promise<Edit|null>|null>(null);
  const timer=useRef<number|undefined>(undefined);
  const active=useRef(true);
  const blocked=useRef(conflict);
  const callbacks=useRef({committed,refresh});
  useEffect(()=>{callbacks.current={committed,refresh};},[committed,refresh]);

  function warnConflict(){
    blocked.current=true;
    if(active.current){setConflict(true);setError('另一端也改过这篇。选择版本前，本机文字会保留。');}
  }
  function flush(force=false):Promise<Edit|null> {
    window.clearTimeout(timer.current);
    if (blocked.current) return Promise.resolve(null);
    if (inflight.current) return inflight.current;
    if(!dirty.current && !(force && server.current.rev===0)) return Promise.resolve(server.current);
    const drain=async()=>{
      if (active.current){setStatus('正在保存…');setError('');}
      try {
        do {
          const writing=draft.current;
          const result=await send<{edit:Edit}>({action:'edit',id,platform,version,
            title:writing.title,body:writing.body,cover:writing.cover,rev:server.current.rev},true);
          const saved=result.edit;
          server.current=saved;
          dirty.current=draft.current!==writing;
          // Never erase a newer recovery copy created after this component unmounted.
          if (dirty.current) {
            draft.current={...draft.current,rev:saved.rev};
            if(active.current)storeLocal(backup,JSON.stringify(draft.current));
          } else {
            draft.current=saved;
            const local=recover(backup,saved);
            if (local===saved) storeLocal(backup,null);
          }
          callbacks.current.committed(key,saved);
        } while(dirty.current);
        if (active.current){setValue(draft.current);setStatus('已同步至 GPM');}
        return server.current;
      } catch(e) {
        if (e instanceof RequestError && e.status===409){
          warnConflict();
          if(active.current)callbacks.current.refresh();
        } else if (active.current) {
          setStatus('未同步');setError(problem(e));
        }
        return null;
      } finally {inflight.current=null;}
    };
    inflight.current=drain();
    return inflight.current;
  }
  function change(patch:Partial<Copy>) {
    draft.current={...draft.current,...patch};
    setValue(draft.current);
    dirty.current=true;
    const ok=storeLocal(backup,JSON.stringify(draft.current));
    setStatus(ok?'本机已暂存':'本机暂存失败，请勿离开');
    window.clearTimeout(timer.current);
    if (!blocked.current) timer.current=window.setTimeout(()=>void flush(),650);
  }
  function resolve(useMine:boolean) {
    window.clearTimeout(timer.current);
    blocked.current=false;setConflict(false);setError('');
    server.current=remote;
    if (useMine) {
      draft.current={...draft.current,rev:remote.rev};
      dirty.current=true;
      void flush();
    } else {
      draft.current=remote;dirty.current=false;
      storeLocal(backup,null);setValue(remote);setStatus('已采用另一端的版本');
    }
  }

  useEffect(()=>{
    if (remote.rev<=server.current.rev || inflight.current) return;
    if (dirty.current && !same(draft.current,remote)) {warnConflict();return;}
    draft.current=server.current=remote;dirty.current=false;
    storeLocal(backup,null);setValue(remote);setStatus('已同步另一端的修改');
  },[remote,backup]);
  const savePending=useEffectEvent(()=>{if (dirty.current) void flush();});
  useEffect(()=>{
    active.current=true;
    const save=()=>savePending();
    const hide=()=>{if (document.visibilityState==='hidden')save();};
    if (dirty.current&&!blocked.current) timer.current=window.setTimeout(save,650);
    document.addEventListener('visibilitychange',hide);
    window.addEventListener('pagehide',save);
    window.addEventListener('online',save);
    return ()=>{
      active.current=false;window.clearTimeout(timer.current);
      document.removeEventListener('visibilitychange',hide);
      window.removeEventListener('pagehide',save);
      window.removeEventListener('online',save);
      save();
    };
    // Parent keys each instance by topic, channel and variant.
  },[backup]);
  return {value,status,error,conflict,change,flush,resolve};
}
