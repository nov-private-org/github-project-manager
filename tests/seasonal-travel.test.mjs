import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {Readable} from 'node:stream';
import {createHash} from 'node:crypto';
import {REGIONS,codesFromRegion,projectTravelRegion} from '../core-api/travel-regions.mjs';
import {projectNationalReferences} from '../core-api/travel-national-references.mjs';
import {PINNED_SOURCES,buildPinnedRows,readPinnedTravel,matchPinnedFingerprint} from '../core-api/travel-pinned-sources.mjs';
import {createTravelRunner,parseTravelImport,readOpenTravel,readWuhanTravel,parseWuhanAnnouncement,WUHAN_SOURCE,handleTravelRuns} from '../core-api/travel-runs.mjs';

const clock0=Date.parse('2026-12-31T09:00:00Z');
function dir(t){const d=fs.mkdtempSync(join(tmpdir(),'gpm-travel-test-'));t.after(()=>fs.rmSync(d,{recursive:true,force:true}));return d;}
const sample={place:'合成地点',region:'合成地区',country:'中国',category:'nature',seasons:['spring'],months:[3],seasonBasis:'合成测试信息',provider:'合成来源',sourceUrl:'https://example.org/fixture',publishedDate:'2026-03-01',summary:'合成短事实'};
const claim=id=>({rank:'normal',mainsnak:{snaktype:'value',datavalue:{type:'wikibase-entityid',value:{id,'entity-type':'item'}}}});
const entity=(id,name,properties={},modified='2026-12-20T12:00:00Z')=>({id,type:'item',labels:{zh:{value:name}},claims:Object.fromEntries(Object.entries(properties).map(([k,ids])=>[k,ids.map(claim)])),modified});
const fixtureEntities=()=>({
 Q107635:entity('Q107635','合成山',{P31:['Q8502'],P17:['Q148','Q423'],P131:['Q1361258','Q609980']}),
 Q6127173:entity('Q6127173','合成小吃',{P31:['Q19861951'],P495:['Q148']}),
 Q8502:entity('Q8502','山'),Q19861951:entity('Q19861951','食品种类'),
 Q1361258:entity('Q1361258','甲区',{P17:['Q148']}),Q609980:entity('Q609980','乙区',{P17:['Q148']}),
 Q999999:entity('Q999999','非固定实体',{P31:['Q8502'],P17:['Q148']})
});
const jsonResponse=(data,headers={})=>new Response(JSON.stringify(data),{headers:{'Content-Type':'application/json',...headers}});
const wikidataFixture=()=>jsonResponse({entities:fixtureEntities(),success:1});
const settled=async runner=>{for(let i=0;i<100&&runner.snapshot().active;i++)await new Promise(r=>setTimeout(r,5));assert.equal(runner.snapshot().active,null);return runner.snapshot();};

