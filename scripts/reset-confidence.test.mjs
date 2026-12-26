import test from 'node:test';
import assert from 'node:assert/strict';
import {resetConfidence} from '../web/src/components/resetConfidence.ts';

const now=10000;
const signal={url:'https://x.com/thsottiaux/status/1',checked:now,at:now+3600};
const author={checked:now,rows:[{url:signal.url,title:'Second reset landing tomorrow by 4pm PST.'}]};
test('requires the specific Tibo announcement with a deadline',()=>{
  assert.equal(resetConfidence(signal,author,now),'高');
  assert.equal(resetConfidence(null,author,now),'暂无预告');
  assert.equal(resetConfidence(signal,undefined,now),'待复核');
  for(const title of ['reset button','Maybe a reset landing tomorrow by 4pm?','reset delayed']){
    assert.equal(resetConfidence(signal,{...author,rows:[{url:signal.url,title}]},now),'待复核');
  }
});
test('old cache and elapsed deadlines cannot retain high confidence',()=>{
  assert.equal(resetConfidence(signal,author,now+1801),'待复核');
  assert.equal(resetConfidence({...signal,checked:0},author,now),'待复核');
  assert.equal(resetConfidence(signal,{...author,checked:0},now),'待复核');
  assert.equal(resetConfidence(signal,author,signal.at),'已到期');
});

import {remaining} from '../web/src/components/resetConfidence.ts';
test('countdown uses days or hours and never presents a negative duration',()=>{
  assert.equal(remaining(now+6*86400+16*3600,now),'6 天 16 小时');
  assert.equal(remaining(now+18*3600+120,now),'18 小时 2 分钟');
  assert.equal(remaining(now+5,now),'1 分钟');
  assert.equal(remaining(now,now),'时间已到，待核实');
});
