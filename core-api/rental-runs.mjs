import fs from 'node:fs';
import path from 'node:path';
import {collect, sources, regions} from './rental-collect.mjs';
import {webSearch} from '../web/src/components/shop/search-web.mjs';
import {request} from '../web/src/components/shop/search.mjs';

// Anonymous only. Never inherit a paid shop credential or retry on a different account.
export function publicSearch(query,domain,fetcher=fetch) {
  return webSearch({id:'exa'},query,[domain],null,(...args)=>request(fetcher,...args));
}

export function createRunner(dir, search=(q,d)=>publicSearch(q,d), provider='Exa 匿名公开索引') {
  const file=path.join(dir,'rental-runs.json');
  let active=null, error=null;
  function history() {
    try {return JSON.parse(fs.readFileSync(file,'utf8'));}
    catch(e) {if(e.code==='ENOENT') return []; throw e;}
  }
  function state() {
    return {active,error,limit:sources.length*regions.length,runs:history()};
  }
  function start(batch=null) {
    if (active) return false;
    const previous=history();
    active={started:new Date().toISOString(),done:0};
    error=null;
    const input=batch ? {provider:'外部检索导入',search:async(_,d,r)=>batch[d+r]} : {search,provider};
    collect({...input,history:previous,progress:done=>{active.done=done;}})
      .then(run=>{
        fs.mkdirSync(dir,{recursive:true,mode:0o700});
        const tmp=file+'.'+process.pid+'.tmp';
        fs.writeFileSync(tmp,JSON.stringify([run,...previous].slice(0,20)),{mode:0o600});
        fs.renameSync(tmp,file);
      }).catch(()=>{error='采集或保存失败，未替换历史记录';}).finally(()=>{active=null;});
    return true;
  }
  return {state,start};
}

let runner;
export async function handleRuns(req,res,dir,trusted,json) {
  if (!trusted || req.headers['x-repo-board']!=='1' || req.headers.authorization?.match(/^Bearer\s/i)
      || req.headers['sec-fetch-site']==='cross-site') return json(res,{error:'仅限工作台用户'},403);
  res.setHeader('Cache-Control','private, no-store');
  runner ??= createRunner(dir);
  if (req.method==='GET') return json(res,runner.state());
  if (req.method!=='POST') return json(res,{error:'仅支持 GET / POST'},405);
  let batch=null;
  if (req.headers['content-type']?.startsWith('application/json')) {
    try {
      const chunks=[];
      let size=0;
      for await (const c of req) {
        size+=c.length;
        if (size>4*1024*1024) return json(res,{error:'导入文件超过4MB'},413);
        chunks.push(c);
      }
      batch=JSON.parse(Buffer.concat(chunks).toString());
      const keys=new Set(sources.flatMap(([,d])=>regions.map(r=>d+r)));
      if (!batch || !Object.keys(batch).length || Object.entries(batch).some(([k,v])=>
          !keys.has(k) || !Array.isArray(v) || v.length>12 || v.some(item=>
            typeof item?.url!=='string' || typeof item.text!=='string' || typeof item.title!=='string'))) {
        throw Error('format');
      }
    } catch {return json(res,{error:'导入格式错误，请检查平台、城市和结果结构'},400);}
  }
  if (!runner.start(batch)) return json(res,{error:'已有采集任务正在执行'},409);
  return json(res,{ok:true},202);
}
