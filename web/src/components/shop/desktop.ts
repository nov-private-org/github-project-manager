import {sumPrices} from './priceSet.ts';
import {hardware,quoteDays} from './pc-data.ts';
import type {Line} from './evidence.ts';
import {isPC,pcText,profile} from './timing.ts';

type Product=keyof typeof hardware;
const roles={gpu:'显卡',cpu:'处理器',ram:'内存',ssd:'固态硬盘',mb:'主板',psu:'电源',cooler:'散热器',case:'机箱'};
type Parts={[K in keyof typeof roles]:Extract<Product,`${K}-${string}`>};
function components(parts:Parts):Line[]{
  return (Object.keys(roles) as (keyof Parts)[]).map(group=>{
    const key=parts[group],item=hardware[key];
    return {key,name:roles[group],title:item.title,group,unit:'元',
      source:'https://diannaobaojia.com/p/'+key+'.html',
      points:item.prices.flatMap((price,i)=>price===null?[]:[{date:quoteDays[i],price,n:1,source:'component' as const}])};
  });
}
const base={cpu:'cpu-161fb4102b',mb:'mb-f9a79564c3',psu:'psu-abd1f1dc01',cooler:'cooler-a84f3cb8ad'} as const;
export const desktops=[
  {id:'3a-1080p',title:'日常游戏主机',gpu:'RX 7650 GRE · 8GB 显存',specs:'16GB 内存 · 1TB 固态',use:'适合日常办公和 1080p 游戏。',
    parts:components({...base,gpu:'gpu-7bcc5df3da',ram:'ram-a9b7737bc2',ssd:'ssd-5451181d2b',case:'case-f5b19aaeb9'})},
  {id:'ai-16g-ru-men',title:'AI 生图主机',gpu:'RTX 5060 Ti · 16GB 显存',specs:'32GB 内存 · 2TB 固态',use:'先看模型需要多少显存。这套用 16GB 显卡做本地生图。',
    adjustment:'原清单的航嘉电源只有 3 条历史报价。这里换成同为 650W 的先马朱雀，按实际报价重算。',
    parts:components({...base,gpu:'gpu-36da372214',ram:'ram-f8b4e2f14c',ssd:'ssd-cb312cde7c',case:'case-1dcbe9508b'})},
  {id:'ai-bendi-bushu',title:'AI 与 3D 工作站',gpu:'RTX 5060 Ti · 16GB 显存',specs:'32GB 内存 · 2TB 固态',use:'16 核处理器方便同时处理多个任务。生成 3D 资产前，先核对模型的显存要求。',
    parts:components({gpu:'gpu-29799eb819',cpu:'cpu-d750744d8d',mb:'mb-507392243e',ram:'ram-ed29d7dcbd',
      ssd:'ssd-42294dd009',psu:'psu-745c6e085c',cooler:'cooler-11bb90a5f8',case:'case-8f167b65a7'})},
];
export type Desktop=typeof desktops[number];

export function buildPrice(pc:Desktop){
  return sumPrices(pc.parts,quoteDays[0],quoteDays.at(-1)!).points.at(-1)?.price;
}

export function wantsDesktop(raw:string){
  if(!isPC(raw)||/笔记本|手提电脑|一体机/.test(raw))return false;
  const text=pcText(raw);
  return profile(raw).general||/整机|整套|(?:台式机|电脑主机|工作站).{0,12}(?:搭配|方案|配置|一套|预算)/.test(text);
}

export function desktopFor(raw:string,budget?:number){
  const text=pcText(raw);
  const pro=/3d|三维|渲染|工作站|9950x/.test(text);
  if(pro&&(budget===undefined||budget>=(buildPrice(desktops[2])??Infinity)*100))return desktops[2];
  if(pro||/生图|生成图|画图|绘图|大模型|ai|显存16g|5060ti|comfyui/.test(text))return desktops[1];
  return desktops[0];
}
