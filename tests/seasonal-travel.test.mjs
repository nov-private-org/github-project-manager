import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {Readable} from 'node:stream';
import {createTravelRunner,parseTravelImport,readOpenTravel,handleTravelRuns} from '../core-api/travel-runs.mjs';

const clock0=Date.parse('2026-12-31T09:00:00Z');
function dir(t){const d=fs.mkdtempSync(join(tmpdir(),'gpm-travel-test-'));t.after(()=>fs.rmSync(d,{recursive:true,force:true}));return d;}
const sample={place:'合成地点',region:'合成地区',country:'中国',category:'nature',seasons:['spring'],months:[3],seasonBasis:'合成测试信息',provider:'合成来源',sourceUrl:'https://example.invalid/fixture',publishedDate:'2026-03-01',summary:'合成短事实'};
const v=value=>({value});
const binding=(qid,name,category,region)=>({item:v('http://www.wikidata.org/entity/'+qid),itemLabel:v(name),category:v(category),...(region?{regionLabel:v(region)}:{})});
const wikidataFixture=()=>new Response(JSON.stringify({results:{bindings:[
 binding('Q123','合成山','scenery','甲区'),binding('Q123','合成山','scenery','乙区'),
 binding('Q456','合成小吃','food'),binding('Q789','Q789','food'),
 {...binding('Q999','伪装来源','nature'),item:v('https://attacker.invalid/entity/Q999')}
]}}),{headers:{'Content-Type':'application/sparql-results+json'}});
const settled=async runner=>{for(let i=0;i<100&&runner.snapshot().active;i++)await new Promise(r=>setTimeout(r,5));assert.equal(runner.snapshot().active,null);return runner.snapshot();};

test('curated rows are dated reference facts, not live travel recommendations; no file on read',t=>{
 const d=dir(t),run=createTravelRunner(d,{now:()=>clock0,fetcher:()=>{throw Error('unexpected request')}});
 const s=run.snapshot();
 assert.equal(s.rows.length,7);assert.deepEqual(s.runs,[]);assert.equal(s.active,null);
 assert.ok(s.rows.every(r=>r.currentStatus==='unknown'&&!r.isLive&&r.sourceUrl.startsWith('https://')&&r.sourceUpdatedAt===null));
 assert.deepEqual(new Set(s.rows.flatMap(r=>r.seasons)),new Set(['spring','summer','autumn','winter']));
 assert.ok(s.rows.some(r=>r.category==='food'));assert.ok(s.rows.some(r=>r.event==='closure_reported'));assert.ok(s.rows.filter(r=>r.event==='closure_reported'||r.event==='reopening_reported').every(r=>r.eventDate===null&&r.publishedDate));assert.ok(s.rows.every(r=>r.sourceLocator));
 assert.deepEqual(fs.readdirSync(d),[]);
});

test('import rejects forged verification, unsafe links, malformed dates, unknown category and unsupported media',()=>{
 const call=(x)=>parseTravelImport({version:1,rows:[{...sample,...x}]},clock0);
 for(const bad of [
  {evidence:'source-read'},{currentStatus:'open'},{isLive:true},{sourceUrl:'javascript:alert(1)'},
  {sourceUrl:'https://127.0.0.1/private'},{sourceUrl:'https://secret:pwd@example.org/x'},
  {sourceUrl:'https://x.local/foo'},{sourceUrl:'https://example.org/foo?access_token=synthetic'},{sourceUrl:'https://example.org/foo#access_token=synthetic'},{publishedDate:'2026-02-30'},{category:'other'},
  {seasons:['spring'],seasonBasis:null},{image:'https://example.org/img'},{summary:'x'.repeat(161)}
 ])assert.throws(()=>call(bad),JSON.stringify(bad));
 const rows=parseTravelImport({version:1,rows:[sample,sample]},clock0);
 assert.equal(rows.length,1);assert.equal(rows[0].evidence,'user-import');
 assert.equal(rows[0].currentStatus,'unknown');assert.equal(rows[0].isLive,false);
 assert.deepEqual(rows[0].seasons,['spring']);
});