test('curated rows are dated reference facts, not live travel recommendations; no file on read',t=>{
 const d=dir(t),run=createTravelRunner(d,{now:()=>clock0,fetcher:()=>{throw Error('unexpected request')}});
 const s=run.snapshot();
 assert.equal(s.rows.length,68);assert.equal(s.coverageStats.coveredProvinceCount,34);assert.equal(s.unlinkedSeasonEvidence.length,10);assert.equal(s.coverageStats.seasonEvidenceCount,0);assert.deepEqual(s.runs,[]);assert.equal(s.active,null);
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

test('travel source and license URLs reject private DNS, encoded credentials and personal contact parameters',()=>{
 const rejects=[
  'https://localhost.','https://foo.localhost.','https://foo.internal.','https://foo.LOCALHOST..',
  'https://foo.internal.../travel','https://LOCALHOST%2e','https://foo%2Einternal%2E/travel',
  'https://foo。localhost。/travel','https://foo.home.arpa./travel','https://127.0.0.1./travel',
  'https://127.1/travel','https://0x7f000001/travel','https://[::1]/travel','https://foo..example.org/travel',
  'https://example.org../travel','https://example.org:443/travel','https:example.org/travel',
  'https://example.invalid/travel','https://foo.lan/travel'
 ];
 for(const param of [
  'token=fixture','email=synthetic','signature=fixture','sig=fixture','SiG=fixture','refresh_token=fixture',
  'X-Amz-Signature=fixture','API_KEY=fixture','%74oken=fixture','%2565mail=fixture','sig%6eature=fixture',
  '%2573ig=fixture','to%256ben=fixture','session_id=fixture','x-amz-credential=fixture','phone_number=fixture',
  'items%5Btoken%5D=fixture','%3fsig%3Dfixture','id=12%26token%3Dfixture',
  'public=ok;email=fixture','bad=%zz&sig=fixture','email%EF%BC%9Dfixture','to%00ken=fixture','%2574oken=fixture'
 ])for(const delimiter of ['?','#','#/travel/42?'])rejects.push('https://example.org/travel'+delimiter+param);
 for(const field of ['sourceUrl','licenseUrl'])for(const url of rejects)
   assert.throws(()=>parseTravelImport({version:1,rows:[{...sample,[field]:url}]},clock0),url);
 for(const suffix of ['?id=42#description','?ref=travel#location-42','#/travel/42?mode=full&id=23',
  '?site_name=East%20Lake#details','?title=100%25%20Spring','?tag=spring%2Ffall']){
   const url='https://example.org/travel'+suffix;
   const row=parseTravelImport({version:1,rows:[{...sample,sourceUrl:url,licenseUrl:url}]},clock0)[0];
   assert.equal(row.sourceUrl,url);assert.equal(row.licenseUrl,url);
 }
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
 const reloaded=createTravelRunner(d,{now:()=>clock0});assert.equal(reloaded.snapshot().rows.length,69);assert.equal(n,0);
 assert.equal(fs.statSync(join(d,'seasonal-travel-v1.json')).mode&0o777,0o600);
 assert.equal(fs.readFileSync(join(d,'rental-runs.json'),'utf8'),'{"keep":true}');
});

test('fixed Action API catalogue request is bounded, no redirect, credentials or arbitrary destination',async()=>{
 let calls=0;const r=await readOpenTravel({now:()=>clock0,fetcher:async (url,opts)=>{
   calls++;const u=new URL(url);assert.equal(u.origin,'https://www.wikidata.org');assert.equal(u.pathname,'/w/api.php');
   assert.equal(u.searchParams.get('action'),'wbgetentities');assert.equal(u.searchParams.get('props'),'labels|claims|info');
   const ids=u.searchParams.get('ids').split('|');assert.equal(new Set(ids).size,ids.length);assert.ok(ids.length<=50);
   assert.ok(ids.includes('Q107635')&&ids.includes('Q6127173'));assert.equal(u.searchParams.has('query'),false);
   assert.equal(opts.redirect,'manual');assert.equal(opts.credentials,'omit');assert.equal(opts.headers.Authorization,undefined);assert.doesNotMatch(opts.headers['User-Agent'],/quads|https?:/i);
   return wikidataFixture();
 }});
 assert.equal(calls,1);assert.equal(r.status,'success');assert.equal(r.rawCount,2);assert.equal(r.missingCount,8);assert.equal(r.rows.length,2);
 assert.equal(r.rows[0].region,'乙区 / 甲区'.split(' / ').sort().join(' / '));assert.equal(r.rows[0].sourceUrl,'https://www.wikidata.org/wiki/Q107635');
 assert.equal(r.rows[0].country,'中国相关（多国实体）');assert.equal(r.rows[0].category,'scenery');
 assert.equal(r.rows[1].country,'中国');assert.equal(r.rows[1].region,null);assert.equal(r.rows[1].category,'food');
 assert.ok(r.rows.every(r=>r.evidence==='open-index'&&r.seasons.length===0&&r.months.length===0&&!r.isLive&&r.currentStatus==='unknown'&&!r.publishedDate&&r.sourceUpdatedAt==='2026-12-20T12:00:00.000Z'));
 assert.equal(r.nextAllowedAt,new Date(clock0+3600000).toISOString());
});
test('missing items, unsolicited entities, uncertain type and region stay unknown, no title-based claims',async()=>{
 const entities={...fixtureEntities(),
  Q1298577:entity('Q1298577','合成菜名',{},'2026-02-30T00:00:00Z'),
  Q10520838:{id:'Q10520838',missing:'',type:'item'},
  Q1133123:entity('Q999999','伪装ID',{P31:['Q19861951'],P495:['Q148']}),
  Q609980:entity('Q609980','未证中国地区',{P17:['Q423']})
 };
 const r=await readOpenTravel({now:()=>clock0,fetcher:async()=>jsonResponse({entities,success:1})});
 assert.equal(r.status,'success');assert.equal(r.rawCount,5);assert.equal(r.rows.length,3);assert.equal(r.missingCount,7);
 const u=r.rows.find(x=>x.place==='合成菜名');assert.equal(u.category,'unknown');assert.equal(u.country,'国家/地区未知');assert.equal(u.region,null);assert.equal(u.sourceUpdatedAt,null);
 const mountain=r.rows.find(x=>x.place==='合成山');assert.equal(mountain.region,'甲区');
 assert.equal(r.rows.some(x=>x.place==='非固定实体'||x.place==='伪装ID'),false);
 assert.equal(r.unknownCategory,1);assert.equal(r.unknownCountry,1);assert.equal(r.unknownRegion,2);
});
test('malformed claim data values cannot establish type, country or region',async()=>{
 const entities=fixtureEntities();
 for(const p of ['P31','P17','P131']){
   const c=entities.Q107635.claims[p][0].mainsnak.datavalue;
   c.type='string';
 }
 entities.Q107635.claims.P17[1].mainsnak.datavalue.value['entity-type']='property';
 // An otherwise well-shaped region reference has malformed country evidence.
 entities.Q609980.claims.P17[0].mainsnak.datavalue.type='string';
 const r=await readOpenTravel({now:()=>clock0,fetcher:async()=>jsonResponse({entities,success:1})});
 const mountain=r.rows.find(x=>x.entityId==='Q107635');
 assert.equal(mountain.category,'unknown');assert.equal(mountain.country,'国家/地区未知');assert.equal(mountain.region,null);
 assert.equal(r.rows.find(x=>x.entityId==='Q6127173').category,'food');
});

test('HTTP200 API error is not success; API rate limiting honors Retry-After; transport codes sanitized',async()=>{
 let calls=0;
 const limited=await readOpenTravel({now:()=>clock0,fetcher:async()=>{calls++;return jsonResponse({error:{code:'ratelimited',info:'synthetic secret'}},{'Retry-After':'172800'});}});
 assert.equal(calls,1);assert.equal(limited.status,'blocked');assert.equal(limited.rows.length,0);assert.equal(limited.nextAllowedAt,new Date(clock0+172800000).toISOString());assert.doesNotMatch(limited.message,/synthetic secret/);
 const invalid=await readOpenTravel({now:()=>clock0,fetcher:async()=>jsonResponse({error:{code:'invalid-parameter',info:'do not publish'}})});
 assert.equal(invalid.status,'unavailable');assert.doesNotMatch(invalid.message,/do not publish/);
 const transport=await readOpenTravel({now:()=>clock0,fetcher:async()=>{throw new TypeError('secret proxy endpoint',{cause:{code:'UND_ERR_CONNECT_TIMEOUT'}});}});
 assert.equal(transport.status,'unavailable');assert.match(transport.message,/UND_ERR_CONNECT_TIMEOUT/);assert.doesNotMatch(transport.message,/secret/);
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
 assert.equal(latest.sources[0].checkedAt,first.sources[0].checkedAt);assert.equal(latest.runs[0].retainedCount,2);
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
 jsonResponse({entities:{},success:1}):wikidataFixture())});
 r.start({action:'collect'});const first=await settled(r);
 time+=3600001;empty=true;r.start({action:'collect'});const second=await settled(r);
 assert.equal(second.runs[0].collected,0);assert.equal(second.runs[0].status,'empty');assert.equal(second.runs[0].succeeded,0);assert.equal(second.runs[0].retained,true);
 assert.equal(second.sources[0].lastDataAt,first.sources[0].lastDataAt);
 assert.equal(second.rows.length,first.rows.length);
 assert.equal(second.sources[0].checkedAt,new Date(time).toISOString());
 assert.notEqual(second.sources[0].checkedAt,first.sources[0].checkedAt);
 assert.equal(second.runs[0].retainedCount,2);
 assert.ok(second.rows.filter(x=>x.evidence==='open-index').every(x=>x.indexStatus==='retained'&&x.observedAt===first.sources[0].lastDataAt));
 // Retention survives restarts and twenty subsequent imports evicting collection history.
 const restart=createTravelRunner(d,{now:()=>time});
 for(let i=0;i<21;i++)assert.equal(restart.start({action:'import',data:{version:1,rows:[sample]}}).status,202);
 const reloaded=createTravelRunner(d,{now:()=>time}).snapshot();
 assert.equal(reloaded.runs.some(x=>x.mode==='collect'),false);
 assert.equal(reloaded.sources[0].lastDataAt,first.sources[0].lastDataAt);
 assert.equal(reloaded.sources[0].checkedAt,second.sources[0].checkedAt);
});
test('partial responses merge fixed entity IDs and preserve missing old timestamps without new-row inflation',async t=>{
 const d=dir(t);let time=clock0,mode='first';
 const fetcher=async()=>{
   const entities=fixtureEntities();
   if(mode==='partial'){
     delete entities.Q6127173;
     entities.Q107635.claims.P31=[]; // classification changes; still same ID
     entities.Q107635.modified='2026-12-30T01:00:00Z';
   }
   return jsonResponse({entities,success:1});
 };
 const r=createTravelRunner(d,{now:()=>time,fetcher});
 r.start({action:'collect'});const first=await settled(r);
 const old=first.rows.filter(x=>x.evidence==='open-index');
 assert.equal(old.length,2);
 time+=3600001;mode='partial';r.start({action:'collect'});
 const second=await settled(r),current=second.rows.filter(x=>x.evidence==='open-index');
 assert.equal(second.runs[0].status,'complete');assert.equal(second.runs[0].collected,1);
 assert.equal(second.runs[0].retainedCount,1);assert.equal(second.runs[0].missingCount,9);
 assert.equal(second.runs[0].observations.length,1);
 assert.equal(current.length,2);assert.equal(new Set(current.map(x=>x.entityId)).size,2);
 const stale=current.find(x=>x.entityId==='Q6127173'),fresh=current.find(x=>x.entityId==='Q107635');
 assert.equal(stale.indexStatus,'retained');assert.equal(stale.observedAt,old.find(x=>x.entityId==='Q6127173').observedAt);
 assert.equal(fresh.indexStatus,'observed');assert.equal(fresh.category,'unknown');assert.equal(fresh.id,'wd-Q107635');
 assert.equal(fresh.observedAt,new Date(time).toISOString());assert.equal(second.sources[0].lastDataAt,fresh.observedAt);
 assert.equal(second.runs.find(x=>x.id===first.runs[0].id).observations[0].category,'scenery');
 const restart=createTravelRunner(d,{now:()=>time,fetcher}).snapshot();
 assert.deepEqual(restart.rows,second.rows);
 // Legacy category-based IDs migrate without cloning an entity.
 const file=join(d,'seasonal-travel-v1.json'),stored=JSON.parse(fs.readFileSync(file,'utf8'));
 stored.indexRows=stored.indexRows.map(x=>({...x,entityId:undefined,indexStatus:undefined,id:x.id+'-'+x.category}));
 fs.writeFileSync(file,JSON.stringify(stored));
 const legacy=createTravelRunner(d,{now:()=>time,fetcher});
 time+=3600001;mode='first';legacy.start({action:'collect'});
 const recovered=await settled(legacy);
 assert.equal(recovered.rows.filter(x=>x.evidence==='open-index').length,2);
 assert.equal(recovered.runs[0].collected,2);assert.equal(recovered.runs[0].retainedCount,0);
 assert.ok(recovered.rows.filter(x=>x.evidence==='open-index').every(x=>x.indexStatus==='observed'));
});

