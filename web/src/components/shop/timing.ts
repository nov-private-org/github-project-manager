import {retail} from './retail.ts';
import {robustStats} from './robust.ts';
import {channel} from './channel.ts';
import {monthly,type MonthLine} from './monthly.ts';
import type {Market} from './market-feed.mjs';
import {normalizeDemand} from './demand.ts';
export const partNames:Record<string,string>={memory:'内存',solid_state_drive:'固态硬盘',hard_drives:'机械硬盘',cpu:'处理器',vga:'显卡'};
export const byName=new Map(monthly.map(line=>[line.name,line]));
export const typical=['DDR4 16G×2','DDR5 16G×2','SSD PCIE4.0 2TB','RTX 5060','Ryzen 7 7800X3D'];
export const starter=['100271','100269','100244'];
const normalized=(text:string)=>text.toLowerCase().replace(/[\s-]/g,'').replaceAll('×','x').replace('ti版','ti');
export const pcText=(raw:string)=>normalized(normalizeDemand(raw)).replace(/pcie([345])(?:\.0)?/g,'pcie$1代')
  .replace(/(\d)gb?([x*]|乘以?)2(?!\d)/g,'$1gx2').replace(/(\d+)gb(?!ps)/g,'$1g')
  .replace(/(?:英伟达|nvidia|geforce)/g,'').replace(/(?:amd|radeon)/g,'')
  .replace(/((?:rtx|rx|gtx)\d{4}(?:ti|xtx?|super|gre|d)?(?:super)?)(?=\d+g)/g,'$1款');