test('one URL/place can carry different seasons and evidence dates; only identical observations deduplicate',()=>{
 const same={...sample,seasons:['autumn','spring'],months:[10,3],seasonBasis:'合成春秋证据'};
 const reordered={...same,seasons:['spring','autumn'],months:[3,10]};
 const autumn={...sample,seasons:['autumn'],months:[10],seasonBasis:'合成十月证据'};
 const newDate={...sample,publishedDate:'2026-03-02'};
 const rows=parseTravelImport({version:1,rows:[sample,autumn,newDate,same,reordered,sample]},clock0);
 assert.equal(rows.length,4);assert.equal(new Set(rows.map(r=>r.id)).size,4);
 assert.ok(rows.some(r=>r.seasons.length===1&&r.seasons[0]==='spring'&&r.publishedDate==='2026-03-01'));
 assert.ok(rows.some(r=>r.seasons.length===1&&r.seasons[0]==='autumn'&&r.months[0]===10));
 assert.ok(rows.some(r=>r.publishedDate==='2026-03-02'));
 const unknown={...sample,seasons:[],months:[],seasonBasis:null};
 assert.equal(parseTravelImport({version:1,rows:[sample,unknown]},clock0).length,2);
});

test('import persists own deduplicated rows and history without any network; rental state untouched',t=>{
 const d=dir(t);fs.writeFileSync(join(d,'rental-runs.json'),'{"keep":true}');
 let n=0;const r=createTravelRunner(d,{now:()=>clock0,fetcher:()=>{n++;throw Error('unexpected request')}});
 const input={action:'import',data:{version:1,rows:[sample,sample]}};
 assert.equal(r.start(input).status,202);assert.equal(r.start(input).status,202);
 assert.equal(r.snapshot().rows.filter(a=>a.evidence==='user-import').length,1);
 assert.equal(r.snapshot().runs.length,2);assert.equal(r.snapshot().runs[0].rawCount,2);
 assert.equal(r.snapshot().runs[0].observations.length,1);assert.equal(r.snapshot().runs[0].attempted,0);
 const reloaded=createTravelRunner(d,{now:()=>clock0});assert.equal(reloaded.snapshot().rows.length,8);assert.equal(n,0);
 assert.equal(fs.statSync(join(d,'seasonal-travel-v1.json')).mode&0o777,0o600);
 assert.equal(fs.readFileSync(join(d,'rental-runs.json'),'utf8'),'{"keep":true}');
});

