// Offline reproducibility check. Arguments are upstream JSON files, never the user's CSV or database.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {monthly} from '../web/src/components/shop/monthly.ts';
import {retail} from '../web/src/components/shop/retail.ts';
import {lines,walkForward} from '../web/src/components/shop/evidence.ts';
import {channel} from '../web/src/components/shop/channel.ts';
import {marketRead} from '../web/src/components/shop/market-feed.mjs';
import {join} from 'node:path';

const asOf='2026-12-29';
const read=file=>JSON.parse(readFileSync(file,'utf8'));
const [indexFile,monthFile,weeklyDirectory]=process.argv.slice(2);
const problems=[];
function verify(ok,label){if(!ok)problems.push(label);}
if(indexFile){
  const source=read(indexFile).entities;
  let checked=0;
  for(const item of retail){
    const record=source[item.key];
    assert.ok(record&&record.kind==='index'&&record.region==='CN'&&record.currency==='CNY',item.key);
    assert.equal(record.spec,item.detail);
    for(const [end,price,type,n] of item.points){
      const Monday=(Date.parse(end)-(new Date(end).getUTCDay()+6)%7*864e5);
      const period=record.bars.filter(([date])=>{
        if(date>end||date<'2021-12-29'||date>asOf)return false;
        const segment=record.segments?.find(s=>s.from<=date&&s.to>=date);
        if(type==='report')return date.slice(0,7)===end.slice(0,7)&&segment?.source.includes('Wallace')&&segment.source.includes('京东自营');
        return Date.parse(date)>=Monday&&date>='2026-07-13'&&!segment&&record.source.includes('京东好价');
      });
      const values=period.map(r=>r.at(-1)).sort((a,b)=>a-b);
      const half=values.length>>1;
      const median=(values[half]+values[values.length-1-half])/2;
      verify(period.length===n&&period.at(-1)?.[0]===end&&price===median,[item.key,end,type,n,period.length,price,median]);
      checked++;
    }
  }
  console.log('已复算国内零售指数和日报，'+retail.length+' 条曲线，'+checked+' 个点');
}
if(monthFile){
  const {models,license}=read(monthFile);
  assert.equal(license,'CC BY 4.0');
  let checked=0;
  for(const item of monthly){
    const src=models.find(m=>m.name===item.name&&m.slug===item.group);
    assert.ok(src&&src.unit===item.unit,item.name);
    for(const [month,price] of item.series){
      const original=src.history.find(m=>m.month===month);
      verify(original&&Number(original.priceCny)===price,[item.name,month,price,original]);
      checked++;
    }
  }
  console.log('已复算月报，'+monthly.length+' 条曲线，'+checked+' 个点');
}
if(weeklyDirectory){
  for(const [key,m] of Object.entries(channel)){
    const feed=marketRead(key,readFileSync(join(weeklyDirectory,key+'.html'),'utf8'));
    assert.deepEqual(feed,m,key);
  }
  console.log('已复算渠道周价，'+Object.keys(channel).length+' 条曲线');
}
if(problems.length)throw Error('差异 '+problems.length+' 条，首 5 条 '+JSON.stringify(problems.slice(0,5)));
const trials=lines.flatMap(line=>walkForward(line,asOf).map(t=>({...t,key:line.key})));
for(const source of ['retail','weekly']){
  const data=trials.filter(t=>t.key.startsWith(source+'-'));
  const summary=low=>{
    const group=data.filter(t=>t.low===low);
    return {windows:group.length,lowerByFivePercent:group.filter(t=>t.cheaper).length};
  };
  console.log(JSON.stringify({source,asOf,series:new Set(data.map(t=>t.key)).size,atOrBelowQ1:summary(true),aboveQ1:summary(false)}));
}
