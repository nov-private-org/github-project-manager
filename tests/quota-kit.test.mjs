import test from 'node:test';
import assert from 'node:assert/strict';
import {summary} from '../quota-kit/dashboard.mjs';
import {forecast} from '../quota-kit/usage-forecast.js';
test('forecast duration uses observed pace, not one tiny task',()=>{
  const now=Date.now();
  const rows=Array.from({length:10},(_,i)=>({at:now-36000000+i*60000,id:i,total:500}));
  rows.push({id:'limited',at:now-36000000+600000,limited:true,failed:true,reset:now-18000000});
  rows.push({id:'tiny',at:now,total:1});
  const h=forecast(rows,true,now);
  assert.equal(h.hours,5);
  assert.equal(h.heavyMinutes,4);
  assert.equal(forecast([rows.at(-1)],true,now).heavyMinutes,null);
});
test('summary omits secrets, separates models and never treats peak as a limit',()=>{
  const data={limit:16,used:2,paid:[{key:'private'}],trends:{synced:true,
    mira:{samples:0,peak:56,remaining:11,used:45,hours:24},hy:{samples:1,remaining:8,reference:10}}};
  const items=summary(data);
  assert.equal(items.find(x=>x.name.includes('Mira')).remaining,null);
  assert.equal(items.find(x=>x.name.includes('HY4')).remaining,8);
  assert.ok(!JSON.stringify(items).includes('private'));
  data.trends.synced=false;
  assert.equal(summary(data).find(x=>x.name.includes('HY4')).remaining,null);
});