// Hand-built parser fixture matching published list shapes; not live source data.
const whNames=['经开区中润趣谷景区','黄陂区木兰蝴蝶谷景区','蔡甸区十里莲华养心谷景区','新洲区梦里原乡·红糖小镇景区','洪山区合美术馆','江汉区江汉关博物馆'];
function whFixture({only=[1,2,3,4,5,6],wrong=false,duplicate=false}={}){
 return '<html><head><title>关于确定6家旅游景区为国家3A级旅游景区的公告--武汉市文化和旅游局</title><meta name="PubDate" content="2025-11-07 09:28"><meta name="ContentSource" content=" 武汉市文化和旅游局"></head><body>'+
 '<p>公告：名单如下：</p>'+only.map(i=>'<p><span>'+i+'．</span> <span>'+ (i===4?'新洲区梦里原乡</span><span>·红糖小镇景区':whNames[i-1])+'</span></p>').join('')+
 (wrong?'<p>6. 其他目的地</p>':'')+(duplicate?'<p>1. 假地名</p><p>1. 经开区中润趣谷景区</p>':'')+
 '<p>特此公告。</p><p>3. 蔡甸区十里莲华养心谷景区</p><script>1. 经开区中润趣谷景区</script></body></html>';
}
const whResponse=opts=>new Response(whFixture(opts),{headers:{'content-type':'text/html; charset=UTF-8'}});
test('Wuhan official identity, exact numbered rows and inline middle dot; no invented seasons or classifications',async()=>{
 const rows=parseWuhanAnnouncement(whFixture(),clock0);
 assert.equal(rows.length,6);
 assert.equal(rows[3].place,'梦里原乡·红糖小镇景区');assert.equal(rows[3].region,'湖北·武汉·新洲区');
 assert.ok(rows.every(row=>row.sourceId===WUHAN_SOURCE.id&&row.sourceUrl===WUHAN_SOURCE.url&&row.publishedDate==='2025-11-07'&&row.eventDate===null&&row.category==='attraction'&&!row.isLive&&!row.seasons.length&&!row.months.length&&row.currentStatus==='unknown'&&row.evidence==='source-read'));
 assert.equal(parseWuhanAnnouncement(whFixture({only:[1,2,4,5,6]}),clock0).length,5);
 assert.equal(parseWuhanAnnouncement(whFixture({duplicate:true}),clock0).some(r=>r.id==='wh-20251107-1'),false);
 assert.equal(parseWuhanAnnouncement(whFixture({wrong:true}),clock0).some(r=>r.id==='wh-20251107-6'),false);
 assert.throws(()=>parseWuhanAnnouncement(whFixture().replace('2025-11-07','2026-12-31'),clock0));
 assert.throws(()=>parseWuhanAnnouncement(whFixture().replace('特此公告','未结束'),clock0));
 let calls=0;
 const result=await readWuhanTravel({now:()=>clock0,fetcher:(url,opts)=>{calls++;assert.equal(url,WUHAN_SOURCE.endpoint);assert.equal(opts.redirect,'manual');assert.equal(opts.credentials,'omit');assert.equal(opts.headers.Authorization,undefined);return whResponse();}});
 assert.equal(calls,1);assert.equal(result.status,'success');assert.equal(result.rows.length,6);assert.equal(result.missingCount,0);
 assert.equal((await readWuhanTravel({now:()=>clock0,fetcher:()=>whResponse({only:[]})})).status,'empty');
 for(const response of [new Response(null,{status:429,headers:{'retry-after':'172800'}}),new Response(null,{status:403}),new Response(null,{status:302}),new Response('<html><title>安全验证</title></html>',{headers:{'content-type':'text/html'}})]){
   const result=await readWuhanTravel({now:()=>clock0,fetcher:()=>response});assert.equal(result.status,'blocked');assert.equal(result.rows.length,0);assert.ok(Date.parse(result.nextAllowedAt)>=clock0+86400000);
 }
});
test('Wuhan and Wikidata source-specific cooldown/history/data stay independent on success, partial, empty and restart',async t=>{
 const d=dir(t);let time=clock0,mode='full',calls=[];
 const fetcher=async url=>{calls.push(url);if(url===WUHAN_SOURCE.endpoint)return mode==='blocked'?new Response(null,{status:429,headers:{'retry-after':'172800'}}):whResponse({only:mode==='partial'?[4]:mode==='empty'?[]:undefined});return wikidataFixture();};
 const runner=createTravelRunner(d,{now:()=>time,fetcher});
 const collect=id=>runner.start({action:'collect',sourceId:id});
 assert.equal(collect('https://example.org').status,400);assert.equal(calls.length,0);
 assert.equal(collect('wikidata-cn').status,202);let s=await settled(runner);
 const firstWd=s.sources.find(x=>x.id==='wikidata-cn'),wdRows=s.rows.filter(x=>x.sourceId==='wikidata-cn');
 assert.equal(collect('wikidata-cn').status,429);
 assert.equal(collect('wuhan-official').status,202);s=await settled(runner);
 assert.equal(s.runs[0].sourceId,'wuhan-official');assert.equal(s.runs[0].collected,6);assert.equal(s.runs[0].succeeded,1);
 const firstWh=s.sources.find(x=>x.id==='wuhan-official'),whRows=s.rows.filter(x=>x.sourceId==='wuhan-official');
 assert.equal(whRows.length,6);assert.deepEqual(s.rows.filter(x=>x.sourceId==='wikidata-cn'),wdRows);
 assert.equal(collect('wuhan-official').status,429);assert.equal(calls.length,2);
 time+=3600001;mode='partial';collect('wuhan-official');s=await settled(runner);
 assert.equal(s.runs[0].missingCount,5);assert.equal(s.runs[0].collected,1);assert.equal(s.runs[0].retainedCount,5);
 assert.equal(s.rows.filter(x=>x.sourceId==='wuhan-official').length,6);
 assert.equal(s.rows.filter(x=>x.sourceId==='wuhan-official'&&x.indexStatus==='retained').length,5);
 assert.ok(s.rows.filter(x=>x.sourceId==='wuhan-official'&&x.indexStatus==='retained').every(x=>x.observedAt===firstWh.lastDataAt));
 assert.equal(s.sources.find(x=>x.id==='wikidata-cn').lastDataAt,firstWd.lastDataAt);
 const latestWh=s.sources.find(x=>x.id==='wuhan-official');
 time+=3600001;mode='empty';collect('wuhan-official');s=await settled(runner);
 assert.equal(s.runs[0].status,'empty');assert.equal(s.runs[0].succeeded,0);assert.equal(s.runs[0].retainedCount,6);
 assert.equal(s.sources.find(x=>x.id==='wuhan-official').lastDataAt,latestWh.lastDataAt);
 assert.equal(s.sources.find(x=>x.id==='wuhan-official').checkedAt,new Date(time).toISOString());
 time+=3600001;mode='blocked';collect('wuhan-official');s=await settled(runner);
 assert.equal(s.runs[0].status,'blocked');
 assert.equal(s.sources.find(x=>x.id==='wuhan-official').nextAllowedAt,new Date(time+172800000).toISOString());
 assert.equal(calls.filter(x=>x===WUHAN_SOURCE.endpoint).length,4);
 assert.equal(calls.length,5); // No automatic fallback on empty or blocked.
 assert.deepEqual(s.rows.filter(x=>x.sourceId==='wikidata-cn'),wdRows);
 const restart=createTravelRunner(d,{now:()=>time,fetcher});assert.equal(restart.start({action:'collect',sourceId:'wuhan-official'}).status,429);
 assert.equal(restart.start({action:'collect',sourceId:'wikidata-cn'}).status,202);s=await settled(restart);
 assert.equal(s.runs[0].sourceId,'wikidata-cn');assert.equal(s.rows.filter(x=>x.sourceId==='wuhan-official').length,6);
 assert.equal(s.runs.find(x=>x.sourceId==='wuhan-official').status,'blocked');
});