const cpuTag=/(?:^|[^a-z])(?:i[3579]|r[3579]|ryzen[3579]|ultra[579])\d{3,5}|[0-9]x3d/;
const gpuTag=/(?:gtx|rtx|rx|arcb)\d{3,4}/;
const gpuIds=retail.filter(v=>v.group==='vga').sort((a,b)=>b.name.length-a.name.length);
export function retailGPU(raw:string){
  const t=pcText(raw);
  if(/笔记本显卡|移动版|laptop|笔记本.*(?:rtx|gtx|rx)|(?:rtx|gtx|rx).*笔记本/.test(t))return;
  for(const v of gpuIds){
    const token=normalized(v.name);
    if(!new RegExp(token+'(?![0-9a-z])').test(t))continue;
    const capacity=t.split(token).at(-1)?.match(/^(?:款|显存|版|,|，)?(\d+)g/);
    if(capacity&&!v.detail.toLowerCase().includes(' '+capacity[1]+'gb'))continue;
    return v.key;
  }
  return;
}
const matchName=(line:MonthLine,query:string)=>{
  const name=normalized(line.name).replace(/(\d)gb/g,'$1g');
  if(line.group==='vga'){
    if(/笔记本|移动版|laptop/.test(query))return false;
    return new RegExp(name.replace(/(\d{4}(?:ti|xtx?|super|gre|d)?(?:super)?)(\d+g)$/,'$1(?:款|显存|版|,|，)?$2')+'(?![0-9a-z]|款\\d+g)').test(query);
  }
  const label=name.replace(/^(?:ryzen[3579]|core(?:i[3579])?|ultra[579])/,'');
  const t=query.replace(/(?:ryzen|锐龙|r|corei|酷睿|i)[3579](?=\d{4,5})|(?:core)?ultra[579](?=\d{3})/g,' ');
  return new RegExp('(?:^|[^0-9])'+label+'(?![0-9a-z])','i').test(t);
};
export function isPC(raw:string){
  const text=pcText(raw);
  if(/硬盘盒|硬盘壳|固态.*盒|盒子.*硬盘|外接盒|移动盒|盘盒|硬盘座|充电器|电源适配器|充电头|内存卡|sd卡|内存条马甲/.test(text))return false;
  if(/^(?:电脑)?整机(?:多少钱|价格|推荐)?$|电脑整机|电脑主机|台式整机|(?:买|配|装|要)整机|(?:ai|3d|生图|画图|渲染|建模).{0,28}(?:电脑|主机|工作站)|(?:买|配|组|装)(?:一|1)?(?:台|套)(?:电脑|整机|主机)/.test(text))return true;
  return gpuTag.test(text)||cpuTag.test(text)||/装机|台式|攒机|配(?:一|1)?台.*(?:电脑|主机)|组装.*电脑|电脑配件|主机配置|显卡|处理器|内存条|cpu|gpu|锐龙|酷睿|ddr[345]|机械硬盘|固态硬盘|ssd|(?:价格|行情|要|加|装|升级|涨价|买|选|电脑).{0,15}(?:固态|内存|硬盘)|(?:内存|硬盘|固态).{0,14}(?:行情|价|涨|跌|值得|买|贵)|^(?:内存|硬盘|固态)$|(?:\d+[tg]b?.{0,5}(?:硬盘|固态|内存|nvme)|(?:硬盘|固态|内存|nvme).{0,4}\d+[tg])|[0-9]x3d/i.test(text);
}
export function profile(raw:string){
  const t=pcText(raw),query=t;
  const disk=/固态|硬盘|ssd|nvme|pcie/.test(t),ram=/内存|ddr/.test(t),cpu=cpuTag.test(t)||/cpu|处理器|锐龙|酷睿|英特尔/.test(t),gpu=gpuTag.test(t)||/显卡|gpu|rtx|gtx|rx\d/.test(t);
  const other=/主板|散热|电源|机箱/.test(t);
  const general=(!disk&&!ram&&!cpu&&!gpu&&!other)||/装机|攒机|组装|配(?:一|1)?台|装(?:一|1)?台|台式机配置/.test(t);
  const unsupported=/手机|笔记本|服务器|ecc|rdimm|sodimm|显存价格/.test(t);
  const stack:string[]=[],keys:string[]=[],unknown:string[]=[];
  const named=monthly.filter(x=>(x.group==='cpu'&&cpu||x.group==='vga'&&gpu)&&matchName(x,query));
  const retailKey=gpu?retailGPU(raw):undefined;
  for(const item of named)stack.push(item.name);
  const generation=t.match(/ddr([345])/)?.[1];
  const stripped=t.replace(/ddr[345]/g,' ').replace(/(?:rtx|gtx|rx)\d{4}(?:ti|xtx?|gre|super)?(?:款|显存|版)?\d+g/g,' ');
  const speed=stripped.match(/(?:^|[^0-9])([2-9]\d00)(?:mhz|mt\/s|频率|赫兹|内存|(?=\d{1,2}g)|(?=$|[,，。]|价|行情|值|怎|贵|买|最|现在|价格|的|走势))/)?.[1];
  const freq=speed&&!t.includes(speed+'元')&&!t.includes('预算'+speed)?speed:undefined;
  const memoryQuery=freq?stripped.replace(freq,' '):stripped;
  const kit=memoryQuery.match(/(?:^|[^0-9])([1-9]\d*)gx2(?!\d)/)||
    memoryQuery.match(/(?:[两二2](?:根|条)(?:每(?:根|条))?|2[x*])([1-9]\d*)g/);
  const size=kit?Number(kit[1]):Number(memoryQuery.match(/(?:^|[^0-9])(\d{1,3})g(?!bps)/)?.[1]);
  const ramSpec={generation,freq,size,kit:!!kit,unsupported};
  if(general||ram){
    if(generation==='3'||unsupported){
      unknown.push('该内存规格没有同口径数据');
    }else if(generation==='4'||generation==='5'){
      const d4=generation==='4';
      const unit=size||16;
      const validSpeed=!freq||(d4?freq==='3200':['5600','6000'].includes(freq));
      const validSize=(d4?[8,16,32]:[16,32]).includes(unit);
      if(!kit&&/套条|套装|双通道/.test(t)&&size)unknown.push('请注明每条的容量，例如 16G×2');
      else if(!validSpeed)unknown.push('当前没有同频率的内存周价');
      else if(!validSize)unknown.push('当前没有相同容量的单条 DDR'+generation+' 周价');
      else keys.push(d4?unit===8?'100223':unit===32?'100225':'100224':unit===32?freq==='5600'?'100270':'100271':freq==='5600'?'100268':'100269');
      if((!size||kit)&&validSpeed&&!freq)stack.push('DDR'+generation+' '+unit+'G×2');
    }else{
      if(size&&!general)unknown.push('需确认 DDR4 或 DDR5，避免混用不同代际价格');
      else {keys.push('100271','100269');stack.push('DDR4 16G×2','DDR5 16G×2');}
    }
  }
  if(general||disk){
    const size=t.match(/(?:^|[^\d])(\d+)t(?:b)?/i)?.[1];
    const gb=t.match(/(?:^|[^\d])(\d{2,4})g(?!bps)/)?.[1];
    if(/机械硬盘|hdd/.test(t))stack.push('HDD '+(size||2)+'TB（每 GB）');
    else if(/sata/.test(t))unknown.push('SATA 硬盘不套用 PCIe 周价');
    else if(gb&&!size&&!ram&&gb!=='512')unknown.push('没有这款容量的同规格行情');
    else if(/pcie5/.test(t)){
      if(gb&&!size)unknown.push('该 PCIe 5.0 容量缺少周价');
      else stack.push('SSD PCIE5.0 '+(size||1)+'TB');
    }else if(/pcie3/.test(t)){
      if((!size&&!gb)||size==='1')keys.push('100233');
      else unknown.push('该 PCIe 3.0 容量缺少周价');
    }else if(/512g/.test(t))keys.push('100243');
    else if(!size||size==='1'||size==='2'){
      keys.push(size==='2'?'100245':'100244');
      stack.push('SSD PCIE4.0 '+(size||2)+'TB');
    }else if(size!=='4')unknown.push('该容量没有同口径的固态周价');
  }
  if((general||gpu)&&!retailKey&&!named.some(x=>x.group==='vga')){
    if(/(?:rtx|rx|gtx|arc)\d|显卡.{0,3}\d{3,4}|\d{4}.{0,3}显卡/.test(t))unknown.push('没有该显卡的精确记录，请核对 Ti、显存容量与具体版本');
    else stack.push('RTX 5060');
  }
  if((general||cpu)&&!named.some(x=>x.group==='cpu')){
    if(cpuTag.test(t)||/处理器.{0,3}\d{3,4}/.test(t))unknown.push('没有该处理器的精确记录');
    else stack.push('Ryzen 7 7800X3D');
  }
  if(other)unknown.push('机箱、电源、主板和散热需另查具体型号');
  for(const n of stack)if(!byName.has(n))unknown.push(n+' 暂无历史样本');
  return {general,retailKey,ramSpec,keys:[...new Set(keys)],names:[...new Set(stack.filter(n=>byName.has(n)))],unknown,urgent:/急用|明天就要|刚需|今天就要|坏了|不能等|工作要用/.test(t)&&!/不急用/.test(t)};
}
export function signal(m:Market,date:string){
  const stale=Date.parse(date)-Date.parse(m.to)>14*864e5||m.to>date;
  const premium=m.current/m.median-1,above=m.current/m.first-1,recent=m.current/m.prior-1;
  const coversHalfYear=Date.parse(m.to)-Date.parse(m.from)>=150*864e5;
  const high=coversHalfYear&&m.max>m.min&&m.current>=m.max*0.97&&premium>=0.05;
  const low=coversHalfYear&&m.max>m.min&&m.current<=m.min*1.03&&premium<=-0.05;
  const recentPrices=m.weekly.filter(([when])=>when<m.to&&Date.parse(m.to)-Date.parse(when)<=89*864e5).map(([,v])=>v);
  const suspect=robustStats(recentPrices).outlier(m.current);
  const mode=suspect&&!stale?'review':stale?'stale':high?'wait':low?'consider':above>=.15?'cautious':'neutral';
  const label={review:'先核实',stale:'需更新',wait:'非急用先等',consider:'刚需可比价',cautious:'按需买',neutral:'先核零售价'}[mode];
  const explain={
    review:'末次周价偏离近期分布，先核对数据再判断。',
    stale:'行情距今超过两周或日期不符，更新后再判断。',
    wait:'接近近半年高点，且比中位数贵至少 5%。现有容量够用就先别扩容。',
    consider:'接近近半年低点，且低于中位数至少 5%。有实际需求时可以核对零售优惠。',
    cautious:'比窗口起点高出至少 15%，但不在明显高位。先按实际需求选容量。',
    neutral:'没有同时满足明显高位或低位条件，单凭渠道价不足以下结论。',
  }[mode];
  return {label,mode,explain,stale,premium,above,recent};
}
export function describeMonth(line:MonthLine) {
  const unit=line.unit==='CNY/GB'?'元/GB':'元/件';
  const multiple=line.name.match(/(\d+)G×2/i);
  const multiplier=multiple?Number(multiple[1])*2:1;
  const first=line.series[0],last=line.series[line.series.length-1];
  const firstPrice=first[1]*multiplier,price=last[1]*multiplier;
  const points=line.series.map(([date,n])=>[date,n*multiplier] as const);
  const ratio=price/firstPrice;
  return {unit:multiplier>1?'元/套':unit,multiplier,firstPrice,price,from:first[0],to:last[0],ratio,points,
    min:Math.min(...points.map(x=>x[1])),max:Math.max(...points.map(x=>x[1]))};
}
export const defaultWeekly=channel;
export const fmt=(n:number)=>n.toLocaleString('zh-CN',{maximumFractionDigits:3});
export const pct=(n:number)=>(n>0?'+':'')+(n*100).toFixed(1).replace(/\.0$/,'')+'%';
