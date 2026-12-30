import test from 'node:test';
import assert from 'node:assert/strict';
import {collect,parse,sources,regions} from '../core-api/rental-collect.mjs';
import {handleRuns} from '../core-api/rental-runs.mjs';
import {Readable} from 'node:stream';

const a=sources[2],b=sources[3],area=regions[1],now=Date.parse('2026-12-30T04:00Z');
const listing={title:'惠州整租一室一厅',url:'https://hz.anjuke.com/fangyuan/123456?utm=test',
  text:'小区：测试花园 40㎡ 950元/月 朝南 独立阳台 更新时间：2026-12-29',
  images:['https://example.org/a','https://example.org/b']};
test('16 domains, reject lookalikes, list pages and mismatched cities',()=>{
  assert.equal(new Set(sources.map(s=>s[1])).size,16);
  for(const url of ['https://anjuke.com.example.net/fangyuan/123456','https://hz.anjuke.com/list/'])
    assert.equal(parse({...listing,url},a,area,'2026-12-30'),null);
  assert.equal(parse(listing,a,regions[0],'2026-12-30'),null);
});
test('source date, stale cutoff, unknown, conflict and history',async()=>{
  const run=text=>collect({now,plan:[a],search:async()=>[{...listing,text}]});
  const [item]=(await run(listing.text)).rows;
  assert.equal(item.age,1);
  assert.equal(item.status,'pending');
  assert.equal(item.source,listing.url.split('?')[0]);
  assert.equal((await run(listing.text.replace('12-29','10-01'))).rows[0].status,'rejected');
  const [unknown]=(await run(listing.text.replace('12-29','12-31')+' 单间')).rows;
  assert.equal(unknown.updated,null);
  assert.ok(unknown.risks.some(s=>s.includes('冲突')));
  const next=await collect({now,plan:[a],history:[await run(listing.text)],search:async()=>[{...listing,text:listing.text.replace('950','900')}]});
  assert.match(next.rows[0].change,/950/);
});
test('same URL and two shared photo URLs, price divergence kept visible',async()=>{
  const run=price=>collect({now,plan:[a,b],search:async(_,d)=>d===a[1]?[listing,listing]:
    [{...listing,url:'https://hz.58.com/zufang/123456x.shtml',text:listing.text.replace('950',price)}]});
  assert.equal((await run('950')).rows.filter(r=>r.status==='duplicate').length,2);
  assert.ok((await run('900')).rows.some(r=>r.risks.some(s=>s.includes('价差'))));
});
test('quota cutoff, incomplete work first on next run',async()=>{
  let n=0;
  const first=await collect({now,search:async()=>{if(++n>1)throw Error('limited');return [];}});
  assert.ok(n<32);
  assert.equal(first.platforms.at(-1).calls,0);
  const seen=[];
  await collect({now,history:[first],search:async(q,d,r)=>{seen.push(d+r);return [];}});
  assert.equal(seen.at(-1),sources[0][1]+regions[0]);
});
test('workspace gate and import validation',async()=>{
  const invoke=(trusted,body)=>handleRuns(Object.assign(Readable.from([Buffer.from(body)]),
    {method:'POST',headers:{'x-repo-board':'1','content-type':'application/json'}}),
    {setHeader(){}},'.',trusted,(_,v,status)=>status);
  assert.equal(await invoke(false,'{}'),403);
  assert.equal(await invoke(true,'{"unknown":[]}'),400);
});

import {cards,createPublic} from '../core-api/rental-public.mjs';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';

test('mobile SSR data is JSON, with nested HTML and separate listing IDs',()=>{
  const data={listData:{data:{infolist:[{title:'整租',subTitle:'1室1厅·40㎡',price:'920',unit:'元/月',
    detailaction:'//m.anjuke.com/hui/rent/123456-3/?ref=app'}],crumb:'<a>惠州</a>'}}};
  const [hit]=cards('<script>window.SSR_DATA = '+JSON.stringify(data)+'</script>','https://m.anjuke.com/hui/rent/','anjuke.com');
  assert.equal(parse({...hit,text:'惠州租房 '+hit.text},a,area,'2026-12-30').rent,920);
});
test('cards stay isolated and do not import off-domain links or navigation',()=>{
  const html='<li><h2><a href="/zufang/123456x.shtml">出租</a></h2>1室 42㎡ <b>980</b>元/月<a href="/foo">小区</a></li>'+
    '<li><a href="https://example.org/zufang/666666x.shtml">出租</a>70㎡ 1900元/月</li>';
  const list=cards(html,'https://huizhou.58.com/zufang/','58.com');
  assert.equal(list.length,1);
  assert.doesNotMatch(list[0].text,/1900/);
});
test('shared search 429 cannot stop another platform, and Retry-After survives restart',async t=>{
  const dir=mkdtempSync(join(tmpdir(),'rent-'));
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  let calls=0,time=now;
  const opts={clock:()=>time,env:{},fetcher:async url=>{
    if(url.includes('mcp.exa.ai')){
      calls++;
      return new Response('',{status:429,headers:{'Retry-After':'130'}});
    }
    if(url.includes('huizhou.58.com'))return new Response('<li><h2><a href="/zufang/123456x.shtml">整租</a></h2>一室一厅 42㎡ 980元/月</li>');
    return new Response('',{status:503});
  }};
  const run=await collect({now,channels:createPublic(dir,opts),plan:[a,b]});
  assert.equal(run.platforms[1].collected,1);
  assert.equal(run.platforms[0].calls,3);
  assert.equal(calls,1);
  time+=120000;
  assert.equal((await createPublic(dir,opts).index('惠州','ke.com')).calls,0);
  time+=11000;
  assert.equal((await createPublic(dir,opts).index('惠州','ke.com')).calls,1);
});
test('Beike and Lianjia listing card links keep their own rent',()=>{
  for(const source of sources.slice(0,2)){
    const base='https://hui.'+source[1]+'/zufang/';
    const html='<div class="content__list--item"><p class="content__list--item--title"><a href="/zufang/HUI123456.html">整租·绿湖新邨 1室1厅 南</a></p>38.00㎡ <em>800</em>元/月</div>';
    const [hit]=cards(html,base,source[1]);
    assert.equal(parse({...hit,text:'惠州租房 '+hit.text},source,area,'2026-12-30').rent,800);
  }
});
test('a short index cooldown retries once, retaining both request counts',async()=>{
  let calls=0,waited=0;
  const channels={direct:async()=>({calls:0,rows:[],error:'未确认地区入口'}),
    wait:async delay=>{waited+=delay;},
    index:async()=>++calls===1?{rows:[],calls:1,error:'限流',retryIn:60000}:{rows:[listing],calls:1}};
  const run=await collect({now,channels,plan:[a]});
  assert.equal(waited,60000);
  assert.equal(run.platforms[0].calls,3);
  assert.equal(run.platforms[0].collected,1);
});