test('pinned Chinese administrative hierarchy, Ningde 9 counties and conservative code projection',()=>{
 assert.equal(REGIONS.sourceAsOf,'2025-12-31');
 assert.equal(REGIONS.nodes.length,3212);assert.equal(new Set(REGIONS.nodes.map(n=>n.code)).size,3212);
 assert.equal(REGIONS.nodes.filter(n=>n.level==='province').length,34);
 assert.equal(REGIONS.nodes.filter(n=>n.level==='city').length,333);
 assert.equal(REGIONS.nodes.filter(n=>n.level==='district').length,2845);
 assert.deepEqual(REGIONS.nodes.filter(n=>n.parentCode==='350900').map(n=>n.code).sort(),['350902','350921','350922','350923','350924','350925','350926','350981','350982'].sort());
 const codes=(region)=>codesFromRegion('中国',region);
 assert.deepEqual(codes('福建·宁德·福鼎市'),{provinceCode:'350000',cityCode:'350900',districtCode:'350982'});
 assert.deepEqual(codes('福建·宁德·福安'),{provinceCode:'350000',cityCode:'350900',districtCode:'350981'});
 assert.deepEqual(codes('福建·宁德·鼓楼区'),{provinceCode:'350000',cityCode:'350900',districtCode:null});
 assert.deepEqual(codes('福建·宁德·东侨开发区'),{provinceCode:'350000',cityCode:'350900',districtCode:null});
 assert.deepEqual(codes('福建·宁德'),{provinceCode:'350000',cityCode:'350900',districtCode:null});
 assert.deepEqual(codes('北京·朝阳区'),{provinceCode:'110000',cityCode:null,districtCode:'110105'});
 assert.deepEqual(codes('安徽省'),{provinceCode:'340000',cityCode:null,districtCode:null});
 assert.deepEqual(codes('安图县 / 抚松县'),{provinceCode:null,cityCode:null,districtCode:null});
 assert.deepEqual(codesFromRegion('新西兰','南岛'),{provinceCode:null,cityCode:null,districtCode:null});
});
test('reviewed pinned factual assets have actual counts and district boundaries, no live/season or fake QID',()=>{
 const all=PINNED_SOURCES.flatMap(s=>buildPinnedRows(s.id,clock0).map(projectTravelRegion));
 assert.equal(all.length,3190);assert.equal(new Set(all.map(r=>r.id)).size,3190);
 const f=all.filter(r=>r.sourceId==='fujian-official'),b=all.filter(r=>r.sourceId==='beijing-official');
 assert.equal(f.length,554);assert.equal(b.length,205);
 assert.equal(f.filter(r=>r.announcementDate).length,491);assert.equal(b.filter(r=>r.announcementDate).length,0);
 assert.ok(f.every(r=>r.provinceCode==='350000'&&r.snapshotDate==='2025-12-31'&&r.publishedDate==='2026-01-05'));
 assert.ok(b.every(r=>r.provinceCode==='110000'&&r.cityCode===null&&r.districtCode&&r.snapshotDate===null));
 assert.equal(new Set(b.map(r=>r.districtCode)).size,16);
 const n=f.filter(r=>r.cityCode==='350900');
 assert.equal(n.length,86);
 assert.equal(n.filter(r=>r.districtCode==='350982').length,15);
 assert.deepEqual(n.reduce((a,r)=>(a[r.districtCode??'unknown']=(a[r.districtCode??'unknown']||0)+1,a),{}),{'350902':7,'350921':11,'350922':17,'350923':6,'350924':4,'350925':7,'350926':9,'350981':9,'350982':15,unknown:1});
 assert.ok(all.every(r=>!r.isLive&&!r.seasons.length&&!r.months.length&&r.eventDate===null&&!/^Q\d+$/.test(r.entityId)&&r.category==='attraction'&&r.license.includes('无商业转载许可')));
 assert.equal(f.filter(r=>r.districtCode===null).length,18);
 const g=all.filter(r=>r.sourceId==='guangdong-official');
 assert.equal(g.length,754);assert.equal(g.filter(r=>r.cityCode).length,752);
 assert.equal(new Set(g.filter(r=>r.cityCode).map(r=>r.cityCode)).size,21);
 assert.ok(g.every(r=>r.provinceCode==='440000'&&r.districtCode===null&&r.announcementDate===null&&Number.isInteger(r.assessmentYear)&&r.snapshotDate==='2026-08-31'&&r.publishedDate==='2026-09-02'));
 assert.ok(g.filter(r=>!r.cityCode).every(r=>r.regionRaw==='横琴粤澳深度合作区'&&r.region==='广东省·横琴粤澳深度合作区'));
 assert.equal(g.filter(r=>r.cityCode==='440100').length,114);
 const y=all.filter(r=>r.sourceId==='yunnan-official'),ynSource=PINNED_SOURCES.find(s=>s.id==='yunnan-official');
 assert.equal(y.length,671);assert.equal(y.filter(r=>r.cityCode).length,671);
 assert.equal(new Set(y.map(r=>r.cityCode)).size,16);assert.equal(y.filter(r=>r.districtCode).length,1);
 assert.equal(ynSource.publishedDate,null);assert.equal(ynSource.snapshotDate,null);assert.equal(ynSource.declaredSnapshotDate,'2024-12-31');assert.equal(ynSource.snapshotDateConflict,true);assert.equal(ynSource.dateConflictCount,17);
 assert.ok(y.every(r=>r.provinceCode==='530000'&&r.announcementDate===null&&r.publishedDate===null&&r.snapshotDate===null&&r.declaredSnapshotDate==='2024-12-31'&&r.snapshotDateConflict&&/^\d{4}-(0[1-9]|1[0-2])$/.test(r.assessmentMonth)&&r.assessmentYear===Number(r.assessmentMonth.slice(0,4))&&r.sourceLocator.startsWith('PDF 第')));
 const conflicting=y.filter(r=>r.assessmentAfterDeclaredSnapshot);
 assert.equal(conflicting.length,17);assert.ok(conflicting.every(r=>r.assessmentMonth==='2025-01'));
 const one=y.find(r=>r.districtCode);assert.equal(one.districtCode,'530802');assert.equal(one.cityCode,'530800');assert.equal(one.regionRaw,'思茅区');
 for(const [id,provinceCode,n,county,city,province,snapshot] of [
  ['hebei-official','130000',526,472,49,5,null],
  ['gansu-official','620000',480,445,33,2,'2024-06-30']]){
  const rows=all.filter(r=>r.sourceId===id);
  assert.equal(rows.length,n);assert.equal(rows.filter(r=>r.districtCode).length,county);
  assert.equal(rows.filter(r=>r.cityCode&&!r.districtCode).length,city);
  assert.equal(rows.filter(r=>!r.cityCode&&!r.districtCode).length,province);
  assert.ok(rows.every(r=>r.provinceCode===provinceCode&&r.announcementDate===null&&r.snapshotDate===snapshot&&typeof r.regionRaw==='string'&&!Object.hasOwn(r,'assessmentYear')));
  assert.ok(rows.filter(r=>!r.cityCode).every(r=>r.region.includes(r.regionRaw)));
 }


});
test('fixed official bytes are fail-closed on changed hash/mime/restriction, no parser or fallback',async()=>{
 const body=Buffer.from('synthetic byte identity fixture'),expected={bytes:body.length,sha256:createHash('sha256').update(body).digest('hex')};
 assert.equal(matchPinnedFingerprint(body,expected),true);
 assert.equal(matchPinnedFingerprint(Buffer.from('changed'),expected),false);
 assert.equal(matchPinnedFingerprint(body,{...expected,sha256:'0'.repeat(64)}),false);
 let calls=0;
 const f=PINNED_SOURCES.find(s=>s.id==='fujian-official');
 const changed=await readPinnedTravel(f.id,{now:()=>clock0,fetcher:(url,opts)=>{calls++;assert.equal(url,f.endpoint);assert.equal(opts.redirect,'manual');assert.equal(opts.credentials,'omit');return new Response(Buffer.from('PKchanged'),{headers:{'Content-Type':'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'}});}});
 assert.equal(changed.status,'version_changed');assert.equal(changed.rows.length,0);assert.equal(calls,1);
 for(const res of [
  new Response('<html>verify</html>',{headers:{'Content-Type':'text/html'}}),new Response(null,{status:403}),
  new Response(null,{status:429,headers:{'Retry-After':'172800'}}),new Response(null,{status:302})]){
   const stopped=await readPinnedTravel(f.id,{now:()=>clock0,fetcher:()=>res});
   assert.equal(stopped.status,'blocked');assert.equal(stopped.rows.length,0);
 }
 const tooLarge=await readPinnedTravel(f.id,{now:()=>clock0,fetcher:()=>new Response(Buffer.alloc(1024*1024+1),{headers:{'Content-Type':'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'}})});
 assert.equal(tooLarge.status,'unavailable');assert.equal(tooLarge.rows.length,0);
 const gd=PINNED_SOURCES.find(s=>s.id==='guangdong-official');
 let gdCalls=0;
 const gdChanged=await readPinnedTravel(gd.id,{now:()=>clock0,fetcher:(url,options)=>{
   gdCalls++;assert.equal(url,gd.endpoint);assert.equal(options.credentials,'omit');assert.equal(options.redirect,'manual');assert.match(options.headers.Accept,/spreadsheetml/);
   return new Response(Buffer.alloc(64122),{headers:{'Content-Type':'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'}});
 }});
 assert.equal(gdChanged.status,'version_changed');assert.equal(gdChanged.rows.length,0);assert.equal(gdCalls,1);
 const gdBlocked=await readPinnedTravel(gd.id,{now:()=>clock0,fetcher:()=>new Response(null,{status:429,headers:{'Retry-After':'172800'}})});
 assert.equal(gdBlocked.status,'blocked');assert.equal(Date.parse(gdBlocked.nextAllowedAt),clock0+172800000);
 const yn=PINNED_SOURCES.find(s=>s.id==='yunnan-official');
 let ynCalls=0;
 const changedPdf=await readPinnedTravel(yn.id,{now:()=>clock0,fetcher:(url,options)=>{
   ynCalls++;assert.equal(url,yn.endpoint);assert.equal(options.credentials,'omit');assert.equal(options.redirect,'manual');assert.match(options.headers.Accept,/application\/pdf/);
   const content=Buffer.alloc(362825);content.write('%PDF-1.7 synthetic content');
   return new Response(content,{headers:{'Content-Type':'application/pdf'}});
 }});
 assert.equal(changedPdf.status,'version_changed');assert.equal(changedPdf.rows.length,0);assert.equal(ynCalls,1);
 const notPdf=await readPinnedTravel(yn.id,{now:()=>clock0,fetcher:()=>new Response('<html>challenge</html>',{headers:{'Content-Type':'text/html'}})});
 assert.equal(notPdf.status,'blocked');assert.equal(notPdf.rows.length,0);
 const hb=PINNED_SOURCES.find(s=>s.id==='hebei-official'),gs=PINNED_SOURCES.find(s=>s.id==='gansu-official');
 let hbCalls=0,gsCalls=0;
 const hbChanged=await readPinnedTravel(hb.id,{now:()=>clock0,fetcher:(url,options)=>{
   hbCalls++;assert.equal(url,hb.endpoint);assert.match(options.headers.Accept,/spreadsheetml/);assert.equal(options.redirect,'manual');
   const bytes=Buffer.alloc(34224);bytes.write('PK\u0003\u0004');
   return new Response(bytes,{headers:{'Content-Type':'application/octet-stream'}});
 }});
 assert.equal(hbChanged.status,'version_changed');assert.equal(hbCalls,1);assert.equal(hbChanged.rows.length,0);
 const gsBody=Buffer.alloc(1427030);gsBody.write('<html>synthetic changed document');
 const gsChanged=await readPinnedTravel(gs.id,{now:()=>clock0,fetcher:(url,options)=>{
   gsCalls++;assert.equal(url,gs.endpoint);assert.equal(options.headers.Accept,'text/html');assert.equal(options.credentials,'omit');
   return new Response(gsBody,{headers:{'Content-Type':'text/html'}});
 }});
 assert.equal(gsChanged.status,'version_changed');assert.equal(gsCalls,1);assert.equal(gsChanged.rows.length,0);
 const gsDigest={bytes:gsBody.length,sha256:createHash('sha256').update(gsBody).digest('hex')};
 assert.equal(matchPinnedFingerprint(gsBody,gsDigest),false);
 assert.equal(matchPinnedFingerprint(gsBody,{...gsDigest,id:'gansu-official'}),true);
 const gsOversize=await readPinnedTravel(gs.id,{now:()=>clock0,fetcher:()=>new Response(Buffer.alloc(1536*1024+1),{headers:{'Content-Type':'text/html'}})});
 assert.equal(gsOversize.status,'unavailable');assert.equal(gsOversize.rows.length,0);
 await assert.rejects(()=>readPinnedTravel('https://example.org'));
});
test('old thirteen observations and two runs survive; per-source pinned verification is distinct, stable and not incremental on recheck',async t=>{
 const d=dir(t),file=join(d,'seasonal-travel-v1.json');
 const whRows=parseWuhanAnnouncement(whFixture(),clock0);
 const oldTime=new Date(clock0).toISOString(),cooldown=new Date(clock0+48*3600000).toISOString();
 const old={version:1,runs:[{id:'wh-old',mode:'collect',sourceId:'wuhan-official',status:'complete',finished:oldTime,observations:whRows,collected:6},{id:'wd-old',mode:'collect',sourceId:'wikidata-cn',status:'unavailable',finished:oldTime,observations:[],collected:0}],indexRows:[],imported:[],active:null,nextAllowedAt:cooldown,wuhan:{indexRows:whRows,lastDataAt:oldTime,lastValidResponseAt:oldTime,nextAllowedAt:cooldown}};
 const oldBytes=JSON.stringify(old);fs.writeFileSync(file,oldBytes);
 let time=clock0,mode='success',calls=[];
 // Synthetic transport-success seam for persistence tests. Real source-byte
 // integrity is checked above and verified against the actual official response
 // in the independent source preflight. No external network in this fixture.
 const reader=async(id)=>{calls.push(id);if(mode==='changed')return {status:'version_changed',rows:[],nextAllowedAt:new Date(time+24*3600000).toISOString(),message:'fixture changed'};const rows=buildPinnedRows(id,time);return {status:'success',rows,rawCount:rows.length,missingCount:0,message:'fixture',nextAllowedAt:new Date(time+24*3600000).toISOString()};};
 const r=createTravelRunner(d,{now:()=>time,pinnedReader:reader,fetcher:()=>{throw Error('outside request forbidden')}});
 const initial=r.snapshot();assert.equal(initial.rows.length,74);assert.equal(initial.runs.length,2);
 assert.equal(initial.regions.nodes.length,3212);assert.equal(fs.readFileSync(file,'utf8'),oldBytes);
 assert.equal(r.start({action:'collect',sourceId:'wikidata-cn'}).status,429);
 assert.equal(r.start({action:'collect',sourceId:'fujian-official'}).status,202);let state=await settled(r);
 assert.equal(state.rows.length,627);assert.equal(state.runs[0].newCount,554);assert.equal(state.runs[0].recheckedCount,0);
 assert.equal(r.start({action:'collect',sourceId:'beijing-official'}).status,202);state=await settled(r);
 assert.equal(state.rows.length,831);assert.equal(state.runs[0].collected,205);assert.equal(state.runs[0].newCount,205);
 assert.deepEqual(state.rows.filter(x=>x.sourceId!=='national-reference'&&initial.rows.some(z=>z.id===x.id)),initial.rows.filter(x=>x.sourceId!=='national-reference'));
 assert.deepEqual(state.runs.filter(x=>initial.runs.some(z=>z.id===x.id)),initial.runs);
 const disk=JSON.parse(fs.readFileSync(file,'utf8'));assert.deepEqual(disk.wuhan,old.wuhan);assert.equal(disk.nextAllowedAt,cooldown);
 time+=24*3600000+1;r.start({action:'collect',sourceId:'fujian-official'});state=await settled(r);
 assert.equal(state.rows.length,831);assert.equal(state.runs[0].collected,554);assert.equal(state.runs[0].newCount,0);assert.equal(state.runs[0].recheckedCount,554);
 time+=24*3600000+1;mode='changed';r.start({action:'collect',sourceId:'fujian-official'});state=await settled(r);
 assert.equal(state.runs[0].status,'version_changed');assert.equal(state.runs[0].collected,0);assert.equal(state.runs[0].retainedCount,554);
 assert.equal(state.rows.filter(x=>x.sourceId==='fujian-official'&&x.indexStatus==='retained').length,554);
 assert.equal(state.rows.filter(x=>x.sourceId==='beijing-official'&&x.indexStatus==='observed').length,205);
 assert.equal(state.rows.length,831);assert.deepEqual(calls,['fujian-official','beijing-official','fujian-official','fujian-official']);
 assert.equal(createTravelRunner(d,{now:()=>time,pinnedReader:reader}).snapshot().rows.length,831);
 mode='success';
 assert.equal(r.start({action:'collect',sourceId:'guangdong-official'}).status,202);state=await settled(r);
 assert.equal(state.rows.length,1584);assert.equal(state.runs[0].sourceId,'guangdong-official');assert.equal(state.runs[0].newCount,754);
 assert.deepEqual(state.limits,{perSource:1000,imports:1000,total:5000,current:1584});
 assert.ok(state.sources.filter(s=>!['curated','national-reference'].includes(s.id)).every(s=>s.collectable===true));
 assert.equal(state.sources.find(s=>s.id==='curated').collectable,false);
 assert.deepEqual(state.rows.filter(x=>x.sourceId!=='national-reference'&&initial.rows.some(z=>z.id===x.id)),initial.rows.filter(x=>x.sourceId!=='national-reference'));
 assert.deepEqual(state.runs.filter(x=>initial.runs.some(z=>z.id===x.id)),initial.runs);
 assert.equal(r.start({action:'collect',sourceId:'guangdong-official'}).status,429);
 time+=24*3600000+1;
 assert.equal(r.start({action:'collect',sourceId:'guangdong-official'}).status,202);state=await settled(r);
 assert.equal(state.rows.length,1584);assert.equal(state.runs[0].newCount,0);assert.equal(state.runs[0].recheckedCount,754);
 const oldGdSource=state.sources.find(s=>s.id==='guangdong-official');
 time+=24*3600000+1;mode='changed';
 assert.equal(r.start({action:'collect',sourceId:'guangdong-official'}).status,202);state=await settled(r);
 assert.equal(state.rows.length,1584);assert.equal(state.runs[0].status,'version_changed');assert.equal(state.runs[0].retainedCount,754);
 const gdSource=state.sources.find(s=>s.id==='guangdong-official');
 assert.equal(gdSource.checkedAt,oldGdSource.checkedAt);assert.equal(gdSource.lastDataAt,oldGdSource.lastDataAt);
 assert.equal(state.rows.filter(x=>x.sourceId==='guangdong-official'&&x.indexStatus==='retained').length,754);
 assert.equal(createTravelRunner(d,{now:()=>time,pinnedReader:reader}).snapshot().rows.length,1584);
 const preYunnan=state;
 mode='success';
 assert.equal(r.start({action:'collect',sourceId:'yunnan-official'}).status,202);state=await settled(r);
 assert.equal(state.rows.length,2255);assert.equal(state.runs[0].newCount,671);assert.equal(state.runs[0].sourceId,'yunnan-official');
 assert.deepEqual(state.rows.filter(x=>x.sourceId!=='yunnan-official'),preYunnan.rows);
 assert.deepEqual(state.runs.filter(x=>preYunnan.runs.some(z=>z.id===x.id)),preYunnan.runs);
 assert.equal(state.limits.current,2255);
 time+=24*3600000+1;
 assert.equal(r.start({action:'collect',sourceId:'yunnan-official'}).status,202);state=await settled(r);
 assert.equal(state.rows.length,2255);assert.equal(state.runs[0].newCount,0);assert.equal(state.runs[0].recheckedCount,671);
 const preYunnanFailure=state.sources.find(s=>s.id==='yunnan-official');
 time+=24*3600000+1;mode='changed';
 assert.equal(r.start({action:'collect',sourceId:'yunnan-official'}).status,202);state=await settled(r);
 assert.equal(state.rows.length,2255);assert.equal(state.runs[0].status,'version_changed');assert.equal(state.runs[0].retainedCount,671);
 assert.deepEqual(state.rows.filter(x=>x.sourceId!=='yunnan-official'),preYunnan.rows);
 const postYunnanFailure=state.sources.find(s=>s.id==='yunnan-official');
 assert.equal(postYunnanFailure.checkedAt,preYunnanFailure.checkedAt);assert.equal(postYunnanFailure.lastDataAt,preYunnanFailure.lastDataAt);
 assert.equal(state.rows.filter(x=>x.sourceId==='yunnan-official'&&x.indexStatus==='retained').length,671);
 assert.equal(createTravelRunner(d,{now:()=>time,pinnedReader:reader}).snapshot().rows.length,2255);
 const preHb=state;mode='success';
 assert.equal(r.start({action:'collect',sourceId:'hebei-official'}).status,202);
 assert.equal(r.start({action:'collect',sourceId:'gansu-official'}).status,409);state=await settled(r);
 assert.equal(state.rows.length,2780);assert.equal(state.runs[0].newCount,526);
 assert.deepEqual(state.rows.filter(x=>!['hebei-official','national-reference'].includes(x.sourceId)),preHb.rows.filter(x=>x.sourceId!=='national-reference'));
 assert.equal(r.start({action:'collect',sourceId:'gansu-official'}).status,202);state=await settled(r);
 assert.equal(state.rows.length,3260);assert.equal(state.runs[0].newCount,480);
 assert.deepEqual(state.rows.filter(x=>!['hebei-official','gansu-official','national-reference'].includes(x.sourceId)),preHb.rows.filter(x=>x.sourceId!=='national-reference'));
 assert.deepEqual(state.runs.filter(x=>preHb.runs.some(z=>z.id===x.id)),preHb.runs);
 assert.equal(state.limits.current,3260);assert.equal(state.coverageStats.nationalMergedCount,4);assert.equal(state.coverageStats.seasonEvidenceCount,10);assert.equal(state.unlinkedSeasonEvidence.length,0);
 time+=24*3600000+1;
 for(const [id,n] of [['hebei-official',526],['gansu-official',480]]){
   assert.equal(r.start({action:'collect',sourceId:id}).status,202);state=await settled(r);
   assert.equal(state.rows.length,3260);assert.equal(state.runs[0].newCount,0);assert.equal(state.runs[0].recheckedCount,n);
 }
 mode='changed';time+=24*3600000+1;
 const preGansuFailure=state.sources.find(s=>s.id==='gansu-official');
 assert.equal(r.start({action:'collect',sourceId:'gansu-official'}).status,202);state=await settled(r);
 assert.equal(state.rows.length,3260);assert.equal(state.runs[0].status,'version_changed');assert.equal(state.runs[0].retainedCount,480);
 assert.equal(state.sources.find(s=>s.id==='gansu-official').lastDataAt,preGansuFailure.lastDataAt);
 assert.equal(state.rows.filter(x=>x.sourceId==='hebei-official'&&x.indexStatus==='observed').length,526);
 assert.deepEqual(state.rows.filter(x=>!['hebei-official','gansu-official','national-reference'].includes(x.sourceId)),preHb.rows.filter(x=>x.sourceId!=='national-reference'));
 assert.equal(createTravelRunner(d,{now:()=>time,pinnedReader:reader}).snapshot().rows.length,3260);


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
 assert.equal((await invoke({method:'POST',headers:good,body:'{"action":"collect","sourceId":"https://example.org"}'})).status,400);
 assert.equal((await invoke({method:'POST',headers:good,body:'{"action":"collect","sourceId":"national-reference"}'})).status,400);
 const result=await invoke({method:'POST',headers:good,body:JSON.stringify({action:'import',data:{version:1,rows:[sample]}})});
 assert.equal(result.status,202);assert.equal((await invoke({headers:good})).result.rows.length,69);
});


