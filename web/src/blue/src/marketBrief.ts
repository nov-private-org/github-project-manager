import type regions from './regions.json';

export function marketBrief(m:typeof regions[number],tools:readonly {slug:string;name:string}[],base:string){
 const links=m.slugs.map(slug=>{
   const name=tools.find(t=>t.slug===slug)!.name;
   return name+'　'+new URL('/blue#/app/'+slug,base).href;
 });
 return [m.country+' · '+m.title,'潜在买方　'+m.buyer,'事实　'+m.evidence,'边界　'+m.risk,
   '分工　'+m.resources,'开场　'+m.opening,'交付　'+m.result,'继续条件　'+m.pass,'暂停条件　'+m.stop,
   '内部演示工具（需使用自己的 GPM 账号）',...links,'公开来源 · 2026-12-27',
   ...m.sources.map(x=>x.label+'　'+x.url)].join('\n\n');
}
