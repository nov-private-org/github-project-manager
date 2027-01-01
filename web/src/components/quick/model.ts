export const platforms = ['xiaohongshu','bilibili','xianyu','douyin','twitter'] as const;
export type Channel = typeof platforms[number];
export const channels = {
  xiaohongshu: {name:'小红书',url:'https://creator.xiaohongshu.com/publish/publish',format:'笔记'},
  bilibili: {name:'B 站',url:'https://t.bilibili.com/',format:'动态'},
  xianyu: {name:'闲鱼',url:'https://www.goofish.com/',format:'商品资料'},
  douyin: {name:'抖音',url:'https://creator.douyin.com/creator-micro/content/upload',format:'图文与口播'},
  twitter: {name:'X',url:'https://x.com/intent/post',format:'短帖'},
};
export type Cover = {h:string;sub:string;tone:number};
export type Copy = {title:string;body:string;cover?:Cover};
export type Edit = Copy & {rev:number};
export type Asset = {id:string;name:string;mime:string;size?:number};
type Version = {style:string;text:string};
type Generation = {versions?:Version[];model?:string;error?:string;run?:string;state?:string};
export type Topic = {
  id:string;day:string;source:string;moduleId:string|null;moduleTitle:string|null;legacy:boolean;lastSlot:string|null;
  variants:Partial<Record<Channel,Generation>>;edits:Record<string,Edit>;assets:Asset[];
  posts:{id:string;platform:Channel;version:number;at:string;url:string;snapshot:Edit}[];
};
export type Desk = {
  draft:Topic|null;items:{id:string;day:string;label:string;posted:number}[];remaining:number|null;
};
export type Imported = {source:string;rows:Record<Channel,Copy>};
export type Legacy = {day:string;source:string;token:string};
export const quickUrl='/api/drafts/quick';
const security={'x-repo-board':'1'};
export function problem(e:unknown){return e instanceof Error?e.message:'暂时无法连接 GPM';}
export class RequestError extends Error {status=0;}
async function decode<T>(response:Response):Promise<T> {
  const obj=await response.json().catch(()=>null);
  if (!response.ok || !obj) {
    const fallback=response.status===413?'文件过大，可改用系统分享':response.status===403?'工作台登录已过期，请重新登录':'暂时无法连接 GPM';
    const e=new RequestError(obj?.error||fallback);
    e.status=response.status;
    throw e;
  }
  return obj;
}
export function read<T>(query:string,signal?:AbortSignal) {
  return fetch(quickUrl+query,{headers:security,signal,cache:'no-store'}).then(decode<T>);
}
export function send<T>(data:object,keepalive=false) {
  return fetch(quickUrl,{method:'POST',keepalive,headers:{...security,'Content-Type':'application/json'},body:JSON.stringify(data)}).then(decode<T>);
}
export async function upload(id:string,file:File,progress:(percent:number)=>void) {
  if (file.size>32*1024*1024) throw Error('单个素材限 32 MB，更大的文件仍可在本机分享');
  if (!file.size) throw Error('文件内容为空');
  const token=crypto.randomUUID(),step=512*1024;
  for (let offset=0;offset<file.size;offset+=step) {
    const body=file.slice(offset,offset+step);
    const query=new URLSearchParams({token,id,offset:String(offset),size:String(file.size)});
    await decode(await fetch(quickUrl+'/media?'+query,{
      method:'POST',body,headers:{...security,'Content-Type':'application/octet-stream','x-quick-name':encodeURIComponent(file.name)},
    }));
    progress(Math.round((offset+body.size)*100/file.size));
  }
}
export async function assetFile(asset:Asset,signal?:AbortSignal) {
  const r=await fetch(quickUrl+'/media?id='+encodeURIComponent(asset.id),{headers:security,signal});
  if (!r.ok) { await decode(r);throw Error('无法读取素材'); }
  const blob=await r.blob();
  return new File([blob],asset.name,{type:asset.mime});
}
export function download(file:File) {
  const a=document.createElement('a');
  a.href=URL.createObjectURL(file);a.download=file.name;
  document.body.append(a);a.click();a.remove();
  window.setTimeout(()=>URL.revokeObjectURL(a.href),60000);
}
export function edition(topic:Topic,p:Channel,index:number):Edit {
  const text=topic.variants[p]?.versions?.[index-1]?.text || topic.source;
  const fallback={title:'',body:text,rev:0};
  if (index===0 || p==='twitter') return fallback;
  const [first,...rest]=text.trim().split('\n');
  if (!rest.join('').trim() || [...first].length>40 || p==='bilibili') return fallback;
  return {title:first.trim(),body:rest.join('\n').trim(),rev:0};
}
export const slot=(p:Channel,index:number)=>p+':'+index;
export function fullText(value:Copy) {
  return [value.title.trim(),value.body.trim()].filter(Boolean).join('\n\n');
}
export function readLocal(key:string) {try{return localStorage.getItem(key)}catch{return null}}
export function storeLocal(key:string,value:string|null) {
  try { if (value===null) localStorage.removeItem(key);else localStorage.setItem(key,value);return true; }
  catch { return false; }
}
export function previousEdit(topic:Topic,p:Channel,index:number) {
  if (!topic.legacy) return null;
  // Compatible with the exact date/platform/source/version key of the old GPM editor.
  const initial=topic.variants[p]?.versions?.[index-1]?.text||topic.source;
  return readLocal('gpm:quick:'+JSON.stringify([topic.day,p,topic.source,index-1,initial]));
}
export function parseBackup(text:string):{items:Imported[];idea:string} {
  const raw=JSON.parse(text);
  if (!Array.isArray(raw?.items) || raw.items.length<1 || raw.items.length>500) throw Error('请选择「随手备稿」导出的 JSON 备份');
  const items=raw.items.map((item:{name:string;rows:[string,string][];covers?:Cover[]})=>{
    if (typeof item?.name!=='string' || !item.name.trim() || !Array.isArray(item.rows) || item.rows.length!==5) throw Error('备份中有不完整的选题');
    const rows={} as Record<Channel,Copy>;
    platforms.forEach((p,i)=>{
      const r=item.rows[i];
      if (!Array.isArray(r)||r.length!==2||!r.every(s=>typeof s==='string')) throw Error('备份中缺少标题或正文');
      const c=item.covers?.[i];
      rows[p]={title:r[0],body:r[1]};
      if (c && typeof c.h==='string'&&typeof c.sub==='string'&&[0,1,2].includes(c.tone)) rows[p].cover={h:c.h,sub:c.sub,tone:c.tone};
    });
    return {source:item.name,rows};
  });
  return {items,idea:typeof raw.idea==='string'?raw.idea:''};
}

export async function copyText(text:string) {
  if(!text.trim()) throw Error('请先填写文案');
  try {await navigator.clipboard.writeText(text);}
  catch {
    const box=document.createElement('textarea');
    box.value=text;
    box.style.cssText='position:fixed;left:0;top:0;opacity:0.01';
    document.body.append(box);
    try {box.focus();box.select();if (!document.execCommand('copy')) throw Error('请长按文案复制');}
    finally {box.remove();}
  }
}
export async function share(text:string,files:File[] = []) {
  const payload:ShareData=files.length?{files,text}:{text};
  if (!navigator.share || (files.length && !navigator.canShare?.({files}))) {
    await copyText(text);
    return files.length?'文案已复制。浏览器不支持文件分享，请保存素材后在 App 选取。':'系统分享不可用，文案已复制';
  }
  try {await navigator.share(payload);return '';}
  catch(e) {
    if ((e as Error).name==='AbortError') return '';
    throw Error('未能分享，请复制文案并在 App 里选择素材。');
  }
}