test('capacity rejects whole source/import batch and keeps every historical current row',async t=>{
 const d=dir(t),file=join(d,'seasonal-travel-v1.json'),obs=buildPinnedRows('guangdong-official',clock0)[0];
 const mk=(prefix,n)=>Array.from({length:n},(_,i)=>({...obs,id:prefix+i,entityId:prefix+i}));
 const base={version:1,runs:[],indexRows:[],imported:[],active:null,nextAllowedAt:null};
 fs.writeFileSync(file,JSON.stringify({...base,guangdong:{indexRows:mk('legacy-gd-',1000),lastDataAt:obs.observedAt}}));
 const reader=async id=>({status:'success',rows:buildPinnedRows(id,clock0),nextAllowedAt:new Date(clock0+86400000).toISOString()});
 const r=createTravelRunner(d,{now:()=>clock0,pinnedReader:reader,fetcher:()=>{throw Error('no network')}});
 assert.equal(r.start({action:'collect',sourceId:'guangdong-official'}).status,202);
 let out=await settled(r);assert.equal(out.runs[0].status,'capacity_exceeded');assert.equal(out.runs[0].succeeded,0);assert.equal(out.runs[0].collected,0);assert.equal(out.runs[0].retainedCount,1000);
 assert.equal(out.rows.length,1068);assert.equal(out.sources.find(s=>s.id==='guangdong-official').lastDataAt,obs.observedAt);
 const d2=dir(t),f2=join(d2,'seasonal-travel-v1.json');
 fs.writeFileSync(f2,JSON.stringify({...base,indexRows:mk('legacy-wd-',1000),wuhan:{indexRows:mk('legacy-wh-',1000)},fujian:{indexRows:mk('legacy-fj-',1000)},beijing:{indexRows:mk('legacy-bj-',1000)},guangdong:{indexRows:mk('legacy-gd-',931)},imported:[]}));
 const capped=createTravelRunner(d2,{now:()=>clock0,pinnedReader:reader,fetcher:()=>{throw Error('no network')}});
 assert.equal(capped.snapshot().rows.length,4999);
 const before=fs.readFileSync(f2,'utf8');
 const importResult=capped.start({action:'import',data:{version:1,rows:[sample,{...sample,place:'第二个合成地点'}]}});
 assert.equal(importResult.status,409);assert.equal(fs.readFileSync(f2,'utf8'),before);assert.equal(capped.snapshot().rows.length,4999);
 const sourceResult=async()=>({status:'success',rows:mk('new-gd-',2),nextAllowedAt:new Date(clock0+86400000).toISOString()});
 const runner=createTravelRunner(d2,{now:()=>clock0,pinnedReader:sourceResult,fetcher:()=>{throw Error('no network')}});
 assert.equal(runner.start({action:'collect',sourceId:'guangdong-official'}).status,202);
 out=await settled(runner);
 assert.equal(out.rows.length,4999);assert.equal(out.runs[0].rawCount,2);
 assert.equal(out.runs[0].retainedCount,931);assert.equal(out.runs[0].status,'capacity_exceeded');
 assert.equal(out.rows.filter(x=>x.id.startsWith('new-gd-')).length,0);

});


