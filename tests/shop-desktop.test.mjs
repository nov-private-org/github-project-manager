import assert from 'node:assert/strict';
import test from 'node:test';
import {buildPrice,desktops,desktopFor,wantsDesktop} from '../web/src/components/shop/desktop.ts';
import {quoteDays,hardware} from '../web/src/components/shop/pc-data.ts';
import {sumPrices} from '../web/src/components/shop/priceSet.ts';
import {parseDemand} from '../web/src/components/shop/demand.ts';
import {timeline,defaultMarket} from '../web/src/components/shop/evidence.ts';
import {shorterKeyword} from '../web/src/components/shop/marketplaces.ts';

const start='2026-01-01',end='2026-12-29';
const examples=[
  ['日常游戏主机',24,4925,4785,4733],
  ['AI 生图主机',26,9920,9635,9635],
  ['AI 与 3D 工作站',30,15109,14919,14784],
];
test('一台主机默认有八件，所有整机点逐日独立复算',()=>{
  assert.equal(desktops.length,examples.length);
  assert.equal(quoteDays.at(-1),end);
  assert.deepEqual(quoteDays,Array.from(new Set(quoteDays)).sort());
  assert.equal(new Set(desktops.flatMap(pc=>pc.parts.map(p=>p.key))).size,Object.keys(hardware).length);
  for(const [i,pc] of desktops.entries()){
    const [title,count,first,last,min]=examples[i];
    assert.equal(pc.title,title);
    assert.deepEqual(pc.parts.map(p=>p.group),['gpu','cpu','ram','ssd','mb','psu','cooler','case']);
    for(const p of pc.parts){
      assert.equal(p.source,'https://diannaobaojia.com/p/'+p.key+'.html');
      assert.equal(hardware[p.key].prices.length,quoteDays.length);
      assert.ok(p.points.every(q=>Number.isFinite(q.price)&&q.price>0&&q.source==='component'));
    }
    const expected=quoteDays.flatMap((date,j)=>{
      const row=pc.parts.map(p=>hardware[p.key].prices[j]);
      return row.includes(null)?[]:[[date,row.reduce((n,v)=>n+v,0)]];
    });
    const {points}=sumPrices(pc.parts,start,end);
    assert.deepEqual(points.map(p=>[p.date,p.price]),expected);
    assert.equal(points.length,count);
    assert.equal(points[0].price,first);
    assert.equal(points.at(-1).price,last);
    assert.equal(buildPrice(pc),last);
    assert.equal(Math.min(...points.map(p=>p.price)),min);
    assert.equal(points.some(p=>p.date==='2026-12-28'),false);
  }
});
test('只勾两件时重算交集，去重、取消与恢复不会沿用整机曲线',()=>{
  const {parts}=desktops[2];
  const [gpu,cpu]=parts;
  const both=sumPrices([gpu,cpu],'2026-12-23',end).points;
  assert.deepEqual(both.map(p=>[p.date,p.price]),[['2026-12-23',8380],['2026-12-25',8380],[end,8380]]);
  assert.deepEqual(sumPrices([gpu,gpu,cpu],'2026-12-23',end).points,both);
  assert.equal(sumPrices(parts.slice(2),start,end).points.at(-1).price,6539);
  assert.equal(sumPrices(parts,start,end).points.at(-1).price,14919);
  assert.equal(sumPrices([gpu],start,end).points.at(-1).price,5700);
  assert.deepEqual(sumPrices([],start,end).points,[]);
  assert.ok(sumPrices([],start,end).issue);
});
const line=(key,source,rows,unit='元')=>({key,unit,points:rows.map(([date,price])=>({date,price,source,n:1}))});
test('日合价缺一项就留空，不跨来源、不混币种、不累加每 GB 单价',()=>{
  const a=line('a','shop',[['2026-12-24',1.01],['2026-12-25',1],['2026-12-28',5],[end,6]]);
  const b=line('b','shop',[['2026-12-24',2.02],['2026-12-25',0],[end,NaN]]);
  assert.deepEqual(sumPrices([a,b],start,end).points.map(p=>[p.date,p.price]),[['2026-12-24',3.03]]);
  assert.ok(sumPrices([a,b],'2026-12-25',end).issue);
  assert.ok(sumPrices([a,{...b,unit:'美元'}],start,end).issue);
  assert.ok(sumPrices([a,{...b,unit:'元/GB'}],start,end).issue);
  assert.ok(sumPrices([a,line('c','official',[[end,12]])],start,end).issue);
  assert.ok(sumPrices([timeline.get('retail-ddr4'),timeline.get('month-DDR4 16G×2')],start,end).issue);
});
test('周价按周一对齐，每周只取一次，月价跨月不补',()=>{
  const x=line('x','promo',[['2026-12-21',10],['2026-12-23',12],['2026-12-27',14],['2026-12-28',9]]);
  const y=line('y','promo',[['2026-12-20',30],['2026-12-24',40],[end,50]]);
  assert.deepEqual(sumPrices([x,y],start,end).points.map(p=>[p.date,p.price]),[['2026-12-27',54],[end,59]]);
  assert.deepEqual(sumPrices([x,y],start,'2026-12-25').points.map(p=>p.price),[52]);
  const z=line('z','reference',[['2026-10-01',45],['2026-11-01',46]]);
  const m=line('m','reference',[['2026-11-15',4],['2026-12-01',12]]);
  assert.deepEqual(sumPrices([z,m],start,end).points.map(p=>p.price),[50]);
  const cart=sumPrices([timeline.get('retail-3060'),timeline.get('retail-ddr5')],start,end);
  assert.equal(cart.points.at(-1).price,6781);
});
test('完整需求进入整机，指定单品保留单品行情，长句缩词不覆盖原输入',()=>{
  const question='我需要一个能够搭建自动生图平台和生成 3D 资产的台式机，我需要哪些配置';
  for(const raw of ['我想装一台台式机，整套要多少钱？','求一台电脑主机配置','我想买整机',question,'本地生图电脑']){
    assert.equal(wantsDesktop(raw),true,raw);
  }
  for(const raw of ['台式机内存条','RTX 3060 价格','DDR4 16G×2','笔记本电脑','M.2 SSD 硬盘盒','65W 充电器']){
    assert.equal(wantsDesktop(raw),false,raw);
  }
  assert.equal(desktopFor(question),desktops[2]);
  assert.equal(defaultMarket('装一台台式机'),undefined);
  assert.equal(desktopFor('本地生图电脑'),desktops[1]);
  assert.equal(desktopFor(question,1000000),desktops[1]);
  assert.equal(shorterKeyword(question),'台式机');
  assert.equal(shorterKeyword('需要台式机以及一张显卡，帮忙推荐一些选择'), '');
  assert.equal(shorterKeyword('不要台式机，只想了解一下这个品类最近的价格'), '');
  assert.equal(shorterKeyword('蓝牙耳机'),'');
});
test('预算里阿拉伯数字和中文数量单位同时出现，正确换算成分',()=>{
  for(const [value,fen] of [['1万元',1000000],['1.5万',1500000],['９千元',900000],['一万二千五百',1250000]]){
    assert.equal(parseDemand('台式机预算'+value).price,fen);
  }
});
