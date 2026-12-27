import {test} from 'node:test';
import assert from 'node:assert/strict';
import regions from '../src/regions.json' with {type:'json'};
import board from '../docs/board.json' with {type:'json'};
import labels from '../src/labels.json' with {type:'json'};
import {marketBrief} from '../src/marketBrief.ts';

test('every regional brief reopens the selected tool in GPM without the previous URL state',()=>{
 const tools=board.map((item,i)=>({slug:item.slug,name:labels[i][0]}));
 assert.equal(new Set(regions.map(r=>r.code)).size,20);
 for(const origin of ['http://127.0.0.1:8935','https://gpm.example.org']){
   for(const market of regions){
     const report=marketBrief(market,tools,origin+'/blue?private=discard#/markets?region='+market.code);
     assert.ok(market.slugs.length);
     assert.ok(!report.includes('private=discard'));
     const urls=report.split('\n').filter(line=>line.includes(origin)).map(line=>line.split('　').at(-1));
     assert.deepEqual(urls,market.slugs.map(slug=>origin+'/blue#/app/'+slug));
     assert.ok(market.sources.every(source=>report.includes(source.url)));
   }
 }
});