test('fixed CC0 query is bounded, no redirect or credentials; malformed and duplicated bindings excluded',async()=>{
 let calls=0;const r=await readOpenTravel({now:()=>clock0,fetcher:async (url,opts)=>{
   calls++;assert.equal(new URL(url).origin,'https://query.wikidata.org');
   assert.match(new URL(url).searchParams.get('query'),/LIMIT 60$/);
   assert.equal(opts.redirect,'manual');assert.equal(opts.credentials,'omit');assert.equal(opts.headers.Authorization,undefined);assert.doesNotMatch(opts.headers['User-Agent'],/quads|https?:/i);
   return wikidataFixture();
 }});
 assert.equal(calls,1);assert.equal(r.status,'success');assert.equal(r.rawCount,5);assert.equal(r.rows.length,2);
 assert.equal(r.rows[0].region,'乙区 / 甲区'.split(' / ').sort().join(' / '));assert.equal(r.rows[0].sourceUrl,'https://www.wikidata.org/wiki/Q123');
 assert.ok(r.rows.every(r=>r.evidence==='open-index'&&r.seasons.length===0&&r.months.length===0&&!r.isLive&&r.currentStatus==='unknown'&&!r.publishedDate&&!r.sourceUpdatedAt));
 assert.equal(r.nextAllowedAt,new Date(clock0+3600000).toISOString());
});
test('429 Retry-After persists, one request only, same provider not bypassed on restart; previous records stale',async t=>{
 const d=dir(t);let time=clock0,calls=0,mode='ok';
 const fetcher=async()=>{calls++;return mode==='ok'?wikidataFixture():new Response(null,{status:429,headers:{'Retry-After':'172800'}});};
 const r=createTravelRunner(d,{now:()=>time,fetcher});
 assert.equal(r.start({action:'collect'}).status,202);
 assert.equal(r.start({action:'collect'}).status,409);
 const first=await settled(r);assert.equal(first.runs[0].attempted,1);assert.equal(first.runs[0].settled,1);assert.equal(first.runs[0].succeeded,1);
 assert.equal(first.rows.filter(v=>v.evidence==='open-index').length,2);
 assert.equal(r.start({action:'collect'}).status,429);assert.equal(calls,1);
 time+=3600001;mode='blocked';assert.equal(r.start({action:'collect'}).status,202);
 const latest=await settled(r);assert.equal(latest.runs[0].status,'blocked');assert.equal(latest.runs[0].succeeded,0);assert.equal(latest.runs[0].retained,true);
 assert.equal(latest.runs[0].observations.length,0);assert.equal(latest.sources[0].lastDataAt,first.sources[0].lastDataAt);
 assert.equal(latest.nextAllowedAt,new Date(time+172800000).toISOString());
 const restart=createTravelRunner(d,{now:()=>time,fetcher});
 assert.equal(restart.start({action:'collect'}).status,429);assert.equal(calls,2);
});
test('on restart a persisted in-flight attempt is interrupted once; history timestamp survives another restart',t=>{
 const d=dir(t),file=join(d,'seasonal-travel-v1.json');
 const active={id:'synthetic-interrupted',mode:'collect',status:'running',started:new Date(clock0).toISOString(),attempted:1,settled:0,succeeded:0,total:1,collected:0};
 fs.writeFileSync(file,JSON.stringify({version:1,runs:[],indexRows:[],imported:[],active,nextAllowedAt:new Date(clock0+86400000).toISOString()}));
 const previous=createTravelRunner(d,{now:()=>clock0+1000,fetcher:()=>{throw Error('must not request')}});
 assert.equal(previous.snapshot().active,null);assert.equal(previous.snapshot().runs[0].status,'interrupted');
 assert.equal(previous.snapshot().runs[0].succeeded,0);assert.equal(previous.start({action:'collect'}).status,429);
 const disk=JSON.parse(fs.readFileSync(file,'utf8'));assert.equal(disk.active,null);assert.equal(disk.runs.length,1);
 const another=createTravelRunner(d,{now:()=>clock0+9000,fetcher:()=>{throw Error('must not request')}});
 assert.equal(another.snapshot().runs.length,1);
 assert.equal(another.snapshot().runs[0].finished,previous.snapshot().runs[0].finished);
 assert.equal(disk.runs[0].finished,another.snapshot().runs[0].finished);
});
test('401/403/redirect/challenge/invalid schema each stop with no follow/retry',async()=>{
 for(const fixture of [
  new Response(null,{status:401}),new Response(null,{status:403}),
  new Response(null,{status:302,headers:{Location:'https://other.invalid'}}),
  new Response('<html>verification</html>',{headers:{'Content-Type':'text/html'}}),
  new Response('{"bad":1}',{headers:{'Content-Type':'application/json'}})
 ]){
  let n=0;const result=await readOpenTravel({now:()=>clock0,fetcher:async()=>{n++;return fixture;}});
  assert.equal(n,1);assert.notEqual(result.status,'success');assert.equal(result.rows.length,0);assert.ok(Date.parse(result.nextAllowedAt)>clock0);
 }
});
test('empty valid query is a zero observation, retains previous data without refreshing data timestamp',async t=>{
 const d=dir(t);let time=clock0,empty=false;
 const r=createTravelRunner(d,{now:()=>time,fetcher:()=>Promise.resolve(empty?
 new Response('{"results":{"bindings":[]}}',{headers:{'Content-Type':'application/json'}}):wikidataFixture())});
 r.start({action:'collect'});const first=await settled(r);
 time+=3600001;empty=true;r.start({action:'collect'});const second=await settled(r);
 assert.equal(second.runs[0].collected,0);assert.equal(second.runs[0].retained,true);
 assert.equal(second.sources[0].lastDataAt,first.sources[0].lastDataAt);
 assert.equal(second.rows.length,first.rows.length);
});
test('handler owner gate rejects missing header, bearer, cross-site and invalid body; GET does not write',async t=>{
 const d=dir(t);
 async function invoke({method='GET',headers={},trusted=true,body=''}={}){
  const request=Object.assign(Readable.from([Buffer.from(body)]),{method,headers});
  return handleTravelRuns(request,{setHeader(){}},d,trusted,(_res,result,status=200)=>({status,result}));
 }
 assert.equal((await invoke()).status,403);
 const good={'x-repo-board':'1','content-type':'application/json'};
 for(const headers of [{...good,authorization:'Bearer synthetic'},{...good,'sec-fetch-site':'cross-site'}])assert.equal((await invoke({headers})).status,403);
 assert.equal((await invoke({headers:good,trusted:false})).status,403);
 assert.equal((await invoke({method:'DELETE',headers:good})).status,405);
 assert.equal((await invoke({headers:good})).status,200);assert.deepEqual(fs.readdirSync(d),[]);
 assert.equal((await invoke({method:'POST',headers:{'x-repo-board':'1'},body:'{}'})).status,415);
 assert.equal((await invoke({method:'POST',headers:good,body:'{"action":"collect","data":{"url":"https://example.invalid"}}'})).status,400);
 const result=await invoke({method:'POST',headers:good,body:JSON.stringify({action:'import',data:{version:1,rows:[sample]}})});
 assert.equal(result.status,202);assert.equal((await invoke({headers:good})).result.rows.length,8);
});
