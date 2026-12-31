import assert from 'node:assert/strict';
import {test} from 'node:test';
import {
  dateText, factText, filterRecords, mergeRecords, platformRows, safeExternalUrl, scoreBandLabel, scoreText,
  shareText, sourceIds, techHref,
} from '../src/techIntelligence.ts';

test('score interval stays uncertain and does not promote an incomplete candidate',()=>{
  assert.equal(scoreText({known:46,maxPossible:91,value:null,band:'unknown'}),'46–91 / 100');
  assert.equal(scoreBandLabel({known:46,maxPossible:91,value:null,band:'85–100'}),'证据不足 · 区间');
  assert.equal(scoreBandLabel({known:88,maxPossible:88,value:88,band:'85–100'}),'重点研究');
  assert.equal(scoreBandLabel({known:43,maxPossible:43,value:43,band:'<50'}),'暂不投入');
  assert.equal(scoreText({known:101,maxPossible:101,value:101}),'评分未知');
  assert.equal(scoreText(null),'评分未知');
});
test('eight platform states use actual snake_case support and do not infer HarmonyOS or Mini Program',()=>{
  const p=platformRows({android:{status:'official',source_ids:['a']},web:{status:'community',source_ids:['b']},
    harmonyos_next:{status:'unsupported',source_ids:['h']},ios:{status:'official',source_ids:[]}});
  assert.equal(p.length,8);
  assert.equal(p.find(x=>x.platform==='Android')?.status,'official');
  assert.equal(p.find(x=>x.platform==='HarmonyOS NEXT')?.status,'unsupported');
  assert.equal(p.find(x=>x.platform==='Web')?.status,'community');
  assert.equal(p.find(x=>x.platform==='微信小程序')?.status,'unknown');
  assert.equal(p.find(x=>x.platform==='iOS')?.status,'unverified');
});
test('benchmark rendering preserves conditions, device, unit and cited identifiers',()=>{
  const evidence={metric:'Memory',value:12,unit:'MB',device:'synthetic device',conditions:'synthetic condition',kind:'official',source_ids:['s1']};
  const text=factText(evidence);
  for(const token of ['Memory','12','MB','synthetic device','synthetic condition'])assert.ok(text.includes(token));
  assert.deepEqual(sourceIds([evidence]),['s1']);
});
test('share renders only actual content and cited public links, marks incomplete draft',()=>{
  const text=shareText({title:'Synthetic project',share_draft:{title:'Synthetic draft',why:'Synthetic rationale',source_ids:['s1']},
    sources:[{id:'s1',url:'https://example.invalid/evidence',label:'Synthetic source',observed_at:'2026-01-01',access:'readable'},
             {id:'s2',url:'https://example.invalid/unused'}]});
  assert.ok(text.includes('Synthetic rationale'));
  assert.ok(text.includes('https://example.invalid/evidence'));
  assert.ok(!text.includes('unused'));
  assert.ok(text.includes('尚未提供'));
  assert.equal(shareText({title:'Synthetic project'}),'');
});
test('links reject local/internal/credential-bearing schemes and encode actual IDs',()=>{
  for(const v of ['javascript:alert(1)','https://u:p@x.example/','http://localhost:8935/','http://127.0.0.1/','http://192.168.0.1','https://[::1]/','file:///etc/passwd']) assert.equal(safeExternalUrl(v),null);
  assert.equal(safeExternalUrl('https://example.invalid/path'),'https://example.invalid/path');
  assert.equal(techHref('a/b?c#d'),'/radar?tech=a%2Fb%3Fc%23d#tech');
  assert.equal(dateText(null),'时间未知');
  assert.equal(dateText('not a date'),'时间未知');
});
test('filter loaded records and merge pages without fabricating rows or duplicate IDs',()=>{
  const all=[{id:'a',title:'Synthetic A',category:'infrastructure',risk_level:'low',score:{known:21,maxPossible:83,value:null,band:'unknown'}},
    {id:'b',title:'Synthetic B',category:'product_engineering',risk_level:'high',score:{known:88,maxPossible:88,value:88,band:'85–100'}}];
  assert.deepEqual(filterRecords(all,'synthetic','infrastructure','证据不足 · 区间','low').map(r=>r.id),['a']);
  assert.deepEqual(filterRecords(all,'missing','','',''),[]);
  assert.deepEqual(mergeRecords(all,[{id:'a',title:'New synthetic A'},{title:'missing id'}]).map(r=>r.title),['New synthetic A','Synthetic B']);
});
