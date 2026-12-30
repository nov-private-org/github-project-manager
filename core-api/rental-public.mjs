// Fixed HTTPS entry points only. Never follow result links, redirects, or execute page JS.
import fs from 'node:fs';
import path from 'node:path';
import {setTimeout as sleep} from 'node:timers/promises';
import {webSearch} from '../web/src/components/shop/search-web.mjs';
import {request} from '../web/src/components/shop/search.mjs';

const cities=['新塘租房','惠州租房'];
const entries={
  'ke.com':['gz.zu.ke.com/zufang/xintang/','hui.zu.ke.com/zufang/'],
  'lianjia.com':['gz.lianjia.com/zufang/xintang/','hui.lianjia.com/zufang/'],
  'anjuke.com':['gz.zu.anjuke.com/fangyuan/xintang/','m.anjuke.com/hui/rent/'],
  '58.com':['gz.58.com/xintang/zufang/','huizhou.58.com/zufang/'],
  'fang.com':['zu.fang.com/gz/','zu.fang.com/huizhou/'],
  'leyoujia.com':['guangzhou.leyoujia.com/zf/','huizhou.leyoujia.com/zf/'],
  'ziroom.com':['gz.ziroom.com/z/',null],
  'goofish.com':cities.map(v=>'www.goofish.com/search?q='+v),
  'xiaohongshu.com':cities.map(v=>'www.xiaohongshu.com/search_result/?keyword='+v),
  'douban.com':cities.map(v=>'www.douban.com/group/search?cat=1019&q='+v),
  'wellcee.com':['www.wellcee.com/guangzhou/rent-apartment','www.wellcee.com/huizhou/rent-apartment'],
  'baletu.com':['gz.baletu.com/zhaofang/xintang/',null],
  'ganji.com':['gz.ganji.com/fang1/','huizhou.ganji.com/fang1/'],
  'jiwu.com':['gz.jiwu.com/zufang/','huizhou.jiwu.com/zufang/'],
  'qfang.com':['gz.qfang.com/rent','huizhou.qfang.com/rent'],
  'zhuge.com':['gz.zhuge.com/zufang/','huizhou.zhuge.com/zufang/'],
};

