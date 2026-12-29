import {useState} from 'react';
import {Button,Select} from 'antd';
import {LinkOutlined,ReloadOutlined} from '@ant-design/icons';
import {monthly,type MonthLine} from './monthly.ts';
import {byName,defaultWeekly,describeMonth,fmt,partNames,pct,profile,signal} from './timing.ts';
import {marketUrl,type Market} from './market-feed.mjs';
import PriceChart from './PriceChart';
import {Scene,type Art} from './ShopArt';
import {assess,defaultMarket,marketLine,type Line} from './evidence.ts';
import {today,yuan} from './compare.ts';

const partArt:Record<string,Art>={memory:'ram',cpu:'chip',solid_state_drive:'storage',hard_drives:'hdd',vga:'graphics'};
function History({line}:{line:MonthLine}){
  const h=describeMonth(line);
  const x=(date:string)=>10+((Date.parse(date+'-01')-Date.parse(h.from+'-01'))/(Date.parse(h.to+'-01')-Date.parse(h.from+'-01')||1))*284;
  const y=(price:number)=>77-60*(price-h.min)/(h.max-h.min||1);
  return <details className="buy-history">
    <summary><span><b>{line.name}</b><small>{h.from} 至 {h.to} · {h.points.length} 期</small></span>
      <span><strong>{fmt(h.firstPrice)} → {fmt(h.price)}</strong><small>{h.unit} · {pct(h.ratio-1)}</small></span></summary>
    <p>末期是首期的 {h.ratio.toFixed(2)} 倍。{h.multiplier>1?'用每 GB 参考价乘以 '+h.multiplier+'GB 折算一套。':''}只显示有记录的月份。</p>
    <svg role="img" aria-label={line.name+'月度参考价，各点数值见下方'} viewBox="0 0 304 92" className="buy-chart">
      {[17,47,77].map(pos=><path key={pos} d={'M10 '+pos+' H294'} stroke="#dce4ef" strokeDasharray="3 3"/>)}
      {h.points.map(([date,value])=><g key={date}><title>{date+' · '+value+' '+h.unit}</title>
        <path d={'M'+x(date)+' 81 V'+y(value)} stroke="#bad8ec" strokeWidth="5" strokeLinecap="round"/>
        <circle cx={x(date)} cy={y(value)} r="3.2" fill="#0369a1"/></g>)}
    </svg>
    <div className="buy-points">{h.points.map(([date,v])=><span key={date}>{date}　<b>{fmt(v)}</b></span>)}</div>
  </details>;
}
function Range({market:m}:{market:Market}){
  const pos=Math.max(0,Math.min(100,100*(m.current-m.min)/(m.max-m.min||1)));
  const assessment=signal(m,today());
  return <div className="buy-week">
    <div className="buy-between"><strong>{m.label}{m.label.includes('DDR')?' 单条':''}</strong>
      <span className={'buy-tone '+assessment.mode}>{assessment.label}</span></div>
    <div className="buy-between buy-numbers"><b>{'$'+fmt(m.current)}</b><span>较起点 {pct(assessment.above)} · 近四周 {pct(assessment.recent)}</span></div>
    <div className="buy-track" role="img" aria-label={'当前渠道周价 '+m.current+' 美元，期内最低 '+m.min+'，最高 '+m.max}>
      <i style={{left:pos+'%'}}/></div>
    <div className="buy-between buy-small"><span>低 {'$'+fmt(m.min)}</span><span>中位 {'$'+fmt(m.median)}</span><span>高 {'$'+fmt(m.max)}</span></div>
    <p>{assessment.explain}</p>
    <div className="buy-between buy-small"><span>{m.from} 至 {m.to} · {m.count} 期</span>
      <a href={marketUrl(m.key)} target="_blank" rel="noreferrer">CFM 原表 <LinkOutlined aria-hidden="true"/></a></div>
  </div>;
}
function validFeed(v:Market,key:string,old:Market){
  return v?.key===key&&Array.isArray(v.weekly)&&v.weekly.length===v.count&&v.weekly.every(row=>Array.isArray(row)&&row.length===2&&/^\d{4}-\d\d-\d\d$/.test(row[0])&&Number.isFinite(row[1])&&row[1]>0)&&v.label===old.label&&v.url===marketUrl(key)&&v.to>=old.to&&v.to<=today()&&
    [v.count,v.first,v.min,v.max,v.current,v.prior,v.median].every(n=>Number.isFinite(n)&&n>0)&&
    v.current>=v.min&&v.current<=v.max&&v.count>=12&&v.median>=v.min&&v.median<=v.max;
}
export default function Timing({raw,budget}:{raw:string;budget?:number}){
  const request=profile(raw);
  const [markets,setMarkets]=useState(defaultWeekly),[key,setKey]=useState('');
  const [extra,setExtra]=useState(''),[note,warn]=useState(''),[busy,wait]=useState(false);
  const keys=key?[key]:request.keys;
  const rows=keys.map(k=>markets[k]);
  const choices=extra?[extra]:request.names;
  const lines=choices.map(n=>byName.get(n)).filter((x):x is MonthLine=>!!x);
  const risk=rows.find(m=>signal(m,today()).mode==='wait');
  const low=rows.find(m=>signal(m,today()).mode==='consider');
  const surge=lines.find(x=>describeMonth(x).ratio>=2),jump=surge&&describeMonth(surge);
  const spikes=request.names.flatMap(name=>{
    const m=byName.get(name);
    if(!m)return [];
    const d=describeMonth(m);
    return d.ratio>=2?[{name,...d}]:[];
  });
  const [selection,select]=useState<Line[]>();
  const selected=selection?.[0];
  const base=key?marketLine(markets[key]):defaultMarket(raw);
  const initial=selected?.key.startsWith('weekly-')?marketLine(markets[selected.key.slice(7)]):selection?selected:base;
  const evidence=initial&&assess(initial,today());
  const premium=evidence?.target&&evidence.last?evidence.last.price/evidence.target-1:undefined;
  const specific=!!initial&&initial.key.startsWith('retail-');
  const summary=selection&&selection.length>1?'正在合计 '+selection.length+' 件商品。同一时期都有报价才计入。':
    selection?.length===0||!initial&&request.general?'选择想看的商品。选一件看单价，多选看合计。':
    initial?.key.startsWith('month-')?initial.title+' 只有历史月报，购买前先核对今天的到手价。':
    initial?.key.startsWith('weekly-')?initial.title+'。这是渠道周价，请单独核对零售价。':
    specific&&initial.ended?initial.title+' 是老型号。先别照存量报价下单，同预算也比一比新款。':
    specific&&evidence?.currentFlag?'最新记录异常。先核对商品版本、库存和优惠条件。':
    specific&&evidence?.thin?initial.title+' 先查到手价。最近一周记录不足三天，暂不能判断是否值得买。':
    specific&&premium!==undefined&&premium>=.15?initial.title+' 的末次促销记录比近期低位线高 '+pct(premium).slice(1)+'。不急用可以等一等。':
    specific&&premium!==undefined&&premium<=0?initial.title+' 的末次促销记录已到近期低位。有刚需再比结算价。':
    specific&&premium!==undefined?initial.title+' 的末次促销记录仍高于近期低位，先比同款到手价。':
    specific?'有同规格历史，近期证据有限。先查这款现在的价格。':
    risk?(request.urgent?risk.label+' 处于高位。急用先买满足工作量的容量，留好升级空间。':
    risk.label+' 处于近半年高位。现有容量够用，建议先等再扩。'):
    low?low.label+' 处于近半年低位，有刚需可以核对零售到手价。':
    rows.length&&rows.every(m=>['stale','review'].includes(signal(m,today()).mode))?'渠道行情过期或出现异常，先核实最新报价。':
    rows.length?'先按需求买，别因商家宣称要涨价就囤货。':lines.length?'有历史参考，缺当前同款报价。先查现在的到手价，再决定买不买。':'没有同规格行情，先核对型号。';
  const [headline,...context]=summary.split('。').filter(Boolean);
  async function update(){
    wait(true);warn('');
    const next={...markets};
    const result=await Promise.allSettled(keys.map(async k=>{
      const response=await fetch('/api/shop/market?id='+encodeURIComponent(k),{headers:{'x-repo-board':'1'},cache:'no-store',signal:AbortSignal.timeout(10000)});
      if(!response.ok)throw Error();
      const data=await response.json();
      if(!validFeed(data,k,markets[k]))throw Error();
      next[k]=data;
    }));
    setMarkets(next);wait(false);
    const failed=result.filter(x=>x.status==='rejected').length;
    warn(failed?'有 '+failed+' 项未能核实新数据，保留原日期与数值。':'已核对所选渠道周价。最新日期见各项。');
  }
  return <div className="buy-stack kc-timing">
    <section className="kc-advice" aria-label="装机建议">
      <Scene art={selection&&selection.length>1?'desktop':partArt[initial?.group||'']||'desktop'}>
      <div className="buy-eyebrow">{budget!==undefined?'预算 '+yuan(budget)+' · ':''}装机建议</div>
      <h2>{headline}</h2>
      {!!context.length&&<p>{context.join('。')}。</p>}
      {!initial&&!!risk&&!!low&&<p>{low.label} 已接近同期低点。确实缺存储，可以先看这一项。</p>}
      </Scene>
      {((!key&&spikes.length>0)||request.general||(!key&&(request.unknown.length>0||request.ramSpec.kit&&rows.some(m=>m.label.startsWith('DDR')))))&&<details className="kc-more"><summary>价格背景与兼容性</summary>
      {!key&&spikes.length>0&&<div className="buy-spikes">
        <b>哪些曾经翻倍？</b>
        {spikes.map(s=><p key={s.name}><strong>{s.name}</strong>　{fmt(s.firstPrice)} → {fmt(s.price)} {s.unit}，达到原来的 <b>{s.ratio.toFixed(2)} 倍</b>。<br/>{s.from} 至 {s.to} · 月度参考价</p>)}
      </div>}
      {request.general&&<p>先按主板确定 DDR4 或 DDR5，两者不能混用。双通道套装和单条分开看。下方按常见配置举例，装机前还要核对兼容性。</p>}
      {!key&&request.ramSpec.kit&&rows.some(m=>m.label.startsWith('DDR'))&&<p>套条与单条分开比较。下方美元周价只反映单条行情，不代表套装到手价。</p>}
      {!key&&request.unknown.map(u=><p key={u}>{u}。</p>)}
      </details>}
    </section>
    <PriceChart key={key} initial={base} markets={markets} onLines={select} fullHistory={/五年|5年/.test(raw)}/>
    <div className="kc-reference">
    <details className="buy-card"><summary>近期渠道行情（美元）</summary>
      <div className="buy-between">
        {!!rows.length&&<Button type="text" icon={<ReloadOutlined aria-hidden="true"/>} loading={busy} onClick={update}>更新周价</Button>}</div>
      {risk&&<p>{risk.label} 处于半年高位，不急用可先等。</p>}
      {low&&<p>{low.label} 接近半年低点，有需要可核对零售价。</p>}
      <p className="buy-small">CFM 闪存市场 · 美元渠道周价。横条标记当前周价在半年内的位置，店铺零售价另核。</p>
      <div className="buy-picker"><span>查看规格</span>
        <Select value={key} aria-label="查看规格" virtual={false} showSearch={{optionFilterProp:'label'}} disabled={busy}
          onChange={value=>{setKey(value);select(undefined);warn('');}}
          options={[{value:'',label:request.keys.length?'按需求显示':'选择内存或固态规格'},
            ...Object.values(markets).sort((a,b)=>a.label.localeCompare(b.label)).map(m=>({value:m.key,label:m.label+(m.label.startsWith('DDR')?' 单条':'')}))]}/>
      </div>
      {note&&<p role="status">{note}</p>}
      {rows.map(m=><Range key={m.key} market={m}/>)}
      {!rows.length&&<p>还没有这个型号的近期渠道周价。可以查看下方历史记录，或选择另一项。</p>}
      <details><summary>建议怎么算的</summary>
        <p>周价达到期内最高价的 97%，且比中位价至少贵 5%，提示非急用先等。离最低价不超过 3%，且比中位价至少低 5%，提示刚需可比价。距今超过 14 天的行情不用于判断。这些选购规则无法预测未来价格。</p>
      </details>
    </details>
    <details className="buy-card">
      <summary>国内历史参考价</summary>
      <p className="buy-small">人民币 · 缺失月份不补值。处理器和显卡按型号，内存和硬盘按规格档。数据截至 2026 年 10 月。</p>
      <div className="buy-picker"><span>历史型号</span>
        <Select value={extra} onChange={setExtra} aria-label="历史型号" showSearch={{optionFilterProp:'label'}}
          options={[{value:'',label:'按需求显示'},...Object.entries(partNames).map(([group,label])=>({label,
            options:monthly.filter(v=>v.group===group).map(v=>({value:v.name,label:v.name}))}))]}/>
      </div>
      {jump&&<p className="buy-caution">{surge?.name} 在 {jump.from} 到 {jump.to} 间达到原价的 {jump.ratio.toFixed(2)} 倍。这个倍数不能代表今天的店铺报价。</p>}
      {lines.map(line=><History line={line} key={line.name}/>)}
      {!lines.length&&<p>这份月报未收录该规格。可用上方选择框查看其他型号。</p>}
      <p className="buy-source">数据来自 <a href="https://github.com/x1shang/frocloud-DIYPCmarket" target="_blank" rel="noreferrer">x1shang / frocloud-DIYPCmarket</a>，
        经 <a href="https://github.com/royluobox/tubatools-pc-price-data/blob/13b536d77bd2da1e439abe9984fb0b9e66fb5fbb/site/data/frocloud-monthly.json" target="_blank" rel="noreferrer">图吧工具箱</a> 转换，
        采用 <a href="https://creativecommons.org/licenses/by/4.0/" target="_blank" rel="noreferrer">CC BY 4.0</a>。本页节选、折算套装价并计算变化。在售低价样本未记录店铺与成交信息。</p>
    </details></div>
  </div>;
}
