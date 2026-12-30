import test from 'node:test';
import assert from 'node:assert/strict';
import {beijingDay, emptyGarden, progress, readGarden, saveAccount, storageKey} from '../apps/media21/model.ts';
import {priority, suggestion} from '../apps/media21/topics.ts';
import {archive, entries, parseArchive, restore} from '../src/transferModel.ts';

const today = '2026-12-30', yesterday = '2026-12-29';
function memory() {
  const map = new Map();
  return {getItem: k => map.get(k) ?? null, setItem: (k,v) => map.set(k,v), removeItem: k => map.delete(k)};
}

test('Beijing midnight advances the day and missing data never becomes zero', () => {
  assert.equal(beijingDay(Date.parse('2026-12-29T15:59:59Z')), yesterday);
  assert.equal(beijingDay(Date.parse('2026-12-29T16:00:00Z')), today);
  const a = emptyGarden()[0];
  a.daily[yesterday] = {f: 77, v: 273};
  assert.deepEqual(progress(a, today), {stage:0, days:null, f:null, v:null, delta:null, moreViews:false, image:'life0'});
  a.daily[today] = {f: 0, v: 0};
  assert.equal(progress(a, today).delta, -77);
  assert.equal(progress(a, today).v, 0);
});

test('milestone dates can be skipped and high traffic alone never implies conversion', () => {
  const a = emptyGarden()[0];
  a.daily[today] = {f: 20000, v: 144000};
  for (let stage=0; stage<=4; stage++) {
    a.dates = [1,2,3,4].map(k => k===stage ? today : '');
    const result = progress(a,today);
    assert.equal(result.stage,stage);
    assert.equal(result.image,stage===3 ? 'g33' : 'life'+stage);
  }
  assert.equal(progress(a, yesterday).stage,0);
});

test('bloom height uses audience size and flower count uses today’s traffic independently', () => {
  const a = emptyGarden()[0];
  a.dates[2] = yesterday;
  for (const [height, f] of [99,100,1000,10000].entries()) {
    for (const [count, v] of [99,100,1000].entries()) {
      a.daily[today] = {f,v};
      assert.equal(progress(a,today).image,'g'+height+(count+1));
    }
  }
  a.daily[today] = {f:null, v:132};
  assert.equal(progress(a,today).image,'life3');
});

test('all four channels have their own actions at every stage, with buyer-specific evidence', () => {
  const g = emptyGarden();
  for (let s=0; s<=4; s++) {
    const titles = g.map((a,i) => {
      if (s) a.dates[s-1] = yesterday;
      const plan = suggestion(i,a,today);
      assert.ok(plan.action && plan.measure);
      return plan.title;
    });
    assert.equal(new Set(titles).size,4);
  }
  const a = emptyGarden()[0];
  a.dates[1] = a.first = yesterday;
  assert.match(suggestion(0,a,today).title,/新关注/);
  assert.match(suggestion(1,a,today).title,/买家/);
});

test('review dates take priority, and higher views without follower gains change the next advice', () => {
  const g = emptyGarden();
  const plans = () => g.map((a,i)=>suggestion(i,a,today));
  assert.equal(priority(plans()),0);
  g[2].dates[0] = today;
  assert.match(plans()[2].title,/先看/);
  for (const [date,hours] of [[yesterday,24],['2026-12-27',72]]) {
    g[2].dates[0] = date;
    assert.equal(plans()[2].review,hours);
    assert.equal(priority(plans()),2);
  }
  g[2].dates[0] = '2026-12-28';
  g[2].daily = {[yesterday]:{f:1,v:0},[today]:{f:1,v:1}};
  assert.equal(plans()[2].review,null);
  assert.match(plans()[2].hint,/没有净增/);
  g[2].daily[today].f++;
  assert.equal(plans()[2].hint,'');
});

test('bad dates, unsafe counts and damaged records cannot be saved or imported', () => {
  for (const change of [
    {dates:['2026-02-29','','','']}, {dates:['2026-12-31','','','']},
    {dates:[today,yesterday,'','']}, {dates:['','',yesterday,''], first:today},
    {daily:{[today]:{f:-1,v:0}}}, {daily:{[today]:{f:0,v:1.2}}},
    {daily:{[today]:{f:1e25,v:0}}}, {daily:{bad:{f:1,v:2}}}, {daily:[]}, {dates:[]}, {first:null},
  ]) {
    const g=emptyGarden();
    Object.assign(g[0],change);
    assert.throws(()=>readGarden(JSON.stringify(g),today));
  }
  assert.throws(()=>parseArchive(archive([{key:storageKey,value:'[]'}])));
  const store=memory();
  store.setItem(storageKey,'broken');
  assert.throws(()=>saveAccount(store,0,emptyGarden()[0],emptyGarden()[0],today));
  assert.equal(store.getItem(storageKey),'broken');
});

test('other tabs merge independent accounts, reject stale edits and retain data on storage failure', () => {
  const store = memory(), g = emptyGarden();
  const x = {...g[0], first:today};
  saveAccount(store,0,g[0],x,today);
  const saved = saveAccount(store,1,g[1],{...g[1],first:yesterday},today);
  assert.deepEqual(saved[0],x);
  assert.throws(()=>saveAccount(store,0,g[0],g[0],today),/更新/);
  assert.throws(()=>saveAccount({...store,setItem(){throw Error()}},0,x,g[0],today),/保存失败/);
  assert.deepEqual(readGarden(store.getItem(storageKey),today),saved);
});

test('blue backup transfers a real record without replacing another browser’s data', () => {
  const store=memory(), target=memory(), g=emptyGarden();
  saveAccount(store,0,g[0],{...g[0],first:'2020-01-01'},today);
  const rows=parseArchive(archive(entries(store)));
  assert.equal(restore(target,rows),1);
  assert.equal(target.getItem(storageKey),store.getItem(storageKey));
  assert.equal(restore(target,rows),0);
});