const plain=s=>s.replace(/<[^>]{1,16000}>/g,' ').replace(/&nbsp;|&#160;/gi,' ')
  .replace(/&sup2;/gi,'²').replace(/\s+/g,' ').trim();
const field=(html,re)=>plain(html.match(re)?.[1]||'');
export function cards(html,base,domain) {
  const rows=[];
  const seen=new Set();
  function add(url,title,text,image) {
    let u;
    try { u=new URL(url,base); } catch {return;}
    if(!url || !title || !['http:','https:'].includes(u.protocol) ||
       !(u.hostname===domain || u.hostname.endsWith('.'+domain))) return;
    if(domain==='58.com'&&!/\/(?:zufang|hezu)\/\d+x?\.shtml$/.test(u.pathname))return;
    const key=u.origin+u.pathname+(domain==='goofish.com'?u.search:'');
    if(seen.has(key)) return;
    seen.add(key);
    rows.push({url:u.href,title,text,image});
  }
  if(domain==='anjuke.com'){
    const raw=html.match(/window\.SSR_DATA\s*=\s*([\s\S]*?)<\/script>/)?.[1];
    if(raw){
      const items=JSON.parse(raw.trim().replace(/;$/,'')).listData?.data?.infolist;
      if(Array.isArray(items)) for(const r of items.slice(0,60)){
        if(r?.unit==='元/月') add(r.detailaction,r.title,r.subTitle+' '+r.price+r.unit,r.picUrl);
      }
    }
  }
  const body=html.replace(/<(script|style)\b[^>]*>[\s\S]*?<\/\1>/gi,' ');
  const chunks=body.split(/(?=<(?:li|dl|article)\b|<div\b[^>]{0,200}class=["'](?:content__list--item["' ]|zu-itemmod|house-item|list-item))/i);
  for(const chunk of chunks){
    if(chunk.length>60000 || rows.length>=60)continue;
    const urls=[...chunk.matchAll(/<a\b[^>]{0,3000}?href=["']([^"']+)["']/gi)].map(m=>m[1].replaceAll('&amp;','&'));
    if(!urls.length)continue;
    const title=field(chunk,/<h[1-4][^>]*>([\s\S]*?)<\/h[1-4]>/i)
      || field(chunk,/<p[^>]*class="content__list--item--title[^"]*"[^>]*>([\s\S]*?)<\/p>/i);
    const text=plain(chunk);
    if((text.match(/元\s*\/\s*月/g)||[]).length!==1)continue;
    for(const url of urls) add(url,title||text.slice(0,72),text,chunk.match(/<img[^>]*?src=["']([^"']+)/i)?.[1]);
  }
  return rows.slice(0,60);
}

async function readPage(response){
  let text='',bytes=0;
  const decoder=new TextDecoder();
  for await(const chunk of response.body){
    bytes+=chunk.length;
    if(bytes>2500000)throw Error('页面超限');
    text+=decoder.decode(chunk,{stream:true});
  }
  return text+decoder.decode();
}

export function createPublic(dir,{fetcher=fetch,env=process.env,clock=Date.now,wait=sleep}={}){
  const file=path.join(dir,'rental-cooldown.json');
  let until={};
  try{until=JSON.parse(fs.readFileSync(file,'utf8'));}catch(e){if(e.code!=='ENOENT')throw e;}
  const key=env.RENTAL_SEARCH_KEY?.trim();
  const id=env.RENTAL_SEARCH_PROVIDER==='off'?'off':key ? (env.RENTAL_SEARCH_PROVIDER||'exa') : 'exa';
  if(!['off','exa','bocha','tavily'].includes(id))throw Error('invalid rental provider');
  const engine=id==='off'?'仅直连':id+(key?' 专用':' 匿名');
  const paused=k=>until[k]>clock()?'暂停至 '+new Date(until[k]).toISOString():'';
  function pause(k,ms,retry){
    const delay=retry && (/^\d+$/.test(retry)?Number(retry)*1000:Date.parse(retry)-clock());
    until[k]=clock()+Math.min(8640000000000000-clock(),Math.max(ms,Number.isFinite(delay)?delay:0));
    fs.mkdirSync(dir,{mode:0o700,recursive:true});
    const tmp=file+'.tmp';
    fs.writeFileSync(tmp,JSON.stringify(until),{mode:0o600});
    fs.renameSync(tmp,file);
  }
  async function direct(domain,city){
    const endpoint=entries[domain]?.[city];
    const out={calls:0,rows:[],url:endpoint?'https://'+endpoint:null};
    if(!endpoint)return {...out,error:'未确认地区入口'};
    const host=new URL(out.url).hostname;
    if(paused(host))return {...out,error:paused(host)};
    try{
      out.calls++;
      const r=await fetcher(out.url,{redirect:'manual',credentials:'omit',signal:AbortSignal.timeout(12000)});
      if(!r.ok){
        await r.body?.cancel();
        if([429,401,403].includes(r.status))pause(host,600000,r.headers.get('retry-after'));
        const verify=/captcha|verifycode|antibot/i.test(r.headers.get('location')||'');
        return {...out,error:(verify?'需验证 ':'')+'HTTP '+r.status+' '+paused(host)};
      }
      const html=await readPage(r);
      if(/PC版已暂停服务/.test(html))return {...out,error:'网页暂停服务'};
      if(/@@xxzlGatewayUrl|<title>[^<]*(验证码|安全验证)/.test(html))return {...out,error:'需验证'};
      out.rows=cards(html,out.url,domain);
      if(!out.rows.length)out.error=html.length<15000?'未见静态房源，可能需脚本或登录':'未识别房源卡片';
    }catch(e){out.error=e.name==='TimeoutError'?'直连超时':'直连或解析失败';}
    return out;
  }
  let queue=Promise.resolve(),next=0;
  function index(query,domain){
    const job=queue.then(async()=>{
      const out={calls:0,rows:[],engine};
      if(id==='off')return {...out,error:engine};
      if(paused(engine))return {...out,error:paused(engine)};
      if(next>clock())await wait(next-clock());
      let retry;
      try{
        out.calls++;
        out.rows=await webSearch({id},query,[domain],key,(...args)=>request(async(...params)=>{
          const r=await fetcher(...params);
          retry=r.headers.get('retry-after');
          return r;
        },...args));
      }catch(e){
        const limited=['limited','rejected'].includes(e.message);
        if(limited)pause(engine,e.message==='limited'?60000:3600000,retry);
        if(e.message==='limited')out.retryIn=until[engine]-clock();
        out.error=(limited?(e.message==='limited'?'限流 ':'拒绝 '):'检索失败 ')+paused(engine);
      }
      next=clock()+(key?1000:16000);
      return out;
    });
    queue=job.catch(()=>{});
    return job;
  }
  return {direct,index,engine,wait};
}
