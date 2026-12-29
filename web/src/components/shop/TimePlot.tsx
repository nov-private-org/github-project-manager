import {useState,useEffect,useId} from 'react';
import {Slider} from 'antd';
import {origin,stamp,type Point} from './evidence.ts';
import {fmt} from './timing.ts';

const palette={report:'#5c6a88',promo:'#00699d',reference:'#00699d',official:'#0369a1',shop:'#0369a1',wholesale:'#0369a1',component:'#d14a13'};
export function TimePlot({primary,peer=[],unit,from,to,target,limit,flagged,caption,inspectDate}:{
  flagged?:boolean;primary:Point[];peer?:Point[];unit:string;from:string;to:string;target?:number;limit?:number;
  caption?:string;inspectDate?:(date:string)=>void;
}){
  const fill=useId();
  const [wide,setWide]=useState(()=>matchMedia('(min-width: 960px)').matches);
  useEffect(()=>{
    const query=matchMedia('(min-width: 960px)');
    const update=()=>setWide(query.matches);
    query.addEventListener('change',update);
    return ()=>query.removeEventListener('change',update);
  },[]);
  const span=wide?455:283;
  const [index,setIndex]=useState(-1);
  const active=index<0?primary.at(-1):primary[Math.min(primary.length-1,index)];
  function select(i:number){
    setIndex(i);
    inspectDate?.(primary[i].date);
  }
  const all=primary.concat(peer).map(v=>v.price);
  if(!all.length||!active)return <p className="buy-empty">这段时间没有同口径价格记录。可切换到更长的时间范围。</p>;
  const end=Date.parse(to),start=Math.min(end-864e5,Date.parse(from));
  const build=active.source==='component';
  const matching=peer.find(p=>p.date===active.date&&p.source===active.source);
  function inspect(svg:SVGSVGElement,x:number,y:number) {
    const transform=svg.getScreenCTM();
    if(!transform)return;
    const pos=new DOMPoint(x,y).matrixTransform(transform.inverse());
    const requested=start+(end-start)*Math.min(1,Math.max(0,(pos.x-52)/span));
    const distance=(p:Point)=>Math.abs(Date.parse(p.date)-requested);
    select(primary.reduce((best,p,i)=>distance(p)<distance(primary[best])?i:best,0));
  }
  if(target!==undefined)all.push(target);
  if(limit!==undefined)all.push(limit);
  const max=Math.max(...all),min=Math.min(...all),diff=Math.max(max-min,max*(build ? .012 : .15),build?12:1);
  const low=Math.max(0,min-diff*.17),high=max+diff*.17;
  const x=(date:string)=>52+((Date.parse(date)-start)/(end-start))*span;
  const y=(price:number)=>155-(price-low)/(high-low)*139;
  function group(points:Point[],secondary=false){
    return points.map((v,i)=>{
      const prev=points[i-1];
      const gap=v.source==='promo'||v.source==='wholesale'?12:v.source==='shop'||v.source==='component'?1:40;
      const join=prev&&prev.source===v.source&&Date.parse(v.date)-Date.parse(prev.date)<=gap*864e5;
      const color=secondary?'#7c3eb0':palette[v.source];
      return <g key={v.date+v.source+i}>
        <title>{stamp(v)+' · '+fmt(v.price)+unit+' · '+(caption||origin[v.source])}</title>
        {join&&build&&<path d={`M${x(prev.date)} 155 V${y(prev.price)} L${x(v.date)} ${y(v.price)} V155 Z`} fill={'url(#'+fill+')'}/>}
        {join&&<line x1={x(prev.date)} x2={x(v.date)} y1={y(prev.price)} y2={y(v.price)} stroke={color} strokeWidth={secondary?1.5:2.2} strokeLinecap="round" strokeDasharray={secondary?'4 2':undefined}/>}
        {!join&&<circle cx={x(v.date)} cy={y(v.price)} r="2.6" fill={color}/>}
      </g>;
    });
  }
  const long=end-start>370*864e5;
  const ticks=long?[0,.2,.4,.6,.8,1]:[0,.25,.5,.75,1];
  return <>
    <svg className="buy-trend" role="img" viewBox={`0 0 ${span+67} 188`} onClick={e=>inspect(e.currentTarget,e.clientX,e.clientY)}
      onPointerMove={e=>{if(e.pointerType==='mouse'&&inspectDate)inspect(e.currentTarget,e.clientX,e.clientY)}}
      aria-label={(caption||'价格')+'走势，'+from+' 至 '+to+'，共 '+primary.length+' 个观察点。可用下方滑块查价。'}>
      {build&&<defs><linearGradient id={fill} x1="0" x2="0" y1="0" y2="155" gradientUnits="userSpaceOnUse">
        <stop stopColor="#ff9949" stopOpacity=".42"/><stop offset="1" stopColor="#ffb667" stopOpacity=".04"/>
      </linearGradient></defs>}
      {[0,1,2,3,4].map(i=>{
        const price=low+(high-low)*i/4;
        return <g key={i}><path d={'M52 '+y(price)+' H'+(span+52)} stroke="#dfe7f0" strokeDasharray="3 3"/>
          <text x={46} y={y(price)+4} textAnchor="end">{fmt(Number(price.toFixed(high<5?3:high<30?1:0)))}</text></g>;
      })}
      {ticks.map(t=>{
        const date=new Date(start+(end-start)*t).toISOString();
        return <text key={t} x={52+span*t} y={178} textAnchor={t===1?'end':t===0?'start':'middle'}>
          {long?String(Number(from.slice(0,4))+Math.round(t*5)):date.slice(5,10)}</text>;
      })}
      {target!==undefined&&<line x1="52" x2={span+52} y1={y(target)} y2={y(target)} stroke="#5251cc" strokeDasharray="5 4" strokeWidth="1.8"/>}
      {limit!==undefined&&<line x1="52" x2={span+52} y1={y(limit)} y2={y(limit)} stroke="#bf5700" strokeDasharray="2 3" strokeWidth="2"/>}
      {group(peer,true)}{group(primary)}
      {flagged&&primary.length>0&&<circle cx={x(primary.at(-1)!.date)} cy={y(primary.at(-1)!.price)} r="7" stroke="#b45309" strokeWidth="2" fill="none"><title>末次价格异常，先核实</title></circle>}
      <line x1={x(active.date)} x2={x(active.date)} y1="13" y2="156" stroke="#64748b" strokeDasharray="3 4"/>
      <circle r="4.4" fill={palette[active.source]} stroke="white" strokeWidth="1.5" cx={x(active.date)} cy={y(active.price)}/>
    </svg>
    <div className="buy-legend">{[...new Set(primary.map(a=>a.source))].map(src=><span key={src}><i style={{background:palette[src]}}/>{build?caption:origin[src]}</span>)}
      {peer.length>0&&<span><i style={{background:'#7c3eb0'}}/>对比款</span>}
      {target!==undefined&&<span><i style={{background:'#5251cc'}}/>历史低位线</span>}
      {limit!==undefined&&<span><i style={{background:'#bf5700'}}/>我的理想价</span>}
    </div>
    <output className="buy-between buy-inspect"><span>{stamp(active)} · {caption||origin[active.source]}{!caption&&(active.source==='promo'||active.source==='report')?'（'+active.n+' 天）':''}</span><b>{fmt(active.price)} {unit}</b></output>
    {peer.length>0&&<div className="buy-between buy-inspect buy-alt-read"><span>同日对比款</span><b>{matching?fmt(matching.price)+' '+unit:'无同日同来源记录'}</b></div>}
    {primary.length>1&&<Slider className="buy-slider" min={0} max={primary.length-1} step={1} ariaLabelForHandle="拖动查看历史记录"
      ariaValueTextFormatterForHandle={i=>stamp(primary[i])+'，'+fmt(primary[i].price)+unit}
      value={index<0?primary.length-1:Math.min(primary.length-1,index)} onChange={select}
      tooltip={{formatter:i=>i===undefined?null:stamp(primary[i])+' · '+fmt(primary[i].price)+unit}}/>}
  </>;
}