test('national static reference covers 34 real province codes, exact four associations only, cross-province identity once and ten historical seasons',()=>{
 const fresh=projectNationalReferences([]);
 assert.equal(fresh.rows.length,61);assert.equal(fresh.coverageStats.coveredProvinceCount,34);
 assert.equal(fresh.rows.flatMap(r=>r.locations).length,62);
 assert.equal(new Set(fresh.rows.map(r=>r.id)).size,61);
 const cross=fresh.rows.find(r=>r.locations.length===2);
 assert.equal(cross.id,'mct-5a-2022-07-15-01');assert.equal(cross.provinceCode,null);assert.equal(cross.cityCode,null);
 assert.deepEqual(cross.locations.map(l=>[l.provinceCode,l.cityCode,l.districtCode]),[['610000','610600',null],['140000','141000',null]]);
 assert.equal(fresh.rows.filter(r=>['710000','810000','820000'].includes(r.provinceCode)).length,3);
 assert.ok(fresh.rows.filter(r=>['710000','810000','820000'].includes(r.provinceCode)).every(r=>r.grade===null&&r.cityCode===null&&r.districtCode===null));
 const base=PINNED_SOURCES.flatMap(s=>buildPinnedRows(s.id,clock0)).map(projectTravelRegion);
 const result=projectNationalReferences(base),out=result.rows;
 assert.equal(out.length,3247);assert.equal(result.coverageStats.nationalMergedCount,4);assert.equal(result.coverageStats.nationalStandaloneCount,57);
 assert.equal(result.coverageStats.seasonEvidenceCount,10);assert.equal(result.unlinkedSeasonEvidence.length,0);
 assert.equal(new Set(out.map(r=>r.id)).size,out.length);
 const merged=out.filter(r=>r.sourceId!=='national-reference'&&r.supportingSources?.length);
 assert.equal(merged.length,4);
 assert.ok(merged.every(r=>r.supportingSources.length===1&&r.supportingSources[0].sourceDigest&&r.supportingSources[0].announcementDate));
 assert.ok(out.some(r=>r.id==='mct-5a-2024-02-06-19')); // unlike-name Yunnan not guessed
 const verified=out.filter(r=>r.seasonEvidence?.length);
 assert.equal(verified.length,10);assert.ok(verified.every(r=>r.seasons.length===0&&r.months.length===0));
 const events=verified.flatMap(r=>r.seasonEvidence);
 assert.ok(events.every(e=>e.nextSeasonEventConfirmed===false&&e.currentOpen===null));
 assert.equal(events.filter(e=>e.bodySHA===null).length,4);assert.equal(events.filter(e=>e.bodySHA).length,6);
 assert.equal(events.filter(e=>e.scope==='sub-place').length,1);
 const unknownMonth=events.find(e=>e.year===2020);assert.deepEqual(unknownMonth.months,[]);assert.equal(unknownMonth.eventStart,null);
 assert.deepEqual(events.find(e=>e.placeName==='金塔县沙漠胡杨林景区').months,[9,10]);
 assert.equal(verified.find(r=>r.place==='金塔县沙漠胡杨林景区').districtCode,null);
 assert.equal(verified.find(r=>r.place==='棋盘山景区').districtCode,'130129');
 assert.ok(!out.find(r=>r.id==='he-b778afee7d20a934ef3324cb').seasonEvidence);
 const tampered=base.map(r=>r.id==='be-f78438f6cc50d210aff8a586'?{...r,place:'不同名称'}:r);
 const denied=projectNationalReferences(tampered);
 assert.equal(denied.coverageStats.nationalMergedCount,3);assert.equal(denied.rows.length,3248);
 assert.ok(denied.rows.some(r=>r.id==='mct-5a-2024-02-06-01'));
});
